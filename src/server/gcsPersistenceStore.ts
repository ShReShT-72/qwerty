import crypto from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Storage } from '@google-cloud/storage';
import type {
  AuctionState,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot
} from '../shared/types.ts';
import {
  PersistenceConflictError,
  UUID_REGEX,
  buildAuctionMeta,
  buildSeasonMeta,
  normalizeLoadedAuction,
  normalizeLoadedSeason,
  type PersistenceHealthInfo,
  type PersistenceStore,
  type SaveEntityOptions
} from './persistenceTypes.ts';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

export interface GcsObjectLike {
  readonly name: string;
  save(
    data: Buffer | string,
    options?: {
      contentType?: string;
      resumable?: boolean;
      metadata?: {
        contentType?: string;
        cacheControl?: string;
        metadata?: Record<string, string>;
      };
      preconditionOpts?: {
        ifGenerationMatch?: number | string;
      };
    }
  ): Promise<unknown>;
  download(): Promise<[Buffer]>;
  delete(options?: { ignoreNotFound?: boolean }): Promise<unknown>;
  getMetadata(): Promise<[{ generation?: string | number; metadata?: Record<string, unknown> }]>;
}

export interface GcsBucketLike {
  file(name: string): GcsObjectLike;
  getFiles(options?: { prefix?: string }): Promise<[GcsObjectLike[]]>;
  getMetadata(): Promise<[Record<string, unknown>]>;
}

export interface GcsPersistenceOptions {
  bucketName: string;
  prefix?: string;
  gzipLevel?: number;
  maxCachedGenerations?: number;
  bucket?: GcsBucketLike;
}

interface StoredMetaEnvelope<T> {
  sourceGeneration?: string;
  updatedAt: string;
  meta: T;
}

function normalizePrefix(rawPrefix?: string): string {
  const cleaned = (rawPrefix ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  return cleaned ? `${cleaned}/` : '';
}

function assertValidUuid(id: string, label: string): string {
  if (!UUID_REGEX.test(id)) {
    throw new Error(`Invalid ${label} identifier format.`);
  }
  return id;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 404 || code === '404' || code === 'ENOENT';
}

function isPreconditionFailedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 412 || code === '412';
}

function parseGeneration(raw: unknown): string | undefined {
  if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(Math.trunc(raw));
  return undefined;
}

function extractGenerationFromErrorOrMeta(raw: unknown): string | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as { generation?: unknown };
  return parseGeneration(obj.generation);
}

export function normalizeGcsBucketName(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/^gs:\/\//i, '').replace(/\/+$/g, '');
  if (!trimmed) {
    throw new Error(
      'Durable GCS persistence is selected (PERSISTENCE_BACKEND=gcs), but GCS_BUCKET is not configured. Refusing to fall back silently to ephemeral container disk storage.'
    );
  }
  return trimmed;
}

export class GcsPersistenceStore implements PersistenceStore {
  readonly backend = 'gcs' as const;
  readonly bucketName: string;
  readonly prefix: string;
  private readonly gzipLevel: number;
  private readonly maxCachedGenerations: number;
  private readonly bucket: GcsBucketLike;
  private readonly generations = new Map<string, string>();

  constructor(options: GcsPersistenceOptions) {
    this.bucketName = normalizeGcsBucketName(options.bucketName);
    this.prefix = normalizePrefix(options.prefix);
    this.gzipLevel = options.gzipLevel ?? 1;
    this.maxCachedGenerations = Math.max(50, options.maxCachedGenerations ?? 500);
    if (options.bucket) {
      this.bucket = options.bucket;
    } else {
      const storage = new Storage();
      this.bucket = storage.bucket(this.bucketName) as unknown as GcsBucketLike;
    }
  }

  private generationKey(kind: 'auction' | 'season', id: string): string {
    return `${kind}:${id}`;
  }

  private rememberGeneration(kind: 'auction' | 'season', id: string, generation?: string): void {
    if (!generation) return;
    const key = this.generationKey(kind, id);
    if (this.generations.has(key)) {
      this.generations.delete(key);
    }
    this.generations.set(key, generation);
    while (this.generations.size > this.maxCachedGenerations) {
      const oldest = this.generations.keys().next().value;
      if (!oldest) break;
      this.generations.delete(oldest);
    }
  }

  evictCachedGeneration(kind: 'auction' | 'season', id: string): void {
    this.generations.delete(this.generationKey(kind, id));
  }

