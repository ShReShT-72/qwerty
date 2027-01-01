import crypto from 'node:crypto';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../data/franchises.ts';
import {
  PLAYER_BY_ID,
  PLAYER_PROFILES,
  SET_ORDER,
  getHistoricalCatalogCandidates,
  normalizePlayerName,
  type HistoricalCatalogCandidate
} from '../data/players.ts';
import {
  formatOversFromBalls,
  getActiveInnings,
  getActiveSuperOverRound
} from '../engine/cricketMatchEngine.ts';
import { computeStandingsTable, computeTournamentLeaders } from '../engine/tournamentStatsEngine.ts';
import type {
  AuctionLifecyclePhase,
  AuctionState,
  FranchiseCode,
  LiveMatchState,
  PortableGameSaveFile,
  PortableGameStage,
  PortableSaveDerivedStats,
  PortableSaveMetadata,
  PortableSavePlayerCatalogSnapshot,
  PortableSavePreview,
  PortableSaveRestoreMode,
  SeasonSnapshot,
  TeamMatchSelection,
  TournamentFixture
} from '../shared/types.ts';
import {
  hydrateAuctionCareerEnrichment,
  hydrateSeasonCareerEnrichment,
  validateImportedAuctionPayload,
  validateImportedSeasonPayload
} from './persistence.ts';

export const PORTABLE_SAVE_FORMAT = 'ipl-franchise-portable-save' as const;
export const PORTABLE_SAVE_SCHEMA_VERSION = 2;
export const PORTABLE_APP_VERSION = '2.0.0';
export const PORTABLE_CATALOG_VERSION = `ipl-pool-v2-${PLAYER_PROFILES.length}p-${SET_ORDER.length}s`;
export const PORTABLE_SAVE_MAX_BYTES = 30 * 1024 * 1024; // 30 MiB (31,457,280 bytes)
export const PRESERVED_HISTORICAL_PLAYER_PREFIX = 'hist_';

const CURRENT_PLAYER_IDS = PLAYER_PROFILES.map((p) => p.id);
const CURRENT_BY_NORM_NAME = new Map<string, (typeof PLAYER_PROFILES)[number]>(
  PLAYER_PROFILES.map((p) => [normalizePlayerName(p.name), p])
);

// Verified historical name changes / spelling corrections mapped strictly to their
// canonical current catalog ID so authentic older saves migrate cleanly instead of
// being misclassified as removed players. Duplicate-source and conflict checks remain active.
const HISTORICAL_RENAMED_NORM_NAME_TO_CURRENT_ID = new Map<string, string>([
  ['auqib dar', 'cat_045'], // Renamed to Auqib Nabi
  ['william orourke', 'cat_292'], // Respelled to William O'Rourke
  ['mayank agarawal', 'cat_263'] // Respelled to Mayank Agarwal
]);

function isPreservedHistoricalId(id: string): boolean {
  return id.startsWith(PRESERVED_HISTORICAL_PLAYER_PREFIX) && id.length > PRESERVED_HISTORICAL_PLAYER_PREFIX.length;
}

