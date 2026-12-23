import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AuctionState,
  FranchiseCode,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot
} from '../shared/types.ts';
import { FRANCHISES } from '../data/franchises.ts';
import { PLAYER_BY_ID } from '../data/players.ts';
import {
  createGcsPersistenceStoreFromEnv,
  normalizeGcsBucketName
} from './gcsPersistenceStore.ts';
import {
  PersistenceConflictError,
  UUID_REGEX,
  buildAuctionMeta,
  buildSeasonMeta,
  hydrateAuctionCareerEnrichment,
  hydrateSeasonCareerEnrichment,
  normalizeLoadedAuction,
  normalizeLoadedSeason,
  type PersistenceBackend,
  type PersistenceHealthInfo,
  type PersistenceStore,
  type SaveEntityOptions
} from './persistenceTypes.ts';

export {
  PersistenceConflictError,
  UUID_REGEX,
  buildAuctionMeta,
  buildSeasonMeta,
  hydrateAuctionCareerEnrichment,
  hydrateSeasonCareerEnrichment,
  normalizeLoadedAuction,
  normalizeLoadedSeason
};
export type {
  PersistenceBackend,
  PersistenceHealthInfo,
  PersistenceStore,
  SaveEntityOptions
};

export function getPersistenceBackend(): PersistenceBackend {
  const raw = (process.env.PERSISTENCE_BACKEND ?? 'disk').trim().toLowerCase();
  if (raw === '' || raw === 'disk') return 'disk';
  if (raw === 'gcs') return 'gcs';
  if (raw === 'firestore') return 'firestore';
  throw new Error(
    `Unsupported PERSISTENCE_BACKEND "${process.env.PERSISTENCE_BACKEND}". Expected "disk", "gcs", or "firestore".`
  );
}

export function isGcsBucketConfigured(): boolean {
  return Boolean((process.env.GCS_BUCKET ?? '').trim());
}

export function assertActivePersistenceBackend(): void {
  const backend = getPersistenceBackend();
  if (backend === 'firestore') {
    throw new Error(
      'Durable Firestore persistence is selected (PERSISTENCE_BACKEND=firestore), but Firestore database/IAM access is not provisioned on this deployment. Refusing to fall back silently to ephemeral container disk storage.'
    );
  }
  if (backend === 'gcs') {
    normalizeGcsBucketName(process.env.GCS_BUCKET);
  }
}

function getBaseDataDir(): string {
  return process.env.IPL_DATA_DIR
    ? path.resolve(process.env.IPL_DATA_DIR)
    : path.resolve(process.cwd(), '.data');
}

function getAuctionsDir(): string {
  return path.join(getBaseDataDir(), 'auctions');
}

function getSeasonsDir(): string {
  return path.join(getBaseDataDir(), 'seasons');
}

function resolveSafePath(dir: string, id: string, label: string, ext = '.json'): string {
  if (!UUID_REGEX.test(id)) {
    throw new Error(`Invalid ${label} identifier format.`);
  }
  const candidate = path.resolve(dir, `${id}${ext}`);
  if (!candidate.startsWith(dir + path.sep)) {
    throw new Error('Resolved path escapes storage directory.');
  }
  return candidate;
}

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

const diskEntityLocks = new Map<string, Promise<unknown>>();

function withDiskEntityLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = diskEntityLocks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  diskEntityLocks.set(key, next);
  const cleanup = () => {
    if (diskEntityLocks.get(key) === next) {
      diskEntityLocks.delete(key);
    }
  };
  next.then(cleanup, cleanup);
  return next;
}

async function cleanupEntityTempFiles(dir: string, id: string): Promise<void> {
  if (!UUID_REGEX.test(id)) return;
  const jsonTmpPrefix = `${id}.json.`;
  const metaTmpPrefix = `${id}.meta.json.`;
  try {
    const files = await fs.readdir(dir);
    for (const file of files) {
      if (!file.endsWith('.tmp')) continue;
      if (file.startsWith(jsonTmpPrefix) || file.startsWith(metaTmpPrefix)) {
        const candidate = path.resolve(dir, file);
        if (candidate.startsWith(dir + path.sep)) {
          await fs.unlink(candidate).catch(() => {});
        }
      }
    }
  } catch {
    // Directory may not exist yet
  }
}

