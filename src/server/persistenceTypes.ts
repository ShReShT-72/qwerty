import type {
  AuctionState,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot
} from '../shared/types.ts';
import { FRANCHISES } from '../data/franchises.ts';
import { PLAYER_CAREER_ENRICHMENT } from '../data/playerCareerEnrichment.ts';
import { getCountdownSecondsForSpeed } from '../engine/rules.ts';
import { calculateAgeFromDob } from '../shared/playerProfileUtils.ts';

export type PersistenceBackend = 'disk' | 'gcs' | 'firestore';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SaveEntityOptions {
  /** Set true on brand-new creation so stores can enforce create-only preconditions. */
  isNew?: boolean;
  /** Optional explicit expected object generation (used by GCS optimistic concurrency). */
  expectedGeneration?: string | number | null;
}

export interface PersistenceHealthInfo {
  ok: boolean;
  backend: PersistenceBackend;
  ephemeralDisk: boolean;
  gcsBucketConfigured: boolean;
  details?: string;
}

export class PersistenceConflictError extends Error {
  readonly status = 409;
  readonly code = 'PERSISTENCE_CONFLICT';

  constructor(message: string) {
    super(message);
    this.name = 'PersistenceConflictError';
  }
}

export interface PersistenceStore {
  readonly backend: PersistenceBackend;
  saveAuction(state: AuctionState, options?: SaveEntityOptions): Promise<void>;
  loadAuction(auctionId: string): Promise<AuctionState | null>;
  deleteAuction(auctionId: string): Promise<boolean>;
  listAuctions(): Promise<SavedAuctionMeta[]>;
  saveSeason(season: SeasonSnapshot, options?: SaveEntityOptions): Promise<void>;
  loadSeason(seasonId: string): Promise<SeasonSnapshot | null>;
  deleteSeason(seasonId: string): Promise<boolean>;
  listSeasons(): Promise<SavedSeasonMeta[]>;
  findSeasonByAuctionId(auctionId: string): Promise<SeasonSnapshot | null>;
  checkHealth(): Promise<PersistenceHealthInfo>;
  evictCachedGeneration?(kind: 'auction' | 'season', id: string): void;
  cleanupTempFiles?(): Promise<number>;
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

export function normalizeLoadedAuction(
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

export function normalizeLoadedSeason(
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
    raw.tournamentStage =
      Array.isArray(raw.fixtures) && raw.fixtures.length > 0 ? 'LEAGUE_STAGE' : 'PRE_TOURNAMENT';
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

export function buildAuctionMeta(state: AuctionState): SavedAuctionMeta {
  const userFranchise = state.franchises[state.config.userFranchise];
  return {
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
  };
}

export function buildSeasonMeta(season: SeasonSnapshot): SavedSeasonMeta {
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
