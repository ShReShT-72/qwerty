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
import { PLAYER_CAREER_ENRICHMENT } from '../data/playerCareerEnrichment.ts';
import { getCountdownSecondsForSpeed } from '../engine/rules.ts';
import { calculateAgeFromDob } from '../shared/playerProfileUtils.ts';

export type PersistenceBackend = 'disk' | 'firestore';

export function getPersistenceBackend(): PersistenceBackend {
  const raw = (process.env.PERSISTENCE_BACKEND ?? 'disk').trim().toLowerCase();
  if (raw === '' || raw === 'disk') return 'disk';
  if (raw === 'firestore') return 'firestore';
  throw new Error(
    `Unsupported PERSISTENCE_BACKEND "${process.env.PERSISTENCE_BACKEND}". Expected "disk" or "firestore".`
  );
}

export function assertActivePersistenceBackend(): void {
  const backend = getPersistenceBackend();
  if (backend === 'firestore') {
    throw new Error(
      'Durable Firestore persistence is selected (PERSISTENCE_BACKEND=firestore), but Firestore database/IAM access is not provisioned on this deployment. Refusing to fall back silently to ephemeral container disk storage.'
    );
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function hydrateAuctionCareerEnrichment(raw: AuctionState): AuctionState {
  const hydratePlayer = (p: AuctionState['currentPlayer']) => {
    if (!p) return;
    const enrichment = PLAYER_CAREER_ENRICHMENT[p.id];
    if (!enrichment) return;
    if (p.dateOfBirth === undefined) p.dateOfBirth = enrichment.dateOfBirth;
    if (p.dateOfBirth) {
      const calcAge = calculateAgeFromDob(p.dateOfBirth);
      if (calcAge !== null) p.age = calcAge;
    }
    if (p.formatStats === undefined) p.formatStats = enrichment.formatStats;
    if (p.iplFranchiseStints === undefined) p.iplFranchiseStints = enrichment.iplFranchiseStints;
    if (p.profileAuditStatus === undefined) p.profileAuditStatus = enrichment.profileAuditStatus;
    if (enrichment.profileAuditStatus !== 'REVIEW_REQUIRED') {
      p.iplFranchiseHistory = enrichment.iplFranchiseHistory;
    }
  };
  hydratePlayer(raw.currentPlayer);
  for (const sold of raw.soldPlayers ?? []) {
    if (sold?.player) hydratePlayer(sold.player);
  }
  return raw;
}

function normalizeLoadedAuction(
  raw: AuctionState,
  options?: { hydrateEnrichment?: boolean }
): AuctionState {
  // Backward-compatible migration if any legacy save recorded MOCK_2026
  if ((raw.config.mode as string) !== 'MEGA_AUCTION') {
    raw.config.mode = 'MEGA_AUCTION';
  }
  if (typeof raw.stateVersion !== 'number' || !Number.isFinite(raw.stateVersion)) {
    raw.stateVersion = 1;
  }
  if (typeof raw.maxCountdownSeconds !== 'number' || raw.maxCountdownSeconds <= 0) {
    raw.maxCountdownSeconds = getCountdownSecondsForSpeed(raw.config.speed);
  }
  if (raw.setTransition === undefined) {
    raw.setTransition = null;
  }
  if (options?.hydrateEnrichment !== false) {
    hydrateAuctionCareerEnrichment(raw);
  }
  return raw;
}

export function validateImportedAuctionPayload(
  payload: unknown,
  options?: { clone?: boolean; hydrateEnrichment?: boolean }
): AuctionState {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid backup payload: expected JSON object.');
  }
  const record = payload as Record<string, unknown>;
  const candidateRaw =
    record.kind === 'AUCTION' && record.auction && typeof record.auction === 'object'
      ? (record.auction as Record<string, unknown>)
      : record;

  if (typeof candidateRaw.id !== 'string' || !UUID_REGEX.test(candidateRaw.id)) {
    throw new Error('Invalid auction backup: missing or malformed auction UUID.');
  }
  if (!candidateRaw.config || typeof candidateRaw.config !== 'object') {
    throw new Error('Invalid auction backup: missing auction config.');
  }
  if (!Array.isArray(candidateRaw.queuePlayerIds) || !Array.isArray(candidateRaw.soldPlayers) || !Array.isArray(candidateRaw.unsoldPlayerIds)) {
    throw new Error('Invalid auction backup: missing player queue or sale records.');
  }
  if (typeof candidateRaw.lotNumber !== 'number' || !Number.isFinite(candidateRaw.lotNumber)) {
    throw new Error('Invalid auction backup: missing valid lotNumber.');
  }
  if (typeof candidateRaw.phase !== 'string') {
    throw new Error('Invalid auction backup: missing auction phase.');
  }
  const franchises = candidateRaw.franchises as Record<string, unknown> | undefined;
  if (!franchises || typeof franchises !== 'object') {
    throw new Error('Invalid auction backup: missing franchises map.');
  }
  for (const f of FRANCHISES) {
    const entry = franchises[f.code as FranchiseCode] as Record<string, unknown> | undefined;
    if (!entry || !Array.isArray(entry.squad) || typeof entry.purseRemainingLakhs !== 'number') {
      throw new Error(`Invalid auction backup: incomplete franchise data for ${f.code}.`);
    }
  }

  const target = options?.clone === false ? candidateRaw : structuredClone(candidateRaw);
  return normalizeLoadedAuction(target as unknown as AuctionState, {
    hydrateEnrichment: options?.hydrateEnrichment
  });
}

export function validateImportedSeasonPayload(
  payload: unknown,
  options?: { clone?: boolean; hydrateEnrichment?: boolean }
): SeasonSnapshot {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid backup payload: expected JSON object.');
  }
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
  if (!candidateRaw.tournamentConfig || typeof candidateRaw.tournamentConfig !== 'object') {
    throw new Error('Invalid season backup: missing tournamentConfig.');
  }
  if (!Array.isArray(candidateRaw.fixtures)) {
    throw new Error('Invalid season backup: missing fixtures list.');
  }
  if (typeof candidateRaw.status !== 'string' || typeof candidateRaw.userFranchise !== 'string') {
    throw new Error('Invalid season backup: missing season status or userFranchise.');
  }
  const franchises = candidateRaw.franchises as Record<string, unknown> | undefined;
  if (!franchises || typeof franchises !== 'object') {
    throw new Error('Invalid season backup: missing franchises map.');
  }
  for (const f of FRANCHISES) {
    const entry = franchises[f.code as FranchiseCode] as Record<string, unknown> | undefined;
    if (!entry || !Array.isArray(entry.squad) || typeof entry.purseRemainingLakhs !== 'number') {
      throw new Error(`Invalid season backup: incomplete franchise data for ${f.code}.`);
    }
  }

  const target = options?.clone === false ? candidateRaw : structuredClone(candidateRaw);
  return normalizeLoadedSeason(target as unknown as SeasonSnapshot, {
    hydrateEnrichment: options?.hydrateEnrichment
  });
}