  private auctionDataPath(id: string): string {
    return `${this.prefix}auctions/${assertValidUuid(id, 'auction')}.json.gz`;
  }

  private auctionMetaPath(id: string): string {
    return `${this.prefix}auctions/${assertValidUuid(id, 'auction')}.meta.json`;
  }

  private seasonDataPath(id: string): string {
    return `${this.prefix}seasons/${assertValidUuid(id, 'season')}.json.gz`;
  }

  private seasonMetaPath(id: string): string {
    return `${this.prefix}seasons/${assertValidUuid(id, 'season')}.meta.json`;
  }

  private resolvePrecondition(
    kind: 'auction' | 'season',
    id: string,
    options?: SaveEntityOptions
  ): { ifGenerationMatch: number | string } | undefined {
    if (options?.expectedGeneration !== undefined && options.expectedGeneration !== null) {
      return { ifGenerationMatch: options.expectedGeneration };
    }
    if (options?.isNew) {
      return { ifGenerationMatch: 0 };
    }
    const cached = this.generations.get(this.generationKey(kind, id));
    if (cached !== undefined) {
      return { ifGenerationMatch: cached };
    }
    return undefined;
  }

  private async uploadGzippedJson(
    objectPath: string,
    kind: 'auction' | 'season',
    id: string,
    jsonPayload: string,
    customMeta: Record<string, string>,
    options?: SaveEntityOptions
  ): Promise<string | undefined> {
    const gz = await gzipAsync(Buffer.from(jsonPayload, 'utf8'), { level: this.gzipLevel });
    const sha256 = crypto.createHash('sha256').update(jsonPayload, 'utf8').digest('hex');
    const file = this.bucket.file(objectPath);
    const preconditionOpts = this.resolvePrecondition(kind, id, options);

    try {
      await file.save(gz, {
        resumable: false,
        contentType: 'application/gzip',
        metadata: {
          contentType: 'application/gzip',
          cacheControl: 'no-store',
          metadata: {
            ...customMeta,
            sha256
          }
        },
        ...(preconditionOpts ? { preconditionOpts } : {})
      });
    } catch (err) {
      if (isPreconditionFailedError(err)) {
        this.evictCachedGeneration(kind, id);
        throw new PersistenceConflictError(
          `Concurrent update detected for ${kind} ${id}. Reload the latest saved state and try again.`
        );
      }
      throw err;
    }

    let nextGeneration: string | undefined;
    try {
      const [meta] = await file.getMetadata();
      nextGeneration = extractGenerationFromErrorOrMeta(meta);
    } catch {
      // Non-fatal; generation cache will refresh on next load
    }
    if (nextGeneration) {
      this.rememberGeneration(kind, id, nextGeneration);
    } else {
      this.evictCachedGeneration(kind, id);
    }
    return nextGeneration;
  }

  private async downloadGzippedJson<T>(
    objectPath: string,
    kind: 'auction' | 'season',
    id: string
  ): Promise<T | null> {
    const file = this.bucket.file(objectPath);
    try {
      const [bytes] = await file.download();
      const rawJson = await gunzipAsync(bytes);
      const parsed = JSON.parse(rawJson.toString('utf8')) as T;
      try {
        const [meta] = await file.getMetadata();
        this.rememberGeneration(kind, id, extractGenerationFromErrorOrMeta(meta));
      } catch {
        // Non-fatal; generation remains optional if metadata call fails
      }
      return parsed;
    } catch (err) {
      if (isNotFoundError(err)) {
        this.evictCachedGeneration(kind, id);
        return null;
      }
      throw err;
    }
  }

  private async writeMetaSidecar<T>(
    objectPath: string,
    meta: T,
    sourceGeneration: string | undefined,
    updatedAt: string
  ): Promise<void> {
    try {
      const envelope: StoredMetaEnvelope<T> = {
        sourceGeneration,
        updatedAt,
        meta
      };
      await this.bucket.file(objectPath).save(Buffer.from(JSON.stringify(envelope), 'utf8'), {
        resumable: false,
        contentType: 'application/json',
        metadata: {
          contentType: 'application/json',
          cacheControl: 'no-store'
        }
      });
    } catch {
      // Non-fatal; list/find operations fall back to reading the main .json.gz snapshot
    }
  }

