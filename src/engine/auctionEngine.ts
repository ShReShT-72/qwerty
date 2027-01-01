import crypto from 'node:crypto';
import type {
  AcquiredPlayer,
  AuctionConfig,
  AuctionPlayer,
  AuctionResultsReport,
  AuctionSet,
  AuctionSetTransitionState,
  AuctionState,
  BidLogEntry,
  FranchiseCode,
  FranchiseResultSummary,
  FranchiseState
} from '../shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../data/franchises.ts';
import { getCatalogPlayersForMode, SET_ORDER } from '../data/players.ts';
import { VENUE_BY_ID } from '../data/venues.ts';
import {
  BID_EXTENSION_SECONDS,
  canFranchiseBid,
  computeExtendedCountdownSeconds,
  formatLakhs,
  getCountdownSecondsForSpeed,
  getDefaultAuctionConfig,
  getNextBidAmountLakhs
} from './rules.ts';
import {
  analyzeSquad,
  getSpinStyleCategory,
  getSquadAdvancedComposition,
  getSquadCompositionRequirements,
  getSquadRoleCounts,
  isGenuineSpinOption
} from './squadOptimizer.ts';
import {
  computeFairMarketValueLakhs,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs,
  createValuationEvalContext,
  getFranchiseMarqueeRemainingCapLakhs
} from './valuation.ts';
import {
  determineDynamicMode,
  evaluateFranchiseForLot,
  selectNextAIBidder
} from './aiAgents.ts';

const MAX_CACHED_PLAYER_MAPS = 16;
const playerMapCache = new Map<string, Map<string, AuctionPlayer>>();

function getPlayerMapCacheKey(config: AuctionConfig): string {
  if (!config.venueImpactEnabled) {
    return `${config.mode}|venue:off`;
  }
  const c = config.simulatedConditions;
  return `${config.mode}|venue:${config.activeVenueId}|${c.enabled ? 1 : 0}|${c.temperatureC}|${c.humidityPct}|${c.rainProbabilityPct}|${c.dewFactor}|${c.windKph}|${c.cloudCoverPct}`;
}

export function invalidateAuctionPlayerMapCache(): void {
  playerMapCache.clear();
}

function buildAuctionPlayerMap(config: AuctionConfig): Map<string, AuctionPlayer> {
  const key = getPlayerMapCacheKey(config);
  const cached = playerMapCache.get(key);
  if (cached) {
    // Refresh insertion order for simple LRU eviction
    playerMapCache.delete(key);
    playerMapCache.set(key, cached);
    return cached;
  }

  const venue = VENUE_BY_ID[config.activeVenueId];
  const baseList = getCatalogPlayersForMode(config.mode);
  const map = new Map<string, AuctionPlayer>();

  for (const p of baseList) {
    const salaryCapLakhs = computePlayerSalaryCapLakhs(p, p.eligibility);
    const urgentSalaryCapLakhs = computePlayerUrgentSalaryCapLakhs(p, p.eligibility);
    const fmv = computeFairMarketValueLakhs(
      p,
      p.eligibility,
      config.venueImpactEnabled ? venue : undefined,
      config.venueImpactEnabled ? config.simulatedConditions : undefined
    );
    map.set(p.id, { ...p, salaryCapLakhs, urgentSalaryCapLakhs, fairMarketValueLakhs: fmv });
  }

  if (playerMapCache.size >= MAX_CACHED_PLAYER_MAPS) {
    const oldestKey = playerMapCache.keys().next().value;
    if (oldestKey !== undefined) {
      playerMapCache.delete(oldestKey);
    }
  }
  playerMapCache.set(key, map);
  return map;
}

function createLogEntry(
  lotNumber: number,
  playerId: string,
  playerName: string,
  type: BidLogEntry['type'],
  franchiseCode: FranchiseCode | null,
  amountLakhs: number | null,
  message: string,
  timestampIso?: string
): BidLogEntry {
  return {
    id: crypto.randomUUID(),
    lotNumber,
    playerId,
    playerName,
    type,
    franchiseCode,
    amountLakhs,
    message,
    timestamp: timestampIso ?? new Date().toISOString()
  };
}

const COMPACT_CORE_SETS = new Set([
  'Marquee Set 1',
  'Set 1',
  'Set 2',
  'Set 3',
  'Set 4',
  'Set 5',
  'BA1',
  'AL1',
  'WK1',
  'FA1',
  'SP1'
]);

const STARTERS_SETS = new Set([
  'Marquee Set 1',
  'Set 1',
  'Set 2',
  'Set 3',
  'Set 4',
  'Set 5',
  'Set 6',
  'BA1',
  'AL1',
  'WK1',
  'FA1',
  'SP1',
  'UBA1',
  'UAL1',
  'UWK1',
  'UFA1',
  'USP1',
  'BA2',
  'AL2',
  'WK2',
  'FA2',
  'SP2'
]);

function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildQueueForPreset(
  playerMap: Map<string, AuctionPlayer>,
  config: AuctionConfig,
  seed: number
): string[] {
  const all = Array.from(playerMap.values());
  const minNeededTotal = Math.min(all.length, config.minSquadSize * 10 + 50);
  const minDomesticBudgetNeeded = Math.max(0, config.minSquadSize * 5);

  const padSelection = (base: AuctionPlayer[]): AuctionPlayer[] => {
    const selectedSet = new Set(base.map((p) => p.id));
    const currentDomesticBudget = base.filter(
      (p) => !p.isOverseas && p.eligibility.basePriceLakhs <= 30
    ).length;
    const needBudget = Math.max(0, minDomesticBudgetNeeded - currentDomesticBudget);

    const buckets: Record<number, AuctionPlayer[]> = { 0: [], 1: [], 2: [], 3: [], 4: [] };
    const roleBucketIdx = (role: AuctionPlayer['role']): number => {
      switch (role) {
        case 'Wicketkeeper Batter':
          return 0;
        case 'Batter':
          return 1;
        case 'Fast Bowler':
          return 2;
        case 'Spin Bowler':
          return 3;
        default:
          return 4;
      }
    };
    for (const p of all) {
      if (!selectedSet.has(p.id) && !p.isOverseas && p.eligibility.basePriceLakhs <= 30) {
        buckets[roleBucketIdx(p.role)].push(p);
      }
    }
    const remainingDomesticBudget: AuctionPlayer[] = [];
    const cursors = [0, 0, 0, 0, 0];
    while (remainingDomesticBudget.length < needBudget) {
      let pushed = false;
      for (let b = 0; b < 5; b++) {
        if (cursors[b] < buckets[b].length && remainingDomesticBudget.length < needBudget) {
          remainingDomesticBudget.push(buckets[b][cursors[b]++]);
          pushed = true;
        }
      }
      if (!pushed) break;
    }
    const result = [...base];

    for (const p of remainingDomesticBudget) {
      result.push(p);
      selectedSet.add(p.id);
    }

    // Ensure every preset (COMPACT, STARTERS) carries sufficient role supply for all 10 franchises
    const roleFloors: Array<{ role: AuctionPlayer['role']; minCount: number }> = [
      { role: 'Wicketkeeper Batter', minCount: 52 },
      { role: 'Batter', minCount: 76 },
      { role: 'Batting All-rounder', minCount: 36 },
      { role: 'Bowling All-rounder', minCount: 44 },
      { role: 'Fast Bowler', minCount: 68 },
      { role: 'Spin Bowler', minCount: 38 }
    ];
    for (const floor of roleFloors) {
      let currentCount = result.filter((p) => p.role === floor.role).length;
      if (currentCount >= floor.minCount) continue;
      const extras = all
        .filter((p) => !selectedSet.has(p.id) && p.role === floor.role)
        .sort((a, b) => {
          if (a.isOverseas !== b.isOverseas) return a.isOverseas ? 1 : -1;
          return a.eligibility.basePriceLakhs - b.eligibility.basePriceLakhs;
        });
      for (const p of extras) {
        if (currentCount >= floor.minCount) break;
        result.push(p);
        selectedSet.add(p.id);
        currentCount++;
      }
    }

    // Ensure every preset carries enough overseas supply for all 10 franchises to reach selected maxOverseas
    const targetLeagueOsSupply = Math.min(
      all.filter((p) => p.isOverseas).length,
      config.maxOverseas * 10 + 10
    );
    let currentOsCount = result.filter((p) => p.isOverseas).length;
    if (currentOsCount < targetLeagueOsSupply) {
      const extraOs = all
        .filter((p) => !selectedSet.has(p.id) && p.isOverseas)
        .sort((a, b) => a.eligibility.basePriceLakhs - b.eligibility.basePriceLakhs);
      for (const p of extraOs) {
        if (currentOsCount >= targetLeagueOsSupply) break;
        result.push(p);
        selectedSet.add(p.id);
        currentOsCount++;
      }
    }

    if (result.length < minNeededTotal) {
      const remaining = all.filter((p) => !selectedSet.has(p.id));
      for (const p of remaining.slice(0, minNeededTotal - result.length)) {
        result.push(p);
        selectedSet.add(p.id);
      }
    }

    return result;
  };

  let selected: AuctionPlayer[];
  if (config.poolPreset === 'COMPACT') {
    const core = all.filter((p) => COMPACT_CORE_SETS.has(p.eligibility.auctionSet));
    selected = padSelection(core);
  } else if (config.poolPreset === 'STARTERS') {
    const starters = all.filter((p) => STARTERS_SETS.has(p.eligibility.auctionSet));
    selected = padSelection(starters);
  } else {
    selected = all;
  }

  // Strictly follow ordered sets, while randomizing player sequence under the hammer within each set
  const selectedIds = new Set(selected.map((p) => p.id));
  const rng = createSeededRng(seed);
  const queue: string[] = [];
  for (const setName of SET_ORDER) {
    const setPlayerIds = all
      .filter((p) => selectedIds.has(p.id) && p.eligibility.auctionSet === setName)
      .map((p) => p.id);
    for (let i = setPlayerIds.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [setPlayerIds[i], setPlayerIds[j]] = [setPlayerIds[j], setPlayerIds[i]];
    }
    queue.push(...setPlayerIds);
  }

  return queue;
}

