import type {
  AuctionConfig,
  AuctionPlayer,
  FranchiseCode,
  FranchiseState
} from '../shared/types.ts';
import { canFranchiseBid, formatLakhs, getNextBidAmountLakhs } from './rules.ts';
import {
  computeFranchiseWillingness,
  deterministicUnitNoise,
  type ValuationEvalContext
} from './valuation.ts';

export interface AIAgentEvaluation {
  franchiseCode: FranchiseCode;
  action: 'BID' | 'PASS' | 'WITHDRAW' | 'WAIT';
  willingnessLakhs: number;
  reason: string;
}

export function determineDynamicMode(
  franchise: FranchiseState,
  config: AuctionConfig,
  remainingPoolCount: number
): FranchiseState['dynamicMode'] {
  const slotsToMin = Math.max(0, config.minSquadSize - franchise.squad.length);
  if (slotsToMin >= Math.max(2, remainingPoolCount - 3)) {
    return 'URGENT_FILL';
  }
  const avgPerSlot =
    slotsToMin > 0 ? franchise.purseRemainingLakhs / slotsToMin : franchise.purseRemainingLakhs;
  if (avgPerSlot < 120) {
    return 'VALUE_HUNTER';
  }
  if (franchise.purseRemainingLakhs >= config.startingPurseLakhs * 0.65 && franchise.squad.length < 6) {
    return 'AGGRESSIVE_STAR';
  }
  return 'BALANCED';
}

export function evaluateFranchiseForLot(
  franchise: FranchiseState,
  player: AuctionPlayer,
  allFranchises: Record<FranchiseCode, FranchiseState>,
  remainingPoolPlayers: AuctionPlayer[],
  config: AuctionConfig,
  currentBidLakhs: number,
  hasActiveBid: boolean,
  highestBidder: FranchiseCode | null,
  seed: number,
  lotNumber: number,
  countdownSeconds?: number,
  maxCountdownSeconds?: number,
  evalContext?: ValuationEvalContext
): AIAgentEvaluation {
  if (franchise.withdrawnCurrentLot) {
    return {
      franchiseCode: franchise.code,
      action: 'WITHDRAW',
      willingnessLakhs: 0,
      reason: 'Withdrew from bidding on this player.'
    };
  }

  if (highestBidder === franchise.code) {
    return {
      franchiseCode: franchise.code,
      action: 'WAIT',
      willingnessLakhs: currentBidLakhs,
      reason: 'Currently holds the highest bid.'
    };
  }

  const nextBid = getNextBidAmountLakhs(currentBidLakhs, player.eligibility.basePriceLakhs, hasActiveBid);
  const validation = canFranchiseBid(franchise, nextBid, player, config, highestBidder);

  if (!validation.allowed) {
    return {
      franchiseCode: franchise.code,
      action: 'WITHDRAW',
      willingnessLakhs: 0,
      reason: validation.reason
    };
  }

  const { willingnessLakhs, fitReasons, urgencyScore } = computeFranchiseWillingness(
    franchise,
    player,
    allFranchises,
    remainingPoolPlayers,
    config,
    seed,
    evalContext
  );

  if (willingnessLakhs === 0 || nextBid > willingnessLakhs) {
    const primaryReason =
      willingnessLakhs === 0
        ? fitReasons[0]
        : `Price (${formatLakhs(nextBid)}) exceeds valuation (${formatLakhs(willingnessLakhs)}) — ${fitReasons[0]}`;
    return {
      franchiseCode: franchise.code,
      action: hasActiveBid ? 'WITHDRAW' : 'PASS',
      willingnessLakhs,
      reason: primaryReason
    };
  }

  // Strategic hesitation ("WAIT" vs "BID") only on early opening ticks for low-urgency bids so wanted lots don't go unsold
  const highTimerWindow =
    countdownSeconds === undefined ||
    countdownSeconds > Math.max(2, Math.floor((maxCountdownSeconds ?? 8) * 0.6));
  if (
    !hasActiveBid &&
    highTimerWindow &&
    urgencyScore < 2 &&
    willingnessLakhs < player.eligibility.basePriceLakhs * 1.15
  ) {
    const waitRoll = deterministicUnitNoise(seed + lotNumber, `open:${franchise.code}:${player.id}`);
    if (waitRoll < 0.35) {
      return {
        franchiseCode: franchise.code,
        action: 'WAIT',
        willingnessLakhs,
        reason: `Monitoring opening demand (${fitReasons[0]}).`
      };
    }
  }

  return {
    franchiseCode: franchise.code,
    action: 'BID',
    willingnessLakhs,
    reason: `${fitReasons[0]} (valued up to ${formatLakhs(willingnessLakhs)})`
  };
}

export function selectNextAIBidder(
  evaluations: AIAgentEvaluation[],
  seed: number,
  lotNumber: number,
  currentBidLakhs: number
): AIAgentEvaluation | null {
  const activeBidders = evaluations.filter((e) => e.action === 'BID');
  if (activeBidders.length === 0) return null;

  // Prefer franchises with stronger remaining willingness headroom, modulated by deterministic tie-breaker
  const scored = activeBidders.map((ev) => {
    const headroom = ev.willingnessLakhs - currentBidLakhs;
    const noise = deterministicUnitNoise(seed + lotNumber * 17 + currentBidLakhs, `bid:${ev.franchiseCode}`);
    return { ev, score: headroom * 0.7 + noise * 150 };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].ev;
}