  private async readMetaSidecar<T>(objectPath: string): Promise<T | null> {
    try {
      const [bytes] = await this.bucket.file(objectPath).download();
      const envelope = JSON.parse(bytes.toString('utf8')) as StoredMetaEnvelope<T> | T;
      if (envelope && typeof envelope === 'object' && 'meta' in envelope) {
        return (envelope as StoredMetaEnvelope<T>).meta ?? null;
      }
      return (envelope as T) ?? null;
    } catch {
      return null;
    }
  }

  async saveAuction(state: AuctionState, options?: SaveEntityOptions): Promise<void> {
    const jsonPayload = JSON.stringify(state);
    const generation = await this.uploadGzippedJson(
      this.auctionDataPath(state.id),
      'auction',
      state.id,
      jsonPayload,
      {
        entityKind: 'AUCTION',
        schemaVersion: '1',
        stateVersion: String(state.stateVersion ?? 1),
        updatedAt: state.updatedAt ?? new Date().toISOString()
      },
      options
    );
    await this.writeMetaSidecar(
      this.auctionMetaPath(state.id),
      buildAuctionMeta(state),
      generation,
      state.updatedAt ?? new Date().toISOString()
    );
  }

  async loadAuction(auctionId: string): Promise<AuctionState | null> {
    const raw = await this.downloadGzippedJson<AuctionState>(
      this.auctionDataPath(auctionId),
      'auction',
      auctionId
    );
    return raw ? normalizeLoadedAuction(raw) : null;
  }

  async deleteAuction(auctionId: string): Promise<boolean> {
    const dataPath = this.auctionDataPath(auctionId);
    const metaPath = this.auctionMetaPath(auctionId);
    this.evictCachedGeneration('auction', auctionId);
    await this.bucket.file(metaPath).delete({ ignoreNotFound: true }).catch(() => {});
    try {
      await this.bucket.file(dataPath).delete({ ignoreNotFound: false });
      return true;
    } catch (err) {
      if (isNotFoundError(err)) {
        return false;
      }
      throw err;
    }
  }

  async listAuctions(): Promise<SavedAuctionMeta[]> {
    const auctionsPrefix = `${this.prefix}auctions/`;
    const [files] = await this.bucket.getFiles({ prefix: auctionsPrefix });
    const ids = new Set<string>();
    const metaFiles = new Set<string>();

    for (const file of files) {
      const rel = file.name.slice(auctionsPrefix.length);
      if (rel.endsWith('.json.gz')) {
        const id = rel.slice(0, -'.json.gz'.length);
        if (UUID_REGEX.test(id)) ids.add(id);
      } else if (rel.endsWith('.meta.json')) {
        const id = rel.slice(0, -'.meta.json'.length);
        if (UUID_REGEX.test(id)) metaFiles.add(id);
      }
    }

    const items: SavedAuctionMeta[] = [];
    for (const id of ids) {
      try {
        if (metaFiles.has(id)) {
          const cached = await this.readMetaSidecar<SavedAuctionMeta>(this.auctionMetaPath(id));
          if (cached && cached.id === id) {
            items.push(cached);
            continue;
          }
        }
        const auction = await this.loadAuction(id);
        if (!auction) continue;
        const meta = buildAuctionMeta(auction);
        items.push(meta);
        await this.writeMetaSidecar(
          this.auctionMetaPath(id),
          meta,
          this.generations.get(this.generationKey('auction', id)),
          auction.updatedAt
        );
      } catch (err) {
        console.error(`[gcs-persistence] Skipping unreadable auction object ${id}:`, err);
      }
    }

    items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return items;
  }

  async saveSeason(season: SeasonSnapshot, options?: SaveEntityOptions): Promise<void> {
    const jsonPayload = JSON.stringify(season);
    const generation = await this.uploadGzippedJson(
      this.seasonDataPath(season.id),
      'season',
      season.id,
      jsonPayload,
      {
        entityKind: 'SEASON',
        schemaVersion: '1',
        sourceAuctionId: season.sourceAuctionId ?? '',
        tournamentStage: season.tournamentStage ?? '',
        updatedAt: season.updatedAt ?? new Date().toISOString()
      },
      options
    );
    await this.writeMetaSidecar(
      this.seasonMetaPath(season.id),
      buildSeasonMeta(season),
      generation,
      season.updatedAt ?? new Date().toISOString()
    );
  }

  async loadSeason(seasonId: string): Promise<SeasonSnapshot | null> {
    const raw = await this.downloadGzippedJson<SeasonSnapshot>(
      this.seasonDataPath(seasonId),
      'season',
      seasonId
    );
    return raw ? normalizeLoadedSeason(raw) : null;
  }