export function getCatalogPresetCounts(minSquadSize = 24): {
  FULL: number;
  STARTERS: number;
  COMPACT: number;
} {
  const baseConfig = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
  baseConfig.minSquadSize = minSquadSize;
  const playerMap = buildAuctionPlayerMap(baseConfig);
  return {
    FULL: buildQueueForPreset(playerMap, { ...baseConfig, poolPreset: 'FULL' }, 1).length,
    STARTERS: buildQueueForPreset(playerMap, { ...baseConfig, poolPreset: 'STARTERS' }, 1).length,
    COMPACT: buildQueueForPreset(playerMap, { ...baseConfig, poolPreset: 'COMPACT' }, 1).length
  };
}

interface OrderedSetSegment {
  setNumber: number;
  setName: AuctionSet;
  startIndex: number;
  endIndex: number;
  playerIds: string[];
}

export function getSetCategoryLabel(setName: AuctionSet): string {
  if (setName === 'Marquee Set 1') return 'Marquee Players';
  if (/^Set [1-6]$/.test(setName)) {
    if (setName === 'Set 6') return 'Capped Indian Utility Pool';
    return setName === 'Set 5' || setName === 'Set 4'
      ? 'Emerging & Utility All-Phase Pool'
      : 'Core Capped All-Phase Pool';
  }
  if (/^UBA\d+$/.test(setName)) return 'Uncapped Batters';
  if (/^UAL\d+$/.test(setName)) return 'Uncapped All-rounders';
  if (/^UWK\d+$/.test(setName)) return 'Uncapped Wicketkeepers';
  if (/^UFA\d+$/.test(setName)) return 'Uncapped Fast Bowlers';
  if (/^USP\d+$/.test(setName)) return 'Uncapped Spin Bowlers';
  if (/^BA\d+$/.test(setName)) return 'Capped Batters';
  if (/^AL\d+$/.test(setName)) return 'Capped All-rounders';
  if (/^WK\d+$/.test(setName)) return 'Capped Wicketkeepers';
  if (/^FA\d+$/.test(setName)) return 'Capped Fast Bowlers';
  if (/^SP\d+$/.test(setName)) return 'Capped Spin Bowlers';
  return 'Auction Pool Set';
}

function computeOrderedSetSegments(
  queuePlayerIds: string[],
  playerMap: Map<string, AuctionPlayer>
): OrderedSetSegment[] {
  const segments: OrderedSetSegment[] = [];
  for (let i = 0; i < queuePlayerIds.length; i++) {
    const player = playerMap.get(queuePlayerIds[i]);
    if (!player) continue;
    const setName = player.eligibility.auctionSet;
    const prev = segments[segments.length - 1];
    if (prev && prev.setName === setName) {
      prev.endIndex = i;
      prev.playerIds.push(player.id);
    } else {
      segments.push({
        setNumber: segments.length + 1,
        setName,
        startIndex: i,
        endIndex: i,
        playerIds: [player.id]
      });
    }
  }
  return segments;
}

function buildSetTransitionState(
  state: AuctionState,
  playerMap: Map<string, AuctionPlayer>,
  completionReason: 'SET_EXHAUSTED' | 'ALL_SQUADS_FULL',
  nextIndex: number | null
): AuctionSetTransitionState {
  const segments = computeOrderedSetSegments(state.queuePlayerIds, playerMap);
  const currentIdx = Math.max(0, Math.min(state.currentPlayerIndex, state.queuePlayerIds.length - 1));
  const completedSegment =
    segments.find((seg) => currentIdx >= seg.startIndex && currentIdx <= seg.endIndex) ??
    segments[segments.length - 1];

  const completedSetIds = new Set(completedSegment ? completedSegment.playerIds : []);
  const soldInSet = state.soldPlayers.filter((s) => completedSetIds.has(s.player.id));
  const unsoldInSetCount = state.unsoldPlayerIds.filter((id) => completedSetIds.has(id)).length;
  const totalSpentLakhs = soldInSet.reduce((sum, s) => sum + s.priceLakhs, 0);

  const topSale = [...soldInSet].sort((a, b) => b.priceLakhs - a.priceLakhs)[0] ?? null;

  const isFinalSet = nextIndex === null || completionReason === 'ALL_SQUADS_FULL';
  const nextSegment =
    !isFinalSet && nextIndex !== null
      ? segments.find((seg) => nextIndex >= seg.startIndex && nextIndex <= seg.endIndex) ?? null
      : null;

  const nextSetPreviewPlayers = nextSegment
    ? nextSegment.playerIds
        .slice(0, 6)
        .map((id) => playerMap.get(id))
        .filter((p): p is AuctionPlayer => Boolean(p))
        .map((p) => ({
          playerId: p.id,
          name: p.name,
          role: p.role,
          nationality: p.nationality,
          isOverseas: p.isOverseas,
          basePriceLakhs: p.eligibility.basePriceLakhs
        }))
    : [];

  return {
    id: crypto.randomUUID(),
    completedSetNumber: completedSegment ? completedSegment.setNumber : Math.max(1, segments.length),
    totalSets: Math.max(1, segments.length),
    completedSetName: completedSegment ? completedSegment.setName : 'Final Set',
    completedSetCategory: completedSegment
      ? getSetCategoryLabel(completedSegment.setName)
      : 'Auction Set',
    playersProcessedCount: soldInSet.length + unsoldInSetCount,
    playersTotalInSet: completedSegment ? completedSegment.playerIds.length : 0,
    playersSoldCount: soldInSet.length,
    playersUnsoldCount: unsoldInSetCount,
    totalSpentLakhs,
    highestSale: topSale
      ? {
          playerName: topSale.player.name,
          franchiseCode: topSale.franchiseCode,
          priceLakhs: topSale.priceLakhs
        }
      : null,
    isFinalSet: isFinalSet || !nextSegment,
    completionReason,
    nextSetNumber: !isFinalSet && nextSegment ? nextSegment.setNumber : null,
    nextSetName: !isFinalSet && nextSegment ? nextSegment.setName : null,
    nextSetCategory: !isFinalSet && nextSegment ? getSetCategoryLabel(nextSegment.setName) : null,
    nextSetPlayerCount: !isFinalSet && nextSegment ? nextSegment.playerIds.length : 0,
    nextSetPreviewPlayers,
    nextPlayerIndex: !isFinalSet && nextSegment ? nextIndex : null,
    enteredAt: new Date().toISOString()
  };
}