export async function saveAuctionToDisk(state: AuctionState): Promise<void> {
  assertActivePersistenceBackend();
  const dir = getAuctionsDir();
  await ensureDir(dir);
  const targetPath = resolveSafePath(dir, state.id, 'auction');
  const tempPath = `${targetPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(tempPath, targetPath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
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
  try {
    const targetPath = resolveSafePath(getAuctionsDir(), auctionId, 'auction');
    await fs.unlink(targetPath);
    return true;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

export async function listSavedAuctions(): Promise<SavedAuctionMeta[]> {
  assertActivePersistenceBackend();
  const dir = getAuctionsDir();
  await ensureDir(dir);
  const files = await fs.readdir(dir);
  const items: SavedAuctionMeta[] = [];

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const state = await loadAuctionFromDisk(id);
      if (!state) continue;
      const userFranchise = state.franchises[state.config.userFranchise];
      items.push({
        id: state.id,
        auctionName: state.config.auctionName,
        mode: 'MEGA_AUCTION',
        userFranchise: state.config.userFranchise,
        phase: state.phase,
        lotNumber: state.lotNumber,
        totalLots: state.queuePlayerIds.length,
        userPurseRemainingLakhs: userFranchise?.purseRemainingLakhs ?? 0,
        userSquadCount: userFranchise?.squad.length ?? 0,
        updatedAt: state.updatedAt,
        createdAt: state.createdAt
      });
    } catch (err) {
      console.error(`[persistence] Skipping unreadable auction file ${file}:`, err);
    }
  }

  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return items;
}

export function hydrateSeasonCareerEnrichment(raw: SeasonSnapshot): SeasonSnapshot {
  for (const f of FRANCHISES) {
    const team = raw.franchises?.[f.code];
    if (!team || !Array.isArray(team.squad)) continue;
    for (const p of team.squad) {
      const enrichment = PLAYER_CAREER_ENRICHMENT[p.playerId];
      if (!enrichment) continue;
      if (p.dateOfBirth === undefined) p.dateOfBirth = enrichment.dateOfBirth;
      if (p.dateOfBirth) {
        const calcAge = calculateAgeFromDob(p.dateOfBirth);
        if (calcAge !== null) p.age = calcAge;
      }
      if (p.formatStats === undefined) p.formatStats = enrichment.formatStats;
      if (p.iplFranchiseStints === undefined) p.iplFranchiseStints = enrichment.iplFranchiseStints;
      if (p.iplFranchiseHistory === undefined) p.iplFranchiseHistory = enrichment.iplFranchiseHistory;
      if (p.profileAuditStatus === undefined) p.profileAuditStatus = enrichment.profileAuditStatus;
    }
  }
  return raw;
}

function normalizeLoadedSeason(
  raw: SeasonSnapshot,
  options?: { hydrateEnrichment?: boolean }
): SeasonSnapshot {
  const tc = raw.tournamentConfig as SeasonSnapshot['tournamentConfig'] & {
    minRestDays?: number;
    matchesPerDay?: number;
  };
  if (typeof tc.minRestDays !== 'number') tc.minRestDays = 3;
  if (typeof tc.matchesPerDay !== 'number') tc.matchesPerDay = 2;
  if (!raw.tournamentStage) {
    raw.tournamentStage = Array.isArray(raw.fixtures) && raw.fixtures.length > 0 ? 'LEAGUE_STAGE' : 'PRE_TOURNAMENT';
  }
  if (!Array.isArray(raw.fixtures)) raw.fixtures = [];
  for (const fixture of raw.fixtures) {
    if (fixture.preparation === undefined) {
      fixture.preparation = null;
    } else if (fixture.preparation) {
      if (fixture.preparation.controlMode === undefined) {
        fixture.preparation.controlMode = 'MANUAL_SINGLE_TEAM';
      }
      if (fixture.preparation.controlledFranchise === undefined) {
        fixture.preparation.controlledFranchise = raw.userFranchise;
      }
    }
    if (fixture.matchType === undefined) {
      fixture.matchType = 'LEAGUE';
    }
    if (fixture.matchState === undefined) {
      fixture.matchState = null;
    } else if (fixture.matchState && fixture.matchState.impactPreviousState === undefined) {
      fixture.matchState.impactPreviousState = null;
    }
    if (fixture.statsApplied === undefined) {
      fixture.statsApplied = false;
    }
  }
  if (raw.champion === undefined) raw.champion = null;
  if (raw.runnerUp === undefined) raw.runnerUp = null;
  if (raw.scheduleGeneratedAt === undefined) raw.scheduleGeneratedAt = null;
  if (raw.scheduleValidation === undefined) raw.scheduleValidation = null;
  if (options?.hydrateEnrichment !== false) {
    hydrateSeasonCareerEnrichment(raw);
  }
  return raw;
}

function buildSeasonMeta(season: SeasonSnapshot): SavedSeasonMeta {
  const userTeam = season.franchises[season.userFranchise];
  const completedFixtures = season.fixtures.filter((f) => f.status === 'COMPLETED').length;
  return {
    id: season.id,
    sourceAuctionId: season.sourceAuctionId,
    tournamentName: season.tournamentConfig.tournamentName,
    auctionName: season.auctionSummary.auctionName,
    userFranchise: season.userFranchise,
    status: season.status,
    tournamentStage: season.tournamentStage,
    totalFixtures: season.fixtures.length,
    completedFixtures,
    userSquadCount: userTeam?.squad.length ?? 0,
    userPurseRemainingLakhs: userTeam?.purseRemainingLakhs ?? 0,
    updatedAt: season.updatedAt,
    createdAt: season.createdAt
  };
}

interface SeasonMetaSidecar {
  sourceMtimeMs: number;
  meta: SavedSeasonMeta;
}

async function writeSeasonMetaSidecar(
  dir: string,
  season: SeasonSnapshot,
  sourceMtimeMs: number
): Promise<void> {
  try {
    const metaPath = resolveSafePath(dir, season.id, 'season', '.meta.json');
    const sidecar: SeasonMetaSidecar = {
      sourceMtimeMs,
      meta: buildSeasonMeta(season)
    };
    const tempMeta = `${metaPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    await fs.writeFile(tempMeta, JSON.stringify(sidecar), 'utf8');
    await fs.rename(tempMeta, metaPath);
  } catch {
    // Non-fatal; listSavedSeasons falls back to reading main JSON
  }
}

export async function saveSeasonToDisk(season: SeasonSnapshot): Promise<void> {
  assertActivePersistenceBackend();
  const dir = getSeasonsDir();
  await ensureDir(dir);
  const targetPath = resolveSafePath(dir, season.id, 'season');
  const tempPath = `${targetPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(season), 'utf8');
    await fs.rename(tempPath, targetPath);
    const stat = await fs.stat(targetPath);
    await writeSeasonMetaSidecar(dir, season, stat.mtimeMs);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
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
  await fs.unlink(metaPath).catch(() => {});
  try {
    const targetPath = resolveSafePath(dir, seasonId, 'season');
    await fs.unlink(targetPath);
    return true;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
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
        const sidecar = JSON.parse(rawSidecar) as SeasonMetaSidecar;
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

      const season = await loadSeasonFromDisk(id);
      if (!season) continue;
      await writeSeasonMetaSidecar(dir, season, stat.mtimeMs);
      items.push(buildSeasonMeta(season));
    } catch (err) {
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