  async deleteSeason(seasonId: string): Promise<boolean> {
    const dataPath = this.seasonDataPath(seasonId);
    const metaPath = this.seasonMetaPath(seasonId);
    this.evictCachedGeneration('season', seasonId);
    await this.bucket.file(metaPath).delete({ ignoreNotFound: true }).catch(() => {});
    try {
      await this.bucket.file(dataPath).delete({ ignoreNotFound: false });
      return true;
    } catch (err) {
      if (isNotFoundError(err)) {
        return false;
      }
      throw err;
    }
  }

  async listSeasons(): Promise<SavedSeasonMeta[]> {
    const seasonsPrefix = `${this.prefix}seasons/`;
    const [files] = await this.bucket.getFiles({ prefix: seasonsPrefix });
    const ids = new Set<string>();
    const metaFiles = new Set<string>();

    for (const file of files) {
      const rel = file.name.slice(seasonsPrefix.length);
      if (rel.endsWith('.json.gz')) {
        const id = rel.slice(0, -'.json.gz'.length);
        if (UUID_REGEX.test(id)) ids.add(id);
      } else if (rel.endsWith('.meta.json')) {
        const id = rel.slice(0, -'.meta.json'.length);
        if (UUID_REGEX.test(id)) metaFiles.add(id);
      }
    }

    const items: SavedSeasonMeta[] = [];
    for (const id of ids) {
      try {
        if (metaFiles.has(id)) {
          const cached = await this.readMetaSidecar<SavedSeasonMeta>(this.seasonMetaPath(id));
          if (cached && cached.id === id) {
            items.push(cached);
            continue;
          }
        }
        const season = await this.loadSeason(id);
        if (!season) continue;
        const meta = buildSeasonMeta(season);
        items.push(meta);
        await this.writeMetaSidecar(
          this.seasonMetaPath(id),
          meta,
          this.generations.get(this.generationKey('season', id)),
          season.updatedAt
        );
      } catch (err) {
        console.error(`[gcs-persistence] Skipping unreadable season object ${id}:`, err);
      }
    }

    items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return items;
  }

  async findSeasonByAuctionId(auctionId: string): Promise<SeasonSnapshot | null> {
    const seasonsPrefix = `${this.prefix}seasons/`;
    const [files] = await this.bucket.getFiles({ prefix: seasonsPrefix });
    const ids = new Set<string>();
    const metaFiles = new Set<string>();

    for (const file of files) {
      const rel = file.name.slice(seasonsPrefix.length);
      if (rel.endsWith('.json.gz')) {
        const id = rel.slice(0, -'.json.gz'.length);
        if (UUID_REGEX.test(id)) ids.add(id);
      } else if (rel.endsWith('.meta.json')) {
        const id = rel.slice(0, -'.meta.json'.length);
        if (UUID_REGEX.test(id)) metaFiles.add(id);
      }
    }

    for (const id of ids) {
      try {
        if (metaFiles.has(id)) {
          const cached = await this.readMetaSidecar<SavedSeasonMeta>(this.seasonMetaPath(id));
          if (cached && cached.id === id && cached.sourceAuctionId) {
            if (cached.sourceAuctionId !== auctionId) {
              continue;
            }
            const matched = await this.loadSeason(id);
            if (matched && matched.sourceAuctionId === auctionId) {
              return matched;
            }
            continue;
          }
        }
        const season = await this.loadSeason(id);
        if (season && season.sourceAuctionId === auctionId) {
          return season;
        }
      } catch (err) {
        console.error(`[gcs-persistence] Error inspecting season object ${id}:`, err);
      }
    }
    return null;
  }

  async checkHealth(): Promise<PersistenceHealthInfo> {
    try {
      await this.bucket.getMetadata();
      return {
        ok: true,
        backend: 'gcs',
        ephemeralDisk: false,
        gcsBucketConfigured: true
      };
    } catch (err) {
      return {
        ok: false,
        backend: 'gcs',
        ephemeralDisk: false,
        gcsBucketConfigured: true,
        details: err instanceof Error ? err.message : 'Unable to verify GCS bucket access.'
      };
    }
  }
}

export function createGcsPersistenceStoreFromEnv(): GcsPersistenceStore {
  return new GcsPersistenceStore({
    bucketName: normalizeGcsBucketName(process.env.GCS_BUCKET),
    prefix: process.env.GCS_PREFIX
  });
}