export function createInitialAuctionState(
  config: AuctionConfig,
  options?: { id?: string; seed?: number; allAI?: boolean }
): AuctionState {
  const id = options?.id ?? crypto.randomUUID();
  const seed = options?.seed ?? Math.floor(Math.random() * 900000) + 100000;
  const now = new Date().toISOString();

  const playerMap = buildAuctionPlayerMap(config);
  const queuePlayerIds = buildQueueForPreset(playerMap, config, seed);
  const firstPlayer = queuePlayerIds.length > 0 ? playerMap.get(queuePlayerIds[0]) ?? null : null;

  const franchises = {} as Record<FranchiseCode, FranchiseState>;
  const aiEvaluationsForLot = {} as AuctionState['aiEvaluationsForLot'];

  for (const f of FRANCHISES) {
    const isHuman = !options?.allAI && f.code === config.userFranchise;
    franchises[f.code] = {
      code: f.code,
      name: f.name,
      isHuman,
      purseRemainingLakhs: config.startingPurseLakhs,
      initialPurseLakhs: config.startingPurseLakhs,
      squad: [],
      withdrawnCurrentLot: false,
      passedCurrentLot: false,
      dynamicMode: 'BALANCED',
      lastDecision: null,
      analysis: analyzeSquad([], f.code, config)
    };
    aiEvaluationsForLot[f.code] = null;
  }

  const maxCountdownSeconds = getCountdownSecondsForSpeed(config.speed);

  const initialFeed: BidLogEntry[] = [];
  if (firstPlayer) {
    initialFeed.push(
      createLogEntry(
        1,
        firstPlayer.id,
        firstPlayer.name,
        'INTRO',
        null,
        firstPlayer.eligibility.basePriceLakhs,
        `Lot #1: ${firstPlayer.name} (${firstPlayer.role} · ${firstPlayer.nationality}) enters at base price ${formatLakhs(firstPlayer.eligibility.basePriceLakhs)}.`
      )
    );
  }

  const state: AuctionState = {
    id,
    createdAt: now,
    updatedAt: now,
    config,
    seed,
    phase: firstPlayer ? 'INTRO' : 'COMPLETED',
    phaseBeforePause: null,
    setTransition: null,
    lotNumber: firstPlayer ? 1 : 0,
    queuePlayerIds,
    currentPlayerIndex: 0,
    currentPlayer: firstPlayer,
    currentBidLakhs: firstPlayer ? firstPlayer.eligibility.basePriceLakhs : 0,
    highestBidder: null,
    hasActiveBid: false,
    countdownSeconds: maxCountdownSeconds,
    maxCountdownSeconds,
    stateVersion: 1,
    franchises,
    soldPlayers: [],
    unsoldPlayerIds: [],
    activityFeed: initialFeed,
    aiEvaluationsForLot
  };

  return state;
}

function touchAuctionState(state: AuctionState, timestampIso?: string): void {
  const prev =
    typeof state.stateVersion === 'number' && Number.isFinite(state.stateVersion)
      ? state.stateVersion
      : 0;
  state.stateVersion = prev + 1;
  state.updatedAt = timestampIso ?? new Date().toISOString();
}

interface RemainingPoolCacheEntry {
  queueRef: string[];
  queueLength: number;
  index: number;
  playerMap: Map<string, AuctionPlayer>;
  remaining: AuctionPlayer[];
}

const remainingPoolCache = new WeakMap<AuctionState, RemainingPoolCacheEntry>();

function getRemainingPoolPlayers(state: AuctionState, playerMap: Map<string, AuctionPlayer>): AuctionPlayer[] {
  const cached = remainingPoolCache.get(state);
  if (
    cached &&
    cached.queueRef === state.queuePlayerIds &&
    cached.queueLength === state.queuePlayerIds.length &&
    cached.index === state.currentPlayerIndex &&
    cached.playerMap === playerMap
  ) {
    return cached.remaining;
  }

  const remaining: AuctionPlayer[] = [];
  for (let i = state.currentPlayerIndex + 1; i < state.queuePlayerIds.length; i++) {
    const p = playerMap.get(state.queuePlayerIds[i]);
    if (p) remaining.push(p);
  }
  remainingPoolCache.set(state, {
    queueRef: state.queuePlayerIds,
    queueLength: state.queuePlayerIds.length,
    index: state.currentPlayerIndex,
    playerMap,
    remaining
  });
  return remaining;
}

function appendFeed(state: AuctionState, entry: BidLogEntry): void {
  state.activityFeed.unshift(entry);
  if (state.activityFeed.length > 80) {
    state.activityFeed.length = 80;
  }
}

function refreshDynamicModesAndEvaluations(
  state: AuctionState,
  playerMap: Map<string, AuctionPlayer>
): void {
  if (!state.currentPlayer) return;
  const remaining = getRemainingPoolPlayers(state, playerMap);
  let evalContext: ReturnType<typeof createValuationEvalContext> | undefined;

  for (const f of FRANCHISES) {
    const fState = state.franchises[f.code];
    fState.dynamicMode = determineDynamicMode(fState, state.config, remaining.length);
    if (!fState.isHuman) {
      if (!fState.withdrawnCurrentLot && state.highestBidder !== fState.code && !evalContext) {
        evalContext = createValuationEvalContext(state.franchises, state.config, remaining);
      }
      const ev = evaluateFranchiseForLot(
        fState,
        state.currentPlayer,
        state.franchises,
        remaining,
        state.config,
        state.currentBidLakhs,
        state.hasActiveBid,
        state.highestBidder,
        state.seed,
        state.lotNumber,
        state.countdownSeconds,
        state.maxCountdownSeconds,
        evalContext
      );
      state.aiEvaluationsForLot[f.code] = {
        action: ev.action,
        willingnessLakhs: ev.willingnessLakhs,
        reason: ev.reason
      };
      fState.lastDecision = {
        action: ev.action,
        reason: ev.reason,
        maxWillingnessLakhs: ev.willingnessLakhs,
        lotNumber: state.lotNumber
      };
      if (ev.action === 'WITHDRAW') {
        fState.withdrawnCurrentLot = true;
      } else if (ev.action === 'PASS') {
        fState.passedCurrentLot = true;
      }
    }
  }
}

export function startBiddingForCurrentLot(state: AuctionState): AuctionState {
  if (state.phase !== 'INTRO' || !state.currentPlayer) return state;
  const playerMap = buildAuctionPlayerMap(state.config);
  const maxSeconds =
    state.maxCountdownSeconds > 0
      ? state.maxCountdownSeconds
      : getCountdownSecondsForSpeed(state.config.speed);
  state.maxCountdownSeconds = maxSeconds;
  state.phase = 'BIDDING';
  state.countdownSeconds = maxSeconds;
  touchAuctionState(state);
  refreshDynamicModesAndEvaluations(state, playerMap);
  return state;
}