const VALID_FRANCHISE_CODES = new Set<string>(FRANCHISES.map((f) => f.code));
const VALID_AUCTION_PHASES = new Set<string>([
  'INTRO',
  'BIDDING',
  'GOING_ONCE',
  'GOING_TWICE',
  'SOLD',
  'UNSOLD',
  'SET_TRANSITION',
  'PAUSED',
  'COMPLETED'
]);
const VALID_SEASON_STATUSES = new Set<string>([
  'SQUAD_FINALIZED',
  'TOURNAMENT_SETUP_READY',
  'TOURNAMENT_ACTIVE'
]);
const VALID_TOURNAMENT_STAGES = new Set<string>([
  'PRE_TOURNAMENT',
  'LEAGUE_STAGE',
  'PLAYOFFS',
  'COMPLETED'
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function assertFiniteNonNegative(value: unknown, label: string): void {
  if (!isFiniteNumber(value) || value < 0) {
    throw new Error(`Invalid ${label}: expected a finite non-negative number.`);
  }
}

function assertOptionalFiniteNonNegative(value: unknown, label: string): void {
  if (value === undefined || value === null) return;
  assertFiniteNonNegative(value, label);
}

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Invalid ${label}: expected a non-empty string.`);
  }
  return value;
}

function assertValidFranchiseCode(value: unknown, label: string): string {
  if (typeof value !== 'string' || !VALID_FRANCHISE_CODES.has(value)) {
    throw new Error(`Invalid ${label}: unrecognized franchise code "${String(value)}".`);
  }
  return value;
}

function assertValidPlayerCatalogRef(
  playerId: unknown,
  label: string,
  validateCatalog: boolean
): string {
  const id = assertNonEmptyString(playerId, label);
  if (validateCatalog && !(id in PLAYER_BY_ID)) {
    throw new Error(`Invalid ${label}: unknown player reference "${id}".`);
  }
  return id;
}

export interface ImportValidationOptions {
  clone?: boolean;
  hydrateEnrichment?: boolean;
  validatePlayerCatalogIds?: boolean;
}

export function validateImportedAuctionPayload(
  payload: unknown,
  options?: ImportValidationOptions
): AuctionState {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid backup payload: expected JSON object.');
  }
  const validateCatalog = options?.validatePlayerCatalogIds !== false;
  const record = payload as Record<string, unknown>;
  const candidateRaw =
    record.kind === 'AUCTION' && record.auction && typeof record.auction === 'object'
      ? (record.auction as Record<string, unknown>)
      : record;

  if (typeof candidateRaw.id !== 'string' || !UUID_REGEX.test(candidateRaw.id)) {
    throw new Error('Invalid auction backup: missing or malformed auction UUID.');
  }
  if (!candidateRaw.config || typeof candidateRaw.config !== 'object' || Array.isArray(candidateRaw.config)) {
    throw new Error('Invalid auction backup: missing auction config.');
  }
  const config = candidateRaw.config as Record<string, unknown>;
  assertValidFranchiseCode(config.userFranchise, 'auction config.userFranchise');
  assertOptionalFiniteNonNegative(config.startingPurseLakhs, 'auction config.startingPurseLakhs');
  assertOptionalFiniteNonNegative(config.maxSquadSize, 'auction config.maxSquadSize');
  assertOptionalFiniteNonNegative(config.minSquadSize, 'auction config.minSquadSize');
  assertOptionalFiniteNonNegative(config.maxOverseas, 'auction config.maxOverseas');

  if (
    !Array.isArray(candidateRaw.queuePlayerIds) ||
    !Array.isArray(candidateRaw.soldPlayers) ||
    !Array.isArray(candidateRaw.unsoldPlayerIds)
  ) {
    throw new Error('Invalid auction backup: missing player queue or sale records.');
  }

  assertFiniteNonNegative(candidateRaw.lotNumber, 'auction backup lotNumber');
  assertOptionalFiniteNonNegative(candidateRaw.currentPlayerIndex, 'auction backup currentPlayerIndex');
  assertOptionalFiniteNonNegative(candidateRaw.currentBidLakhs, 'auction backup currentBidLakhs');
  assertOptionalFiniteNonNegative(candidateRaw.countdownSeconds, 'auction backup countdownSeconds');
  assertOptionalFiniteNonNegative(candidateRaw.maxCountdownSeconds, 'auction backup maxCountdownSeconds');
  if (candidateRaw.seed !== undefined && candidateRaw.seed !== null && !isFiniteNumber(candidateRaw.seed)) {
    throw new Error('Invalid auction backup seed: expected a finite number.');
  }

  if (typeof candidateRaw.phase !== 'string' || !VALID_AUCTION_PHASES.has(candidateRaw.phase)) {
    throw new Error(`Invalid auction backup: unrecognized phase "${String(candidateRaw.phase)}".`);
  }
  if (
    candidateRaw.phaseBeforePause !== undefined &&
    candidateRaw.phaseBeforePause !== null &&
    (typeof candidateRaw.phaseBeforePause !== 'string' ||
      !VALID_AUCTION_PHASES.has(candidateRaw.phaseBeforePause))
  ) {
    throw new Error(
      `Invalid auction backup: unrecognized phaseBeforePause "${String(candidateRaw.phaseBeforePause)}".`
    );
  }
  if (candidateRaw.highestBidder !== undefined && candidateRaw.highestBidder !== null) {
    assertValidFranchiseCode(candidateRaw.highestBidder, 'auction backup highestBidder');
  }

  // Validate auction queue references & duplicates
  const seenQueueIds = new Set<string>();
  for (const rawPid of candidateRaw.queuePlayerIds) {
    const pid = assertValidPlayerCatalogRef(rawPid, 'auction queue player ID', validateCatalog);
    if (seenQueueIds.has(pid)) {
      throw new Error(`Invalid auction backup: duplicate player "${pid}" in auction queue.`);
    }
    seenQueueIds.add(pid);
  }

  if (candidateRaw.currentPlayer !== undefined && candidateRaw.currentPlayer !== null) {
    if (typeof candidateRaw.currentPlayer !== 'object' || Array.isArray(candidateRaw.currentPlayer)) {
      throw new Error('Invalid auction backup: malformed currentPlayer.');
    }
    const curr = candidateRaw.currentPlayer as Record<string, unknown>;
    assertValidPlayerCatalogRef(curr.id, 'auction currentPlayer.id', validateCatalog);
  }

  const franchises = candidateRaw.franchises as Record<string, unknown> | undefined;
  if (!franchises || typeof franchises !== 'object' || Array.isArray(franchises)) {
    throw new Error('Invalid auction backup: missing franchises map.');
  }
  for (const key of Object.keys(franchises)) {
    if (!VALID_FRANCHISE_CODES.has(key)) {
      throw new Error(`Invalid auction backup: unrecognized franchise key "${key}".`);
    }
  }

  const ownedPlayerIds = new Set<string>();
  for (const f of FRANCHISES) {
    const entry = franchises[f.code as FranchiseCode] as Record<string, unknown> | undefined;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !Array.isArray(entry.squad)) {
      throw new Error(`Invalid auction backup: incomplete franchise data for ${f.code}.`);
    }
    assertFiniteNonNegative(entry.purseRemainingLakhs, `auction backup ${f.code} purseRemainingLakhs`);
    assertOptionalFiniteNonNegative(entry.initialPurseLakhs, `auction backup ${f.code} initialPurseLakhs`);

    for (const rawPlayer of entry.squad) {
      if (!rawPlayer || typeof rawPlayer !== 'object' || Array.isArray(rawPlayer)) {
        throw new Error(`Invalid auction backup: malformed squad entry for ${f.code}.`);
      }
      const p = rawPlayer as Record<string, unknown>;
      const pid = assertValidPlayerCatalogRef(p.playerId, `auction ${f.code} squad playerId`, validateCatalog);
      assertOptionalFiniteNonNegative(p.purchasePriceLakhs, `auction ${f.code} squad purchasePriceLakhs`);
      assertOptionalFiniteNonNegative(p.basePriceLakhs, `auction ${f.code} squad basePriceLakhs`);
      if (ownedPlayerIds.has(pid)) {
        throw new Error(`Invalid auction backup: duplicate player ownership for "${pid}" across squads.`);
      }
      ownedPlayerIds.add(pid);
    }
  }

  const unsoldSet = new Set<string>();
  for (const rawUid of candidateRaw.unsoldPlayerIds) {
    const uid = assertValidPlayerCatalogRef(rawUid, 'auction unsoldPlayerIds entry', validateCatalog);
    if (ownedPlayerIds.has(uid)) {
      throw new Error(`Invalid auction backup: player "${uid}" appears in both squads and unsold list.`);
    }
    unsoldSet.add(uid);
  }

  for (const rawSold of candidateRaw.soldPlayers) {
    if (!rawSold || typeof rawSold !== 'object' || Array.isArray(rawSold)) {
      throw new Error('Invalid auction backup: malformed soldPlayers entry.');
    }
    const sold = rawSold as Record<string, unknown>;
    assertValidFranchiseCode(sold.franchiseCode, 'auction soldPlayers franchiseCode');
    assertOptionalFiniteNonNegative(sold.priceLakhs, 'auction soldPlayers priceLakhs');
    assertOptionalFiniteNonNegative(sold.lotNumber, 'auction soldPlayers lotNumber');
    if (!sold.player || typeof sold.player !== 'object' || Array.isArray(sold.player)) {
      throw new Error('Invalid auction backup: soldPlayers entry missing player object.');
    }
    const soldPlayerId = assertValidPlayerCatalogRef(
      (sold.player as Record<string, unknown>).id,
      'auction soldPlayers player.id',
      validateCatalog
    );
    if (unsoldSet.has(soldPlayerId)) {
      throw new Error(`Invalid auction backup: player "${soldPlayerId}" appears in both sold and unsold lists.`);
    }
  }

  const target = options?.clone === false ? candidateRaw : structuredClone(candidateRaw);
  return normalizeLoadedAuction(target as unknown as AuctionState, {
    hydrateEnrichment: options?.hydrateEnrichment
  });
}

export function validateImportedSeasonPayload(
  payload: unknown,
  options?: ImportValidationOptions
): SeasonSnapshot {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid backup payload: expected JSON object.');
  }
  const validateCatalog = options?.validatePlayerCatalogIds !== false;
  const record = payload as Record<string, unknown>;
  const candidateRaw =
    record.kind === 'SEASON' && record.season && typeof record.season === 'object'
      ? (record.season as Record<string, unknown>)
      : record;

  if (typeof candidateRaw.id !== 'string' || !UUID_REGEX.test(candidateRaw.id)) {
    throw new Error('Invalid season backup: missing or malformed season UUID.');
  }
  if (typeof candidateRaw.sourceAuctionId !== 'string' || !UUID_REGEX.test(candidateRaw.sourceAuctionId)) {
    throw new Error('Invalid season backup: missing or malformed sourceAuctionId.');
  }
  if (
    !candidateRaw.tournamentConfig ||
    typeof candidateRaw.tournamentConfig !== 'object' ||
    Array.isArray(candidateRaw.tournamentConfig)
  ) {
    throw new Error('Invalid season backup: missing tournamentConfig.');
  }
  const tc = candidateRaw.tournamentConfig as Record<string, unknown>;
  assertOptionalFiniteNonNegative(tc.oversPerInnings, 'season tournamentConfig.oversPerInnings');
  assertOptionalFiniteNonNegative(tc.maxOversPerBowler, 'season tournamentConfig.maxOversPerBowler');
  assertOptionalFiniteNonNegative(tc.maxOverseasInXI, 'season tournamentConfig.maxOverseasInXI');
  assertOptionalFiniteNonNegative(tc.pointsPerWin, 'season tournamentConfig.pointsPerWin');
  assertOptionalFiniteNonNegative(tc.pointsPerNoResult, 'season tournamentConfig.pointsPerNoResult');
  assertOptionalFiniteNonNegative(tc.minRestDays, 'season tournamentConfig.minRestDays');
  assertOptionalFiniteNonNegative(tc.matchesPerDay, 'season tournamentConfig.matchesPerDay');

  if (!Array.isArray(candidateRaw.fixtures)) {
    throw new Error('Invalid season backup: missing fixtures list.');
  }
  if (typeof candidateRaw.status !== 'string' || !VALID_SEASON_STATUSES.has(candidateRaw.status)) {
    throw new Error(`Invalid season backup: unrecognized status "${String(candidateRaw.status)}".`);
  }
  if (
    candidateRaw.tournamentStage !== undefined &&
    candidateRaw.tournamentStage !== null &&
    (typeof candidateRaw.tournamentStage !== 'string' ||
      !VALID_TOURNAMENT_STAGES.has(candidateRaw.tournamentStage))
  ) {
    throw new Error(
      `Invalid season backup: unrecognized tournamentStage "${String(candidateRaw.tournamentStage)}".`
    );
  }
  assertValidFranchiseCode(candidateRaw.userFranchise, 'season backup userFranchise');
  if (candidateRaw.champion !== undefined && candidateRaw.champion !== null) {
    assertValidFranchiseCode(candidateRaw.champion, 'season backup champion');
  }
  if (candidateRaw.runnerUp !== undefined && candidateRaw.runnerUp !== null) {
    assertValidFranchiseCode(candidateRaw.runnerUp, 'season backup runnerUp');
  }
  if (
    candidateRaw.auctionSeed !== undefined &&
    candidateRaw.auctionSeed !== null &&
    !isFiniteNumber(candidateRaw.auctionSeed)
  ) {
    throw new Error('Invalid season backup auctionSeed: expected a finite number.');
  }

  const franchises = candidateRaw.franchises as Record<string, unknown> | undefined;
  if (!franchises || typeof franchises !== 'object' || Array.isArray(franchises)) {
    throw new Error('Invalid season backup: missing franchises map.');
  }
  for (const key of Object.keys(franchises)) {
    if (!VALID_FRANCHISE_CODES.has(key)) {
      throw new Error(`Invalid season backup: unrecognized franchise key "${key}".`);
    }
  }

  const ownedPlayerIds = new Set<string>();
  for (const f of FRANCHISES) {
    const entry = franchises[f.code as FranchiseCode] as Record<string, unknown> | undefined;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !Array.isArray(entry.squad)) {
      throw new Error(`Invalid season backup: incomplete franchise data for ${f.code}.`);
    }
    assertFiniteNonNegative(entry.purseRemainingLakhs, `season backup ${f.code} purseRemainingLakhs`);
    assertOptionalFiniteNonNegative(entry.initialPurseLakhs, `season backup ${f.code} initialPurseLakhs`);
    assertOptionalFiniteNonNegative(entry.totalSpentLakhs, `season backup ${f.code} totalSpentLakhs`);

    for (const rawPlayer of entry.squad) {
      if (!rawPlayer || typeof rawPlayer !== 'object' || Array.isArray(rawPlayer)) {
        throw new Error(`Invalid season backup: malformed squad entry for ${f.code}.`);
      }
      const p = rawPlayer as Record<string, unknown>;
      const pid = assertValidPlayerCatalogRef(p.playerId, `season ${f.code} squad playerId`, validateCatalog);
      assertOptionalFiniteNonNegative(p.purchasePriceLakhs, `season ${f.code} squad purchasePriceLakhs`);
      assertOptionalFiniteNonNegative(p.basePriceLakhs, `season ${f.code} squad basePriceLakhs`);
      if (ownedPlayerIds.has(pid)) {
        throw new Error(`Invalid season backup: duplicate player ownership for "${pid}" across squads.`);
      }
      ownedPlayerIds.add(pid);
    }
  }

  if (candidateRaw.unsoldPoolIds !== undefined && candidateRaw.unsoldPoolIds !== null) {
    if (!Array.isArray(candidateRaw.unsoldPoolIds)) {
      throw new Error('Invalid season backup: unsoldPoolIds must be an array.');
    }
    for (const rawUid of candidateRaw.unsoldPoolIds) {
      const uid = assertValidPlayerCatalogRef(rawUid, 'season unsoldPoolIds entry', validateCatalog);
      if (ownedPlayerIds.has(uid)) {
        throw new Error(`Invalid season backup: player "${uid}" appears in both squads and unsoldPoolIds.`);
      }
    }
  }

  const seenFixtureIds = new Set<string>();
  for (const rawFx of candidateRaw.fixtures) {
    if (!rawFx || typeof rawFx !== 'object' || Array.isArray(rawFx)) {
      throw new Error('Invalid season backup: malformed fixture entry.');
    }
    const fx = rawFx as Record<string, unknown>;
    const fxId = assertNonEmptyString(fx.id, 'season fixture.id');
    if (seenFixtureIds.has(fxId)) {
      throw new Error(`Invalid season backup: duplicate fixture ID "${fxId}".`);
    }
    seenFixtureIds.add(fxId);
    assertFiniteNonNegative(fx.matchNumber, `season fixture ${fxId} matchNumber`);
    const home = assertValidFranchiseCode(fx.homeFranchise, `season fixture ${fxId} homeFranchise`);
    const away = assertValidFranchiseCode(fx.awayFranchise, `season fixture ${fxId} awayFranchise`);
    if (home === away) {
      throw new Error(`Invalid season backup: fixture "${fxId}" matches ${home} against itself.`);
    }
  }

  const target = options?.clone === false ? candidateRaw : structuredClone(candidateRaw);
  return normalizeLoadedSeason(target as unknown as SeasonSnapshot, {
    hydrateEnrichment: options?.hydrateEnrichment
  });
}

interface MetaSidecar<T> {
  sourceMtimeMs: number;
  meta: T;
}

async function writeMetaSidecar<T>(
  dir: string,
  id: string,
  label: 'auction' | 'season',
  meta: T,
  sourceMtimeMs: number
): Promise<void> {
  try {
    const metaPath = resolveSafePath(dir, id, label, '.meta.json');
    const sidecar: MetaSidecar<T> = {
      sourceMtimeMs,
      meta
    };
    const tempMeta = `${metaPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    await fs.writeFile(tempMeta, JSON.stringify(sidecar), 'utf8');
    await fs.rename(tempMeta, metaPath);
  } catch {
    // Non-fatal; list calls fall back to reading main JSON
  }
}

export async function cleanupOrphanedTempFiles(maxAgeMs = 5 * 60 * 1000): Promise<number> {
  let removed = 0;
  const now = Date.now();
  for (const dir of [getAuctionsDir(), getSeasonsDir()]) {
    try {
      const files = await fs.readdir(dir);
      for (const file of files) {
        if (!file.endsWith('.tmp')) continue;
        const fullPath = path.join(dir, file);
        const stat = await fs.stat(fullPath).catch(() => null);
        if (!stat) continue;
        if (now - stat.mtimeMs >= maxAgeMs) {
          await fs.unlink(fullPath).catch(() => {});
          removed++;
        }
      }
    } catch {
      // Directory may not exist yet
    }
  }
  return removed;
}

export async function saveAuctionToDisk(state: AuctionState): Promise<void> {
  assertActivePersistenceBackend();
  const dir = getAuctionsDir();
  return withDiskEntityLock(`auction:${state.id}`, async () => {
    await ensureDir(dir);
    const targetPath = resolveSafePath(dir, state.id, 'auction');
    const tempPath = `${targetPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    try {
      await fs.writeFile(tempPath, JSON.stringify(state), 'utf8');
      await fs.rename(tempPath, targetPath);
      const stat = await fs.stat(targetPath);
      await writeMetaSidecar(dir, state.id, 'auction', buildAuctionMeta(state), stat.mtimeMs);
    } catch (err) {
      await fs.unlink(tempPath).catch(() => {});
      throw err;
    }
  });
}

export async function loadAuctionFromDisk(auctionId: string): Promise<AuctionState | null> {
  assertActivePersistenceBackend();
  try {
    const targetPath = resolveSafePath(getAuctionsDir(), auctionId, 'auction');
    const raw = await fs.readFile(targetPath, 'utf8');
    return normalizeLoadedAuction(JSON.parse(raw) as AuctionState);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function deleteAuctionFromDisk(auctionId: string): Promise<boolean> {
  assertActivePersistenceBackend();
  const dir = getAuctionsDir();
  const metaPath = resolveSafePath(dir, auctionId, 'auction', '.meta.json');
  const targetPath = resolveSafePath(dir, auctionId, 'auction');
  return withDiskEntityLock(`auction:${auctionId}`, async () => {
    await fs.unlink(metaPath).catch(() => {});
    await cleanupEntityTempFiles(dir, auctionId);
    try {
      await fs.unlink(targetPath);
      return true;
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  });
}

export async function listSavedAuctions(): Promise<SavedAuctionMeta[]> {
  assertActivePersistenceBackend();
  const dir = getAuctionsDir();
  await ensureDir(dir);
  const files = await fs.readdir(dir);
  const items: SavedAuctionMeta[] = [];

  for (const file of files) {
    if (!file.endsWith('.json') || file.endsWith('.meta.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const targetPath = resolveSafePath(dir, id, 'auction');
      const metaPath = resolveSafePath(dir, id, 'auction', '.meta.json');
      const stat = await fs.stat(targetPath);

      try {
        const rawSidecar = await fs.readFile(metaPath, 'utf8');
        const sidecar = JSON.parse(rawSidecar) as MetaSidecar<SavedAuctionMeta>;
        if (
          sidecar &&
          typeof sidecar.sourceMtimeMs === 'number' &&
          Math.abs(sidecar.sourceMtimeMs - stat.mtimeMs) < 1 &&
          sidecar.meta?.id === id
        ) {
          items.push(sidecar.meta);
          continue;
        }
      } catch {
        // Sidecar missing or stale — fall back cleanly to parsing the auction snapshot
      }

      const meta = await withDiskEntityLock(`auction:${id}`, async () => {
        const currentStat = await fs.stat(targetPath).catch(() => null);
        if (!currentStat) return null;
        const state = await loadAuctionFromDisk(id);
        if (!state) return null;
        const built = buildAuctionMeta(state);
        await writeMetaSidecar(dir, id, 'auction', built, currentStat.mtimeMs);
        return built;
      });
      if (!meta) continue;
      items.push(meta);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        continue;
      }
      console.error(`[persistence] Skipping unreadable auction file ${file}:`, err);
    }
  }

  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return items;
}

export async function saveSeasonToDisk(season: SeasonSnapshot): Promise<void> {
  assertActivePersistenceBackend();
  const dir = getSeasonsDir();
  return withDiskEntityLock(`season:${season.id}`, async () => {
    await ensureDir(dir);
    const targetPath = resolveSafePath(dir, season.id, 'season');
    const tempPath = `${targetPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    try {
      await fs.writeFile(tempPath, JSON.stringify(season), 'utf8');
      await fs.rename(tempPath, targetPath);
      const stat = await fs.stat(targetPath);
      await writeMetaSidecar(dir, season.id, 'season', buildSeasonMeta(season), stat.mtimeMs);
    } catch (err) {
      await fs.unlink(tempPath).catch(() => {});
      throw err;
    }
  });
}

export async function loadSeasonFromDisk(seasonId: string): Promise<SeasonSnapshot | null> {
  assertActivePersistenceBackend();
  try {
    const targetPath = resolveSafePath(getSeasonsDir(), seasonId, 'season');
    const raw = await fs.readFile(targetPath, 'utf8');
    return normalizeLoadedSeason(JSON.parse(raw) as SeasonSnapshot);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function deleteSeasonFromDisk(seasonId: string): Promise<boolean> {
  assertActivePersistenceBackend();
  const dir = getSeasonsDir();
  const metaPath = resolveSafePath(dir, seasonId, 'season', '.meta.json');
  const targetPath = resolveSafePath(dir, seasonId, 'season');
  return withDiskEntityLock(`season:${seasonId}`, async () => {
    await fs.unlink(metaPath).catch(() => {});
    await cleanupEntityTempFiles(dir, seasonId);
    try {
      await fs.unlink(targetPath);
      return true;
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  });
}

export async function listSavedSeasons(): Promise<SavedSeasonMeta[]> {
  assertActivePersistenceBackend();
  const dir = getSeasonsDir();
  await ensureDir(dir);
  const files = await fs.readdir(dir);
  const items: SavedSeasonMeta[] = [];

  for (const file of files) {
    if (!file.endsWith('.json') || file.endsWith('.meta.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const targetPath = resolveSafePath(dir, id, 'season');
      const metaPath = resolveSafePath(dir, id, 'season', '.meta.json');
      const stat = await fs.stat(targetPath);

      try {
        const rawSidecar = await fs.readFile(metaPath, 'utf8');
        const sidecar = JSON.parse(rawSidecar) as MetaSidecar<SavedSeasonMeta>;
        if (
          sidecar &&
          typeof sidecar.sourceMtimeMs === 'number' &&
          Math.abs(sidecar.sourceMtimeMs - stat.mtimeMs) < 1 &&
          sidecar.meta?.id === id
        ) {
          items.push(sidecar.meta);
          continue;
        }
      } catch {
        // Sidecar missing or stale — fall back cleanly to parsing the season snapshot
      }

      const meta = await withDiskEntityLock(`season:${id}`, async () => {
        const currentStat = await fs.stat(targetPath).catch(() => null);
        if (!currentStat) return null;
        const season = await loadSeasonFromDisk(id);
        if (!season) return null;
        const built = buildSeasonMeta(season);
        await writeMetaSidecar(dir, id, 'season', built, currentStat.mtimeMs);
        return built;
      });
      if (!meta) continue;
      items.push(meta);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        continue;
      }
      console.error(`[persistence] Skipping unreadable season file ${file}:`, err);
    }
  }

  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return items;
}

export async function findSeasonByAuctionId(auctionId: string): Promise<SeasonSnapshot | null> {
  assertActivePersistenceBackend();
  const dir = getSeasonsDir();
  await ensureDir(dir);
  const files = await fs.readdir(dir);
  for (const file of files) {
    if (!file.endsWith('.json') || file.endsWith('.meta.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const targetPath = resolveSafePath(dir, id, 'season');
      const metaPath = resolveSafePath(dir, id, 'season', '.meta.json');
      const stat = await fs.stat(targetPath);
      try {
        const rawSidecar = await fs.readFile(metaPath, 'utf8');
        const sidecar = JSON.parse(rawSidecar) as MetaSidecar<SavedSeasonMeta>;
        if (
          sidecar &&
          typeof sidecar.sourceMtimeMs === 'number' &&
          Math.abs(sidecar.sourceMtimeMs - stat.mtimeMs) < 1 &&
          sidecar.meta?.id === id &&
          sidecar.meta.sourceAuctionId
        ) {
          if (sidecar.meta.sourceAuctionId !== auctionId) {
            continue;
          }
          const matched = await loadSeasonFromDisk(id);
          if (matched && matched.sourceAuctionId === auctionId) {
            return matched;
          }
          continue;
        }
      } catch {
        // Sidecar missing or stale — fall back to reading main JSON
      }

      const season = await loadSeasonFromDisk(id);
      if (season && season.sourceAuctionId === auctionId) {
        return season;
      }
    } catch (err) {
      console.error(`[persistence] Error inspecting season file ${file}:`, err);
    }
  }
  return null;
}

export class DiskPersistenceStore implements PersistenceStore {
  readonly backend = 'disk' as const;

  saveAuction(state: AuctionState, _options?: SaveEntityOptions): Promise<void> {
    return saveAuctionToDisk(state);
  }

  loadAuction(auctionId: string): Promise<AuctionState | null> {
    return loadAuctionFromDisk(auctionId);
  }

  deleteAuction(auctionId: string): Promise<boolean> {
    return deleteAuctionFromDisk(auctionId);
  }

  listAuctions(): Promise<SavedAuctionMeta[]> {
    return listSavedAuctions();
  }

  saveSeason(season: SeasonSnapshot, _options?: SaveEntityOptions): Promise<void> {
    return saveSeasonToDisk(season);
  }

  loadSeason(seasonId: string): Promise<SeasonSnapshot | null> {
    return loadSeasonFromDisk(seasonId);
  }

  deleteSeason(seasonId: string): Promise<boolean> {
    return deleteSeasonFromDisk(seasonId);
  }

  listSeasons(): Promise<SavedSeasonMeta[]> {
    return listSavedSeasons();
  }

  findSeasonByAuctionId(auctionId: string): Promise<SeasonSnapshot | null> {
    return findSeasonByAuctionId(auctionId);
  }

  async checkHealth(): Promise<PersistenceHealthInfo> {
    return {
      ok: true,
      backend: 'disk',
      ephemeralDisk: Boolean(process.env.K_SERVICE),
      gcsBucketConfigured: isGcsBucketConfigured()
    };
  }

  cleanupTempFiles(): Promise<number> {
    return cleanupOrphanedTempFiles();
  }
}

const diskStore = new DiskPersistenceStore();
let cachedGcsStore: { key: string; store: PersistenceStore } | null = null;
let storeOverride: PersistenceStore | null = null;

export function setPersistenceStoreOverride(store: PersistenceStore | null): void {
  storeOverride = store;
}

export function getPersistenceStore(): PersistenceStore {
  if (storeOverride) {
    return storeOverride;
  }
  const backend = getPersistenceBackend();
  if (backend === 'firestore') {
    assertActivePersistenceBackend();
  }
  if (backend === 'gcs') {
    const bucket = (process.env.GCS_BUCKET ?? '').trim();
    const prefix = (process.env.GCS_PREFIX ?? '').trim();
    const cacheKey = `${bucket}|${prefix}`;
    if (!cachedGcsStore || cachedGcsStore.key !== cacheKey) {
      cachedGcsStore = {
        key: cacheKey,
        store: createGcsPersistenceStoreFromEnv()
      };
    }
    return cachedGcsStore.store;
  }
  return diskStore;
}
