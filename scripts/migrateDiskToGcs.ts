import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Storage } from '@google-cloud/storage';
import {
  UUID_REGEX,
  buildAuctionMeta,
  buildSeasonMeta,
  validateImportedAuctionPayload,
  validateImportedSeasonPayload
} from '../src/server/persistence.ts';
import { normalizeGcsBucketName, type GcsBucketLike } from '../src/server/gcsPersistenceStore.ts';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

export interface MigrateDiskToGcsOptions {
  dataDir: string;
  bucketName: string;
  prefix?: string;
  apply?: boolean;
  overwrite?: boolean;
  bucket?: GcsBucketLike;
}

export interface MigrationItemResult {
  kind: 'auction' | 'season';
  id: string;
  action: 'DRY_RUN' | 'UPLOADED' | 'SKIPPED_EXISTS' | 'FAILED';
  sourceBytes: number;
  compressedBytes?: number;
  sha256?: string;
  error?: string;
}

export interface MigrationSummary {
  dryRun: boolean;
  bucketName: string;
  prefix: string;
  totalFound: number;
  uploaded: number;
  skipped: number;
  failed: number;
  items: MigrationItemResult[];
}

function normalizePrefix(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  return cleaned ? `${cleaned}/` : '';
}

function isPreconditionFailed(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 412 || code === '412';
}

function isNotFound(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 404 || code === '404';
}

async function listJsonFiles(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir);
    return entries
      .filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'))
      .sort();
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

export async function migrateDiskToGcs(options: MigrateDiskToGcsOptions): Promise<MigrationSummary> {
  const bucketName = normalizeGcsBucketName(options.bucketName);
  const prefix = normalizePrefix(options.prefix);
  const apply = options.apply === true;
  const overwrite = options.overwrite === true;

  const bucket: GcsBucketLike =
    options.bucket ?? (new Storage().bucket(bucketName) as unknown as GcsBucketLike);

  const summary: MigrationSummary = {
    dryRun: !apply,
    bucketName,
    prefix,
    totalFound: 0,
    uploaded: 0,
    skipped: 0,
    failed: 0,
    items: []
  };

  const kinds: Array<{ kind: 'auction' | 'season'; subDir: string }> = [
    { kind: 'auction', subDir: 'auctions' },
    { kind: 'season', subDir: 'seasons' }
  ];

  for (const { kind, subDir } of kinds) {
    const dir = path.join(path.resolve(options.dataDir), subDir);
    const files = await listJsonFiles(dir);

    for (const file of files) {
      const id = file.slice(0, -5);
      if (!UUID_REGEX.test(id)) continue;
      summary.totalFound++;
      const fullPath = path.join(dir, file);
      const result: MigrationItemResult = {
        kind,
        id,
        action: 'DRY_RUN',
        sourceBytes: 0
      };

      try {
        const rawText = await fs.readFile(fullPath, 'utf8');
        result.sourceBytes = Buffer.byteLength(rawText, 'utf8');
        const parsed = JSON.parse(rawText) as unknown;

        const normalizedPayload =
          kind === 'auction'
            ? validateImportedAuctionPayload(parsed, {
                clone: false,
                hydrateEnrichment: false,
                validatePlayerCatalogIds: false
              })
            : validateImportedSeasonPayload(parsed, {
                clone: false,
                hydrateEnrichment: false,
                validatePlayerCatalogIds: false
              });

        const compactJson = JSON.stringify(normalizedPayload);
        const sha256 = crypto.createHash('sha256').update(compactJson, 'utf8').digest('hex');
        const gz = await gzipAsync(Buffer.from(compactJson, 'utf8'), { level: 6 });
        result.sha256 = sha256;
        result.compressedBytes = gz.byteLength;

        if (!apply) {
          result.action = 'DRY_RUN';
          summary.items.push(result);
          continue;
        }

        const dataObjectPath = `${prefix}${subDir}/${id}.json.gz`;
        const metaObjectPath = `${prefix}${subDir}/${id}.meta.json`;
        const dataFile = bucket.file(dataObjectPath);

        if (!overwrite) {
          try {
            await dataFile.getMetadata();
            result.action = 'SKIPPED_EXISTS';
            summary.skipped++;
            summary.items.push(result);
            continue;
          } catch (err) {
            if (!isNotFound(err)) throw err;
          }
        }

        try {
          await dataFile.save(gz, {
            resumable: false,
            contentType: 'application/gzip',
            metadata: {
              contentType: 'application/gzip',
              cacheControl: 'no-store',
              metadata: {
                entityKind: kind.toUpperCase(),
                migratedFrom: 'local-disk',
                sha256
              }
            },
            ...(!overwrite ? { preconditionOpts: { ifGenerationMatch: 0 } } : {})
          });
        } catch (err) {
          if (!overwrite && isPreconditionFailed(err)) {
            result.action = 'SKIPPED_EXISTS';
            summary.skipped++;
            summary.items.push(result);
            continue;
          }
          throw err;
        }

        // Re-download & verify SHA-256 parity before marking migrated
        const [roundTripGz] = await dataFile.download();
        const roundTripJson = (await gunzipAsync(roundTripGz)).toString('utf8');
        const roundTripHash = crypto
          .createHash('sha256')
          .update(roundTripJson, 'utf8')
          .digest('hex');
        if (roundTripHash !== sha256) {
          throw new Error(`Post-upload SHA-256 mismatch for ${kind} ${id}.`);
        }

        const meta =
          kind === 'auction'
            ? buildAuctionMeta(normalizedPayload as Parameters<typeof buildAuctionMeta>[0])
            : buildSeasonMeta(normalizedPayload as Parameters<typeof buildSeasonMeta>[0]);
        const [savedMeta] = await dataFile.getMetadata();
        await bucket.file(metaObjectPath).save(
          Buffer.from(
            JSON.stringify({
              sourceGeneration: savedMeta?.generation ? String(savedMeta.generation) : undefined,
              updatedAt: normalizedPayload.updatedAt ?? new Date().toISOString(),
              meta
            }),
            'utf8'
          ),
          {
            resumable: false,
            contentType: 'application/json',
            metadata: {
              contentType: 'application/json',
              cacheControl: 'no-store'
            }
          }
        );

        result.action = 'UPLOADED';
        summary.uploaded++;
      } catch (err) {
        result.action = 'FAILED';
        result.error = err instanceof Error ? err.message : String(err);
        summary.failed++;
      }

      summary.items.push(result);
    }
  }

  return summary;
}

// CLI entrypoint (dry-run by default; never deletes local .data/ files)
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectExecution) {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const overwrite = args.has('--overwrite');
  const dataDir = process.env.IPL_DATA_DIR
    ? path.resolve(process.env.IPL_DATA_DIR)
    : path.resolve(process.cwd(), '.data');
  const bucketName = process.env.GCS_BUCKET ?? '';

  migrateDiskToGcs({
    dataDir,
    bucketName,
    prefix: process.env.GCS_PREFIX,
    apply,
    overwrite
  })
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      if (summary.failed > 0) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error('[migrateDiskToGcs] Fatal error:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
