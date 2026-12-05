import crypto from 'node:crypto';
import type {
  AcquiredPlayer,
  AuctionConfig,
  AuctionPlayer,
  AuctionResultsReport,
  AuctionSet,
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
  getNextBidAmountLakhs
} from './rules.ts';
import { analyzeSquad } from './squadOptimizer.ts';
import {
  computeFairMarketValueLakhs,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs
} from './valuation.ts';
import {
  determineDynamicMode,
  evaluateFranchiseForLot,
  selectNextAIBidder
} from './aiAgents.ts';

function buildAuctionPlayerMap(config: AuctionConfig): Map<string, AuctionPlayer> {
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
  return map;
}

function createLogEntry(
  lotNumber: number,
  playerId: string,
  playerName: string,
  type: BidLogEntry['type'],
  franchiseCode: FranchiseCode | null,
  amountLakhs: number | null,
  message: string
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
    timestamp: new Date().toISOString()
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
  const minNeededTotal = Math.min(all.length, config.minSquadSize * 10 + 30);

  let selected: AuctionPlayer[];
  if (config.poolPreset === 'COMPACT') {
    const core = all.filter((p) => COMPACT_CORE_SETS.has(p.eligibility.auctionSet));
    if (core.length >= minNeededTotal) {
      selected = core;
    } else {
      const coreIds = new Set(core.map((p) => p.id));
      const extras = all.filter((p) => !coreIds.has(p.id)).slice(0, minNeededTotal - core.length);
      selected = [...core, ...extras];
    }
  } else if (config.poolPreset === 'STARTERS') {
    const starters = all.filter((p) => STARTERS_SETS.has(p.eligibility.auctionSet));
    if (starters.length >= minNeededTotal) {
      selected = starters;
    } else {
      const starterIds = new Set(starters.map((p) => p.id));
      const extras = all
        .filter((p) => !starterIds.has(p.id))
        .slice(0, minNeededTotal - starters.length);
      selected = [...starters, ...extras];
    }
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

function touchAuctionState(state: AuctionState): void {
  const prev =
    typeof state.stateVersion === 'number' && Number.isFinite(state.stateVersion)
      ? state.stateVersion
      : 0;
  state.stateVersion = prev + 1;
  state.updatedAt = new Date().toISOString();
}

function getRemainingPoolPlayers(state: AuctionState, playerMap: Map<string, AuctionPlayer>): AuctionPlayer[] {
  const remaining: AuctionPlayer[] = [];
  for (let i = state.currentPlayerIndex + 1; i < state.queuePlayerIds.length; i++) {
    const p = playerMap.get(state.queuePlayerIds[i]);
    if (p) remaining.push(p);
  }
  return remaining;
}

function appendFeed(state: AuctionState, entry: BidLogEntry): void {
  state.activityFeed = [entry, ...state.activityFeed].slice(0, 80);
}

function refreshDynamicModesAndEvaluations(
  state: AuctionState,
  playerMap: Map<string, AuctionPlayer>
): void {
  if (!state.currentPlayer) return;
  const remaining = getRemainingPoolPlayers(state, playerMap);

  for (const f of FRANCHISES) {
    const fState = state.franchises[f.code];
    fState.dynamicMode = determineDynamicMode(fState, state.config, remaining.length);
    if (!fState.isHuman) {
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
        state.lotNumber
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

  appendFeed(
    state,
    createLogEntry(
      state.lotNumber,
      player.id,
      player.name,
      'BID',
      franchiseCode,
      nextBid,
      `${franchiseCode} bids ${formatLakhs(nextBid)} for ${player.name}.`
    )
  );

  const playerMap = buildAuctionPlayerMap(state.config);
  refreshDynamicModesAndEvaluations(state, playerMap);
  touchAuctionState(state);

  return { state, accepted: true };
}

export function applyHumanPassOrWithdraw(
  state: AuctionState,
  mode: 'PASS' | 'WITHDRAW'
): AuctionState {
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

  // Idempotency guard: ensure player cannot be sold twice
  if (state.phase === 'SOLD' || state.phase === 'UNSOLD') {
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

  const nextIndex = state.currentPlayerIndex + 1;
  if (allFull || nextIndex >= state.queuePlayerIds.length) {
    state.phase = 'COMPLETED';
    state.currentPlayer = null;
    touchAuctionState(state);
    appendFeed(
      state,
      createLogEntry(
        state.lotNumber,
        'system',
        'Auction Complete',
        'SYSTEM',
        null,
        null,
        'All auction sets complete. Final squad reports are ready.'
      )
    );
    return state;
  }

  const playerMap = buildAuctionPlayerMap(state.config);
  const nextPlayer = playerMap.get(state.queuePlayerIds[nextIndex]) ?? null;

  if (!nextPlayer) {
    state.phase = 'COMPLETED';
    state.currentPlayer = null;
    touchAuctionState(state);
    return state;
  }

  state.currentPlayerIndex = nextIndex;
  state.lotNumber += 1;
  state.currentPlayer = nextPlayer;
  state.currentBidLakhs = nextPlayer.eligibility.basePriceLakhs;
  state.highestBidder = null;
  state.hasActiveBid = false;
  state.countdownSeconds = state.maxCountdownSeconds;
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

export function tickAuctionState(state: AuctionState): AuctionState {
  if (state.phase === 'PAUSED' || state.phase === 'COMPLETED') {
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

  // Evaluate all AI agents
  const evals = FRANCHISES.filter((f) => !state.franchises[f.code].isHuman).map((f) =>
    evaluateFranchiseForLot(
      state.franchises[f.code],
      player,
      state.franchises,
      remaining,
      state.config,
      state.currentBidLakhs,
      state.hasActiveBid,
      state.highestBidder,
      state.seed,
      state.lotNumber
    )
  );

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

export function togglePauseAuction(state: AuctionState): AuctionState {
  if (state.phase === 'COMPLETED') return state;
  if (state.phase === 'PAUSED') {
    state.phase = state.phaseBeforePause ?? 'BIDDING';
    state.phaseBeforePause = null;
  } else {
    state.phaseBeforePause = state.phase;
    state.phase = 'PAUSED';
  }
  touchAuctionState(state);
  return state;
}

export function resolveLotInstantAI(state: AuctionState): AuctionState {
  if (state.phase === 'INTRO') startBiddingForCurrentLot(state);
  let safetyCounter = 0;
  while (
    state.phase !== 'SOLD' &&
    state.phase !== 'UNSOLD' &&
    state.phase !== 'COMPLETED' &&
    safetyCounter < 180
  ) {
    tickAuctionState(state);
    safetyCounter++;
  }
  if (state.phase !== 'SOLD' && state.phase !== 'UNSOLD' && state.phase !== 'COMPLETED') {
    finalizeCurrentLot(state);
  }
  return state;
}

export function accelerateAuctionWithAI(
  state: AuctionState,
  includeHumanAI: boolean = true
): AuctionState {
  const userCode = state.config.userFranchise;
  const originalIsHuman = state.franchises[userCode].isHuman;
  if (includeHumanAI) {
    state.franchises[userCode].isHuman = false;
  }

  while (state.phase !== 'COMPLETED') {
    resolveLotInstantAI(state);
    if (state.phase === 'SOLD' || state.phase === 'UNSOLD') {
      advanceToNextLot(state);
    } else {
      break;
    }
  }

  // Ensure unsold players can be reconsidered in a quick fill pass if any team is still below minSquadSize
  const teamsBelowMin = Object.values(state.franchises).some(
    (f) => f.squad.length < state.config.minSquadSize && f.purseRemainingLakhs >= 30
  );

  if (teamsBelowMin && state.unsoldPlayerIds.length > 0) {
    const playerMap = buildAuctionPlayerMap(state.config);
    const unsoldPool = [...state.unsoldPlayerIds];
    state.unsoldPlayerIds = [];
    for (const pid of unsoldPool) {
      const p = playerMap.get(pid);
      if (!p) continue;
      // Pick neediest eligible team that can afford base price
      const eligibleTeams = Object.values(state.franchises)
        .filter((f) => {
          const check = canFranchiseBid(f, p.eligibility.basePriceLakhs, p, state.config, null);
          return check.allowed && f.squad.length < state.config.minSquadSize;
        })
        .sort((a, b) => a.squad.length - b.squad.length || b.purseRemainingLakhs - a.purseRemainingLakhs);

      if (eligibleTeams.length > 0) {
        const winner = eligibleTeams[0];
        const price = p.eligibility.basePriceLakhs;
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
          basePriceLakhs: price,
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
      } else {
        state.unsoldPlayerIds.push(pid);
      }
    }
  }

  state.franchises[userCode].isHuman = originalIsHuman;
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