export function applyFranchiseBid(
  state: AuctionState,
  franchiseCode: FranchiseCode,
  isHumanAction: boolean,
  customReason?: string,
  options?: {
    expectedLotNumber?: number;
    expectedPlayerId?: string;
    bidAmountLakhs?: number;
  }
): { state: AuctionState; accepted: boolean; error?: string } {
  if (state.phase === 'INTRO') {
    startBiddingForCurrentLot(state);
  }

  if (state.phase === 'SET_TRANSITION') {
    return {
      state,
      accepted: false,
      error: 'Auction is paused between sets. Continue to the next set to resume bidding.'
    };
  }

  if (
    state.phase !== 'BIDDING' &&
    state.phase !== 'GOING_ONCE' &&
    state.phase !== 'GOING_TWICE'
  ) {
    return { state, accepted: false, error: 'Bidding is not currently active for this lot.' };
  }

  if (state.countdownSeconds <= 0) {
    return { state, accepted: false, error: 'Auction timer has expired for this lot.' };
  }

  const player = state.currentPlayer;
  if (!player) {
    return { state, accepted: false, error: 'No active player on the auction block.' };
  }

  if (
    options?.expectedLotNumber !== undefined &&
    options.expectedLotNumber !== state.lotNumber
  ) {
    return { state, accepted: false, error: 'Lot has already advanced; stale bid rejected.' };
  }

  if (
    options?.expectedPlayerId !== undefined &&
    options.expectedPlayerId !== player.id
  ) {
    return { state, accepted: false, error: 'Active player changed; stale bid rejected.' };
  }

  // Prevent duplicate sale
  const alreadySold = state.soldPlayers.some((s) => s.player.id === player.id);
  if (alreadySold) {
    return { state, accepted: false, error: 'Player has already been sold.' };
  }

  const franchise = state.franchises[franchiseCode];
  if (!franchise) {
    return { state, accepted: false, error: 'Invalid franchise.' };
  }

  if (isHumanAction && !franchise.isHuman) {
    return { state, accepted: false, error: 'Cannot place manual bids for an AI franchise.' };
  }

  const nextBid = getNextBidAmountLakhs(
    state.currentBidLakhs,
    player.eligibility.basePriceLakhs,
    state.hasActiveBid
  );

  if (options?.bidAmountLakhs !== undefined && options.bidAmountLakhs !== nextBid) {
    return {
      state,
      accepted: false,
      error: `Invalid or stale bid increment. Required next bid is ${formatLakhs(nextBid)}.`
    };
  }

  const check = canFranchiseBid(
    franchise,
    nextBid,
    player,
    state.config,
    state.highestBidder
  );

  if (!check.allowed) {
    return { state, accepted: false, error: check.reason };
  }

  // Accept bid transactionally and apply anti-sniping +3s timer extension capped at speed maximum
  const maxSeconds =
    state.maxCountdownSeconds > 0
      ? state.maxCountdownSeconds
      : getCountdownSecondsForSpeed(state.config.speed);
  state.maxCountdownSeconds = maxSeconds;
  state.currentBidLakhs = nextBid;
  state.highestBidder = franchiseCode;
  state.hasActiveBid = true;
  state.phase = 'BIDDING';
  state.countdownSeconds = computeExtendedCountdownSeconds(
    state.countdownSeconds,
    maxSeconds,
    BID_EXTENSION_SECONDS
  );
  franchise.passedCurrentLot = false;
  franchise.withdrawnCurrentLot = false;

  const reasonText =
    customReason ??
    (isHumanAction ? 'User franchise placed manual bid.' : 'AI bid placed.');

  franchise.lastDecision = {
    action: 'BID',
    reason: reasonText,
    maxWillingnessLakhs: isHumanAction ? null : nextBid,
    lotNumber: state.lotNumber
  };

  const nowIso = new Date().toISOString();
  appendFeed(
    state,
    createLogEntry(
      state.lotNumber,
      player.id,
      player.name,
      'BID',
      franchiseCode,
      nextBid,
      `${franchiseCode} bids ${formatLakhs(nextBid)} for ${player.name}.`,
      nowIso
    )
  );

  const playerMap = buildAuctionPlayerMap(state.config);
  refreshDynamicModesAndEvaluations(state, playerMap);
  touchAuctionState(state, nowIso);

  return { state, accepted: true };
}

export function applyHumanPassOrWithdraw(
  state: AuctionState,
  mode: 'PASS' | 'WITHDRAW'
): AuctionState {
  if (
    state.phase === 'SET_TRANSITION' ||
    state.phase === 'PAUSED' ||
    state.phase === 'COMPLETED'
  ) {
    return state;
  }
  const humanCode = state.config.userFranchise;
  const human = state.franchises[humanCode];
  if (!human || !state.currentPlayer) return state;

  if (state.highestBidder === humanCode) {
    return state;
  }

  if (mode === 'WITHDRAW') {
    human.withdrawnCurrentLot = true;
    human.passedCurrentLot = true;
    human.lastDecision = {
      action: 'WITHDRAW',
      reason: 'User withdrew from bidding on this lot.',
      maxWillingnessLakhs: null,
      lotNumber: state.lotNumber
    };
    appendFeed(
      state,
      createLogEntry(
        state.lotNumber,
        state.currentPlayer.id,
        state.currentPlayer.name,
        'WITHDRAW',
        humanCode,
        null,
        `${humanCode} (You) withdrew from ${state.currentPlayer.name}.`
      )
    );
  } else {
    human.passedCurrentLot = true;
    human.lastDecision = {
      action: 'PASS',
      reason: 'User passed at current price.',
      maxWillingnessLakhs: null,
      lotNumber: state.lotNumber
    };
  }

  touchAuctionState(state);
  return state;
}

export function finalizeCurrentLot(state: AuctionState): AuctionState {
  const player = state.currentPlayer;
  if (!player) return state;

  // Idempotency guard: ensure player cannot be sold or marked unsold twice
  if (
    state.phase === 'SOLD' ||
    state.phase === 'UNSOLD' ||
    state.soldPlayers.some((s) => s.player.id === player.id) ||
    state.unsoldPlayerIds.includes(player.id)
  ) {
    return state;
  }

  if (state.hasActiveBid && state.highestBidder) {
    const winnerCode = state.highestBidder;
    const winner = state.franchises[winnerCode];
    const finalPrice = state.currentBidLakhs;

    // Final safety assertion
    if (winner.purseRemainingLakhs < finalPrice || winner.squad.length >= state.config.maxSquadSize) {
      // Fallback: mark unsold if invariant would ever fail
      state.phase = 'UNSOLD';
      state.unsoldPlayerIds.push(player.id);
      appendFeed(
        state,
        createLogEntry(
          state.lotNumber,
          player.id,
          player.name,
          'UNSOLD',
          null,
          null,
          `${player.name} declared UNSOLD (purse/squad validation fallback).`
        )
      );
      touchAuctionState(state);
      return state;
    }

    const acquired: AcquiredPlayer = {
      playerId: player.id,
      name: player.name,
      nationality: player.nationality,
      isOverseas: player.isOverseas,
      role: player.role,
      tacticalTags: player.tacticalTags,
      cappedStatus: player.eligibility.cappedStatus,
      dataOrigin: player.dataOrigin,
      basePriceLakhs: player.eligibility.basePriceLakhs,
      purchasePriceLakhs: finalPrice,
      fairMarketValueLakhs: player.fairMarketValueLakhs,
      acquiredAtLot: state.lotNumber,
      auctionSet: player.eligibility.auctionSet
    };

    winner.purseRemainingLakhs -= finalPrice;
    winner.squad.push(acquired);
    winner.analysis = analyzeSquad(winner.squad, winner.code, state.config);
    winner.lastDecision = {
      action: 'WON',
      reason: `Won ${player.name} for ${formatLakhs(finalPrice)}.`,
      maxWillingnessLakhs: finalPrice,
      lotNumber: state.lotNumber
    };

    state.soldPlayers.push({
      player,
      franchiseCode: winnerCode,
      priceLakhs: finalPrice,
      lotNumber: state.lotNumber
    });
    state.phase = 'SOLD';

    appendFeed(
      state,
      createLogEntry(
        state.lotNumber,
        player.id,
        player.name,
        'SOLD',
        winnerCode,
        finalPrice,
        `SOLD! ${player.name} goes to ${winnerCode} for ${formatLakhs(finalPrice)}.`
      )
    );
  } else {
    state.phase = 'UNSOLD';
    state.unsoldPlayerIds.push(player.id);
    appendFeed(
      state,
      createLogEntry(
        state.lotNumber,
        player.id,
        player.name,
        'UNSOLD',
        null,
        null,
        `UNSOLD — No bids received for ${player.name} at ${formatLakhs(player.eligibility.basePriceLakhs)}.`
      )
    );
  }

  touchAuctionState(state);
  return state;
}

