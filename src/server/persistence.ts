import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AuctionState,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot
} from '../shared/types.ts';
import { getCountdownSecondsForSpeed } from '../engine/rules.ts';

const AUCTIONS_DIR = path.resolve(process.cwd(), '.data', 'auctions');
const SEASONS_DIR = path.resolve(process.cwd(), '.data', 'seasons');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveSafePath(dir: string, id: string, label: string): string {
  if (!UUID_REGEX.test(id)) {
    throw new Error(`Invalid ${label} identifier format.`);
  }
  const candidate = path.resolve(dir, `${id}.json`);
  if (!candidate.startsWith(dir + path.sep)) {
    throw new Error('Resolved path escapes storage directory.');
  }
  return candidate;
}

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

function normalizeLoadedAuction(raw: AuctionState): AuctionState {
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
  return raw;
}

export async function saveAuctionToDisk(state: AuctionState): Promise<void> {
  await ensureDir(AUCTIONS_DIR);
  const targetPath = resolveSafePath(AUCTIONS_DIR, state.id, 'auction');
  const tempPath = `${targetPath}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tempPath, targetPath);
}

export async function loadAuctionFromDisk(auctionId: string): Promise<AuctionState | null> {
  try {
    const targetPath = resolveSafePath(AUCTIONS_DIR, auctionId, 'auction');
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
  try {
    const targetPath = resolveSafePath(AUCTIONS_DIR, auctionId, 'auction');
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
  await ensureDir(AUCTIONS_DIR);
  const files = await fs.readdir(AUCTIONS_DIR);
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
    } catch {
      // Skip corrupted save files cleanly
    }
  }

  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return items;
}

function normalizeLoadedSeason(raw: SeasonSnapshot): SeasonSnapshot {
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
  return raw;
}

export async function saveSeasonToDisk(season: SeasonSnapshot): Promise<void> {
  await ensureDir(SEASONS_DIR);
  const targetPath = resolveSafePath(SEASONS_DIR, season.id, 'season');
  const tempPath = `${targetPath}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(season, null, 2), 'utf8');
  await fs.rename(tempPath, targetPath);
}

export async function loadSeasonFromDisk(seasonId: string): Promise<SeasonSnapshot | null> {
  try {
    const targetPath = resolveSafePath(SEASONS_DIR, seasonId, 'season');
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
  try {
    const targetPath = resolveSafePath(SEASONS_DIR, seasonId, 'season');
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
  await ensureDir(SEASONS_DIR);
  const files = await fs.readdir(SEASONS_DIR);
  const items: SavedSeasonMeta[] = [];

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const season = await loadSeasonFromDisk(id);
      if (!season) continue;
      const userTeam = season.franchises[season.userFranchise];
      const completedFixtures = season.fixtures.filter((f) => f.status === 'COMPLETED').length;
      items.push({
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
      });
    } catch {
      // Skip corrupted season files cleanly
    }
  }

  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return items;
}

export async function findSeasonByAuctionId(auctionId: string): Promise<SeasonSnapshot | null> {
  await ensureDir(SEASONS_DIR);
  const files = await fs.readdir(SEASONS_DIR);
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const season = await loadSeasonFromDisk(id);
      if (season && season.sourceAuctionId === auctionId) {
        return season;
      }
    } catch {
      // Ignore unreadable file
    }
  }
  return null;
}