function arraysEqualStrings(a: unknown, b: readonly string[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_AUCTION_PHASES = new Set<AuctionLifecyclePhase>([
  'INTRO',
  'BIDDING',
  'GOING_ONCE',
  'GOING_TWICE',
  'SOLD',
  'UNSOLD',
  'PAUSED',
  'SET_TRANSITION',
  'COMPLETED'
]);

const recentFilenameCounter = new Map<string, number>();

export function sanitizeSaveGameNameSlug(gameName: string): string {
  const cleaned = gameName
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || 'IPL_Franchise';
}

export function generatePortableSaveFilename(gameName: string, savedAtIso: string): string {
  const dt = new Date(savedAtIso);
  const validDate = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const yyyy = validDate.getUTCFullYear();
  const mm = String(validDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(validDate.getUTCDate()).padStart(2, '0');
  const hh = String(validDate.getUTCHours()).padStart(2, '0');
  const min = String(validDate.getUTCMinutes()).padStart(2, '0');
  const sec = String(validDate.getUTCSeconds()).padStart(2, '0');
  const slug = sanitizeSaveGameNameSlug(gameName);
  const base = `IPL_SAVE_${slug}_${yyyy}-${mm}-${dd}_${hh}${min}${sec}`;
  const count = (recentFilenameCounter.get(base) ?? 0) + 1;
  recentFilenameCounter.set(base, count);
  if (recentFilenameCounter.size > 500) {
    recentFilenameCounter.clear();
  }
  return count === 1 ? `${base}.iplgame.json` : `${base}_v${count}.iplgame.json`;
}

function updateHashCanonicalJson(hash: crypto.Hash, value: unknown): void {
  const chunks: string[] = [];
  let bufferedLen = 0;

  const push = (str: string) => {
    chunks.push(str);
    bufferedLen += str.length;
    if (bufferedLen >= 32768) {
      hash.update(chunks.join(''), 'utf8');
      chunks.length = 0;
      bufferedLen = 0;
    }
  };

  const visit = (val: unknown): void => {
    if (val === null || typeof val !== 'object') {
      push(JSON.stringify(val) ?? 'null');
      return;
    }
    if (Array.isArray(val)) {
      push('[');
      for (let i = 0; i < val.length; i++) {
        if (i > 0) push(',');
        const item = val[i];
        if (item === undefined) {
          push('null');
        } else {
          visit(item);
        }
      }
      push(']');
      return;
    }
    const obj = val as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length > 1) keys.sort();
    push('{');
    let first = true;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = obj[k];
      if (v === undefined) continue;
      if (!first) push(',');
      first = false;
      push(JSON.stringify(k));
      push(':');
      visit(v);
    }
    push('}');
  };

  visit(value);
  if (chunks.length > 0) {
    hash.update(chunks.join(''), 'utf8');
  }
}

export function computePortableSaveChecksum(save: {
  metadata: Omit<PortableSaveMetadata, 'checksumSha256'> & { checksumSha256?: string };
  playerCatalog: PortableSavePlayerCatalogSnapshot;
  auction: AuctionState | null;
  season: SeasonSnapshot | null;
  derivedStats: PortableSaveDerivedStats | null;
}): string {
  const { checksumSha256: _ignored, ...metadataWithoutChecksum } = save.metadata;
  const hash = crypto.createHash('sha256');
  updateHashCanonicalJson(hash, {
    metadata: metadataWithoutChecksum,
    playerCatalog: save.playerCatalog,
    auction: save.auction,
    season: save.season,
    derivedStats: save.derivedStats
  });
  return hash.digest('hex');
}

function buildPlayerCatalogSnapshot(): PortableSavePlayerCatalogSnapshot {
  return {
    catalogVersion: PORTABLE_CATALOG_VERSION,
    totalPlayers: PLAYER_PROFILES.length,
    totalSets: SET_ORDER.length,
    setOrder: [...SET_ORDER],
    playerIds: PLAYER_PROFILES.map((p) => p.id)
  };
}

function buildDerivedStats(season: SeasonSnapshot | null): PortableSaveDerivedStats | null {
  if (!season) return null;
  const standings = computeStandingsTable(season);
  const leaders = computeTournamentLeaders(season);
  const fixtures = season.fixtures ?? [];
  return {
    standings,
    orangeCap: leaders.topBatters.slice(0, 15),
    purpleCap: leaders.topBowlers.slice(0, 15),
    mostSixes: leaders.topSixHitters.slice(0, 15),
    mvpLeaders: leaders.mvpLeaders.slice(0, 15),
    completedFixturesCount: fixtures.filter((f) => f.status === 'COMPLETED').length,
    totalFixturesCount: fixtures.length
  };
}

function findRelevantActiveFixture(
  season: SeasonSnapshot | null,
  preferredFixtureId?: string | null
): TournamentFixture | null {
  if (!season) return null;
  if (preferredFixtureId) {
    const exact = season.fixtures.find((f) => f.id === preferredFixtureId);
    if (exact) return exact;
  }
  const inProgress = season.fixtures.find((f) => f.status === 'IN_PROGRESS' && f.matchState);
  if (inProgress) return inProgress;
  const inPrep = season.fixtures.find((f) => f.status === 'UPCOMING' && f.preparation !== null);
  return inPrep ?? null;
}

function resolveStageInfo(
  auction: AuctionState | null,
  season: SeasonSnapshot | null,
  activeFixture: TournamentFixture | null,
  routeHint?: string | null
): {
  stage: PortableGameStage;
  stageLabel: string;
  currentAuctionSet: string | null;
  currentAuctionLot: number | null;
  currentMatchNumber: number | null;
  gameName: string;
} {
  const auctionSet =
    auction?.currentPlayer?.eligibility.auctionSet ??
    (auction?.phase === 'SET_TRANSITION' && auction.setTransition
      ? auction.setTransition.completedSetName
      : null);

  if (season) {
    const gameName = season.tournamentConfig.tournamentName || auction?.config.auctionName || 'IPL Season';
    if (activeFixture) {
      if (activeFixture.matchState && activeFixture.status === 'IN_PROGRESS') {
        return {
          stage: 'LIVE_MATCH',
          stageLabel: `Live Match #${activeFixture.matchNumber} (${activeFixture.homeFranchise} vs ${activeFixture.awayFranchise})`,
          currentAuctionSet: auctionSet,
          currentAuctionLot: auction?.lotNumber ?? null,
          currentMatchNumber: activeFixture.matchNumber,
          gameName
        };
      }
      if (activeFixture.preparation && activeFixture.status === 'UPCOMING') {
        const prepStage = activeFixture.preparation.stage;
        if (prepStage === 'MATCH_READY') {
          return {
            stage: 'MATCH_READY',
            stageLabel: `Match #${activeFixture.matchNumber} Ready (${activeFixture.homeFranchise} vs ${activeFixture.awayFranchise})`,
            currentAuctionSet: auctionSet,
            currentAuctionLot: auction?.lotNumber ?? null,
            currentMatchNumber: activeFixture.matchNumber,
            gameName
          };
        }
        if (prepStage === 'TOSS') {
          return {
            stage: 'MATCH_TOSS',
            stageLabel: `Match #${activeFixture.matchNumber} Toss (${activeFixture.homeFranchise} vs ${activeFixture.awayFranchise})`,
            currentAuctionSet: auctionSet,
            currentAuctionLot: auction?.lotNumber ?? null,
            currentMatchNumber: activeFixture.matchNumber,
            gameName
          };
        }
        return {
          stage: 'MATCH_PREP',
          stageLabel: `Match #${activeFixture.matchNumber} Preparation (${activeFixture.homeFranchise} vs ${activeFixture.awayFranchise})`,
          currentAuctionSet: auctionSet,
          currentAuctionLot: auction?.lotNumber ?? null,
          currentMatchNumber: activeFixture.matchNumber,
          gameName
        };
      }
    }

    if (season.tournamentStage === 'COMPLETED') {
      return {
        stage: 'TOURNAMENT_COMPLETED',
        stageLabel: `Tournament Completed (${season.champion ?? 'Champion'} Won)`,
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction?.lotNumber ?? null,
        currentMatchNumber: season.fixtures.length || null,
        gameName
      };
    }

    const completedCount = season.fixtures.filter((f) => f.status === 'COMPLETED').length;
    if (season.fixtures.length > 0) {
      return {
        stage: 'TOURNAMENT_ACTIVE',
        stageLabel: `${season.tournamentStage === 'PLAYOFFS' ? 'Playoffs' : 'League Stage'} (${completedCount}/${season.fixtures.length} Matches)`,
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction?.lotNumber ?? null,
        currentMatchNumber: completedCount,
        gameName
      };
    }

    if (routeHint === 'TOURNAMENT_SETUP' || season.status === 'TOURNAMENT_SETUP_READY') {
      return {
        stage: 'TOURNAMENT_SETUP',
        stageLabel: 'Tournament Setup',
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction?.lotNumber ?? null,
        currentMatchNumber: null,
        gameName
      };
    }

    return {
      stage: 'SQUADS_FINALISED',
      stageLabel: 'Squads Finalised (Pre-Tournament)',
      currentAuctionSet: auctionSet,
      currentAuctionLot: auction?.lotNumber ?? null,
      currentMatchNumber: null,
      gameName
    };
  }

  if (!auction) {
    throw new Error('Cannot determine stage without an active auction or season.');
  }

  const gameName = auction.config.auctionName || 'IPL Mega Auction';
  switch (auction.phase) {
    case 'COMPLETED':
      return {
        stage: 'AUCTION_COMPLETED',
        stageLabel: `Mega Auction Completed (${auction.soldPlayers.length} Sold)`,
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction.lotNumber,
        currentMatchNumber: null,
        gameName
      };
    case 'SET_TRANSITION':
      return {
        stage: 'AUCTION_SET_TRANSITION',
        stageLabel: auction.setTransition
          ? `Set ${String(auction.setTransition.completedSetNumber).padStart(2, '0')} Transition (${auction.setTransition.completedSetName})`
          : 'Auction Set Transition',
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction.lotNumber,
        currentMatchNumber: null,
        gameName
      };
    case 'PAUSED':
      return {
        stage: 'AUCTION_PAUSED',
        stageLabel: `Auction Paused · ${auctionSet ?? 'Set'} · Lot ${auction.lotNumber}/${auction.queuePlayerIds.length}`,
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction.lotNumber,
        currentMatchNumber: null,
        gameName
      };
    case 'INTRO':
      return {
        stage: 'AUCTION_INTRO',
        stageLabel: `Auction Intro · ${auctionSet ?? 'Set'} · Lot ${auction.lotNumber}/${auction.queuePlayerIds.length}`,
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction.lotNumber,
        currentMatchNumber: null,
        gameName
      };
    default:
      return {
        stage: 'AUCTION_ACTIVE',
        stageLabel: `Live Auction (${auction.phase}) · ${auctionSet ?? 'Set'} · Lot ${auction.lotNumber}/${auction.queuePlayerIds.length}`,
        currentAuctionSet: auctionSet,
        currentAuctionLot: auction.lotNumber,
        currentMatchNumber: null,
        gameName
      };
  }
}

export function buildPortableSaveSnapshot(input: {
  auction: AuctionState | null;
  season: SeasonSnapshot | null;
  activeFixtureId?: string | null;
  activeRouteHint?: string | null;
}): PortableGameSaveFile {
  const auction = input.auction
    ? validateImportedAuctionPayload(input.auction, { validatePlayerCatalogIds: false })
    : null;
  const season = input.season
    ? validateImportedSeasonPayload(input.season, { validatePlayerCatalogIds: false })
    : null;
  if (!auction && !season) {
    throw new Error('Cannot generate save snapshot: neither auction nor tournament season exists.');
  }

  const activeFixture = findRelevantActiveFixture(season, input.activeFixtureId ?? null);
  const stageInfo = resolveStageInfo(
    auction,
    season,
    activeFixture,
    input.activeRouteHint ?? null
  );
  const playerCatalog = buildPlayerCatalogSnapshot();
  const derivedStats = buildDerivedStats(season);
  const savedAt = new Date().toISOString();

  const metadataWithoutChecksum: Omit<PortableSaveMetadata, 'checksumSha256'> = {
    format: PORTABLE_SAVE_FORMAT,
    schemaVersion: PORTABLE_SAVE_SCHEMA_VERSION,
    appVersion: PORTABLE_APP_VERSION,
    catalogVersion: PORTABLE_CATALOG_VERSION,
    saveId: crypto.randomUUID(),
    gameName: stageInfo.gameName,
    originalAuctionId: auction?.id ?? season?.sourceAuctionId ?? null,
    originalSeasonId: season?.id ?? null,
    activeFixtureId: activeFixture?.id ?? null,
    activeRouteHint: input.activeRouteHint ?? null,
    savedAt,
    stage: stageInfo.stage,
    stageLabel: stageInfo.stageLabel,
    currentAuctionSet: stageInfo.currentAuctionSet,
    currentAuctionLot: stageInfo.currentAuctionLot,
    currentMatchNumber: stageInfo.currentMatchNumber
  };

  const checksumSha256 = computePortableSaveChecksum({
    metadata: metadataWithoutChecksum,
    playerCatalog,
    auction,
    season,
    derivedStats
  });

  const saveFile: PortableGameSaveFile = {
    metadata: {
      ...metadataWithoutChecksum,
      checksumSha256
    },
    playerCatalog,
    auction,
    season,
    derivedStats
  };

  validatePortableSaveIntegrity(saveFile, { alreadyNormalized: true });
  return saveFile;
}

export function validatePortableSaveIntegrity(
  save: PortableGameSaveFile,
  options?: { alreadyNormalized?: boolean }
): void {
  if (!save.auction && !save.season) {
    throw new Error('Save file contains neither an auction state nor a tournament season.');
  }

  // Verify catalog compatibility when playerCatalog is present
  if (save.playerCatalog) {
    if (!Array.isArray(save.playerCatalog.playerIds) || save.playerCatalog.playerIds.length === 0) {
      throw new Error('Invalid player catalog metadata in save file.');
    }
    const missingFromCatalog = save.playerCatalog.playerIds.filter((id) => !(id in PLAYER_BY_ID));
    if (missingFromCatalog.length > 0 && save.playerCatalog.catalogVersion === PORTABLE_CATALOG_VERSION) {
      throw new Error(
        `Save file references unknown catalog player IDs (${missingFromCatalog.slice(0, 3).join(', ')}).`
      );
    }
  }

  const preservedHistoricalInSave = new Set<string>();
  const registerPreservedIfValid = (id: string, name?: string | null): boolean => {
    if (!isPreservedHistoricalId(id)) return false;
    if (typeof name === 'string' && name.trim().length > 0) {
      preservedHistoricalInSave.add(id);
    }
    return preservedHistoricalInSave.has(id);
  };

  // Pre-collect preserved historical players from essential squad/sold/match containers
  if (save.auction) {
    if (save.auction.currentPlayer) {
      registerPreservedIfValid(save.auction.currentPlayer.id, save.auction.currentPlayer.name);
    }
    for (const sold of save.auction.soldPlayers ?? []) {
      if (sold?.player) registerPreservedIfValid(sold.player.id, sold.player.name);
    }
    for (const f of FRANCHISES) {
      const team = save.auction.franchises?.[f.code];
      for (const p of team?.squad ?? []) {
        registerPreservedIfValid(p.playerId, p.name);
      }
    }
  }
  if (save.season) {
    for (const f of FRANCHISES) {
      const team = save.season.franchises?.[f.code];
      for (const p of team?.squad ?? []) {
        registerPreservedIfValid(p.playerId, p.name);
      }
    }
  }

  const isValidPlayerRef = (id: string, allowPreserved: boolean): boolean => {
    if (id in PLAYER_BY_ID) return true;
    return allowPreserved && preservedHistoricalInSave.has(id);
  };

  // Validate Auction State
  if (save.auction) {
    const a = options?.alreadyNormalized
      ? save.auction
      : validateImportedAuctionPayload(save.auction, {
          clone: false,
          hydrateEnrichment: false,
          validatePlayerCatalogIds: false
        });
    if (!VALID_AUCTION_PHASES.has(a.phase)) {
      throw new Error(`Invalid auction phase "${String(a.phase)}".`);
    }
    if (a.phase === 'SET_TRANSITION' && !a.setTransition) {
      throw new Error('Corrupted auction save: SET_TRANSITION phase missing transition payload.');
    }
    if (a.phase === 'PAUSED' && !a.phaseBeforePause) {
      throw new Error('Corrupted auction save: PAUSED phase missing phaseBeforePause.');
    }
    if (a.lotNumber < 0 || a.currentPlayerIndex < 0) {
      throw new Error('Invalid auction lotNumber or currentPlayerIndex.');
    }

    // Check duplicate queue IDs and missing players
    const seenQueueIds = new Set<string>();
    for (let i = 0; i < a.queuePlayerIds.length; i++) {
      const pid = a.queuePlayerIds[i];
      if (typeof pid !== 'string' || pid.length === 0) {
        throw new Error('Corrupted auction queue contains invalid player ID.');
      }
      if (seenQueueIds.has(pid)) {
        throw new Error(`Duplicate player "${pid}" detected in auction queue.`);
      }
      const allowPreservedPastOrCompleted =
        a.phase === 'COMPLETED' || i <= a.currentPlayerIndex;
      if (!isValidPlayerRef(pid, allowPreservedPastOrCompleted)) {
        throw new Error(`Auction queue references missing/incompatible player "${pid}".`);
      }
      seenQueueIds.add(pid);
    }

    if (a.currentPlayer && !isValidPlayerRef(a.currentPlayer.id, true)) {
      throw new Error(`Current auction player "${a.currentPlayer.id}" does not exist in player catalog.`);
    }

    // Franchise purses & duplicate ownership validation
    const ownedPlayerIds = new Set<string>();
    for (const f of FRANCHISES) {
      const team = a.franchises[f.code];
      if (!team) {
        throw new Error(`Missing franchise "${f.code}" in auction state.`);
      }
      if (team.purseRemainingLakhs < 0) {
        throw new Error(`Negative purse detected for ${f.code} (${team.purseRemainingLakhs} L).`);
      }
      for (const p of team.squad) {
        if (!isValidPlayerRef(p.playerId, true)) {
          throw new Error(`Squad for ${f.code} contains unknown player "${p.playerId}".`);
        }
        if (ownedPlayerIds.has(p.playerId)) {
          throw new Error(`Duplicate player ownership detected for "${p.playerId}" across auction squads.`);
        }
        ownedPlayerIds.add(p.playerId);
      }
    }

    // Sold vs Unsold disjointness
    const unsoldSet = new Set<string>();
    for (const uid of a.unsoldPlayerIds) {
      if (!(uid in PLAYER_BY_ID)) {
        throw new Error(`Unsold list contains unknown player "${uid}".`);
      }
      if (ownedPlayerIds.has(uid)) {
        throw new Error(`Player "${uid}" appears in both franchise squads and unsold pool.`);
      }
      unsoldSet.add(uid);
    }
    for (const sold of a.soldPlayers) {
      const soldPlayerId = sold.player?.id;
      if (!soldPlayerId || !isValidPlayerRef(soldPlayerId, true)) {
        throw new Error(`Sold list contains unknown player "${String(soldPlayerId)}".`);
      }
      if (!(sold.franchiseCode in FRANCHISE_BY_CODE)) {
        throw new Error(`Sold player "${soldPlayerId}" references invalid franchise "${sold.franchiseCode}".`);
      }
      if (unsoldSet.has(soldPlayerId)) {
        throw new Error(`Player "${soldPlayerId}" appears in both soldPlayers and unsoldPlayerIds.`);
      }
    }
  }

  // Validate Season State
  if (save.season) {
    const s = options?.alreadyNormalized
      ? save.season
      : validateImportedSeasonPayload(save.season, {
          clone: false,
          hydrateEnrichment: false,
          validatePlayerCatalogIds: false
        });
    if (save.auction && s.sourceAuctionId !== save.auction.id) {
      throw new Error(
        `Referential mismatch: season sourceAuctionId (${s.sourceAuctionId}) does not match auction id (${save.auction.id}).`
      );
    }

    const seasonOwnedPlayers = new Set<string>();
    const squadByTeam = new Map<FranchiseCode, Set<string>>();
    for (const f of FRANCHISES) {
      const team = s.franchises[f.code];
      if (!team) {
        throw new Error(`Missing franchise "${f.code}" in tournament season.`);
      }
      if (team.purseRemainingLakhs < 0) {
        throw new Error(`Negative purse detected for ${f.code} in season (${team.purseRemainingLakhs} L).`);
      }
      const teamSet = new Set<string>();
      for (const p of team.squad) {
        if (!isValidPlayerRef(p.playerId, true)) {
          throw new Error(`Season squad for ${f.code} contains unknown player "${p.playerId}".`);
        }
        if (seasonOwnedPlayers.has(p.playerId)) {
          throw new Error(`Duplicate player ownership detected for "${p.playerId}" in season squads.`);
        }
        seasonOwnedPlayers.add(p.playerId);
        teamSet.add(p.playerId);
      }
      squadByTeam.set(f.code, teamSet);
    }

    for (const uid of s.unsoldPoolIds ?? []) {
      if (!(uid in PLAYER_BY_ID)) {
        throw new Error(`Season unsoldPoolIds contains unknown player "${uid}".`);
      }
      if (seasonOwnedPlayers.has(uid)) {
        throw new Error(`Player "${uid}" cannot exist in both a season squad and unsoldPoolIds.`);
      }
    }

    const seenFixtureIds = new Set<string>();
    for (const fx of s.fixtures) {
      if (!fx.id || typeof fx.id !== 'string') {
        throw new Error('Fixture entry missing valid id.');
      }
      if (seenFixtureIds.has(fx.id)) {
        throw new Error(`Duplicate fixture ID "${fx.id}" detected.`);
      }
      seenFixtureIds.add(fx.id);

      if (!(fx.homeFranchise in FRANCHISE_BY_CODE) || !(fx.awayFranchise in FRANCHISE_BY_CODE)) {
        throw new Error(`Fixture "${fx.id}" references invalid franchise.`);
      }
      if (fx.homeFranchise === fx.awayFranchise) {
        throw new Error(`Fixture "${fx.id}" has identical home and away franchise (${fx.homeFranchise}).`);
      }

      if (fx.preparation) {
        const homeSquad = squadByTeam.get(fx.homeFranchise) ?? new Set<string>();
        const awaySquad = squadByTeam.get(fx.awayFranchise) ?? new Set<string>();
        for (const pid of fx.preparation.homeSelection.playingXIIds) {
          if (!homeSquad.has(pid)) {
            throw new Error(`Fixture "${fx.id}" home XI references non-squad player "${pid}".`);
          }
        }
        for (const pid of fx.preparation.awaySelection.playingXIIds) {
          if (!awaySquad.has(pid)) {
            throw new Error(`Fixture "${fx.id}" away XI references non-squad player "${pid}".`);
          }
        }
      }

      if (fx.matchState) {
        const ms = fx.matchState;
        if (ms.fixtureId !== fx.id) {
          throw new Error(`Match state fixtureId "${ms.fixtureId}" does not match fixture "${fx.id}".`);
        }
        const firstInnings = ms.innings?.[0];
        if (!Array.isArray(ms.innings) || !firstInnings) {
          throw new Error(`Match state in fixture "${fx.id}" is missing innings data.`);
        }
        const matchTeamsMatch =
          (firstInnings.battingFranchise === fx.homeFranchise &&
            firstInnings.bowlingFranchise === fx.awayFranchise) ||
          (firstInnings.battingFranchise === fx.awayFranchise &&
            firstInnings.bowlingFranchise === fx.homeFranchise);
        if (!matchTeamsMatch) {
          throw new Error(`Match state teams do not match fixture "${fx.id}".`);
        }
        if (ms.pendingDecision) {
          const pd = ms.pendingDecision;
          if (pd.teamCode !== fx.homeFranchise && pd.teamCode !== fx.awayFranchise) {
            throw new Error(`Pending match decision references invalid franchise "${pd.teamCode}".`);
          }
        }
      }
    }

    // Validate derivedStats consistency against actual fixtures if included
    if (save.derivedStats && Array.isArray(save.derivedStats.standings)) {
      const recomputed = computeStandingsTable(s);
      if (save.derivedStats.standings.length !== recomputed.length) {
        throw new Error('Inconsistent tournament standings length in save file.');
      }
      const recomputedMap = new Map(recomputed.map((r) => [r.franchiseCode, r]));
      for (const row of save.derivedStats.standings) {
        const expected = recomputedMap.get(row.franchiseCode);
        if (!expected || expected.played !== row.played || expected.points !== row.points) {
          throw new Error(
            `Inconsistent tournament statistics for ${row.franchiseCode}: saved points/played (${row.points}/${row.played}) disagree with completed match fixtures (${expected?.points ?? '?'}/${expected?.played ?? '?'}).`
          );
        }
      }
    }
  }
}

interface SaveIdentityInventory {
  embeddedNormNameById: Map<string, string>;
  displayNameById: Map<string, string>;
  essentialIds: Set<string>;
  allReferencedIds: Set<string>;
}

const SYNTHETIC_FEED_IDS = new Set(['system', 'auction-system']);

function collectSaveIdentityInventory(
  auction: AuctionState | null,
  season: SeasonSnapshot | null,
  derivedStats: PortableSaveDerivedStats | null
): SaveIdentityInventory {
  const embeddedNormNameById = new Map<string, string>();
  const displayNameById = new Map<string, string>();
  const essentialIds = new Set<string>();
  const allReferencedIds = new Set<string>();

  const recordIdentity = (id: unknown, name: unknown, essential: boolean) => {
    if (typeof id !== 'string' || id.length === 0) return;
    allReferencedIds.add(id);
    if (essential) essentialIds.add(id);
    if (typeof name !== 'string' || name.trim().length === 0) return;
    const norm = normalizePlayerName(name);
    if (!norm) return;
    const prev = embeddedNormNameById.get(id);
    if (prev && prev !== norm) {
      throw new Error(
        `Conflicting player identities inside save file for ID "${id}": "${displayNameById.get(id)}" vs "${name}".`
      );
    }
    embeddedNormNameById.set(id, norm);
    if (!displayNameById.has(id)) {
      displayNameById.set(id, name.trim());
    }
  };

  const recordBareId = (id: unknown, essential: boolean) => {
    if (typeof id !== 'string' || id.length === 0) return;
    allReferencedIds.add(id);
    if (essential) essentialIds.add(id);
  };

  if (auction) {
    if (auction.currentPlayer) {
      recordIdentity(auction.currentPlayer.id, auction.currentPlayer.name, true);
    }
    for (const sold of auction.soldPlayers ?? []) {
      if (sold?.player) {
        recordIdentity(sold.player.id, sold.player.name, true);
      }
    }
    for (const f of FRANCHISES) {
      const team = auction.franchises?.[f.code];
      for (const p of team?.squad ?? []) {
        recordIdentity(p.playerId, p.name, true);
      }
    }
    for (const entry of auction.activityFeed ?? []) {
      if (!entry?.playerId || SYNTHETIC_FEED_IDS.has(entry.playerId)) continue;
      recordIdentity(entry.playerId, entry.playerName, true);
    }
    for (const prev of auction.setTransition?.nextSetPreviewPlayers ?? []) {
      recordIdentity(prev.playerId, prev.name, false);
    }
    const queue = auction.queuePlayerIds ?? [];
    for (let i = 0; i < queue.length; i++) {
      // Un-auctioned future queue slots can be dropped safely if removed from current catalog
      recordBareId(queue[i], false);
    }
    for (const uid of auction.unsoldPlayerIds ?? []) {
      recordBareId(uid, false);
    }
  }

  if (season) {
    for (const f of FRANCHISES) {
      const team = season.franchises?.[f.code];
      for (const p of team?.squad ?? []) {
        recordIdentity(p.playerId, p.name, true);
      }
    }
    for (const uid of season.unsoldPoolIds ?? []) {
      recordBareId(uid, false);
    }

    const scanSelection = (sel?: TeamMatchSelection | null) => {
      if (!sel) return;
      for (const id of sel.playingXIIds ?? []) recordBareId(id, true);
      recordBareId(sel.captainId, true);
      recordBareId(sel.viceCaptainId, true);
      recordBareId(sel.wicketkeeperId, true);
      for (const id of sel.battingOrderIds ?? []) recordBareId(id, true);
      for (const id of sel.preferredBowlerIds ?? []) recordBareId(id, true);
      for (const id of sel.substituteBenchIds ?? []) recordBareId(id, true);
      for (const id of sel.impactPlayerCandidateIds ?? []) recordBareId(id, true);
      if (sel.primaryImpactPlayerId) recordBareId(sel.primaryImpactPlayerId, true);
    };

    const scanMatchState = (ms: LiveMatchState, fxResult: TournamentFixture['result']) => {
      if (fxResult?.playerOfTheMatchId) {
        recordIdentity(fxResult.playerOfTheMatchId, fxResult.playerOfTheMatchName, true);
      }
      if (ms.result?.playerOfTheMatchId) {
        recordIdentity(ms.result.playerOfTheMatchId, ms.result.playerOfTheMatchName, true);
      }
      for (const sub of [ms.impactSubUsed?.home, ms.impactSubUsed?.away]) {
        if (!sub) continue;
        recordIdentity(sub.subInPlayerId, sub.subInPlayerName, true);
        recordIdentity(sub.replacedPlayerId, sub.replacedPlayerName, true);
      }
      for (const pd of [ms.pendingDecision, ms.impactPreviousState?.pendingDecision]) {
        if (!pd) continue;
        for (const id of pd.eligiblePlayerIds ?? []) recordBareId(id, true);
        for (const id of pd.replaceablePlayerIds ?? []) recordBareId(id, true);
        if (pd.dismissedPlayerId) recordBareId(pd.dismissedPlayerId, true);
      }
      for (const inn of ms.innings ?? []) {
        if (!inn) continue;
        for (const id of inn.activeXIIds ?? []) recordBareId(id, true);
        for (const id of inn.battingOrderIds ?? []) recordBareId(id, true);
        if (inn.strikerId) recordBareId(inn.strikerId, true);
        if (inn.nonStrikerId) recordBareId(inn.nonStrikerId, true);
        if (inn.currentBowlerId) recordBareId(inn.currentBowlerId, true);
        if (inn.lastOverBowlerId) recordBareId(inn.lastOverBowlerId, true);
        for (const bat of inn.battingCard ?? []) {
          recordIdentity(bat.playerId, bat.name, true);
          if (bat.bowlerId) recordBareId(bat.bowlerId, true);
          if (bat.fielderId) recordBareId(bat.fielderId, true);
        }
        for (const bowl of inn.bowlingCard ?? []) {
          recordIdentity(bowl.playerId, bowl.name, true);
        }
        for (const fow of inn.fallOfWickets ?? []) {
          recordIdentity(fow.batterId, fow.batterName, true);
        }
        for (const ev of inn.deliveries ?? []) {
          recordIdentity(ev.strikerId, ev.strikerName, true);
          recordBareId(ev.nonStrikerId, true);
          recordIdentity(ev.bowlerId, ev.bowlerName, true);
          if (ev.dismissedPlayerId) recordBareId(ev.dismissedPlayerId, true);
          if (ev.fielderId) recordBareId(ev.fielderId, true);
        }
        for (const ev of inn.currentOverEvents ?? []) {
          recordIdentity(ev.strikerId, ev.strikerName, true);
          recordBareId(ev.nonStrikerId, true);
          recordIdentity(ev.bowlerId, ev.bowlerName, true);
          if (ev.dismissedPlayerId) recordBareId(ev.dismissedPlayerId, true);
          if (ev.fielderId) recordBareId(ev.fielderId, true);
        }
      }
    };

    for (const fx of season.fixtures ?? []) {
      if (fx.preparation) {
        scanSelection(fx.preparation.homeSelection);
        scanSelection(fx.preparation.awaySelection);
      }
      if (fx.matchState) {
        scanMatchState(fx.matchState, fx.result);
      } else if (fx.result?.playerOfTheMatchId) {
        recordIdentity(fx.result.playerOfTheMatchId, fx.result.playerOfTheMatchName, true);
      }
    }
  }

  if (derivedStats) {
    for (const bucket of [
      derivedStats.orangeCap,
      derivedStats.purpleCap,
      derivedStats.mostSixes,
      derivedStats.mvpLeaders
    ]) {
      for (const row of bucket ?? []) {
        recordIdentity(row.playerId, row.playerName, true);
      }
    }
  }

  return {
    embeddedNormNameById,
    displayNameById,
    essentialIds,
    allReferencedIds
  };
}

function makeUniquePreservedHistoricalId(
  normName: string,
  oldId: string,
  usedIds: Set<string>
): string {
  if (
    isPreservedHistoricalId(oldId) &&
    !(oldId in PLAYER_BY_ID) &&
    !usedIds.has(oldId)
  ) {
    usedIds.add(oldId);
    return oldId;
  }
  const slug = normName
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'player';
  let candidate = `${PRESERVED_HISTORICAL_PLAYER_PREFIX}${slug}`;
  let suffix = 2;
  while ((candidate in PLAYER_BY_ID) || usedIds.has(candidate)) {
    candidate = `${PRESERVED_HISTORICAL_PLAYER_PREFIX}${slug}_${suffix++}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function candidateMatchesCatalogAndNames(
  cand: HistoricalCatalogCandidate,
  rawCatalog: PortableSavePlayerCatalogSnapshot | null | undefined,
  inventory: SaveIdentityInventory
): boolean {
  if (rawCatalog && Array.isArray(rawCatalog.playerIds) && rawCatalog.playerIds.length > 0) {
    if (!arraysEqualStrings(rawCatalog.playerIds, cand.playerIds)) {
      return false;
    }
    if (Array.isArray(rawCatalog.setOrder) && rawCatalog.setOrder.length > 0) {
      if (!arraysEqualStrings(rawCatalog.setOrder, cand.setOrder)) {
        return false;
      }
    }
  }

  for (const [id, normName] of inventory.embeddedNormNameById.entries()) {
    if (isPreservedHistoricalId(id)) continue;
    if (cand.normNameById.get(id) !== normName) {
      return false;
    }
  }

  for (const refId of inventory.allReferencedIds) {
    if (isPreservedHistoricalId(refId)) continue;
    if (!cand.normNameById.has(refId)) {
      return false;
    }
  }

  return true;
}

interface CatalogMigrationPlan {
  needsMutation: boolean;
  updateCatalogHeader: boolean;
  idMap: Map<string, string>;
  droppedRemovedIds: Set<string>;
  migrationNotes: string[];
}

function buildCatalogMigrationPlan(
  rawCatalog: PortableSavePlayerCatalogSnapshot | null | undefined,
  inventory: SaveIdentityInventory
): CatalogMigrationPlan {
  const isCurrentCatalogMetadata =
    Boolean(rawCatalog) &&
    rawCatalog!.catalogVersion === PORTABLE_CATALOG_VERSION &&
    rawCatalog!.totalPlayers === PLAYER_PROFILES.length &&
    rawCatalog!.totalSets === SET_ORDER.length &&
    arraysEqualStrings(rawCatalog!.playerIds, CURRENT_PLAYER_IDS) &&
    arraysEqualStrings(rawCatalog!.setOrder, SET_ORDER);

  let embeddedMatchesCurrent = true;
  let embeddedMismatchDetail: string | null = null;
  for (const [id, normName] of inventory.embeddedNormNameById.entries()) {
    if (isPreservedHistoricalId(id)) {
      continue;
    }
    const cur = PLAYER_BY_ID[id];
    if (!cur || normalizePlayerName(cur.name) !== normName) {
      embeddedMatchesCurrent = false;
      if (isCurrentCatalogMetadata && cur) {
        embeddedMismatchDetail = `Save metadata claims current catalog (${PORTABLE_CATALOG_VERSION}), but ID "${id}" holds "${inventory.displayNameById.get(id)}" instead of "${cur.name}".`;
      }
      break;
    }
  }

  if (embeddedMismatchDetail) {
    throw new Error(embeddedMismatchDetail);
  }

  let allRefsInCurrentOrPreserved = true;
  for (const id of inventory.allReferencedIds) {
    if (!(id in PLAYER_BY_ID) && !isPreservedHistoricalId(id)) {
      allRefsInCurrentOrPreserved = false;
      break;
    }
  }

  // Fast path: exact current catalogue (or v1 backup using exact current IDs & names)
  if ((isCurrentCatalogMetadata || !rawCatalog) && embeddedMatchesCurrent && allRefsInCurrentOrPreserved) {
    return {
      needsMutation: false,
      updateCatalogHeader: !rawCatalog,
      idMap: new Map(),
      droppedRemovedIds: new Set(),
      migrationNotes: []
    };
  }

  // Compatibility resolution mode for older / shifted / differing catalogues
  const historicalCandidates = getHistoricalCatalogCandidates();
  const matchingCandidates = historicalCandidates.filter((cand) =>
    candidateMatchesCatalogAndNames(cand, rawCatalog, inventory)
  );

  // Resolve true normalized name for every non-preserved referenced ID
  const resolvedNormNameByOldId = new Map<string, string>();
  for (const oldId of inventory.allReferencedIds) {
    if (isPreservedHistoricalId(oldId)) continue;

    const embeddedNorm = inventory.embeddedNormNameById.get(oldId);
    if (matchingCandidates.length > 0) {
      const candidateNames = new Set<string>();
      for (const cand of matchingCandidates) {
        const n = cand.normNameById.get(oldId);
        if (n) candidateNames.add(n);
      }
      if (candidateNames.size > 1) {
        throw new Error(
          `Ambiguous historical player mapping for ID "${oldId}": multiple historical catalogues assign different players (${Array.from(candidateNames).join(', ')}).`
        );
      }
      const matchedName = candidateNames.values().next().value as string | undefined;
      if (matchedName) {
        if (embeddedNorm && embeddedNorm !== matchedName) {
          throw new Error(
            `Conflicting historical identity for ID "${oldId}": expected "${matchedName}", found "${embeddedNorm}".`
          );
        }
        resolvedNormNameByOldId.set(oldId, matchedName);
        continue;
      }
    }

    // No unique historical catalog candidate covered oldId
    if (embeddedNorm) {
      // Explicit embedded name inside save proves original player identity
      resolvedNormNameByOldId.set(oldId, embeddedNorm);
      continue;
    }

    // Bare ID with no embedded identity and no matching historical catalog snapshot
    if (oldId.startsWith('cat_')) {
      if (!(oldId in PLAYER_BY_ID)) {
        throw new Error(
          `Save references missing/incompatible player "${oldId}" from an incompatible catalogue (${rawCatalog?.catalogVersion ?? 'legacy'}) without embedded player identity.`
        );
      }
      throw new Error(
        `Cannot safely restore save: positional player ID "${oldId}" comes from an unrecognized catalogue layout (${rawCatalog?.catalogVersion ?? 'legacy'}) without embedded player identity, so mapping cannot be verified safely.`
      );
    }

    // Semantic ID (e.g., p_kohli) in PLAYER_BY_ID that existed consistently if not missing
    if (oldId in PLAYER_BY_ID && (!rawCatalog || !rawCatalog.playerIds || rawCatalog.playerIds.includes(oldId))) {
      resolvedNormNameByOldId.set(oldId, normalizePlayerName(PLAYER_BY_ID[oldId].name));
      continue;
    }

    throw new Error(`Auction queue references missing/incompatible player "${oldId}".`);
  }

  const idMap = new Map<string, string>();
  const droppedRemovedIds = new Set<string>();
  const targetOwnerOldId = new Map<string, string>();
  const usedPreservedIds = new Set<string>(
    Array.from(inventory.allReferencedIds).filter((id) => isPreservedHistoricalId(id))
  );
  const remappedSamples: string[] = [];
  const preservedNames: string[] = [];
  const droppedNames: string[] = [];

  for (const oldId of inventory.allReferencedIds) {
    if (isPreservedHistoricalId(oldId)) {
      idMap.set(oldId, oldId);
      const disp = inventory.displayNameById.get(oldId) ?? oldId;
      preservedNames.push(`${disp} (${oldId})`);
      continue;
    }

    const normName = resolvedNormNameByOldId.get(oldId)!;
    const aliasedCurrentId = HISTORICAL_RENAMED_NORM_NAME_TO_CURRENT_ID.get(normName);
    const currentProfile =
      CURRENT_BY_NORM_NAME.get(normName) ??
      (aliasedCurrentId ? PLAYER_BY_ID[aliasedCurrentId] : undefined);

    if (currentProfile) {
      const prevSource = targetOwnerOldId.get(currentProfile.id);
      if (prevSource && prevSource !== oldId) {
        throw new Error(
          `Ambiguous player migration: both "${prevSource}" and "${oldId}" in save file resolve to "${currentProfile.name}" (${currentProfile.id}).`
        );
      }
      targetOwnerOldId.set(currentProfile.id, oldId);
      idMap.set(oldId, currentProfile.id);
      if (oldId !== currentProfile.id) {
        remappedSamples.push(`${currentProfile.name}: ${oldId} -> ${currentProfile.id}`);
      }
    } else {
      // Player does NOT exist in current catalogue (removed/retired, e.g., Rishad Hossain)
      if (!inventory.essentialIds.has(oldId)) {
        droppedRemovedIds.add(oldId);
        const label =
          matchingCandidates[0]?.displayNameById.get(oldId) ??
          inventory.displayNameById.get(oldId) ??
          normName;
        droppedNames.push(`${label} (${oldId})`);
      } else {
        const histId = makeUniquePreservedHistoricalId(normName, oldId, usedPreservedIds);
        const prevSource = targetOwnerOldId.get(histId);
        if (prevSource && prevSource !== oldId) {
          throw new Error(
            `Ambiguous historical player preservation for "${normName}".`
          );
        }
        targetOwnerOldId.set(histId, oldId);
        idMap.set(oldId, histId);
        const label =
          inventory.displayNameById.get(oldId) ??
          matchingCandidates[0]?.displayNameById.get(oldId) ??
          normName;
        preservedNames.push(`${label} (${oldId} -> ${histId})`);
      }
    }
  }

  const migrationNotes: string[] = [];
  const catalogLabel = rawCatalog
    ? `${rawCatalog.totalPlayers}p/${rawCatalog.totalSets}s (${rawCatalog.catalogVersion})`
    : 'legacy catalogue';

  if (remappedSamples.length > 0 || !isCurrentCatalogMetadata) {
    migrationNotes.push(
      remappedSamples.length > 0
        ? `Migrated ${remappedSamples.length} shifted catalog player ID(s) from ${catalogLabel} to ${PORTABLE_CATALOG_VERSION} (${remappedSamples.slice(0, 4).join('; ')}${remappedSamples.length > 4 ? '; ...' : ''}).`
        : `Upgraded save metadata from ${catalogLabel} to ${PORTABLE_CATALOG_VERSION}.`
    );
  }
  if (preservedNames.length > 0) {
    migrationNotes.push(
      `Preserved ${preservedNames.length} retired/removed historical player record(s) in squads/match history: ${preservedNames.slice(0, 4).join(', ')}.`
    );
  }
  if (droppedNames.length > 0) {
    migrationNotes.push(
      `Pruned ${droppedNames.length} removed unbought pool player(s) without substituting another player: ${droppedNames.slice(0, 4).join(', ')}.`
    );
  }

  const hasIdOrDropChanges = remappedSamples.length > 0 || preservedNames.length > 0 || droppedNames.length > 0;
  return {
    needsMutation: hasIdOrDropChanges,
    updateCatalogHeader: !isCurrentCatalogMetadata || hasIdOrDropChanges,
    idMap,
    droppedRemovedIds,
    migrationNotes
  };
}

function applyCatalogMigrationPlan(
  auction: AuctionState | null,
  season: SeasonSnapshot | null,
  derivedStats: PortableSaveDerivedStats | null,
  plan: CatalogMigrationPlan
): void {
  if (!plan.needsMutation) return;

  const { idMap, droppedRemovedIds } = plan;
  const remapId = (id: string): string => idMap.get(id) ?? id;
  const remapIdList = (ids: string[] | undefined): string[] =>
    (ids ?? []).filter((id) => !droppedRemovedIds.has(id)).map(remapId);
  const canonicalMigratedName = (newId: string, name: string | undefined | null): string => {
    if (typeof name !== 'string' || !name) return name ?? '';
    const aliasedId = HISTORICAL_RENAMED_NORM_NAME_TO_CURRENT_ID.get(normalizePlayerName(name));
    if (aliasedId && aliasedId === newId && PLAYER_BY_ID[newId]) {
      return PLAYER_BY_ID[newId].name;
    }
    return name;
  };

  if (auction) {
    if (auction.currentPlayer) {
      auction.currentPlayer.id = remapId(auction.currentPlayer.id);
      auction.currentPlayer.name = canonicalMigratedName(
        auction.currentPlayer.id,
        auction.currentPlayer.name
      );
    }
    for (const sold of auction.soldPlayers ?? []) {
      if (sold?.player) {
        sold.player.id = remapId(sold.player.id);
        sold.player.name = canonicalMigratedName(sold.player.id, sold.player.name);
      }
    }
    for (const f of FRANCHISES) {
      const team = auction.franchises[f.code];
      if (!team) continue;
      for (const p of team.squad) {
        p.playerId = remapId(p.playerId);
        p.name = canonicalMigratedName(p.playerId, p.name);
      }
    }
    for (const entry of auction.activityFeed ?? []) {
      if (!entry?.playerId || SYNTHETIC_FEED_IDS.has(entry.playerId)) continue;
      entry.playerId = remapId(entry.playerId);
      entry.playerName = canonicalMigratedName(entry.playerId, entry.playerName);
    }

    const oldQueue = auction.queuePlayerIds ?? [];
    const newQueue: string[] = [];
    const oldIndexToNewIndex = new Map<number, number>();
    for (let i = 0; i < oldQueue.length; i++) {
      const rawId = oldQueue[i];
      const keepForced = auction.phase !== 'COMPLETED' && i <= auction.currentPlayerIndex;
      if (!keepForced && droppedRemovedIds.has(rawId)) {
        continue;
      }
      oldIndexToNewIndex.set(i, newQueue.length);
      newQueue.push(remapId(rawId));
    }
    auction.queuePlayerIds = newQueue;

    if (auction.setTransition) {
      const tr = auction.setTransition;
      tr.nextSetPreviewPlayers = (tr.nextSetPreviewPlayers ?? [])
        .filter((p) => !droppedRemovedIds.has(p.playerId))
        .map((p) => {
          const nextId = remapId(p.playerId);
          return { ...p, playerId: nextId, name: canonicalMigratedName(nextId, p.name) };
        });
      tr.nextSetPlayerCount = tr.nextSetPreviewPlayers.length > 0
        ? Math.max(tr.nextSetPlayerCount, tr.nextSetPreviewPlayers.length)
        : tr.nextSetPlayerCount;
      if (tr.nextPlayerIndex !== null) {
        let mappedNext: number | null = null;
        for (let idx = tr.nextPlayerIndex; idx < oldQueue.length; idx++) {
          if (oldIndexToNewIndex.has(idx)) {
            mappedNext = oldIndexToNewIndex.get(idx)!;
            break;
          }
        }
        tr.nextPlayerIndex = mappedNext;
        if (mappedNext === null) {
          tr.isFinalSet = true;
        }
      }
    }

    auction.unsoldPlayerIds = remapIdList(auction.unsoldPlayerIds);
  }

  if (season) {
    for (const f of FRANCHISES) {
      const team = season.franchises[f.code];
      if (!team) continue;
      for (const p of team.squad) {
        p.playerId = remapId(p.playerId);
        p.name = canonicalMigratedName(p.playerId, p.name);
      }
    }
    season.unsoldPoolIds = remapIdList(season.unsoldPoolIds);

    const remapSelection = (sel?: TeamMatchSelection | null) => {
      if (!sel) return;
      sel.playingXIIds = sel.playingXIIds.map(remapId);
      sel.captainId = remapId(sel.captainId);
      sel.viceCaptainId = remapId(sel.viceCaptainId);
      sel.wicketkeeperId = remapId(sel.wicketkeeperId);
      sel.battingOrderIds = sel.battingOrderIds.map(remapId);
      sel.preferredBowlerIds = sel.preferredBowlerIds.map(remapId);
      sel.substituteBenchIds = sel.substituteBenchIds.map(remapId);
      sel.impactPlayerCandidateIds = sel.impactPlayerCandidateIds.map(remapId);
      if (sel.primaryImpactPlayerId) {
        sel.primaryImpactPlayerId = remapId(sel.primaryImpactPlayerId);
      }
    };

    for (const fx of season.fixtures ?? []) {
      if (fx.result?.playerOfTheMatchId) {
        fx.result.playerOfTheMatchId = remapId(fx.result.playerOfTheMatchId);
        if (fx.result.playerOfTheMatchName) {
          fx.result.playerOfTheMatchName = canonicalMigratedName(
            fx.result.playerOfTheMatchId,
            fx.result.playerOfTheMatchName
          );
        }
      }
      if (fx.preparation) {
        remapSelection(fx.preparation.homeSelection);
        remapSelection(fx.preparation.awaySelection);
      }
      if (fx.matchState) {
        const ms = fx.matchState;
        if (ms.result?.playerOfTheMatchId) {
          ms.result.playerOfTheMatchId = remapId(ms.result.playerOfTheMatchId);
          if (ms.result.playerOfTheMatchName) {
            ms.result.playerOfTheMatchName = canonicalMigratedName(
              ms.result.playerOfTheMatchId,
              ms.result.playerOfTheMatchName
            );
          }
        }
        for (const sub of [ms.impactSubUsed?.home, ms.impactSubUsed?.away]) {
          if (!sub) continue;
          sub.subInPlayerId = remapId(sub.subInPlayerId);
          sub.subInPlayerName = canonicalMigratedName(sub.subInPlayerId, sub.subInPlayerName);
          sub.replacedPlayerId = remapId(sub.replacedPlayerId);
          sub.replacedPlayerName = canonicalMigratedName(sub.replacedPlayerId, sub.replacedPlayerName);
        }
        for (const pd of [ms.pendingDecision, ms.impactPreviousState?.pendingDecision]) {
          if (!pd) continue;
          pd.eligiblePlayerIds = pd.eligiblePlayerIds.map(remapId);
          if (pd.replaceablePlayerIds) {
            pd.replaceablePlayerIds = pd.replaceablePlayerIds.map(remapId);
          }
          if (pd.dismissedPlayerId) {
            pd.dismissedPlayerId = remapId(pd.dismissedPlayerId);
          }
        }
        for (const inn of ms.innings ?? []) {
          if (!inn) continue;
          inn.activeXIIds = inn.activeXIIds.map(remapId);
          inn.battingOrderIds = inn.battingOrderIds.map(remapId);
          if (inn.strikerId) inn.strikerId = remapId(inn.strikerId);
          if (inn.nonStrikerId) inn.nonStrikerId = remapId(inn.nonStrikerId);
          if (inn.currentBowlerId) inn.currentBowlerId = remapId(inn.currentBowlerId);
          if (inn.lastOverBowlerId) inn.lastOverBowlerId = remapId(inn.lastOverBowlerId);
          for (const bat of inn.battingCard ?? []) {
            bat.playerId = remapId(bat.playerId);
            bat.name = canonicalMigratedName(bat.playerId, bat.name);
            if (bat.bowlerId) bat.bowlerId = remapId(bat.bowlerId);
            if (bat.fielderId) bat.fielderId = remapId(bat.fielderId);
          }
          for (const bowl of inn.bowlingCard ?? []) {
            bowl.playerId = remapId(bowl.playerId);
            bowl.name = canonicalMigratedName(bowl.playerId, bowl.name);
          }
          for (const fow of inn.fallOfWickets ?? []) {
            fow.batterId = remapId(fow.batterId);
            fow.batterName = canonicalMigratedName(fow.batterId, fow.batterName);
          }
          for (const ev of inn.deliveries ?? []) {
            ev.strikerId = remapId(ev.strikerId);
            ev.strikerName = canonicalMigratedName(ev.strikerId, ev.strikerName);
            ev.nonStrikerId = remapId(ev.nonStrikerId);
            ev.bowlerId = remapId(ev.bowlerId);
            ev.bowlerName = canonicalMigratedName(ev.bowlerId, ev.bowlerName);
            if (ev.dismissedPlayerId) ev.dismissedPlayerId = remapId(ev.dismissedPlayerId);
            if (ev.fielderId) ev.fielderId = remapId(ev.fielderId);
          }
          for (const ev of inn.currentOverEvents ?? []) {
            ev.strikerId = remapId(ev.strikerId);
            ev.strikerName = canonicalMigratedName(ev.strikerId, ev.strikerName);
            ev.nonStrikerId = remapId(ev.nonStrikerId);
            ev.bowlerId = remapId(ev.bowlerId);
            ev.bowlerName = canonicalMigratedName(ev.bowlerId, ev.bowlerName);
            if (ev.dismissedPlayerId) ev.dismissedPlayerId = remapId(ev.dismissedPlayerId);
            if (ev.fielderId) ev.fielderId = remapId(ev.fielderId);
          }
        }
      }
    }
  }

  if (derivedStats) {
    for (const bucket of [
      derivedStats.orangeCap,
      derivedStats.purpleCap,
      derivedStats.mostSixes,
      derivedStats.mvpLeaders
    ]) {
      for (const row of bucket ?? []) {
        row.playerId = remapId(row.playerId);
        row.playerName = canonicalMigratedName(row.playerId, row.playerName);
      }
    }
  }
}

export interface ParsedPortableSaveResult {
  save: PortableGameSaveFile;
  migratedFromVersion: number | null;
  migrationNotes: string[];
  checksumVerified: boolean | null;
}

export function parseAndMigratePortableSave(
  rawInput: unknown,
  options?: { cloneEntities?: boolean }
): ParsedPortableSaveResult {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('Invalid save file: expected a JSON object.');
  }

  const cloneEntities = options?.cloneEntities !== false;
  const raw = rawInput as Record<string, unknown>;

  // Legacy Backup V1 compatibility (ipl-simulator-backup-v1 from Saved Games export)
  if (raw.format === 'ipl-simulator-backup-v1') {
    const migrationNotes: string[] = [
      'Migrated legacy v1 JSON backup ("ipl-simulator-backup-v1") to Portable Save schema v2 without modifying your original file.'
    ];
    let auction: AuctionState | null = null;
    let season: SeasonSnapshot | null = null;
    if (raw.kind === 'AUCTION') {
      auction = validateImportedAuctionPayload(raw, {
        clone: cloneEntities,
        hydrateEnrichment: false,
        validatePlayerCatalogIds: false
      });
    } else if (raw.kind === 'SEASON') {
      season = validateImportedSeasonPayload(raw, {
        clone: cloneEntities,
        hydrateEnrichment: false,
        validatePlayerCatalogIds: false
      });
    } else {
      throw new Error('Unsupported legacy backup kind: expected AUCTION or SEASON.');
    }

    const inventory = collectSaveIdentityInventory(auction, season, null);
    const catalogPlan = buildCatalogMigrationPlan(null, inventory);
    if (catalogPlan.needsMutation) {
      if (!cloneEntities && auction) auction = structuredClone(auction);
      if (!cloneEntities && season) season = structuredClone(season);
      applyCatalogMigrationPlan(auction, season, null, catalogPlan);
      migrationNotes.push(...catalogPlan.migrationNotes);
    }

    const rebuilt = buildPortableSaveSnapshot({ auction, season });
    if (typeof raw.exportedAt === 'string' && raw.exportedAt.length > 0) {
      rebuilt.metadata.savedAt = raw.exportedAt;
      rebuilt.metadata.checksumSha256 = computePortableSaveChecksum(rebuilt);
    }
    return {
      save: rebuilt,
      migratedFromVersion: 1,
      migrationNotes,
      checksumVerified: null
    };
  }

  // Modern Portable Save format check
  const metadataRaw = raw.metadata as Record<string, unknown> | undefined;
  if (!metadataRaw || typeof metadataRaw !== 'object') {
    throw new Error('Incompatible or unrecognized save file: missing metadata header.');
  }
  if (metadataRaw.format !== PORTABLE_SAVE_FORMAT) {
    throw new Error(
      `Unsupported save file format "${String(metadataRaw.format ?? 'unknown')}". Expected "${PORTABLE_SAVE_FORMAT}".`
    );
  }

  const version = metadataRaw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('Invalid save file schemaVersion.');
  }
  if (version > PORTABLE_SAVE_SCHEMA_VERSION) {
    throw new Error(
      `Save file schemaVersion ${version} is newer than supported version ${PORTABLE_SAVE_SCHEMA_VERSION}.`
    );
  }

  const migrationNotes: string[] = [];
  let migratedFromVersion: number | null = null;
  let checksumVerified: boolean | null = null;

  if (version === 1) {
    const rawAuction = (raw.auction as AuctionState | null | undefined) ?? null;
    const rawSeason = (raw.season as SeasonSnapshot | null | undefined) ?? null;
    const rawCatalog = (raw.playerCatalog as PortableSavePlayerCatalogSnapshot | undefined) ?? null;
    const rawDerivedStats = (raw.derivedStats as PortableSaveDerivedStats | null | undefined) ?? null;

    // Verify checksum on untouched wire payload BEFORE any migration/normalization
    if (typeof metadataRaw.checksumSha256 === 'string' && metadataRaw.checksumSha256.length === 64) {
      const expectedV1 = computePortableSaveChecksum({
        metadata: metadataRaw as Omit<PortableSaveMetadata, 'checksumSha256'> & {
          checksumSha256?: string;
        },
        playerCatalog: rawCatalog ?? buildPlayerCatalogSnapshot(),
        auction: rawAuction,
        season: rawSeason,
        derivedStats: rawDerivedStats
      });
      if (expectedV1 !== metadataRaw.checksumSha256) {
        throw new Error(
          'Save file integrity verification failed (checksum mismatch). The file may be corrupted or modified.'
        );
      }
      checksumVerified = true;
    }

    const inventory = collectSaveIdentityInventory(rawAuction, rawSeason, rawDerivedStats);
    const catalogPlan = buildCatalogMigrationPlan(rawCatalog, inventory);
    const shouldClone = cloneEntities || catalogPlan.needsMutation;

    const auction = rawAuction
      ? validateImportedAuctionPayload(rawAuction, {
          clone: shouldClone,
          hydrateEnrichment: false,
          validatePlayerCatalogIds: false
        })
      : null;
    const season = rawSeason
      ? validateImportedSeasonPayload(rawSeason, {
          clone: shouldClone,
          hydrateEnrichment: false,
          validatePlayerCatalogIds: false
        })
      : null;
    const derivedStatsRaw = rawDerivedStats
      ? shouldClone
        ? structuredClone(rawDerivedStats)
        : rawDerivedStats
      : null;

    if (catalogPlan.needsMutation) {
      applyCatalogMigrationPlan(auction, season, derivedStatsRaw, catalogPlan);
    }

    migratedFromVersion = 1;
    migrationNotes.push(
      'Migrated Portable Save schema v1 to v2 (reconstructed playerCatalog & derivedStats safely).'
    );
    migrationNotes.push(...catalogPlan.migrationNotes);

    const activeFixture = findRelevantActiveFixture(
      season,
      typeof metadataRaw.activeFixtureId === 'string' ? metadataRaw.activeFixtureId : null
    );
    const stageInfo = resolveStageInfo(
      auction,
      season,
      activeFixture,
      typeof metadataRaw.activeRouteHint === 'string' ? metadataRaw.activeRouteHint : null
    );
    const playerCatalog = catalogPlan.updateCatalogHeader
      ? buildPlayerCatalogSnapshot()
      : (rawCatalog ?? buildPlayerCatalogSnapshot());
    const derivedStats = derivedStatsRaw ?? buildDerivedStats(season);
    const savedAt =
      typeof metadataRaw.savedAt === 'string' && metadataRaw.savedAt.length > 0
        ? metadataRaw.savedAt
        : new Date().toISOString();

    const migratedMetaNoCheck: Omit<PortableSaveMetadata, 'checksumSha256'> = {
      format: PORTABLE_SAVE_FORMAT,
      schemaVersion: PORTABLE_SAVE_SCHEMA_VERSION,
      appVersion:
        typeof metadataRaw.appVersion === 'string' ? metadataRaw.appVersion : PORTABLE_APP_VERSION,
      catalogVersion: PORTABLE_CATALOG_VERSION,
      saveId:
        typeof metadataRaw.saveId === 'string' && UUID_REGEX.test(metadataRaw.saveId)
          ? metadataRaw.saveId
          : crypto.randomUUID(),
      gameName:
        typeof metadataRaw.gameName === 'string' && metadataRaw.gameName.trim().length > 0
          ? metadataRaw.gameName
          : stageInfo.gameName,
      originalAuctionId: auction?.id ?? season?.sourceAuctionId ?? null,
      originalSeasonId: season?.id ?? null,
      activeFixtureId: activeFixture?.id ?? null,
      activeRouteHint:
        typeof metadataRaw.activeRouteHint === 'string' ? metadataRaw.activeRouteHint : null,
      savedAt,
      stage: stageInfo.stage,
      stageLabel: stageInfo.stageLabel,
      currentAuctionSet: stageInfo.currentAuctionSet,
      currentAuctionLot: stageInfo.currentAuctionLot,
      currentMatchNumber: stageInfo.currentMatchNumber
    };

    const migratedSave: PortableGameSaveFile = {
      metadata: {
        ...migratedMetaNoCheck,
        checksumSha256: computePortableSaveChecksum({
          metadata: migratedMetaNoCheck,
          playerCatalog,
          auction,
          season,
          derivedStats
        })
      },
      playerCatalog,
      auction,
      season,
      derivedStats
    };
    validatePortableSaveIntegrity(migratedSave, { alreadyNormalized: true });
    return {
      save: migratedSave,
      migratedFromVersion,
      migrationNotes,
      checksumVerified
    };
  }

  // V2 strict checksum + structural verification (verify wire payload before normalization/migration)
  const rawCatalog = raw.playerCatalog as PortableSavePlayerCatalogSnapshot | undefined;
  if (!rawCatalog || typeof rawCatalog !== 'object') {
    throw new Error('Corrupted v2 save file: missing playerCatalog.');
  }
  const rawDerivedStats = (raw.derivedStats as PortableSaveDerivedStats | null | undefined) ?? null;
  const providedChecksum = metadataRaw.checksumSha256;
  if (typeof providedChecksum !== 'string' || providedChecksum.length !== 64) {
    throw new Error('Corrupted v2 save file: missing or malformed integrity checksum.');
  }
  const rawAuction = (raw.auction as AuctionState | null | undefined) ?? null;
  const rawSeason = (raw.season as SeasonSnapshot | null | undefined) ?? null;
  const expectedChecksum = computePortableSaveChecksum({
    metadata: metadataRaw as Omit<PortableSaveMetadata, 'checksumSha256'> & { checksumSha256?: string },
    playerCatalog: rawCatalog,
    auction: rawAuction,
    season: rawSeason,
    derivedStats: rawDerivedStats
  });
  if (expectedChecksum !== providedChecksum) {
    throw new Error(
      'Save file integrity verification failed (checksum mismatch). The file may be corrupted or modified.'
    );
  }
  checksumVerified = true;

  const inventory = collectSaveIdentityInventory(rawAuction, rawSeason, rawDerivedStats);
  const catalogPlan = buildCatalogMigrationPlan(rawCatalog, inventory);
  const shouldClone = cloneEntities || catalogPlan.needsMutation;

  const auction = rawAuction
    ? validateImportedAuctionPayload(rawAuction, {
        clone: shouldClone,
        hydrateEnrichment: false,
        validatePlayerCatalogIds: false
      })
    : null;
  const season = rawSeason
    ? validateImportedSeasonPayload(rawSeason, {
        clone: shouldClone,
        hydrateEnrichment: false,
        validatePlayerCatalogIds: false
      })
    : null;
  const derivedStats = rawDerivedStats
    ? shouldClone
      ? structuredClone(rawDerivedStats)
      : rawDerivedStats
    : null;

  if (catalogPlan.needsMutation) {
    applyCatalogMigrationPlan(auction, season, derivedStats, catalogPlan);
  }
  migrationNotes.push(...catalogPlan.migrationNotes);

  const nextCatalog = catalogPlan.updateCatalogHeader
    ? buildPlayerCatalogSnapshot()
    : rawCatalog;

  let nextMetadata = metadataRaw as unknown as PortableSaveMetadata;
  if (catalogPlan.updateCatalogHeader) {
    const metaWithoutCheck: Omit<PortableSaveMetadata, 'checksumSha256'> = {
      ...(metadataRaw as unknown as PortableSaveMetadata),
      catalogVersion: PORTABLE_CATALOG_VERSION
    };
    delete (metaWithoutCheck as { checksumSha256?: string }).checksumSha256;
    nextMetadata = {
      ...metaWithoutCheck,
      checksumSha256: computePortableSaveChecksum({
        metadata: metaWithoutCheck,
        playerCatalog: nextCatalog,
        auction,
        season,
        derivedStats
      })
    };
  }

  const saveFile: PortableGameSaveFile = {
    metadata: nextMetadata,
    playerCatalog: nextCatalog,
    auction,
    season,
    derivedStats
  };

  validatePortableSaveIntegrity(saveFile, { alreadyNormalized: true });
  return {
    save: saveFile,
    migratedFromVersion: null,
    migrationNotes,
    checksumVerified
  };
}

export function buildPortableSavePreview(
  parsed: ParsedPortableSaveResult,
  existing: { existingAuction: AuctionState | null; existingSeason: SeasonSnapshot | null }
): PortableSavePreview {
  const { save, migratedFromVersion, migrationNotes, checksumVerified } = parsed;
  const a = save.auction;
  const s = save.season;
  const activeFixture = findRelevantActiveFixture(s, save.metadata.activeFixtureId);

  let liveMatchSummary: PortableSavePreview['liveMatchSummary'] = null;
  if (activeFixture?.matchState) {
    const ms = activeFixture.matchState;
    const activeRound = getActiveSuperOverRound(ms);
    const inn = getActiveInnings(ms) ?? ms.innings[0];
    const scoreLine = inn
      ? activeRound
        ? `SO #${activeRound.roundNumber} · ${inn.battingFranchise} ${inn.runs}/${inn.wickets} (${formatOversFromBalls(inn.legalBalls)} ov)`
        : `${inn.battingFranchise} ${inn.runs}/${inn.wickets} (${formatOversFromBalls(inn.legalBalls)} ov)`
      : 'Match Ready';
    liveMatchSummary = {
      fixtureId: activeFixture.id,
      matchNumber: activeFixture.matchNumber,
      title: `${activeFixture.homeFranchise} vs ${activeFixture.awayFranchise}`,
      phase: ms.phase,
      scoreLine,
      pendingDecisionType: ms.pendingDecision?.type ?? null
    };
  }

  return {
    valid: true,
    migratedFromVersion,
    migrationNotes,
    checksumVerified,
    gameName: save.metadata.gameName,
    savedAt: save.metadata.savedAt,
    saveId: save.metadata.saveId,
    originalAuctionId: save.metadata.originalAuctionId,
    originalSeasonId: save.metadata.originalSeasonId,
    activeFixtureId: save.metadata.activeFixtureId ?? activeFixture?.id ?? null,
    stage: save.metadata.stage,
    stageLabel: save.metadata.stageLabel,
    hasAuction: Boolean(a),
    hasSeason: Boolean(s),
    hasActiveMatch: Boolean(liveMatchSummary && activeFixture?.status === 'IN_PROGRESS'),
    auctionSummary: a
      ? {
          auctionName: a.config.auctionName,
          phase: a.phase,
          lotNumber: a.lotNumber,
          totalLots: a.queuePlayerIds.length,
          currentSet:
            a.currentPlayer?.eligibility.auctionSet ??
            a.setTransition?.completedSetName ??
            save.metadata.currentAuctionSet,
          userFranchise: a.config.userFranchise
        }
      : null,
    seasonSummary: s
      ? {
          tournamentName: s.tournamentConfig.tournamentName,
          tournamentStage: s.tournamentStage,
          completedMatches: s.fixtures.filter((f) => f.status === 'COMPLETED').length,
          totalMatches: s.fixtures.length,
          userFranchise: s.userFranchise,
          champion: s.champion ?? null
        }
      : null,
    liveMatchSummary,
    existingConflict: {
      auctionExists: Boolean(existing.existingAuction),
      existingAuctionName: existing.existingAuction?.config.auctionName ?? null,
      seasonExists: Boolean(existing.existingSeason),
      existingSeasonName: existing.existingSeason?.tournamentConfig.tournamentName ?? null
    },
    verificationSummary: (() => {
      const sourceFranchises = s?.franchises ?? a?.franchises ?? null;
      const franchiseSquadCounts = FRANCHISES.map((f) => ({
        code: f.code,
        squadCount: sourceFranchises?.[f.code]?.squad.length ?? 0
      }));
      const totalOwnedPlayersCount = franchiseSquadCounts.reduce(
        (sum, row) => sum + row.squadCount,
        0
      );
      let standingsSummary: NonNullable<PortableSavePreview['verificationSummary']>['standingsSummary'] =
        null;
      let orangeCap: NonNullable<PortableSavePreview['verificationSummary']>['orangeCap'] = null;
      let purpleCap: NonNullable<PortableSavePreview['verificationSummary']>['purpleCap'] = null;

      if (s) {
        const computedStandings = computeStandingsTable(s);
        standingsSummary = computedStandings.map((row) => ({
          code: row.franchiseCode,
          played: row.played,
          points: row.points,
          nrr: row.netRunRate
        }));
        const leaders = computeTournamentLeaders(s);
        const topBat = leaders.topBatters[0];
        if (topBat) {
          orangeCap = {
            playerName: topBat.playerName,
            teamCode: topBat.franchiseCode,
            runs: topBat.runs
          };
        }
        const topBowl = leaders.topBowlers[0];
        if (topBowl) {
          purpleCap = {
            playerName: topBowl.playerName,
            teamCode: topBowl.franchiseCode,
            wickets: topBowl.wickets
          };
        }
      }

      const pendingDecision = activeFixture?.matchState?.pendingDecision ?? null;
      return {
        auctionCompleted: a ? a.phase === 'COMPLETED' : null,
        soldPlayersCount: a ? a.soldPlayers.length : null,
        totalOwnedPlayersCount,
        franchiseSquadCounts,
        standingsSummary,
        orangeCap,
        purpleCap,
        pendingDecisionType: pendingDecision?.type ?? null,
        pendingDecisionTeam: pendingDecision?.teamCode ?? null
      };
    })()
  };
}

export function prepareRestoredEntities(
  parsed: ParsedPortableSaveResult,
  mode: PortableSaveRestoreMode,
  confirmReplace: boolean,
  options?: { mutateInPlace?: boolean }
): {
  auction: AuctionState | null;
  season: SeasonSnapshot | null;
  activeFixtureId: string | null;
  stage: PortableGameStage;
} {
  if (mode === 'REPLACE_EXISTING' && !confirmReplace) {
    throw new Error(
      'Replacing an existing game requires explicit confirmation. Choose "Restore as New Game" or confirm replacement.'
    );
  }

  const mutateInPlace = options?.mutateInPlace === true;
  const auction = parsed.save.auction
    ? mutateInPlace
      ? parsed.save.auction
      : structuredClone(parsed.save.auction)
    : null;
  const season = parsed.save.season
    ? mutateInPlace
      ? parsed.save.season
      : structuredClone(parsed.save.season)
    : null;

  if (mode === 'NEW_GAME') {
    const now = new Date().toISOString();
    const newAuctionId = auction ? crypto.randomUUID() : season ? crypto.randomUUID() : null;
    if (auction && newAuctionId) {
      auction.id = newAuctionId;
      auction.updatedAt = now;
      auction.stateVersion = (auction.stateVersion ?? 0) + 1;
    }
    if (season) {
      season.id = crypto.randomUUID();
      season.sourceAuctionId = newAuctionId ?? season.sourceAuctionId;
      season.updatedAt = now;
      for (const fx of season.fixtures) {
        if (fx.matchState) {
          fx.matchState.seasonId = season.id;
        }
      }
    }
  } else {
    const now = new Date().toISOString();
    if (auction) {
      auction.updatedAt = now;
      auction.stateVersion = (auction.stateVersion ?? 0) + 1;
    }
    if (season) {
      season.updatedAt = now;
    }
  }

  if (auction) {
    hydrateAuctionCareerEnrichment(auction);
  }
  if (season) {
    hydrateSeasonCareerEnrichment(season);
  }

  return {
    auction,
    season,
    activeFixtureId: parsed.save.metadata.activeFixtureId ?? null,
    stage: parsed.save.metadata.stage
  };
}