export function advanceToNextLot(state: AuctionState): AuctionState {
  if (state.phase === 'SET_TRANSITION' || state.phase === 'PAUSED' || state.phase === 'COMPLETED') {
    return state;
  }

  if (state.phase === 'INTRO') {
    return startBiddingForCurrentLot(state);
  }

  if (state.phase !== 'SOLD' && state.phase !== 'UNSOLD') {
    return state;
  }

  // Check if all 10 franchises have hit maxSquadSize
  const allFull = Object.values(state.franchises).every(
    (f) => f.squad.length >= state.config.maxSquadSize
  );

  const playerMap = buildAuctionPlayerMap(state.config);
  const completedPlayer =
    state.currentPlayer ??
    playerMap.get(state.queuePlayerIds[state.currentPlayerIndex] ?? '') ??
    null;
  const completedSetName = completedPlayer?.eligibility.auctionSet ?? null;

  const nextIndex = state.currentPlayerIndex + 1;
  const nextPlayer =
    nextIndex < state.queuePlayerIds.length
      ? playerMap.get(state.queuePlayerIds[nextIndex]) ?? null
      : null;

  const enterSetTransition = (
    reason: 'SET_EXHAUSTED' | 'ALL_SQUADS_FULL',
    targetNextIndex: number | null
  ): AuctionState => {
    const transition = buildSetTransitionState(state, playerMap, reason, targetNextIndex);
    state.phase = 'SET_TRANSITION';
    state.setTransition = transition;
    state.currentPlayer = null;
    state.currentBidLakhs = 0;
    state.highestBidder = null;
    state.hasActiveBid = false;
    state.countdownSeconds = 0;

    for (const f of FRANCHISES) {
      state.franchises[f.code].withdrawnCurrentLot = false;
      state.franchises[f.code].passedCurrentLot = false;
      state.franchises[f.code].lastDecision = null;
      state.aiEvaluationsForLot[f.code] = null;
    }

    const paddedDone = String(transition.completedSetNumber).padStart(2, '0');
    const summaryMsg = transition.isFinalSet
      ? `Set ${paddedDone} (${transition.completedSetName}) completed — Mega Auction ready for final acknowledgement.`
      : `Set ${paddedDone} (${transition.completedSetName}) completed. Auction paused before Set ${String(transition.nextSetNumber).padStart(2, '0')} (${transition.nextSetName}).`;

    appendFeed(
      state,
      createLogEntry(
        state.lotNumber,
        'system',
        `Set ${paddedDone} Complete`,
        'SYSTEM',
        null,
        null,
        summaryMsg
      )
    );
    touchAuctionState(state);
    return state;
  };

  if (allFull || !nextPlayer) {
    return enterSetTransition(
      allFull && nextPlayer ? 'ALL_SQUADS_FULL' : 'SET_EXHAUSTED',
      null
    );
  }

  // Pause unconditionally whenever moving from one auction set to the next
  if (completedSetName && nextPlayer.eligibility.auctionSet !== completedSetName) {
    return enterSetTransition('SET_EXHAUSTED', nextIndex);
  }

  state.currentPlayerIndex = nextIndex;
  state.lotNumber += 1;
  state.currentPlayer = nextPlayer;
  state.currentBidLakhs = nextPlayer.eligibility.basePriceLakhs;
  state.highestBidder = null;
  state.hasActiveBid = false;
  state.countdownSeconds = state.maxCountdownSeconds;
  state.setTransition = null;
  state.phase = 'INTRO';

  for (const f of FRANCHISES) {
    state.franchises[f.code].withdrawnCurrentLot = false;
    state.franchises[f.code].passedCurrentLot = false;
    state.franchises[f.code].lastDecision = null;
    state.aiEvaluationsForLot[f.code] = null;
  }

  appendFeed(
    state,
    createLogEntry(
      state.lotNumber,
      nextPlayer.id,
      nextPlayer.name,
      'INTRO',
      null,
      nextPlayer.eligibility.basePriceLakhs,
      `Lot #${state.lotNumber}: ${nextPlayer.name} (${nextPlayer.role} · ${nextPlayer.nationality}) — Base ${formatLakhs(nextPlayer.eligibility.basePriceLakhs)}.`
    )
  );

  touchAuctionState(state);
  return state;
}

export function confirmSetTransition(
  state: AuctionState,
  options?: { expectedCompletedSetNumber?: number }
): {
  state: AuctionState;
  transitioned: boolean;
  alreadyContinued?: boolean;
  error?: string;
} {
  if (state.phase !== 'SET_TRANSITION' || !state.setTransition) {
    return { state, transitioned: false, alreadyContinued: true };
  }

  const transition = state.setTransition;
  if (
    options?.expectedCompletedSetNumber !== undefined &&
    options.expectedCompletedSetNumber !== transition.completedSetNumber
  ) {
    return {
      state,
      transitioned: false,
      error: `Set transition mismatch: expected Set ${options.expectedCompletedSetNumber}, currently at Set ${transition.completedSetNumber}.`
    };
  }

  if (transition.isFinalSet || transition.nextPlayerIndex === null) {
    state.phase = 'COMPLETED';
    state.setTransition = null;
    state.currentPlayer = null;
    state.countdownSeconds = 0;
    appendFeed(
      state,
      createLogEntry(
        state.lotNumber,
        'system',
        'Mega Auction Completed',
        'SYSTEM',
        null,
        null,
        'All auction sets complete. Final squad reports are ready.'
      )
    );
    touchAuctionState(state);
    return { state, transitioned: true };
  }

  const playerMap = buildAuctionPlayerMap(state.config);
  const nextIndex = transition.nextPlayerIndex;
  const nextPlayer =
    nextIndex >= 0 && nextIndex < state.queuePlayerIds.length
      ? playerMap.get(state.queuePlayerIds[nextIndex]) ?? null
      : null;

  if (!nextPlayer) {
    state.phase = 'COMPLETED';
    state.setTransition = null;
    state.currentPlayer = null;
    state.countdownSeconds = 0;
    touchAuctionState(state);
    return { state, transitioned: true };
  }

  state.currentPlayerIndex = nextIndex;
  state.lotNumber += 1;
  state.currentPlayer = nextPlayer;
  state.currentBidLakhs = nextPlayer.eligibility.basePriceLakhs;
  state.highestBidder = null;
  state.hasActiveBid = false;
  state.countdownSeconds = state.maxCountdownSeconds;
  state.phase = 'INTRO';
  state.setTransition = null;

  for (const f of FRANCHISES) {
    state.franchises[f.code].withdrawnCurrentLot = false;
    state.franchises[f.code].passedCurrentLot = false;
    state.franchises[f.code].lastDecision = null;
    state.aiEvaluationsForLot[f.code] = null;
  }

  const paddedNext = String(transition.nextSetNumber ?? 1).padStart(2, '0');
  appendFeed(
    state,
    createLogEntry(
      state.lotNumber,
      nextPlayer.id,
      nextPlayer.name,
      'INTRO',
      null,
      nextPlayer.eligibility.basePriceLakhs,
      `Set ${paddedNext} (${transition.nextSetName}) begins · Lot #${state.lotNumber}: ${nextPlayer.name} (${nextPlayer.role} · ${nextPlayer.nationality}) — Base ${formatLakhs(nextPlayer.eligibility.basePriceLakhs)}.`
    )
  );

  touchAuctionState(state);
  return { state, transitioned: true };
}

