import crypto from 'node:crypto';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../data/franchises.ts';
import { PLAYER_BY_ID, PLAYER_PROFILES, SET_ORDER } from '../data/players.ts';
import { formatOversFromBalls } from '../engine/cricketMatchEngine.ts';
import { computeStandingsTable, computeTournamentLeaders } from '../engine/tournamentStatsEngine.ts';
import type {
  AuctionLifecyclePhase,
  AuctionState,
  FranchiseCode,
  PortableGameSaveFile,
  PortableGameStage,
  PortableSaveDerivedStats,
  PortableSaveMetadata,
  PortableSavePlayerCatalogSnapshot,
  PortableSavePreview,
  PortableSaveRestoreMode,
  SeasonSnapshot,
  TournamentFixture
} from '../shared/types.ts';
import { validateImportedAuctionPayload, validateImportedSeasonPayload } from './persistence.ts';

export const PORTABLE_SAVE_FORMAT = 'ipl-franchise-portable-save' as const;
export const PORTABLE_SAVE_SCHEMA_VERSION = 2;
export const PORTABLE_APP_VERSION = '2.0.0';
export const PORTABLE_CATALOG_VERSION = `ipl-pool-v2-${PLAYER_PROFILES.length}p-${SET_ORDER.length}s`;
export const PORTABLE_SAVE_MAX_BYTES = 30 * 1024 * 1024; // 30 MiB (31,457,280 bytes)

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
  const auction = input.auction ? validateImportedAuctionPayload(input.auction) : null;
  const season = input.season ? validateImportedSeasonPayload(input.season) : null;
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

  // Validate Auction State
  if (save.auction) {
    const a = options?.alreadyNormalized
      ? save.auction
      : validateImportedAuctionPayload(save.auction, { clone: false });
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
    for (const pid of a.queuePlayerIds) {
      if (typeof pid !== 'string' || pid.length === 0) {
        throw new Error('Corrupted auction queue contains invalid player ID.');
      }
      if (seenQueueIds.has(pid)) {
        throw new Error(`Duplicate player "${pid}" detected in auction queue.`);
      }
      if (!(pid in PLAYER_BY_ID)) {
        throw new Error(`Auction queue references missing/incompatible player "${pid}".`);
      }
      seenQueueIds.add(pid);
    }

    if (a.currentPlayer && !(a.currentPlayer.id in PLAYER_BY_ID)) {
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
        if (!(p.playerId in PLAYER_BY_ID)) {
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
      if (!soldPlayerId || !(soldPlayerId in PLAYER_BY_ID)) {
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
      : validateImportedSeasonPayload(save.season, { clone: false });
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
        if (!(p.playerId in PLAYER_BY_ID)) {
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
      auction = validateImportedAuctionPayload(raw, { clone: cloneEntities });
    } else if (raw.kind === 'SEASON') {
      season = validateImportedSeasonPayload(raw, { clone: cloneEntities });
    } else {
      throw new Error('Unsupported legacy backup kind: expected AUCTION or SEASON.');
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
    const auction = raw.auction
      ? validateImportedAuctionPayload(raw.auction, { clone: cloneEntities })
      : null;
    const season = raw.season
      ? validateImportedSeasonPayload(raw.season, { clone: cloneEntities })
      : null;
    // V1 portable save migration to V2
    migratedFromVersion = 1;
    migrationNotes.push(
      'Migrated Portable Save schema v1 to v2 (reconstructed playerCatalog & derivedStats safely).'
    );
    if (typeof metadataRaw.checksumSha256 === 'string' && metadataRaw.checksumSha256.length === 64) {
      const expectedV1 = computePortableSaveChecksum({
        metadata: metadataRaw as Omit<PortableSaveMetadata, 'checksumSha256'> & {
          checksumSha256?: string;
        },
        playerCatalog:
          (raw.playerCatalog as PortableSavePlayerCatalogSnapshot) ?? buildPlayerCatalogSnapshot(),
        auction: (raw.auction as AuctionState | null) ?? null,
        season: (raw.season as SeasonSnapshot | null) ?? null,
        derivedStats: (raw.derivedStats as PortableSaveDerivedStats | null) ?? null
      });
      if (expectedV1 !== metadataRaw.checksumSha256) {
        throw new Error(
          'Save file integrity verification failed (checksum mismatch). The file may be corrupted or modified.'
        );
      }
      checksumVerified = true;
    }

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
    const playerCatalog =
      (raw.playerCatalog as PortableSavePlayerCatalogSnapshot | undefined) ??
      buildPlayerCatalogSnapshot();
    const derivedStats =
      (raw.derivedStats as PortableSaveDerivedStats | null | undefined) ?? buildDerivedStats(season);
    const savedAt =
      typeof metadataRaw.savedAt === 'string' && metadataRaw.savedAt.length > 0
        ? metadataRaw.savedAt
        : new Date().toISOString();

    const migratedMetaNoCheck: Omit<PortableSaveMetadata, 'checksumSha256'> = {
      format: PORTABLE_SAVE_FORMAT,
      schemaVersion: PORTABLE_SAVE_SCHEMA_VERSION,
      appVersion:
        typeof metadataRaw.appVersion === 'string' ? metadataRaw.appVersion : PORTABLE_APP_VERSION,
      catalogVersion:
        typeof metadataRaw.catalogVersion === 'string'
          ? metadataRaw.catalogVersion
          : PORTABLE_CATALOG_VERSION,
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

  // V2 strict checksum + structural verification (verify wire payload before normalization)
  const playerCatalog = raw.playerCatalog as PortableSavePlayerCatalogSnapshot | undefined;
  if (!playerCatalog || typeof playerCatalog !== 'object') {
    throw new Error('Corrupted v2 save file: missing playerCatalog.');
  }
  const derivedStats = (raw.derivedStats as PortableSaveDerivedStats | null | undefined) ?? null;
  const providedChecksum = metadataRaw.checksumSha256;
  if (typeof providedChecksum !== 'string' || providedChecksum.length !== 64) {
    throw new Error('Corrupted v2 save file: missing or malformed integrity checksum.');
  }
  const rawAuction = (raw.auction as AuctionState | null | undefined) ?? null;
  const rawSeason = (raw.season as SeasonSnapshot | null | undefined) ?? null;
  const expectedChecksum = computePortableSaveChecksum({
    metadata: metadataRaw as Omit<PortableSaveMetadata, 'checksumSha256'> & { checksumSha256?: string },
    playerCatalog,
    auction: rawAuction,
    season: rawSeason,
    derivedStats
  });
  if (expectedChecksum !== providedChecksum) {
    throw new Error(
      'Save file integrity verification failed (checksum mismatch). The file may be corrupted or modified.'
    );
  }
  checksumVerified = true;

  const auction = rawAuction
    ? validateImportedAuctionPayload(rawAuction, { clone: cloneEntities })
    : null;
  const season = rawSeason
    ? validateImportedSeasonPayload(rawSeason, { clone: cloneEntities })
    : null;

  const saveFile: PortableGameSaveFile = {
    metadata: metadataRaw as unknown as PortableSaveMetadata,
    playerCatalog,
    auction,
    season,
    derivedStats
  };

  validatePortableSaveIntegrity(saveFile, { alreadyNormalized: true });
  return {
    save: saveFile,
    migratedFromVersion: null,
    migrationNotes: [],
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
    const innIdx = Math.max(0, ms.currentInningsIndex);
    const inn = ms.innings[innIdx] ?? ms.innings[0];
    const scoreLine = inn
      ? `${inn.battingFranchise} ${inn.runs}/${inn.wickets} (${formatOversFromBalls(inn.legalBalls)} ov)`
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
    }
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

  return {
    auction,
    season,
    activeFixtureId: parsed.save.metadata.activeFixtureId ?? null,
    stage: parsed.save.metadata.stage
  };
}