export function tickAuctionState(state: AuctionState): AuctionState {
  if (
    state.phase === 'PAUSED' ||
    state.phase === 'SET_TRANSITION' ||
    state.phase === 'COMPLETED'
  ) {
    return state;
  }

  if (state.phase === 'INTRO') {
    return startBiddingForCurrentLot(state);
  }

  if (state.phase === 'SOLD' || state.phase === 'UNSOLD') {
    return state;
  }

  const player = state.currentPlayer;
  if (!player) {
    state.phase = 'COMPLETED';
    touchAuctionState(state);
    return state;
  }

  if (state.countdownSeconds <= 0) {
    return finalizeCurrentLot(state);
  }

  const playerMap = buildAuctionPlayerMap(state.config);
  const remaining = getRemainingPoolPlayers(state, playerMap);
  let evalContext: ReturnType<typeof createValuationEvalContext> | undefined;

  // Evaluate all AI agents
  const evals: ReturnType<typeof evaluateFranchiseForLot>[] = [];
  for (let i = 0; i < FRANCHISES.length; i++) {
    const fState = state.franchises[FRANCHISES[i].code];
    if (fState.isHuman) continue;
    if (!fState.withdrawnCurrentLot && state.highestBidder !== fState.code && !evalContext) {
      evalContext = createValuationEvalContext(state.franchises, state.config, remaining);
    }
    evals.push(
      evaluateFranchiseForLot(
        fState,
        player,
        state.franchises,
        remaining,
        state.config,
        state.currentBidLakhs,
        state.hasActiveBid,
        state.highestBidder,
        state.seed,
        state.lotNumber,
        state.countdownSeconds,
        state.maxCountdownSeconds,
        evalContext
      )
    );
  }

  for (const ev of evals) {
    state.aiEvaluationsForLot[ev.franchiseCode] = {
      action: ev.action,
      willingnessLakhs: ev.willingnessLakhs,
      reason: ev.reason
    };
    if (ev.action === 'WITHDRAW') {
      state.franchises[ev.franchiseCode].withdrawnCurrentLot = true;
    } else if (ev.action === 'PASS') {
      state.franchises[ev.franchiseCode].passedCurrentLot = true;
    }
    state.franchises[ev.franchiseCode].lastDecision = {
      action: ev.action,
      reason: ev.reason,
      maxWillingnessLakhs: ev.willingnessLakhs,
      lotNumber: state.lotNumber
    };
  }

  const chosenAI = selectNextAIBidder(evals, state.seed, state.lotNumber, state.currentBidLakhs);
  if (chosenAI) {
    applyFranchiseBid(state, chosenAI.franchiseCode, false, chosenAI.reason);
    return state;
  }

  // No AI wanted to bid on this tick -> advance countdown normally (1s per tick)
  // Only accelerate when user explicitly passed/withdrew or in all-AI simulation.
  const userFranchiseState = state.franchises[state.config.userFranchise];
  const humanOptedOut =
    !userFranchiseState?.isHuman ||
    userFranchiseState.withdrawnCurrentLot ||
    userFranchiseState.passedCurrentLot;

  const stepDecrement = !humanOptedOut
    ? 1
    : Math.max(2, Math.ceil(state.countdownSeconds / 2));
  state.countdownSeconds = Math.max(
    0,
    Math.round((state.countdownSeconds - stepDecrement) * 1000) / 1000
  );

  if (state.countdownSeconds <= 0) {
    return finalizeCurrentLot(state);
  }
  if (state.countdownSeconds <= 2) {
    state.phase = 'GOING_TWICE';
  } else if (state.countdownSeconds <= 4) {
    state.phase = 'GOING_ONCE';
  } else {
    state.phase = 'BIDDING';
  }

  touchAuctionState(state);
  return state;
}

export function isAuctionPausablePhase(phase: AuctionState['phase']): boolean {
  return phase !== 'PAUSED' && phase !== 'SET_TRANSITION' && phase !== 'COMPLETED';
}

export function pauseAuction(state: AuctionState): AuctionState {
  if (!isAuctionPausablePhase(state.phase)) {
    return state;
  }
  state.phaseBeforePause = state.phase;
  state.phase = 'PAUSED';
  touchAuctionState(state);
  return state;
}

export function togglePauseAuction(state: AuctionState): AuctionState {
  if (state.phase === 'COMPLETED' || state.phase === 'SET_TRANSITION') return state;
  if (state.phase === 'PAUSED') {
    state.phase = state.phaseBeforePause ?? 'BIDDING';
    state.phaseBeforePause = null;
    touchAuctionState(state);
    return state;
  }
  return pauseAuction(state);
}

function getLivePhase(state: AuctionState): AuctionState['phase'] {
  return state.phase;
}

export function resolveLotInstantAI(state: AuctionState): AuctionState {
  const initialPhase = getLivePhase(state);
  if (
    initialPhase === 'SET_TRANSITION' ||
    initialPhase === 'PAUSED' ||
    initialPhase === 'COMPLETED'
  ) {
    return state;
  }
  if (initialPhase === 'INTRO') startBiddingForCurrentLot(state);
  let safetyCounter = 0;
  while (safetyCounter < 180) {
    const phase = getLivePhase(state);
    if (
      phase === 'SOLD' ||
      phase === 'UNSOLD' ||
      phase === 'SET_TRANSITION' ||
      phase === 'COMPLETED'
    ) {
      break;
    }
    tickAuctionState(state);
    safetyCounter++;
  }
  const endPhase = getLivePhase(state);
  if (
    endPhase !== 'SOLD' &&
    endPhase !== 'UNSOLD' &&
    endPhase !== 'SET_TRANSITION' &&
    endPhase !== 'COMPLETED'
  ) {
    finalizeCurrentLot(state);
  }
  return state;
}

export function accelerateCurrentSetWithAI(
  state: AuctionState,
  includeHumanAI: boolean = false
): AuctionState {
  if (state.phase === 'COMPLETED') {
    return state;
  }

  const userCode = state.config.userFranchise;
  const userFranchise = state.franchises[userCode];
  const originalIsHuman = userFranchise.isHuman;
  const originalWithdrawn = userFranchise.withdrawnCurrentLot;
  const originalPassed = userFranchise.passedCurrentLot;
  const excludeHuman = !includeHumanAI;

  if (state.phase === 'PAUSED') {
    state.phase = state.phaseBeforePause ?? 'BIDDING';
    state.phaseBeforePause = null;
  }

  if (state.phase === 'SET_TRANSITION') {
    if (
      !state.setTransition ||
      state.setTransition.isFinalSet ||
      state.setTransition.nextPlayerIndex === null
    ) {
      return state;
    }
    confirmSetTransition(state);
  }

  const initialPlayerIndex = state.currentPlayerIndex;

  if (includeHumanAI) {
    userFranchise.isHuman = false;
  } else {
    const isUnfinalizedLot =
      state.phase === 'INTRO' ||
      state.phase === 'BIDDING' ||
      state.phase === 'GOING_ONCE' ||
      state.phase === 'GOING_TWICE';
    userFranchise.isHuman = true;
    userFranchise.withdrawnCurrentLot = true;
    userFranchise.passedCurrentLot = true;
    state.aiEvaluationsForLot[userCode] = null;
    if (isUnfinalizedLot && state.currentPlayer && state.highestBidder === userCode) {
      state.highestBidder = null;
      state.hasActiveBid = false;
      state.currentBidLakhs = state.currentPlayer.eligibility.basePriceLakhs;
    }
  }

  const activeSetName = state.currentPlayer?.eligibility.auctionSet ?? null;
  let safetyCounter = 0;

  try {
    while (
      getLivePhase(state) !== 'COMPLETED' &&
      getLivePhase(state) !== 'SET_TRANSITION' &&
      safetyCounter < 500
    ) {
      safetyCounter++;
      if (excludeHuman) {
        userFranchise.isHuman = true;
        userFranchise.withdrawnCurrentLot = true;
        userFranchise.passedCurrentLot = true;
        state.aiEvaluationsForLot[userCode] = null;
      }
      const currentPhase = getLivePhase(state);
      if (currentPhase !== 'SOLD' && currentPhase !== 'UNSOLD') {
        resolveLotInstantAI(state);
      }
      const postLotPhase = getLivePhase(state);
      if (postLotPhase === 'SOLD' || postLotPhase === 'UNSOLD') {
        advanceToNextLot(state);
      } else {
        break;
      }

      if (
        getLivePhase(state) !== 'SET_TRANSITION' &&
        getLivePhase(state) !== 'COMPLETED' &&
        activeSetName &&
        state.currentPlayer?.eligibility.auctionSet !== activeSetName
      ) {
        break;
      }
    }
  } finally {
    userFranchise.isHuman = originalIsHuman;
    if (
      state.phase === 'SET_TRANSITION' ||
      state.phase === 'COMPLETED' ||
      state.currentPlayerIndex !== initialPlayerIndex
    ) {
      userFranchise.withdrawnCurrentLot = false;
      userFranchise.passedCurrentLot = false;
    } else {
      userFranchise.withdrawnCurrentLot = originalWithdrawn;
      userFranchise.passedCurrentLot = originalPassed;
    }
  }

  touchAuctionState(state);
  return state;
}

export function accelerateAuctionWithAI(
  state: AuctionState,
  includeHumanAI: boolean = true
): AuctionState {
  if (state.phase === 'COMPLETED') {
    return state;
  }

  if (state.phase === 'PAUSED') {
    state.phase = state.phaseBeforePause ?? 'BIDDING';
    state.phaseBeforePause = null;
  }

  const userCode = state.config.userFranchise;
  const userFranchise = state.franchises[userCode];
  const originalIsHuman = userFranchise.isHuman;
  if (includeHumanAI) {
    userFranchise.isHuman = false;
  }

  try {
    while (getLivePhase(state) !== 'COMPLETED') {
    const phase = getLivePhase(state);
    if (phase === 'SET_TRANSITION') {
      confirmSetTransition(state);
      continue;
    }
    resolveLotInstantAI(state);
    const postLotPhase = getLivePhase(state);
    if (postLotPhase === 'SOLD' || postLotPhase === 'UNSOLD') {
      advanceToNextLot(state);
    } else if (postLotPhase === 'SET_TRANSITION') {
      confirmSetTransition(state);
    } else {
      break;
    }
  }

  // Ensure unsold players fill missing 3-WK, role-balance, overseas target, and minSquadSize shortfalls
  const targetOverseasPerTeam = Math.min(state.config.maxOverseas, state.config.minSquadSize);
  const hasAnyTeamShortfall = Object.values(state.franchises).some((f) => {
    const reqs = getSquadCompositionRequirements(f.code, state.config);
    const counts = getSquadRoleCounts(f.squad);
    const needsRoleOrMin =
      f.squad.length < state.config.minSquadSize ||
      counts.wicketkeepers < reqs.minWicketkeepers ||
      counts.batters < reqs.minBatters ||
      counts.allRounders < reqs.minAllRounders ||
      counts.purePaceBowlers < reqs.minPaceBowlers ||
      counts.pureSpinBowlers < reqs.minSpinBowlers ||
      counts.specialistBowlers < reqs.minSpecialistBowlers;
    const needsOs = f.analysis.overseasCount < targetOverseasPerTeam;
    return (needsRoleOrMin || needsOs) && f.squad.length < state.config.maxSquadSize && f.purseRemainingLakhs >= 30;
  });

  if (hasAnyTeamShortfall && state.unsoldPlayerIds.length > 0) {
    const playerMap = buildAuctionPlayerMap(state.config);
    const remainingUnsold = [...state.unsoldPlayerIds];

    const assignUnsoldPlayer = (winner: FranchiseState, p: AuctionPlayer, price: number): void => {
      winner.purseRemainingLakhs -= price;
      winner.squad.push({
        playerId: p.id,
        name: p.name,
        nationality: p.nationality,
        isOverseas: p.isOverseas,
        role: p.role,
        tacticalTags: p.tacticalTags,
        cappedStatus: p.eligibility.cappedStatus,
        dataOrigin: p.dataOrigin,
        basePriceLakhs: p.eligibility.basePriceLakhs,
        purchasePriceLakhs: price,
        fairMarketValueLakhs: p.fairMarketValueLakhs,
        acquiredAtLot: ++state.lotNumber,
        auctionSet: p.eligibility.auctionSet
      });
      winner.analysis = analyzeSquad(winner.squad, winner.code, state.config);
      state.soldPlayers.push({
        player: p,
        franchiseCode: winner.code,
        priceLakhs: price,
        lotNumber: state.lotNumber
      });
    };

    const scoreCandidateNeed = (f: FranchiseState, p: AuctionPlayer): number => {
      const reqs = getSquadCompositionRequirements(f.code, state.config);
      const counts = getSquadRoleCounts(f.squad);
      const wkGap = Math.max(0, reqs.minWicketkeepers - counts.wicketkeepers);
      const batGap = Math.max(0, reqs.minBatters - counts.batters);
      const arGap = Math.max(0, reqs.minAllRounders - counts.allRounders);
      const paceGap = Math.max(0, reqs.minPaceBowlers - counts.purePaceBowlers);
      const spinGap = Math.max(0, reqs.minSpinBowlers - counts.pureSpinBowlers);
      const flexBowlerGap = Math.max(
        0,
        reqs.minSpecialistBowlers - counts.specialistBowlers - paceGap - spinGap
      );
      const bowlerGap = paceGap + spinGap + flexBowlerGap;
      const totalGaps = wkGap + batGap + arGap + bowlerGap;
      const slotsToMin = Math.max(0, state.config.minSquadSize - f.squad.length);
      const osGap = Math.max(0, targetOverseasPerTeam - f.analysis.overseasCount);
      const slotsLeftInMaxAfter = Math.max(0, state.config.maxSquadSize - (f.squad.length + 1));

      let fillsGap = false;
      let gapScore = 0;
      if (p.role === 'Wicketkeeper Batter') {
        if (wkGap > 0) {
          fillsGap = true;
          gapScore = 100 + wkGap * 20;
        } else if (!p.isOverseas || osGap === 0) {
          return -1000;
        }
      } else if (p.role === 'Batter') {
        if (batGap > 0) {
          fillsGap = true;
          gapScore = 44 + batGap * 10;
        }
      } else if (p.role === 'Batting All-rounder' || p.role === 'Bowling All-rounder') {
        if (arGap > 0) {
          fillsGap = true;
          gapScore = 42 + arGap * 8;
        }
      } else if (p.role === 'Fast Bowler') {
        if (paceGap > 0 || flexBowlerGap > 0) {
          fillsGap = true;
          gapScore = 46 + (paceGap + flexBowlerGap) * 8;
        }
      } else if (p.role === 'Spin Bowler') {
        if (spinGap > 0 || flexBowlerGap > 0) {
          fillsGap = true;
          gapScore = 48 + (spinGap + flexBowlerGap) * 8;
        }
      }

      if (!fillsGap && (slotsToMin > 0 ? slotsToMin - 1 < totalGaps : totalGaps > 0)) {
        return -500;
      }
      if (!p.isOverseas && osGap > 0 && slotsLeftInMaxAfter < osGap && !fillsGap) {
        return -500;
      }
      if (p.isOverseas && osGap > 0) {
        gapScore += 55 + osGap * 12;
      }
      if (!fillsGap && f.squad.length >= state.config.minSquadSize && !(p.isOverseas && osGap > 0)) {
        return -500;
      }
      let spinDiversityAdj = 0;
      if (!f.isHuman && isGenuineSpinOption(p)) {
        const pStyle = getSpinStyleCategory(p);
        if (pStyle) {
          const fAdv = getSquadAdvancedComposition(f.squad);
          const sameCount = fAdv.spinStyleCounts[pStyle];
          if (sameCount === 0 && fAdv.genuineSpinCount > 0) spinDiversityAdj = 12;
          else if (sameCount === 1) spinDiversityAdj = -4;
          else if (sameCount >= 2) spinDiversityAdj = -16 * (sameCount - 1);
        }
      }
      return gapScore + slotsToMin * 6 + spinDiversityAdj;
    };

    const nextRemaining: string[] = [];
    // Sort unsold pool so Wicketkeepers, Batters, Spinners, overseas targets, and lower-cost players get matched smoothly
    const roleSortRank = (role: AuctionPlayer['role']): number => {
      switch (role) {
        case 'Wicketkeeper Batter':
          return 0;
        case 'Batter':
          return 1;
        case 'Spin Bowler':
          return 2;
        case 'Fast Bowler':
          return 3;
        default:
          return 4;
      }
    };
    const sortedUnsold = [...remainingUnsold].sort((idA, idB) => {
      const a = playerMap.get(idA);
      const b = playerMap.get(idB);
      if (!a || !b) return 0;
      const rDiff = roleSortRank(a.role) - roleSortRank(b.role);
      if (rDiff !== 0) return rDiff;
      const pDiff = a.eligibility.basePriceLakhs - b.eligibility.basePriceLakhs;
      if (pDiff !== 0) return pDiff;
      return a.isOverseas === b.isOverseas ? 0 : a.isOverseas ? -1 : 1;
    });

    for (const pid of sortedUnsold) {
      const p = playerMap.get(pid);
      if (!p) continue;
      const eligibleTeams = Object.values(state.franchises)
        .filter((f) => {
          const price = p.eligibility.basePriceLakhs;
          const check = canFranchiseBid(f, price, p, state.config, null);
          const withinMarqueeCap =
            p.eligibility.auctionSet !== 'Marquee Set 1' ||
            price <= getFranchiseMarqueeRemainingCapLakhs(f);
          if (!check.allowed || !withinMarqueeCap) return false;
          const needScore = scoreCandidateNeed(f, p);
          return needScore > 0;
        })
        .sort(
          (a, b) =>
            scoreCandidateNeed(b, p) - scoreCandidateNeed(a, p) ||
            a.squad.length - b.squad.length ||
            b.purseRemainingLakhs - a.purseRemainingLakhs
        );

      if (eligibleTeams.length > 0) {
        assignUnsoldPlayer(eligibleTeams[0], p, p.eligibility.basePriceLakhs);
      } else {
        nextRemaining.push(pid);
      }
    }

    // Second pass: if any team still has unfilled overseas slots toward targetOverseasPerTeam and space under maxSquadSize
    const osFirstRemaining = [...nextRemaining].sort((idA, idB) => {
      const a = playerMap.get(idA);
      const b = playerMap.get(idB);
      if (!a || !b) return 0;
      if (a.isOverseas !== b.isOverseas) return a.isOverseas ? -1 : 1;
      return a.eligibility.basePriceLakhs - b.eligibility.basePriceLakhs;
    });
    const afterOsTopUp: string[] = [];
    for (const pid of osFirstRemaining) {
      const p = playerMap.get(pid);
      if (!p) continue;
      if (!p.isOverseas) {
        afterOsTopUp.push(pid);
        continue;
      }
      const osTeams = Object.values(state.franchises)
        .filter((f) => {
          if (f.analysis.overseasCount >= targetOverseasPerTeam) return false;
          const price = p.eligibility.basePriceLakhs;
          const check = canFranchiseBid(f, price, p, state.config, null);
          const withinMarqueeCap =
            p.eligibility.auctionSet !== 'Marquee Set 1' ||
            price <= getFranchiseMarqueeRemainingCapLakhs(f);
          return check.allowed && withinMarqueeCap;
        })
        .sort(
          (a, b) =>
            a.analysis.overseasCount - b.analysis.overseasCount ||
            a.squad.length - b.squad.length ||
            b.purseRemainingLakhs - a.purseRemainingLakhs
        );
      if (osTeams.length > 0) {
        assignUnsoldPlayer(osTeams[0], p, p.eligibility.basePriceLakhs);
      } else {
        afterOsTopUp.push(pid);
      }
    }

    // Third fallback pass only if any team is STILL strictly below minSquadSize (non-WKs first, preferring teams below role ceilings)
    const fallbackOrdered = [...afterOsTopUp].sort((idA, idB) => {
      const a = playerMap.get(idA);
      const b = playerMap.get(idB);
      if (!a || !b) return 0;
      const wkA = a.role === 'Wicketkeeper Batter' ? 1 : 0;
      const wkB = b.role === 'Wicketkeeper Batter' ? 1 : 0;
      if (wkA !== wkB) return wkA - wkB;
      return a.eligibility.basePriceLakhs - b.eligibility.basePriceLakhs;
    });
    const isWithinPreferredCeiling = (f: FranchiseState, p: AuctionPlayer): boolean => {
      const reqs = getSquadCompositionRequirements(f.code, state.config);
      const counts = getSquadRoleCounts(f.squad);
      if (p.role === 'Batter') return counts.batters < reqs.maxPreferredBatters;
      if (p.role === 'Batting All-rounder' || p.role === 'Bowling All-rounder') {
        return counts.allRounders < reqs.maxPreferredAllRounders;
      }
      if (p.role === 'Fast Bowler') {
        return (
          counts.purePaceBowlers < reqs.maxPreferredPaceBowlers &&
          counts.specialistBowlers < reqs.maxPreferredSpecialistBowlers
        );
      }
      if (p.role === 'Spin Bowler') {
        return (
          counts.pureSpinBowlers < reqs.maxPreferredSpinBowlers &&
          counts.specialistBowlers < reqs.maxPreferredSpecialistBowlers
        );
      }
      return counts.wicketkeepers < reqs.maxPreferredWicketkeepers;
    };

    const stillRemaining: string[] = [];
    for (const pid of fallbackOrdered) {
      const p = playerMap.get(pid);
      if (!p) continue;
      const baseEligible = Object.values(state.franchises).filter((f) => {
        const price = p.eligibility.basePriceLakhs;
        const check = canFranchiseBid(f, price, p, state.config, null);
        const withinMarqueeCap =
          p.eligibility.auctionSet !== 'Marquee Set 1' ||
          price <= getFranchiseMarqueeRemainingCapLakhs(f);
        return check.allowed && withinMarqueeCap && f.squad.length < state.config.minSquadSize;
      });
      const ceilingPreferred = baseEligible.filter((f) => isWithinPreferredCeiling(f, p));
      const pool = ceilingPreferred.length > 0 ? ceilingPreferred : baseEligible;
      pool.sort((a, b) => a.squad.length - b.squad.length || b.purseRemainingLakhs - a.purseRemainingLakhs);

      if (pool.length > 0) {
        assignUnsoldPlayer(pool[0], p, p.eligibility.basePriceLakhs);
      } else {
        stillRemaining.push(pid);
      }
    }

    state.unsoldPlayerIds = stillRemaining;
  }

  } finally {
    userFranchise.isHuman = originalIsHuman;
  }

  state.phase = 'COMPLETED';
  state.currentPlayer = null;
  touchAuctionState(state);
  return state;
}

export function buildAuctionResultsReport(state: AuctionState): AuctionResultsReport {
  const playerMap = buildAuctionPlayerMap(state.config);

  const highestPricedPlayers = [...state.soldPlayers]
    .sort((a, b) => b.priceLakhs - a.priceLakhs)
    .slice(0, 12)
    .map((s) => ({
      playerName: s.player.name,
      role: s.player.role,
      nationality: s.player.nationality,
      franchiseCode: s.franchiseCode,
      priceLakhs: s.priceLakhs,
      fairMarketValueLakhs: s.player.fairMarketValueLakhs
    }));

  const bestValuePurchases = [...state.soldPlayers]
    .map((s) => ({
      playerName: s.player.name,
      role: s.player.role,
      franchiseCode: s.franchiseCode,
      priceLakhs: s.priceLakhs,
      fairMarketValueLakhs: s.player.fairMarketValueLakhs,
      surplusLakhs: s.player.fairMarketValueLakhs - s.priceLakhs
    }))
    .filter((x) => x.surplusLakhs > 0)
    .sort((a, b) => b.surplusLakhs - a.surplusLakhs)
    .slice(0, 12);

  const unsoldPlayers = state.unsoldPlayerIds
    .map((id) => playerMap.get(id))
    .filter((p): p is AuctionPlayer => Boolean(p));

  const franchiseSummaries: FranchiseResultSummary[] = FRANCHISES.map((info) => {
    const fState = state.franchises[info.code];
    const totalSpentLakhs = fState.initialPurseLakhs - fState.purseRemainingLakhs;
    const sortedSquad = [...fState.squad].sort((a, b) => b.purchasePriceLakhs - a.purchasePriceLakhs);
    const bestVal = [...fState.squad]
      .map((p) => ({ ...p, valueSurplusLakhs: p.fairMarketValueLakhs - p.purchasePriceLakhs }))
      .sort((a, b) => b.valueSurplusLakhs - a.valueSurplusLakhs)[0];

    return {
      code: info.code,
      name: FRANCHISE_BY_CODE[info.code].name,
      totalSpentLakhs,
      purseRemainingLakhs: fState.purseRemainingLakhs,
      squadCount: fState.squad.length,
      overseasCount: fState.analysis.overseasCount,
      indianCount: fState.analysis.indianCount,
      avgPurchasePriceLakhs:
        fState.squad.length > 0 ? Math.round(totalSpentLakhs / fState.squad.length) : 0,
      topPurchase: sortedSquad[0] ?? null,
      bestValuePurchase: bestVal ?? null,
      analysis: fState.analysis,
      squad: sortedSquad
    };
  });

  const totalMoneySpentLakhs = franchiseSummaries.reduce((acc, s) => acc + s.totalSpentLakhs, 0);

  return {
    auctionName: state.config.auctionName,
    mode: state.config.mode,
    seed: state.seed,
    totalPlayersAuctioned: state.soldPlayers.length + state.unsoldPlayerIds.length,
    totalSold: state.soldPlayers.length,
    totalUnsold: state.unsoldPlayerIds.length,
    totalMoneySpentLakhs,
    highestPricedPlayers,
    bestValuePurchases,
    unsoldPlayers,
    franchiseSummaries
  };
}
