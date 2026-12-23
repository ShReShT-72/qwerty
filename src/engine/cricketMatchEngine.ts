import { FRANCHISE_BY_CODE } from '../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../data/venues.ts';
import type {
  BatterInningsEntry,
  BowlerInningsEntry,
  DeliveryBallEvent,
  DismissalKind,
  ExtraKind,
  FranchiseCode,
  ImpactSubstitutionRecord,
  InningsScorecard,
  LiveMatchPhase,
  LiveMatchState,
  MatchCommentaryEntry,
  MatchControlMode,
  MatchResultSummary,
  PlayerAttributes,
  PlayingRole,
  SeasonFranchiseSnapshot,
  SeasonSnapshot,
  SuperOverRound,
  SuperOverState,
  TeamMatchSelection,
  TournamentFixture,
  TournamentPlayerRecord,
  TournamentSetupConfig,
  VenueProfile
} from '../shared/types.ts';
import {
  getPlayerBattingRating,
  getPlayerBowlingRating,
  isEligibleBowler,
  isSpinBowlerProfile
} from './matchPrepEngine.ts';

const NEUTRAL_ATTRS: PlayerAttributes = {
  powerHitting: 68,
  anchoring: 68,
  finishing: 68,
  paceBowling: 68,
  spinBowling: 68,
  deathBowling: 68,
  fielding: 68,
  experience: 68,
  consistency: 68,
  recentForm: 68
};

export function getSafePlayerAttrs(player: TournamentPlayerRecord | undefined): PlayerAttributes {
  if (!player?.attributes) return { ...NEUTRAL_ATTRS };
  const a = player.attributes;
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(25, Math.min(99, v)) : 68;
  return {
    powerHitting: num(a.powerHitting),
    anchoring: num(a.anchoring),
    finishing: num(a.finishing),
    paceBowling: num(a.paceBowling),
    spinBowling: num(a.spinBowling),
    deathBowling: num(a.deathBowling),
    fielding: num(a.fielding),
    experience: num(a.experience),
    consistency: num(a.consistency),
    recentForm: num(a.recentForm)
  };
}

export function formatOversFromBalls(legalBalls: number): string {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

function nextRand(state: LiveMatchState): number {
  let t = (state.rngState + 0x6d2b79f5) | 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pickWeighted<T>(state: LiveMatchState, entries: Array<{ item: T; weight: number }>): T {
  const positive = entries.filter((e) => e.weight > 0);
  if (positive.length === 0) return entries[0].item;
  const total = positive.reduce((s, e) => s + e.weight, 0);
  let r = nextRand(state) * total;
  for (const e of positive) {
    r -= e.weight;
    if (r <= 0) return e.item;
  }
  return positive[positive.length - 1].item;
}

function getTeamSide(fixture: TournamentFixture, teamCode: FranchiseCode): 'home' | 'away' {
  return fixture.homeFranchise === teamCode ? 'home' : 'away';
}

function getTeamSelection(fixture: TournamentFixture, teamCode: FranchiseCode): TeamMatchSelection {
  const prep = fixture.preparation;
  if (!prep) {
    throw new Error('Fixture preparation missing.');
  }
  return fixture.homeFranchise === teamCode ? prep.homeSelection : prep.awaySelection;
}

export function getActiveTeamXIIds(
  matchState: LiveMatchState,
  fixture: TournamentFixture,
  teamCode: FranchiseCode
): string[] {
  const prep = fixture.preparation;
  if (!prep) return [];
  const base =
    fixture.homeFranchise === teamCode
      ? [...prep.homeSelection.playingXIIds]
      : [...prep.awaySelection.playingXIIds];
  const sub =
    fixture.homeFranchise === teamCode ? matchState.impactSubUsed.home : matchState.impactSubUsed.away;
  if (!sub) return base;
  const idx = base.indexOf(sub.replacedPlayerId);
  if (idx !== -1) {
    base[idx] = sub.subInPlayerId;
  } else if (!base.includes(sub.subInPlayerId)) {
    base.push(sub.subInPlayerId);
  }
  return base;
}

function isTeamHumanControlled(matchState: LiveMatchState, teamCode: FranchiseCode): boolean {
  return (
    matchState.controlMode === 'MANUAL_SINGLE_TEAM' &&
    matchState.controlledFranchise === teamCode
  );
}

export function isInActiveSuperOver(matchState: LiveMatchState): boolean {
  return Boolean(matchState.superOver && !matchState.superOver.winner);
}

export function getActiveSuperOverRound(matchState: LiveMatchState): SuperOverRound | null {
  const so = matchState.superOver;
  if (!so || so.winner || so.rounds.length === 0) return null;
  return so.rounds[so.rounds.length - 1] ?? null;
}

export function getActiveInnings(matchState: LiveMatchState): InningsScorecard | null {
  const activeRound = getActiveSuperOverRound(matchState);
  if (activeRound) {
    return activeRound.innings[activeRound.currentInningsIndex] ?? activeRound.innings[0];
  }
  return matchState.innings[matchState.currentInningsIndex] ?? null;
}

function getSuperOverInningsSide(round: SuperOverRound): 'first' | 'second' {
  return round.currentInningsIndex === 0 ? 'first' : 'second';
}

function getPreviousSuperOverBowlerId(
  matchState: LiveMatchState,
  currentRoundNumber: number,
  bowlingFranchise: FranchiseCode
): string | null {
  const so = matchState.superOver;
  if (!so || currentRoundNumber <= 1) return null;
  const prevRound = so.rounds.find((r) => r.roundNumber === currentRoundNumber - 1);
  if (!prevRound) return null;
  if (prevRound.secondBattingFranchise === bowlingFranchise) {
    return prevRound.designatedBowlers.first;
  }
  if (prevRound.firstBattingFranchise === bowlingFranchise) {
    return prevRound.designatedBowlers.second;
  }
  return null;
}

function getEligibleSuperOverBatters(
  innings: InningsScorecard,
  round: SuperOverRound
): string[] {
  const side = getSuperOverInningsSide(round);
  const nominated = round.nominatedBatters[side];
  // Super Over allows at most 3 nominated batters per team per round
  if (nominated.length >= 3 || innings.wickets >= 2) {
    return [];
  }
  const nominatedSet = new Set(nominated);
  return innings.battingCard
    .filter(
      (b) =>
        !b.isOut &&
        !nominatedSet.has(b.playerId) &&
        b.playerId !== innings.strikerId &&
        b.playerId !== innings.nonStrikerId
    )
    .sort((a, b) => a.battingPosition - b.battingPosition)
    .map((b) => b.playerId);
}

function selectAISuperOverBatter(
  innings: InningsScorecard,
  round: SuperOverRound,
  battingTeam: SeasonFranchiseSnapshot
): string | null {
  const eligibleIds = getEligibleSuperOverBatters(innings, round);
  if (eligibleIds.length === 0) return null;

  let bestId = eligibleIds[0];
  let bestScore = -Infinity;
  for (let i = 0; i < eligibleIds.length; i++) {
    const p = findPlayer(battingTeam, eligibleIds[i]);
    const attrs = getSafePlayerAttrs(p);
    const score =
      attrs.powerHitting * 0.45 +
      attrs.finishing * 0.4 +
      attrs.recentForm * 0.1 +
      getPlayerBattingRating(p!) * 0.15 -
      i * 1.2;
    if (score > bestScore) {
      bestScore = score;
      bestId = eligibleIds[i];
    }
  }
  return bestId;
}

function getEligibleSuperOverBowlers(
  matchState: LiveMatchState,
  round: SuperOverRound,
  innings: InningsScorecard,
  bowlingTeam: SeasonFranchiseSnapshot,
  bowlingActiveXIIds: string[],
  bowlingSelection: TeamMatchSelection
): string[] {
  const prevBowlerId = getPreviousSuperOverBowlerId(
    matchState,
    round.roundNumber,
    innings.bowlingFranchise
  );
  const activePlayers = bowlingActiveXIIds
    .map((id) => findPlayer(bowlingTeam, id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));

  const excludePrev = (list: TournamentPlayerRecord[]) => {
    if (!prevBowlerId) return list;
    const filtered = list.filter((p) => p.playerId !== prevBowlerId);
    return filtered.length > 0 ? filtered : list;
  };

  let candidates = excludePrev(activePlayers.filter((p) => isEligibleBowler(p)));
  if (candidates.length === 0) {
    candidates = excludePrev(
      activePlayers.filter((p) => p.playerId !== bowlingSelection.wicketkeeperId)
    );
  }
  if (candidates.length === 0) {
    candidates = excludePrev(activePlayers);
  }

  candidates.sort((a, b) => {
    const aAttrs = getSafePlayerAttrs(a);
    const bAttrs = getSafePlayerAttrs(b);
    const aScore = getPlayerBowlingRating(a) * 0.6 + aAttrs.deathBowling * 0.4;
    const bScore = getPlayerBowlingRating(b) * 0.6 + bAttrs.deathBowling * 0.4;
    return bScore - aScore;
  });

  return candidates.map((p) => p.playerId);
}

function findPlayer(team: SeasonFranchiseSnapshot, playerId: string): TournamentPlayerRecord | undefined {
  return team.squad.find((p) => p.playerId === playerId);
}

function ensureBowlerCardEntry(
  innings: InningsScorecard,
  player: TournamentPlayerRecord
): BowlerInningsEntry {
  let existing = innings.bowlingCard.find((b) => b.playerId === player.playerId);
  if (!existing) {
    existing = {
      playerId: player.playerId,
      name: player.name,
      role: player.role,
      isOverseas: player.isOverseas,
      legalBalls: 0,
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      dots: 0,
      foursConceded: 0,
      sixesConceded: 0
    };
    innings.bowlingCard.push(existing);
  }
  return existing;
}

export function getEligibleBowlersForOver(
  innings: InningsScorecard,
  bowlingTeam: SeasonFranchiseSnapshot,
  bowlingActiveXIIds: string[],
  bowlingSelection: TeamMatchSelection,
  config: TournamentSetupConfig
): string[] {
  const maxBalls = config.maxOversPerBowler * 6;
  const cardMap = new Map(innings.bowlingCard.map((b) => [b.playerId, b]));
  const activePlayers = bowlingActiveXIIds
    .map((id) => findPlayer(bowlingTeam, id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));

  const underQuotaAndNotConsecutive = (p: TournamentPlayerRecord, ignoreLastOver = false) => {
    const stats = cardMap.get(p.playerId);
    const bowled = stats?.legalBalls ?? 0;
    if (bowled >= maxBalls) return false;
    if (!ignoreLastOver && innings.lastOverBowlerId === p.playerId) return false;
    return true;
  };

  // Priority 1: regular eligible bowlers under quota & not consecutive
  let candidates = activePlayers.filter(
    (p) => isEligibleBowler(p) && underQuotaAndNotConsecutive(p, false)
  );

  // Priority 2: any active non-keeper player under quota & not consecutive (in case user picked < 5 bowlers)
  if (candidates.length === 0) {
    candidates = activePlayers.filter(
      (p) =>
        p.playerId !== bowlingSelection.wicketkeeperId &&
        underQuotaAndNotConsecutive(p, false)
    );
  }

  // Priority 3: any active player under quota even if wicketkeeper or consecutive fallback
  if (candidates.length === 0) {
    candidates = activePlayers.filter((p) => underQuotaAndNotConsecutive(p, true));
  }

  // Sort by preferred bowler order first, then bowling rating
  const prefIndex = new Map(
    bowlingSelection.preferredBowlerIds.map((id, i) => [id, i])
  );
  candidates.sort((a, b) => {
    const pa = prefIndex.get(a.playerId);
    const pb = prefIndex.get(b.playerId);
    if (pa !== undefined && pb !== undefined) return pa - pb;
    if (pa !== undefined) return -1;
    if (pb !== undefined) return 1;
    return getPlayerBowlingRating(b) - getPlayerBowlingRating(a);
  });

  return candidates.map((p) => p.playerId);
}

export function getEligibleNextBatters(innings: InningsScorecard): string[] {
  return innings.battingCard
    .filter(
      (b) =>
        !b.isOut &&
        b.playerId !== innings.strikerId &&
        b.playerId !== innings.nonStrikerId
    )
    .sort((a, b) => a.battingPosition - b.battingPosition)
    .map((b) => b.playerId);
}

export function selectAINextBatter(
  innings: InningsScorecard,
  battingTeam: SeasonFranchiseSnapshot,
  config: TournamentSetupConfig
): string | null {
  const eligibleIds = getEligibleNextBatters(innings);
  if (eligibleIds.length === 0) return null;

  const ballsLeft = Math.max(1, innings.maxBalls - innings.legalBalls);
  const oversRemaining = ballsLeft / 6;
  const needBigHitter =
    oversRemaining <= 4 ||
    (innings.inningsNumber === 2 &&
      innings.target !== null &&
      (innings.target - innings.runs) / oversRemaining >= 10.5);

  if (!needBigHitter || oversRemaining > config.oversPerInnings * 0.45) {
    // Follow declared batting order early/mid-innings
    return eligibleIds[0];
  }

  // Late slog phase: consider finishing/powerHitting among top 3 next batters
  const topCandidates = eligibleIds.slice(0, 3);
  let bestId = topCandidates[0];
  let bestScore = -1;
  for (let i = 0; i < topCandidates.length; i++) {
    const p = findPlayer(battingTeam, topCandidates[i]);
    const attrs = getSafePlayerAttrs(p);
    const score =
      attrs.finishing * 0.5 + attrs.powerHitting * 0.4 + attrs.recentForm * 0.1 - i * 4;
    if (score > bestScore) {
      bestScore = score;
      bestId = topCandidates[i];
    }
  }
  return bestId;
}

export function selectAIBowlerForOver(
  matchState: LiveMatchState,
  innings: InningsScorecard,
  bowlingTeam: SeasonFranchiseSnapshot,
  bowlingActiveXIIds: string[],
  bowlingSelection: TeamMatchSelection,
  venue: VenueProfile,
  season: SeasonSnapshot
): string {
  const config = season.tournamentConfig;
  const eligibleIds = getEligibleBowlersForOver(
    innings,
    bowlingTeam,
    bowlingActiveXIIds,
    bowlingSelection,
    config
  );
  if (eligibleIds.length === 0) {
    throw new Error(`No eligible bowlers available for ${bowlingTeam.code}.`);
  }
  if (eligibleIds.length === 1) return eligibleIds[0];

  const overNum = Math.floor(innings.legalBalls / 6) + 1;
  const totalOvers = config.oversPerInnings;
  const ppEnd = Math.max(2, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.max(ppEnd + 2, totalOvers - Math.max(2, Math.floor(totalOvers * 0.25)) + 1);
  const isPowerplay = overNum <= ppEnd;
  const isDeath = overNum >= deathStart;

  const strat = FRANCHISE_BY_CODE[bowlingTeam.code].strategy;
  const cardMap = new Map(innings.bowlingCard.map((b) => [b.playerId, b]));
  const prefIndex = new Map(
    bowlingSelection.preferredBowlerIds.map((id, idx) => [id, idx])
  );

  let bestId = eligibleIds[0];
  let bestScore = -Infinity;

  for (const id of eligibleIds) {
    const p = findPlayer(bowlingTeam, id);
    if (!p) continue;
    const attrs = getSafePlayerAttrs(p);
    const isSpin = isSpinBowlerProfile(p);
    const bStats = cardMap.get(id);
    const oversBowled = (bStats?.legalBalls ?? 0) / 6;
    const oversRemainingForBowler = config.maxOversPerBowler - oversBowled;

    let score = getPlayerBowlingRating(p);

    if (isPowerplay) {
      if (!isSpin) score += 16 * strat.pacePriority;
      else score -= 8;
      if (p.tacticalTags.includes('Powerplay Bowler') || p.tacticalTags.includes('Swing Bowler')) {
        score += 14;
      }
    } else if (isDeath) {
      score += attrs.deathBowling * 0.45;
      if (!isSpin) score += 10;
      if (p.tacticalTags.includes('Death Bowler')) score += 16;
    } else {
      // Middle overs
      if (isSpin) {
        score += (12 + (venue.spinAssistance - 65) * 0.3) * strat.spinPriority;
        if (
          innings.inningsNumber === 2 &&
          season.auctionConfig.simulatedConditions.enabled &&
          season.auctionConfig.simulatedConditions.dewFactor === 'Heavy'
        ) {
          score -= 10;
        }
      } else {
        score += (venue.paceAssistance - 65) * 0.2;
      }
    }

    // Reserve death bowlers slightly during middle overs if they have few overs left
    if (!isDeath && p.tacticalTags.includes('Death Bowler') && oversRemainingForBowler <= 1) {
      score -= 18;
    }

    // Reward hot hand in this innings
    if (bStats && bStats.wickets >= 2) score += 8;
    if (bStats && bStats.legalBalls >= 6 && bStats.runsConceded / (bStats.legalBalls / 6) >= 12) {
      score -= 8;
    }

    // Preferred bowler hierarchy nudge
    const pIdx = prefIndex.get(id);
    if (pIdx !== undefined) score += Math.max(0, 6 - pIdx);

    score += nextRand(matchState) * 3.5;

    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

export function getImpactSwapOptions(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  teamCode: FranchiseCode
): {
  canUse: boolean;
  eligibleSubs: TournamentPlayerRecord[];
  replaceablePlayers: TournamentPlayerRecord[];
  maxOverseasInXI: number;
  currentOverseasCount: number;
} {
  const config = season.tournamentConfig;
  const side = getTeamSide(fixture, teamCode);
  if (
    !config.impactPlayerEnabled ||
    matchState.impactSubUsed[side] ||
    matchState.phase === 'COMPLETED' ||
    matchState.phase === 'SUPER_OVER_BREAK' ||
    isInActiveSuperOver(matchState)
  ) {
    return {
      canUse: false,
      eligibleSubs: [],
      replaceablePlayers: [],
      maxOverseasInXI: config.maxOverseasInXI,
      currentOverseasCount: 0
    };
  }

  const team = season.franchises[teamCode];
  const selection = getTeamSelection(fixture, teamCode);
  const activeXIIds = getActiveTeamXIIds(matchState, fixture, teamCode);
  const activeXISet = new Set(activeXIIds);
  const activePlayers = activeXIIds
    .map((id) => findPlayer(team, id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));

  const currentOverseasCount = activePlayers.filter((p) => p.isOverseas).length;

  // Use nominated Impact substitutes if designated in match prep; otherwise fall back to substitute bench
  const benchSourceIds =
    selection.impactPlayerCandidateIds.length > 0
      ? selection.impactPlayerCandidateIds
      : selection.substituteBenchIds;
  const replacedOutIds = new Set(
    [
      matchState.impactSubUsed.home?.replacedPlayerId,
      matchState.impactSubUsed.away?.replacedPlayerId
    ].filter((id): id is string => Boolean(id))
  );
  const orderedBenchIds = Array.from(new Set(benchSourceIds)).filter(
    (id) => !activeXISet.has(id) && !replacedOutIds.has(id)
  );

  const benchPlayers = orderedBenchIds
    .map((id) => findPlayer(team, id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p && p.isAvailable));

  const currentInnings = matchState.innings[matchState.currentInningsIndex]!;
  const inInningsBreak = matchState.phase === 'INNINGS_BREAK' || currentInnings.isCompleted;
  const isCurrentlyBatting = !inInningsBreak && currentInnings.battingFranchise === teamCode;

  const protectedXIIds = new Set(
    [selection.captainId, selection.viceCaptainId, selection.wicketkeeperId].filter(Boolean)
  );

  const replaceablePlayers = activePlayers.filter((p) => {
    if (protectedXIIds.has(p.playerId)) {
      return false;
    }
    if (inInningsBreak) {
      return true;
    }
    if (isCurrentlyBatting) {
      if (p.playerId === currentInnings.strikerId || p.playerId === currentInnings.nonStrikerId) {
        return false;
      }
      const entry = currentInnings.battingCard.find((b) => b.playerId === p.playerId);
      // Only swap out a player who hasn't batted yet while team is currently batting
      return Boolean(entry && !entry.isOut && entry.balls === 0);
    } else {
      // While bowling, do not replace active bowler of current over
      if (p.playerId === currentInnings.currentBowlerId) return false;
      return true;
    }
  });

  // A bench sub is eligible if swapping them for AT LEAST ONE replaceable player satisfies maxOverseasInXI
  const eligibleSubs = benchPlayers.filter((sub) => {
    if (!sub.isOverseas) return replaceablePlayers.length > 0;
    if (currentOverseasCount < config.maxOverseasInXI) return replaceablePlayers.length > 0;
    return replaceablePlayers.some((rep) => rep.isOverseas);
  });

  return {
    canUse: eligibleSubs.length > 0 && replaceablePlayers.length > 0,
    eligibleSubs,
    replaceablePlayers,
    maxOverseasInXI: config.maxOverseasInXI,
    currentOverseasCount
  };
}

function buildComment(
  matchState: LiveMatchState,
  inningsNumber: 1 | 2,
  overText: string,
  eventType: MatchCommentaryEntry['eventType'],
  text: string,
  scoreText: string
): MatchCommentaryEntry {
  return {
    id: `c_${inningsNumber}_${matchState.commentary.length + 1}_${overText}`,
    inningsNumber,
    overText,
    eventType,
    text,
    scoreText
  };
}

function getNaturalBattingOrderWeight(p: TournamentPlayerRecord): number {
  if (p.tacticalTags.includes('Opener')) return 10;
  if (p.tacticalTags.includes('Top Order')) return 20;
  if (p.role === 'Batter' || p.role === 'Wicketkeeper Batter') {
    return p.tacticalTags.includes('Finisher') ? 45 : 30;
  }
  if (p.role === 'Batting All-rounder') return 50;
  if (p.role === 'Bowling All-rounder') return 65;
  return 80 + (100 - getPlayerBattingRating(p)) * 0.1;
}

function insertPlayerIntoBattingOrder(
  orderedIds: string[],
  player: TournamentPlayerRecord,
  team: SeasonFranchiseSnapshot
): void {
  if (orderedIds.includes(player.playerId)) return;
  const newWeight = getNaturalBattingOrderWeight(player);
  const newBat = getPlayerBattingRating(player);

  let insertAt = orderedIds.length;
  for (let i = 0; i < orderedIds.length; i++) {
    const existing = findPlayer(team, orderedIds[i]);
    if (!existing) continue;
    const exWeight = getNaturalBattingOrderWeight(existing);
    const exBat = getPlayerBattingRating(existing);
    if (newWeight < exWeight || (Math.abs(newWeight - exWeight) < 0.01 && newBat > exBat)) {
      insertAt = i;
      break;
    }
  }
  orderedIds.splice(insertAt, 0, player.playerId);
}

function createInningsScorecard(
  inningsNumber: 1 | 2,
  battingFranchise: FranchiseCode,
  bowlingFranchise: FranchiseCode,
  target: number | null,
  battingTeam: SeasonFranchiseSnapshot,
  battingSelection: TeamMatchSelection,
  bowlingTeam: SeasonFranchiseSnapshot,
  bowlingSelection: TeamMatchSelection,
  battingActiveXIIds: string[],
  config: TournamentSetupConfig,
  bowlingActiveXIIds: string[] = bowlingSelection.playingXIIds
): InningsScorecard {
  const orderedIds = battingSelection.battingOrderIds.filter((id) =>
    battingActiveXIIds.includes(id)
  );
  for (const id of battingActiveXIIds) {
    if (!orderedIds.includes(id)) {
      const p = findPlayer(battingTeam, id);
      if (p) {
        insertPlayerIntoBattingOrder(orderedIds, p, battingTeam);
      } else {
        orderedIds.push(id);
      }
    }
  }

  const battingCard: BatterInningsEntry[] = orderedIds.map((id, idx) => {
    const p = findPlayer(battingTeam, id);
    return {
      playerId: id,
      name: p?.name ?? id,
      role: p?.role ?? 'Batter',
      isOverseas: Boolean(p?.isOverseas),
      battingPosition: idx + 1,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissalKind: null,
      dismissalText: 'not out',
      bowlerId: null,
      fielderId: null
    };
  });

  const bowlingActiveSet = new Set(bowlingActiveXIIds);
  const initialBowlerIds = bowlingSelection.preferredBowlerIds.filter((id) =>
    bowlingActiveSet.has(id)
  );
  for (const id of bowlingActiveXIIds) {
    if (initialBowlerIds.includes(id)) continue;
    const p = findPlayer(bowlingTeam, id);
    if (p && isEligibleBowler(p)) {
      initialBowlerIds.push(id);
    }
  }

  const bowlingCard: BowlerInningsEntry[] = initialBowlerIds
    .map((id) => findPlayer(bowlingTeam, id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p))
    .map((p) => ({
      playerId: p.playerId,
      name: p.name,
      role: p.role,
      isOverseas: p.isOverseas,
      legalBalls: 0,
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      dots: 0,
      foursConceded: 0,
      sixesConceded: 0
    }));

  return {
    inningsNumber,
    battingFranchise,
    bowlingFranchise,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    maxBalls: config.oversPerInnings * 6,
    target,
    isCompleted: false,
    completionReason: null,
    extras: {
      wides: 0,
      noBalls: 0,
      byes: 0,
      legByes: 0,
      penalties: 0,
      total: 0
    },
    activeXIIds: [...battingActiveXIIds],
    battingOrderIds: orderedIds,
    strikerId: orderedIds[0] ?? null,
    nonStrikerId: orderedIds[1] ?? null,
    currentBowlerId: null,
    lastOverBowlerId: null,
    currentOverRuns: 0,
    currentOverEvents: [],
    currentPartnershipRuns: 0,
    currentPartnershipBalls: 0,
    battingCard,
    bowlingCard,
    fallOfWickets: [],
    deliveries: []
  };
}

export interface ImpactRecommendation {
  subIn: TournamentPlayerRecord;
  replace: TournamentPlayerRecord;
  usedPrimaryImpactPlayer: boolean;
  nextInningsRole: 'BAT' | 'BOWL';
  reason: string;
}

function getNextInningsImpactRole(
  matchState: LiveMatchState,
  teamCode: FranchiseCode
): 'BAT' | 'BOWL' {
  const currentInnings = matchState.innings[matchState.currentInningsIndex]!;
  const inInningsBreak = matchState.phase === 'INNINGS_BREAK' || currentInnings.isCompleted;
  if (inInningsBreak && currentInnings.inningsNumber === 1) {
    // Team that bowled in 1st innings bats in 2nd innings; team that batted 1st bowls 2nd
    return currentInnings.bowlingFranchise === teamCode ? 'BAT' : 'BOWL';
  }
  return currentInnings.battingFranchise === teamCode ? 'BAT' : 'BOWL';
}

function isSuitableImpactSubForRole(
  player: TournamentPlayerRecord,
  nextRole: 'BAT' | 'BOWL'
): boolean {
  if (nextRole === 'BAT') {
    return (
      player.role === 'Batter' ||
      player.role === 'Wicketkeeper Batter' ||
      player.role === 'Batting All-rounder'
    );
  }
  return (
    player.role === 'Fast Bowler' ||
    player.role === 'Spin Bowler' ||
    player.role === 'Bowling All-rounder'
  );
}

function scoreImpactSubSuitability(
  sub: TournamentPlayerRecord,
  nextRole: 'BAT' | 'BOWL'
): number {
  if (nextRole === 'BAT') {
    const batRating = getPlayerBattingRating(sub);
    const roleBonus =
      sub.role === 'Batter'
        ? 10
        : sub.role === 'Batting All-rounder'
          ? 7
          : sub.role === 'Wicketkeeper Batter'
            ? 5
            : 0;
    return batRating + roleBonus;
  }
  const bowlRating = getPlayerBowlingRating(sub);
  const roleBonus =
    sub.role === 'Fast Bowler' || sub.role === 'Spin Bowler'
      ? 10
      : sub.role === 'Bowling All-rounder'
        ? 6
        : 0;
  return bowlRating + roleBonus;
}

function scoreOutgoingReplacementCandidate(
  sub: TournamentPlayerRecord,
  rep: TournamentPlayerRecord,
  nextRole: 'BAT' | 'BOWL'
): number | null {
  if (nextRole === 'BAT') {
    const subBat = getPlayerBattingRating(sub);
    const repBat = getPlayerBattingRating(rep);
    // Avoid replacing a stronger or comparable pure batter unless swapping a tailender/bowler
    const isSpecialistBowler = rep.role === 'Fast Bowler' || rep.role === 'Spin Bowler';
    if (!isSpecialistBowler && subBat <= repBat + 2) {
      return null;
    }
    if (isSpecialistBowler && subBat < repBat) {
      return null;
    }

    let score = (100 - repBat) * 3.0;
    if (isSpecialistBowler) {
      score += 48;
    } else if (rep.role === 'Bowling All-rounder') {
      score += 12;
    } else if (rep.role === 'Batting All-rounder') {
      score -= 32;
    } else {
      // Pure batter / WK batter: keep batting depth unless forced by overseas rules
      score -= 42;
    }
    return score;
  }

  // BOWL next innings: never replace a specialist bowler; replace an eligible batter with lowest bowling rating
  const isSpecialistBowler = rep.role === 'Fast Bowler' || rep.role === 'Spin Bowler';
  if (isSpecialistBowler) {
    return null;
  }

  const subBowl = getPlayerBowlingRating(sub);
  const repBowl = getPlayerBowlingRating(rep);
  if (subBowl <= repBowl) {
    return null;
  }

  let score = (100 - repBowl) * 3.0;
  if (rep.role === 'Batter' || rep.role === 'Wicketkeeper Batter') {
    score += 56;
    if (!isEligibleBowler(rep)) score += 8;
    if (rep.tacticalTags.includes('Opener') || rep.tacticalTags.includes('Top Order')) {
      score += 5;
    }
  } else if (rep.role === 'Batting All-rounder') {
    score += isEligibleBowler(rep) ? -14 : 18;
  } else if (rep.role === 'Bowling All-rounder') {
    score -= 48;
  }
  return score;
}

function buildImpactSubstitutionReason(
  sub: TournamentPlayerRecord,
  rep: TournamentPlayerRecord,
  nextRole: 'BAT' | 'BOWL',
  usedPrimary: boolean
): string {
  if (nextRole === 'BAT') {
    const repBat = getPlayerBattingRating(rep);
    const repIsSpecialistBowler = rep.role === 'Fast Bowler' || rep.role === 'Spin Bowler';
    const incomingText = usedPrimary
      ? `Primary Impact Batter (${sub.name})`
      : `${sub.name} (${sub.role})`;
    const replacedText = repIsSpecialistBowler
      ? `specialist bowler ${rep.name} (lowest eligible batting rating ${repBat})`
      : `${rep.name} (${rep.role}, lowest eligible batting rating ${repBat})`;
    return `Impact Player activated: ${incomingText} brought in to strengthen the batting lineup. Replaced ${replacedText}.`;
  }

  const repBowl = getPlayerBowlingRating(rep);
  const incomingText = usedPrimary
    ? `Primary Impact Bowler (${sub.name})`
    : `${sub.name} (${sub.role})`;
  const replacedText =
    rep.role === 'Batter' || rep.role === 'Wicketkeeper Batter'
      ? `eligible batter ${rep.name} (lowest bowling rating ${repBowl})`
      : `${rep.name} (${rep.role}, lowest eligible bowling rating ${repBowl})`;
  return `Impact Player activated: ${incomingText} brought in to strengthen the bowling attack. Replaced ${replacedText}.`;
}

export function recommendImpactSubstitution(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  teamCode: FranchiseCode
): ImpactRecommendation | null {
  const options = getImpactSwapOptions(matchState, season, fixture, teamCode);
  if (!options.canUse) return null;

  const selection = getTeamSelection(fixture, teamCode);
  const nextRole = getNextInningsImpactRole(matchState, teamCode);

  const pickBestPartnerForSub = (
    sub: TournamentPlayerRecord
  ): { rep: TournamentPlayerRecord; score: number } | null => {
    let best: { rep: TournamentPlayerRecord; score: number } | null = null;
    for (const rep of options.replaceablePlayers) {
      if (rep.playerId === sub.playerId) continue;
      const nextOverseas =
        options.currentOverseasCount - (rep.isOverseas ? 1 : 0) + (sub.isOverseas ? 1 : 0);
      if (nextOverseas > options.maxOverseasInXI) continue;

      const repScore = scoreOutgoingReplacementCandidate(sub, rep, nextRole);
      if (repScore === null) continue;
      if (!best || repScore > best.score) {
        best = { rep, score: repScore };
      }
    }
    return best;
  };

  // Priority 1: Designated Primary Impact Player, if eligible and matching next innings role
  if (selection.primaryImpactPlayerId) {
    const primarySub = options.eligibleSubs.find(
      (s) => s.playerId === selection.primaryImpactPlayerId
    );
    if (primarySub && isSuitableImpactSubForRole(primarySub, nextRole)) {
      const partner = pickBestPartnerForSub(primarySub);
      if (partner) {
        return {
          subIn: primarySub,
          replace: partner.rep,
          usedPrimaryImpactPlayer: true,
          nextInningsRole: nextRole,
          reason: buildImpactSubstitutionReason(primarySub, partner.rep, nextRole, true)
        };
      }
    }
  }

  // Priority 2: Other eligible substitutes matching the required next-innings role, ranked by suitability
  const suitableSubs = options.eligibleSubs
    .filter((s) => isSuitableImpactSubForRole(s, nextRole))
    .sort((a, b) => scoreImpactSubSuitability(b, nextRole) - scoreImpactSubSuitability(a, nextRole));

  for (const sub of suitableSubs) {
    const partner = pickBestPartnerForSub(sub);
    if (partner) {
      return {
        subIn: sub,
        replace: partner.rep,
        usedPrimaryImpactPlayer: false,
        nextInningsRole: nextRole,
        reason: buildImpactSubstitutionReason(sub, partner.rep, nextRole, false)
      };
    }
  }

  return null;
}

function decideAIImpactSubstitution(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  teamCode: FranchiseCode
): ImpactSubstitutionRecord | null {
  const recommendation = recommendImpactSubstitution(matchState, season, fixture, teamCode);
  if (!recommendation) return null;

  return executeImpactSubstitution(
    matchState,
    season,
    fixture,
    teamCode,
    recommendation.subIn.playerId,
    recommendation.replace.playerId,
    recommendation.reason,
    {
      usedPrimaryImpactPlayer: recommendation.usedPrimaryImpactPlayer,
      nextInningsRole: recommendation.nextInningsRole
    }
  );
}

function executeImpactSubstitution(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  teamCode: FranchiseCode,
  subInPlayerId: string,
  replacePlayerId: string,
  reason: string,
  meta?: {
    usedPrimaryImpactPlayer?: boolean;
    nextInningsRole?: 'BAT' | 'BOWL';
  }
): ImpactSubstitutionRecord {
  const team = season.franchises[teamCode];
  const side = getTeamSide(fixture, teamCode);
  const subIn = findPlayer(team, subInPlayerId);
  const replaced = findPlayer(team, replacePlayerId);
  if (!subIn || !replaced) {
    throw new Error('Impact Player substitution references invalid squad players.');
  }
  if (subInPlayerId === replacePlayerId) {
    throw new Error('Incoming and outgoing Impact Player cannot be the same player.');
  }

  const options = getImpactSwapOptions(matchState, season, fixture, teamCode);
  if (!options.canUse) {
    throw new Error(`${teamCode} has already used its Impact Player or has no eligible substitution.`);
  }
  if (!options.eligibleSubs.some((p) => p.playerId === subInPlayerId)) {
    throw new Error(`${subIn.name} is not an eligible nominated Impact Player substitute.`);
  }
  if (!options.replaceablePlayers.some((p) => p.playerId === replacePlayerId)) {
    throw new Error(`${replaced.name} cannot be replaced at this stage of the match.`);
  }

  const activeBefore = getActiveTeamXIIds(matchState, fixture, teamCode);
  if (activeBefore.includes(subInPlayerId)) {
    throw new Error(`${subIn.name} is already active in the Playing XI.`);
  }

  const nextOverseas =
    options.currentOverseasCount - (replaced.isOverseas ? 1 : 0) + (subIn.isOverseas ? 1 : 0);
  if (nextOverseas > options.maxOverseasInXI) {
    throw new Error(
      `Impact substitution would exceed max ${options.maxOverseasInXI} overseas players in the XI.`
    );
  }

  const selection = getTeamSelection(fixture, teamCode);
  const currentInnings = matchState.innings[matchState.currentInningsIndex]!;
  const inInningsBreak = matchState.phase === 'INNINGS_BREAK' || currentInnings.isCompleted;
  const recordInningsNumber: 1 | 2 =
    inInningsBreak && currentInnings.inningsNumber === 1 ? 2 : currentInnings.inningsNumber;
  const overText =
    inInningsBreak && currentInnings.inningsNumber === 1
      ? '0.0'
      : formatOversFromBalls(currentInnings.legalBalls);

  const usedPrimary =
    meta?.usedPrimaryImpactPlayer ?? selection.primaryImpactPlayerId === subIn.playerId;
  const nextRole = meta?.nextInningsRole ?? getNextInningsImpactRole(matchState, teamCode);

  const record: ImpactSubstitutionRecord = {
    franchiseCode: teamCode,
    inningsNumber: recordInningsNumber,
    subInPlayerId: subIn.playerId,
    subInPlayerName: subIn.name,
    subInRole: subIn.role,
    replacedPlayerId: replaced.playerId,
    replacedPlayerName: replaced.name,
    replacedRole: replaced.role,
    overText,
    reason,
    usedPrimaryImpactPlayer: usedPrimary,
    nextInningsRole: nextRole
  };

  matchState.impactSubUsed[side] = record;
  matchState.impactPromptShown[side] = true;

  // Update activeXI & battingCard if substituted while batting in a live innings
  if (!inInningsBreak && currentInnings.battingFranchise === teamCode) {
    const xiIdx = currentInnings.activeXIIds.indexOf(replaced.playerId);
    if (xiIdx !== -1) currentInnings.activeXIIds[xiIdx] = subIn.playerId;

    const orderIdx = currentInnings.battingOrderIds.indexOf(replaced.playerId);
    if (orderIdx !== -1) {
      currentInnings.battingOrderIds.splice(orderIdx, 1);
      if (isSuitableImpactSubForRole(subIn, 'BAT')) {
        insertPlayerIntoBattingOrder(currentInnings.battingOrderIds, subIn, team);
      } else {
        currentInnings.battingOrderIds.splice(orderIdx, 0, subIn.playerId);
      }
    }

    const cardIdx = currentInnings.battingCard.findIndex(
      (b) => b.playerId === replaced.playerId
    );
    if (
      cardIdx !== -1 &&
      !currentInnings.battingCard[cardIdx].isOut &&
      currentInnings.battingCard[cardIdx].balls === 0
    ) {
      currentInnings.battingCard.splice(cardIdx, 1);
      const newOrderPos = currentInnings.battingOrderIds.indexOf(subIn.playerId);
      const newEntry: BatterInningsEntry = {
        playerId: subIn.playerId,
        name: subIn.name,
        role: subIn.role,
        isOverseas: subIn.isOverseas,
        battingPosition: newOrderPos !== -1 ? newOrderPos + 1 : cardIdx + 1,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissalKind: null,
        dismissalText: 'not out',
        bowlerId: null,
        fielderId: null
      };
      const insertCardIdx =
        newOrderPos !== -1
          ? Math.min(newOrderPos, currentInnings.battingCard.length)
          : cardIdx;
      currentInnings.battingCard.splice(insertCardIdx, 0, newEntry);
      currentInnings.battingCard.forEach((b, idx) => {
        b.battingPosition = idx + 1;
      });
    }
  } else if (!inInningsBreak) {
    // Bowling side live swap: remove unused bowler card entry for replaced player if never bowled, add subIn if eligible bowler
    const repBowlIdx = currentInnings.bowlingCard.findIndex(
      (b) =>
        b.playerId === replaced.playerId &&
        b.legalBalls === 0 &&
        b.wides === 0 &&
        b.noBalls === 0
    );
    if (repBowlIdx !== -1) {
      currentInnings.bowlingCard.splice(repBowlIdx, 1);
    }
    if (isEligibleBowler(subIn)) {
      ensureBowlerCardEntry(currentInnings, subIn);
    }
  }

  matchState.commentary.push(
    buildComment(
      matchState,
      recordInningsNumber,
      overText,
      'INFO',
      `IMPACT SUB (${teamCode}): ${subIn.name} (${subIn.role}) replaces ${replaced.name} (${replaced.role}). ${reason}`,
      inInningsBreak ? `${currentInnings.runs}/${currentInnings.wickets}` : `${currentInnings.runs}/${currentInnings.wickets}`
    )
  );

  return record;
}

function evaluateSecondInningsStartAIImpactPlayers(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  const config = season.tournamentConfig;
  if (!config.impactPlayerEnabled) return;

  const inn1 = matchState.innings[0];
  if (!inn1 || !inn1.isCompleted || matchState.innings[1]) return;

  // At innings break / start of 2nd innings: evaluate bowling-2nd and batting-2nd teams independently
  const sidesForSecondInnings: FranchiseCode[] = [
    inn1.bowlingFranchise, // Will BAT in 2nd innings
    inn1.battingFranchise  // Will BOWL in 2nd innings
  ];

  for (const code of sidesForSecondInnings) {
    const side = getTeamSide(fixture, code);
    if (matchState.impactSubUsed[side]) continue;

    const isHumanManual =
      isTeamHumanControlled(matchState, code) &&
      !matchState.controlSettings.autoImpactPlayer &&
      !matchState.controlSettings.fullAutoMatch;
    if (isHumanManual) continue;

    decideAIImpactSubstitution(matchState, season, fixture, code);
  }
}

function evaluateStrategicAIImpactPlayers(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  const config = season.tournamentConfig;
  if (!config.impactPlayerEnabled) return;

  const innings = matchState.innings[matchState.currentInningsIndex]!;
  // Normal AI substitution happens at the start of the 2nd innings, never unnecessarily in 1st innings
  if (innings.inningsNumber !== 2 || innings.isCompleted || innings.legalBalls % 6 !== 0) return;

  const sidesToCheck: FranchiseCode[] = [innings.bowlingFranchise, innings.battingFranchise];

  for (const code of sidesToCheck) {
    const side = getTeamSide(fixture, code);
    if (matchState.impactSubUsed[side]) continue;

    // Manual human teams decide on-demand via the persistent USE IMPACT PLAYER action
    const isHumanManual =
      isTeamHumanControlled(matchState, code) &&
      !matchState.controlSettings.autoImpactPlayer &&
      !matchState.controlSettings.fullAutoMatch;
    if (isHumanManual) continue;

    const opts = getImpactSwapOptions(matchState, season, fixture, code);
    if (!opts.canUse) continue;

    decideAIImpactSubstitution(matchState, season, fixture, code);
  }
}

export function ensureNextReadyState(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  const activeRound = getActiveSuperOverRound(matchState);
  const inSO = Boolean(activeRound);
  const innings = getActiveInnings(matchState);
  if (
    !innings ||
    matchState.phase === 'COMPLETED' ||
    matchState.phase === 'INNINGS_BREAK' ||
    matchState.phase === 'SUPER_OVER_BREAK'
  ) {
    return;
  }

  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  const battingTeam = season.franchises[innings.battingFranchise];
  const bowlingTeam = season.franchises[innings.bowlingFranchise];
  const soTag = activeRound ? `[SO #${activeRound.roundNumber}] ` : '';

  // 1. Check vacated crease slot (Next Batter — or nominated openers/3rd batter in Super Over)
  while (!innings.strikerId || !innings.nonStrikerId) {
    const eligibleBatters = activeRound
      ? getEligibleSuperOverBatters(innings, activeRound)
      : getEligibleNextBatters(innings);
    if (eligibleBatters.length === 0) break;

    const humanBatting =
      isTeamHumanControlled(matchState, innings.battingFranchise) &&
      !matchState.controlSettings.autoBattingOrder &&
      !matchState.controlSettings.fullAutoMatch;

    if (humanBatting) {
      const lastWicket = innings.fallOfWickets[innings.fallOfWickets.length - 1];
      const slotNum = activeRound
        ? activeRound.nominatedBatters[getSuperOverInningsSide(activeRound)].length + 1
        : 0;
      matchState.phase = 'WAITING_NEXT_BATTER';
      matchState.pendingDecision = {
        type: 'SELECT_NEXT_BATTER',
        teamCode: innings.battingFranchise,
        promptTitle: activeRound
          ? `Super Over #${activeRound.roundNumber} — Select Batter #${slotNum} (${innings.battingFranchise})`
          : `Select Next Batter for ${innings.battingFranchise}`,
        promptDescription: activeRound
          ? lastWicket && !innings.strikerId && !innings.nonStrikerId
            ? `${lastWicket.batterName} dismissed. Select your 3rd nominated batter (all out at 2 wickets).`
            : lastWicket
              ? `${lastWicket.batterName} dismissed (${lastWicket.dismissalText}). Nominate your final batter (#${slotNum} of 3).`
              : `Nominate batter #${slotNum} of 3 for ${innings.battingFranchise} in Super Over #${activeRound.roundNumber}.`
          : lastWicket
            ? `${lastWicket.batterName} dismissed (${lastWicket.dismissalText}). Choose who walks in next.`
            : 'Choose the next batter to walk to the crease.',
        eligiblePlayerIds: eligibleBatters,
        dismissedPlayerId: lastWicket?.batterId,
        dismissalText: lastWicket?.dismissalText,
        isSuperOver: inSO || undefined,
        superOverNumber: activeRound?.roundNumber
      };
      return;
    }

    const aiNext = activeRound
      ? selectAISuperOverBatter(innings, activeRound, battingTeam)
      : selectAINextBatter(innings, battingTeam, season.tournamentConfig);
    if (!aiNext) break;

    if (!innings.strikerId) innings.strikerId = aiNext;
    else innings.nonStrikerId = aiNext;

    if (activeRound) {
      const side = getSuperOverInningsSide(activeRound);
      if (!activeRound.nominatedBatters[side].includes(aiNext)) {
        activeRound.nominatedBatters[side].push(aiNext);
      }
    }

    const pName = findPlayer(battingTeam, aiNext)?.name ?? aiNext;
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        formatOversFromBalls(innings.legalBalls),
        'INFO',
        `${soTag}${pName} strides out to the middle for ${innings.battingFranchise}.`,
        `${innings.runs}/${innings.wickets}`
      )
    );
  }

  // 2. Strategic AI / Auto-Impact evaluation before an over starts (regulation only)
  if (!inSO && innings.currentBowlerId === null) {
    evaluateStrategicAIImpactPlayers(matchState, season, fixture);
  }

  // 3. Check next bowler before an over starts (including Over 1 / Super Over)
  if (innings.currentBowlerId === null) {
    const bowlingActiveXI = getActiveTeamXIIds(matchState, fixture, innings.bowlingFranchise);
    const bowlingSelection = getTeamSelection(fixture, innings.bowlingFranchise);
    const eligibleBowlers = activeRound
      ? getEligibleSuperOverBowlers(
          matchState,
          activeRound,
          innings,
          bowlingTeam,
          bowlingActiveXI,
          bowlingSelection
        )
      : getEligibleBowlersForOver(
          innings,
          bowlingTeam,
          bowlingActiveXI,
          bowlingSelection,
          season.tournamentConfig
        );

    const humanBowling =
      isTeamHumanControlled(matchState, innings.bowlingFranchise) &&
      !matchState.controlSettings.autoBowlingChanges &&
      !matchState.controlSettings.fullAutoMatch;

    const overNumber = Math.floor(innings.legalBalls / 6) + 1;

    if (humanBowling) {
      matchState.phase = 'WAITING_BOWLER';
      matchState.pendingDecision = {
        type: 'SELECT_BOWLER',
        teamCode: innings.bowlingFranchise,
        promptTitle: activeRound
          ? `Super Over #${activeRound.roundNumber} — Select Bowler (${innings.bowlingFranchise})`
          : `Select Bowler for Over ${overNumber}`,
        promptDescription: activeRound
          ? activeRound.roundNumber > 1
            ? `Choose 1 designated bowler for Super Over #${activeRound.roundNumber} (previous Super Over bowler rested if alternatives exist).`
            : `Choose 1 designated bowler to bowl the 6-ball Super Over for ${innings.bowlingFranchise}.`
          : innings.lastOverBowlerId
            ? `Choose who bowls Over ${overNumber} (previous over bowler cannot bowl consecutive overs).`
            : `Choose your opening bowler for Over ${overNumber}.`,
        eligiblePlayerIds: eligibleBowlers,
        overNumber,
        isSuperOver: inSO || undefined,
        superOverNumber: activeRound?.roundNumber
      };
      return;
    }

    const aiBowlerId = activeRound
      ? eligibleBowlers[0]
      : selectAIBowlerForOver(
          matchState,
          innings,
          bowlingTeam,
          bowlingActiveXI,
          bowlingSelection,
          venue,
          season
        );
    if (!aiBowlerId) {
      throw new Error(`No eligible bowlers available for ${bowlingTeam.code}.`);
    }
    const bowlerPlayer = findPlayer(bowlingTeam, aiBowlerId);
    if (bowlerPlayer) ensureBowlerCardEntry(innings, bowlerPlayer);
    innings.currentBowlerId = aiBowlerId;
    if (activeRound) {
      const side = getSuperOverInningsSide(activeRound);
      activeRound.designatedBowlers[side] = aiBowlerId;
    }
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        `${overNumber - 1}.0`,
        'INFO',
        activeRound
          ? `${soTag}${bowlerPlayer?.name ?? aiBowlerId} takes the ball for Super Over #${activeRound.roundNumber}.`
          : `${bowlerPlayer?.name ?? aiBowlerId} takes the ball for Over ${overNumber}.`,
        `${innings.runs}/${innings.wickets}`
      )
    );
  }

  matchState.pendingDecision = null;
  matchState.phase = 'LIVE';
}

export function createLiveMatchState(
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  nowIso = new Date().toISOString()
): LiveMatchState {
  const prep = fixture.preparation;
  if (!prep || prep.stage !== 'MATCH_READY' || !prep.tossWinner || !prep.tossDecision) {
    throw new Error('Complete Playing XI confirmation and the coin toss before starting the match.');
  }

  const controlMode: MatchControlMode =
    prep.controlMode ??
    (season.franchises[fixture.homeFranchise].isHuman ||
    season.franchises[fixture.awayFranchise].isHuman
      ? 'MANUAL_SINGLE_TEAM'
      : 'AI_SIMULATE_BOTH');

  const controlledFranchise: FranchiseCode | null =
    controlMode === 'AI_SIMULATE_BOTH'
      ? null
      : prep.controlledFranchise ??
        (season.franchises[fixture.homeFranchise].isHuman
          ? fixture.homeFranchise
          : season.franchises[fixture.awayFranchise].isHuman
            ? fixture.awayFranchise
            : null);

  const opposingFranchise: FranchiseCode | null =
    controlledFranchise === fixture.homeFranchise
      ? fixture.awayFranchise
      : controlledFranchise === fixture.awayFranchise
        ? fixture.homeFranchise
        : null;

  const controlSettings = prep.controlSettingsOverride ?? season.tournamentConfig.controlSettings;

  const battingFirst: FranchiseCode =
    prep.tossDecision === 'BAT'
      ? prep.tossWinner
      : prep.tossWinner === fixture.homeFranchise
        ? fixture.awayFranchise
        : fixture.homeFranchise;
  const bowlingFirst: FranchiseCode =
    battingFirst === fixture.homeFranchise ? fixture.awayFranchise : fixture.homeFranchise;

  const batTeam = season.franchises[battingFirst];
  const bowlTeam = season.franchises[bowlingFirst];
  const batSel = getTeamSelection(fixture, battingFirst);
  const bowlSel = getTeamSelection(fixture, bowlingFirst);

  const innings1 = createInningsScorecard(
    1,
    battingFirst,
    bowlingFirst,
    null,
    batTeam,
    batSel,
    bowlTeam,
    bowlSel,
    batSel.playingXIIds,
    season.tournamentConfig,
    bowlSel.playingXIIds
  );

  const opener1 = findPlayer(batTeam, innings1.strikerId ?? '')?.name ?? 'Opener 1';
  const opener2 = findPlayer(batTeam, innings1.nonStrikerId ?? '')?.name ?? 'Opener 2';

  const rngSeed =
    ((season.auctionSeed * 2654435761) ^
      (fixture.matchNumber * 2246822519) ^
      Date.now()) >>>
    0 || 13372026;

  const matchState: LiveMatchState = {
    seasonId: season.id,
    fixtureId: fixture.id,
    matchNumber: fixture.matchNumber,
    controlMode,
    controlledFranchise,
    opposingFranchise,
    controlSettings: { ...controlSettings },
    speed: season.tournamentConfig.matchSpeed,
    phase: 'LIVE',
    currentInningsIndex: 0,
    innings: [innings1, null],
    impactSubUsed: { home: null, away: null },
    impactPromptShown: { home: false, away: false },
    pendingDecision: null,
    commentary: [
      {
        id: 'c_intro_1',
        inningsNumber: 1,
        overText: '0.0',
        eventType: 'INFO',
        text: `${FRANCHISE_BY_CODE[prep.tossWinner].name} won the toss and chose to ${
          prep.tossDecision === 'BAT' ? 'bat' : 'bowl'
        } first at ${fixture.venueName}. ${opener1} and ${opener2} open the batting for ${battingFirst}.`,
        scoreText: '0/0'
      }
    ],
    result: null,
    deliveryCounter: 0,
    rngState: rngSeed,
    startedAt: nowIso,
    updatedAt: nowIso,
    completedAt: null
  };

  ensureNextReadyState(matchState, season, fixture);
  return matchState;
}

function createSuperOverInningsScorecard(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  inningsNumber: 1 | 2,
  battingFranchise: FranchiseCode,
  bowlingFranchise: FranchiseCode,
  target: number | null
): InningsScorecard {
  const batTeam = season.franchises[battingFranchise];
  const bowlTeam = season.franchises[bowlingFranchise];
  const batSel = getTeamSelection(fixture, battingFranchise);
  const bowlSel = getTeamSelection(fixture, bowlingFranchise);
  const batActiveXI = getActiveTeamXIIds(matchState, fixture, battingFranchise);
  const bowlActiveXI = getActiveTeamXIIds(matchState, fixture, bowlingFranchise);

  const card = createInningsScorecard(
    inningsNumber,
    battingFranchise,
    bowlingFranchise,
    target,
    batTeam,
    batSel,
    bowlTeam,
    bowlSel,
    batActiveXI,
    season.tournamentConfig,
    bowlActiveXI
  );

  // Super Over rules: 6 legal deliveries max, batters & bowler nominated explicitly
  card.maxBalls = 6;
  card.strikerId = null;
  card.nonStrikerId = null;
  card.currentBowlerId = null;
  return card;
}

function formatSuperOverRoundSummary(round: SuperOverRound): string {
  const i1 = round.innings[0];
  const i2 = round.innings[1];
  const part1 = `${i1.battingFranchise} ${i1.runs}/${i1.wickets}`;
  if (!i2) return `SO #${round.roundNumber}: ${part1}`;
  const part2 = `${i2.battingFranchise} ${i2.runs}/${i2.wickets}`;
  return `SO #${round.roundNumber}: ${part1} vs ${part2}${round.isTied ? ' (Tied)' : ''}`;
}

function beginSuperOverRound(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  roundNumber: number
): void {
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  if (!inn1 || !inn2) return;

  if (roundNumber > 50) {
    throw new Error('Super Over exceeded maximum safety limit of 50 tied rounds.');
  }

  let firstBatting: FranchiseCode;
  let secondBatting: FranchiseCode;

  if (!matchState.superOver) {
    const homeScoreInn = inn1.battingFranchise === fixture.homeFranchise ? inn1 : inn2;
    const awayScoreInn = inn1.battingFranchise === fixture.awayFranchise ? inn1 : inn2;
    matchState.superOver = {
      currentRoundNumber: 1,
      rounds: [],
      regulationHomeScoreText: `${homeScoreInn.runs}/${homeScoreInn.wickets} (${formatOversFromBalls(homeScoreInn.legalBalls)})`,
      regulationAwayScoreText: `${awayScoreInn.runs}/${awayScoreInn.wickets} (${formatOversFromBalls(awayScoreInn.legalBalls)})`,
      regulationRuns: inn1.runs,
      winner: null,
      loser: null
    };
    // Competition rule: team batting second in regulation bats first in Super Over #1
    firstBatting = inn2.battingFranchise;
    secondBatting = inn1.battingFranchise;
  } else {
    const prevRound = matchState.superOver.rounds[matchState.superOver.rounds.length - 1];
    // Standard IPL rule: team that batted second in previous Super Over bats first in the next
    firstBatting = prevRound ? prevRound.secondBattingFranchise : inn1.battingFranchise;
    secondBatting = prevRound ? prevRound.firstBattingFranchise : inn2.battingFranchise;
    matchState.superOver.currentRoundNumber = roundNumber;
  }

  const soInn1 = createSuperOverInningsScorecard(
    matchState,
    season,
    fixture,
    1,
    firstBatting,
    secondBatting,
    null
  );

  const round: SuperOverRound = {
    roundNumber,
    firstBattingFranchise: firstBatting,
    secondBattingFranchise: secondBatting,
    currentInningsIndex: 0,
    innings: [soInn1, null],
    nominatedBatters: { first: [], second: [] },
    designatedBowlers: { first: null, second: null },
    isTied: false,
    winner: null
  };

  matchState.superOver.rounds.push(round);
  matchState.pendingDecision = null;
  matchState.impactPreviousState = null;

  const headline =
    roundNumber === 1
      ? `MATCH TIED (${inn1.runs}/${inn1.wickets} vs ${inn2.runs}/${inn2.wickets})! Going to Super Over #1 — ${firstBatting} bat first, ${secondBatting} bowl.`
      : `SUPER OVER #${roundNumber - 1} TIED! Going to Super Over #${roundNumber} — ${firstBatting} bat first, ${secondBatting} bowl.`;

  matchState.commentary.push(
    buildComment(
      matchState,
      2,
      formatOversFromBalls(inn2.legalBalls),
      'RESULT',
      headline,
      `Tied ${inn1.runs}`
    )
  );

  const autoRun =
    matchState.controlMode === 'AI_SIMULATE_BOTH' || matchState.controlSettings.fullAutoMatch;
  if (autoRun) {
    matchState.phase = 'LIVE';
    ensureNextReadyState(matchState, season, fixture);
  } else {
    matchState.phase = 'SUPER_OVER_BREAK';
  }
  matchState.updatedAt = new Date().toISOString();
}

function resumeSuperOverBreak(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  const round = getActiveSuperOverRound(matchState);
  if (!round) {
    throw new Error('No active Super Over round to start.');
  }

  const soInn1 = round.innings[0];
  if (!soInn1.isCompleted && round.currentInningsIndex === 0) {
    matchState.phase = 'LIVE';
    ensureNextReadyState(matchState, season, fixture);
    matchState.updatedAt = new Date().toISOString();
    return;
  }

  if (soInn1.isCompleted && !round.innings[1]) {
    const soInn2 = createSuperOverInningsScorecard(
      matchState,
      season,
      fixture,
      2,
      round.secondBattingFranchise,
      round.firstBattingFranchise,
      soInn1.runs + 1
    );
    round.currentInningsIndex = 1;
    round.innings[1] = soInn2;
    matchState.phase = 'LIVE';

    matchState.commentary.push(
      buildComment(
        matchState,
        2,
        '0.0',
        'INFO',
        `[SO #${round.roundNumber}] ${round.secondBattingFranchise} need ${soInn1.runs + 1} runs from 6 legal balls to win Super Over #${round.roundNumber}.`,
        `0/0 (Target ${soInn1.runs + 1})`
      )
    );

    ensureNextReadyState(matchState, season, fixture);
    matchState.updatedAt = new Date().toISOString();
    return;
  }

  matchState.phase = 'LIVE';
  ensureNextReadyState(matchState, season, fixture);
  matchState.updatedAt = new Date().toISOString();
}

function handleSuperOverInningsCompleted(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  round: SuperOverRound,
  innings: InningsScorecard
): void {
  const scoreStr = `${innings.runs}/${innings.wickets}`;
  const oversAfterText = formatOversFromBalls(innings.legalBalls);

  if (innings.inningsNumber === 1) {
    matchState.phase = 'SUPER_OVER_BREAK';
    matchState.commentary.push(
      buildComment(
        matchState,
        1,
        oversAfterText,
        'OVER_END',
        `[SO #${round.roundNumber}] END OF 1ST SUPER OVER INNINGS: ${innings.battingFranchise} finish on ${scoreStr} (${oversAfterText} ov). ${innings.bowlingFranchise} need ${innings.runs + 1} to win.`,
        scoreStr
      )
    );
    return;
  }

  const soInn1 = round.innings[0];
  const soInn2 = round.innings[1];
  if (!soInn1 || !soInn2) return;

  if (soInn2.runs > soInn1.runs) {
    round.winner = soInn2.battingFranchise;
    matchState.superOver!.winner = soInn2.battingFranchise;
    matchState.superOver!.loser = soInn1.battingFranchise;
    finalizeMatchWithSuperOverWinner(matchState, season, fixture);
  } else if (soInn1.runs > soInn2.runs) {
    round.winner = soInn1.battingFranchise;
    matchState.superOver!.winner = soInn1.battingFranchise;
    matchState.superOver!.loser = soInn2.battingFranchise;
    finalizeMatchWithSuperOverWinner(matchState, season, fixture);
  } else {
    round.isTied = true;
    beginSuperOverRound(matchState, season, fixture, round.roundNumber + 1);
  }
}

export function startSecondInnings(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  if (matchState.phase === 'SUPER_OVER_BREAK' && isInActiveSuperOver(matchState)) {
    resumeSuperOverBreak(matchState, season, fixture);
    return;
  }

  const inn1 = matchState.innings[0];
  if (!inn1.isCompleted) {
    throw new Error('First innings is not complete yet.');
  }
  if (matchState.innings[1]) return;

  // Ensure AI teams finalize start-of-2nd-innings Impact Player decisions before 2nd innings XI/cards initialize
  evaluateSecondInningsStartAIImpactPlayers(matchState, season, fixture);

  const battingSecond = inn1.bowlingFranchise;
  const bowlingSecond = inn1.battingFranchise;
  const target = inn1.runs + 1;

  const batTeam = season.franchises[battingSecond];
  const bowlTeam = season.franchises[bowlingSecond];
  const batSel = getTeamSelection(fixture, battingSecond);
  const bowlSel = getTeamSelection(fixture, bowlingSecond);
  const batActiveXI = getActiveTeamXIIds(matchState, fixture, battingSecond);
  const bowlActiveXI = getActiveTeamXIIds(matchState, fixture, bowlingSecond);

  const innings2 = createInningsScorecard(
    2,
    battingSecond,
    bowlingSecond,
    target,
    batTeam,
    batSel,
    bowlTeam,
    bowlSel,
    batActiveXI,
    season.tournamentConfig,
    bowlActiveXI
  );

  matchState.currentInningsIndex = 1;
  matchState.innings[1] = innings2;
  matchState.phase = 'LIVE';

  const opener1 = findPlayer(batTeam, innings2.strikerId ?? '')?.name ?? 'Opener 1';
  const opener2 = findPlayer(batTeam, innings2.nonStrikerId ?? '')?.name ?? 'Opener 2';

  matchState.commentary.push(
    buildComment(
      matchState,
      2,
      '0.0',
      'INFO',
      `INNINGS BREAK COMPLETE: ${battingSecond} require ${target} runs from ${season.tournamentConfig.oversPerInnings} overs to win. ${opener1} & ${opener2} walk out for the chase.`,
      `0/0 (Target ${target})`
    )
  );

  ensureNextReadyState(matchState, season, fixture);
  matchState.updatedAt = new Date().toISOString();
}

function computePlayerOfTheMatch(
  inn1: InningsScorecard,
  inn2: InningsScorecard,
  winner: FranchiseCode | null,
  superOverRounds: SuperOverRound[]
): { potmId?: string; potmName?: string } {
  let potmId: string | undefined;
  let potmName: string | undefined;
  let bestImpact = -1;
  const scores = new Map<string, { name: string; impact: number }>();

  const addImpact = (playerId: string, name: string, delta: number) => {
    const prev = scores.get(playerId);
    const nextImpact = (prev?.impact ?? 0) + delta;
    scores.set(playerId, { name, impact: nextImpact });
    if (nextImpact > bestImpact) {
      bestImpact = nextImpact;
      potmId = playerId;
      potmName = name;
    }
  };

  const evaluateCard = (inn: InningsScorecard, wonTeam: FranchiseCode | null, scale: number) => {
    const winMult = inn.battingFranchise === wonTeam ? 1.15 : 0.95;
    for (const b of inn.battingCard) {
      if (b.balls === 0 && !b.isOut) continue;
      const srBonus = b.balls >= 10 ? ((b.runs / b.balls) * 100 - 125) * 0.12 : 0;
      const impact = (b.runs * 1.15 + b.sixes * 2 + b.fours * 0.75 + srBonus) * winMult * scale;
      addImpact(b.playerId, b.name, impact);
    }
    const bowlWinMult = inn.bowlingFranchise === wonTeam ? 1.15 : 0.95;
    for (const bw of inn.bowlingCard) {
      if (bw.legalBalls === 0) continue;
      const econ = bw.runsConceded / (bw.legalBalls / 6);
      const econBonus = bw.legalBalls >= 12 ? Math.max(-10, (8.5 - econ) * 4) : 0;
      const impact = (bw.wickets * 24 + bw.maidens * 10 + bw.dots * 0.6 + econBonus) * bowlWinMult * scale;
      addImpact(bw.playerId, bw.name, impact);
    }
  };

  evaluateCard(inn1, winner, 1);
  evaluateCard(inn2, winner, 1);
  for (const round of superOverRounds) {
    evaluateCard(round.innings[0], winner, 0.75);
    if (round.innings[1]) {
      evaluateCard(round.innings[1], winner, 0.75);
    }
  }

  return { potmId, potmName };
}

function finalizeMatchWithSuperOverWinner(
  matchState: LiveMatchState,
  _season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const so = matchState.superOver;
  if (!inn1 || !inn2 || !so || !so.winner || !so.loser) return;

  const roundsCount = so.rounds.length;
  const superOverSummaryText = so.rounds.map(formatSuperOverRoundSummary).join(' · ');
  const regulationScoreText = `${fixture.homeFranchise} ${so.regulationHomeScoreText} vs ${fixture.awayFranchise} ${so.regulationAwayScoreText}`;
  const roundLabel = roundsCount > 1 ? ` (SO #${roundsCount})` : '';
  const marginText = `${so.winner} won via Super Over${roundLabel} (Match Tied ${inn1.runs}–${inn2.runs})`;

  const { potmId, potmName } = computePlayerOfTheMatch(inn1, inn2, so.winner, so.rounds);

  const summary: MatchResultSummary = {
    winner: so.winner,
    loser: so.loser,
    isTie: false,
    isNoResult: false,
    superOverPlayed: true,
    superOverCount: roundsCount,
    regulationScoreText,
    superOverSummaryText,
    marginText,
    homeScoreText: so.regulationHomeScoreText,
    awayScoreText: so.regulationAwayScoreText,
    playerOfTheMatchId: potmId,
    playerOfTheMatchName: potmName
  };

  const now = new Date().toISOString();
  matchState.result = summary;
  matchState.phase = 'COMPLETED';
  matchState.pendingDecision = null;
  matchState.completedAt = now;
  matchState.updatedAt = now;

  const finalRound = so.rounds[so.rounds.length - 1];
  const finalInn = finalRound?.innings[1] ?? finalRound?.innings[0] ?? inn2;

  matchState.commentary.push(
    buildComment(
      matchState,
      2,
      formatOversFromBalls(finalInn.legalBalls),
      'RESULT',
      `SUPER OVER RESULT: ${marginText}. ${superOverSummaryText}.${potmName ? ` Player of the Match: ${potmName}.` : ''}`,
      `${finalInn.runs}/${finalInn.wickets}`
    )
  );

  syncFixtureResultFromLiveState(fixture, matchState);
}

function finalizeMatchOutcome(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  if (!inn1 || !inn2) return;

  const homeScoreInn =
    inn1.battingFranchise === fixture.homeFranchise ? inn1 : inn2;
  const awayScoreInn =
    inn1.battingFranchise === fixture.awayFranchise ? inn1 : inn2;

  const homeScoreText = `${homeScoreInn.runs}/${homeScoreInn.wickets} (${formatOversFromBalls(homeScoreInn.legalBalls)})`;
  const awayScoreText = `${awayScoreInn.runs}/${awayScoreInn.wickets} (${formatOversFromBalls(awayScoreInn.legalBalls)})`;

  // Regulation tie ALWAYS transitions into a real persisted ball-by-ball Super Over
  if (inn1.runs === inn2.runs) {
    beginSuperOverRound(matchState, season, fixture, 1);
    return;
  }

  let winner: FranchiseCode;
  let loser: FranchiseCode;
  let marginText: string;

  if (inn2.runs > inn1.runs) {
    winner = inn2.battingFranchise;
    loser = inn1.battingFranchise;
    const wicketsRemaining = Math.max(1, 10 - inn2.wickets);
    marginText = `${winner} won by ${wicketsRemaining} ${wicketsRemaining === 1 ? 'wicket' : 'wickets'}`;
  } else {
    winner = inn1.battingFranchise;
    loser = inn2.battingFranchise;
    const runsMargin = inn1.runs - inn2.runs;
    marginText = `${winner} won by ${runsMargin} ${runsMargin === 1 ? 'run' : 'runs'}`;
  }

  const { potmId, potmName } = computePlayerOfTheMatch(inn1, inn2, winner, []);

  const summary: MatchResultSummary = {
    winner,
    loser,
    isTie: false,
    isNoResult: false,
    superOverPlayed: false,
    marginText,
    homeScoreText,
    awayScoreText,
    playerOfTheMatchId: potmId,
    playerOfTheMatchName: potmName
  };

  const now = new Date().toISOString();
  matchState.result = summary;
  matchState.phase = 'COMPLETED';
  matchState.pendingDecision = null;
  matchState.completedAt = now;
  matchState.updatedAt = now;

  matchState.commentary.push(
    buildComment(
      matchState,
      2,
      formatOversFromBalls(inn2.legalBalls),
      'RESULT',
      `MATCH RESULT: ${marginText}.${potmName ? ` Player of the Match: ${potmName}.` : ''}`,
      `${inn2.runs}/${inn2.wickets}`
    )
  );

  syncFixtureResultFromLiveState(fixture, matchState);
}

export function syncFixtureResultFromLiveState(
  fixture: TournamentFixture,
  matchState: LiveMatchState
): void {
  fixture.matchState = matchState;
  if (matchState.phase === 'COMPLETED' && matchState.result) {
    fixture.status = 'COMPLETED';
    fixture.result = matchState.result;
    if (fixture.preparation) {
      fixture.preparation.stage = 'COMPLETED';
      fixture.preparation.updatedAt = matchState.updatedAt;
    }
  } else {
    fixture.status = 'IN_PROGRESS';
    if (fixture.preparation) {
      fixture.preparation.stage = 'IN_PROGRESS';
      fixture.preparation.updatedAt = matchState.updatedAt;
    }
  }
}

export function resolveSingleDelivery(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): LiveMatchState {
  if (matchState.phase !== 'LIVE') {
    return matchState;
  }

  const activeRound = getActiveSuperOverRound(matchState);
  const inSO = Boolean(activeRound);
  const soTag = activeRound ? `[SO #${activeRound.roundNumber}] ` : '';
  const innings = getActiveInnings(matchState);
  if (!innings || innings.isCompleted) return matchState;
  if (!innings.strikerId || !innings.nonStrikerId || !innings.currentBowlerId) {
    ensureNextReadyState(matchState, season, fixture);
    return matchState;
  }

  const batTeam = season.franchises[innings.battingFranchise];
  const bowlTeam = season.franchises[innings.bowlingFranchise];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  const config = season.tournamentConfig;
  const conditions = season.auctionConfig.simulatedConditions;

  const strikerPlayer = findPlayer(batTeam, innings.strikerId);
  const nonStrikerPlayer = findPlayer(batTeam, innings.nonStrikerId);
  const bowlerPlayer = findPlayer(bowlTeam, innings.currentBowlerId);
  const strikerCard = innings.battingCard.find((b) => b.playerId === innings.strikerId)!;
  const bowlerCard = ensureBowlerCardEntry(innings, bowlerPlayer!);

  const sAttrs = getSafePlayerAttrs(strikerPlayer);
  const bAttrs = getSafePlayerAttrs(bowlerPlayer);
  const isSpin = bowlerPlayer ? isSpinBowlerProfile(bowlerPlayer) : false;

  const totalOvers = inSO ? 1 : config.oversPerInnings;
  const currentOverIdx = Math.floor(innings.legalBalls / 6) + 1;
  const ppEnd = Math.max(2, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.max(ppEnd + 2, totalOvers - Math.max(2, Math.floor(totalOvers * 0.25)) + 1);
  const isPP = inSO ? false : currentOverIdx <= ppEnd;
  const isDeath = inSO ? true : currentOverIdx >= deathStart;

  const bowlSkill = isSpin ? bAttrs.spinBowling : bAttrs.paceBowling;
  const phaseBowlSkill = isDeath ? bowlSkill * 0.55 + bAttrs.deathBowling * 0.45 : bowlSkill;
  const formBonus = (sAttrs.recentForm - 68) * 0.18 + (bAttrs.recentForm - 68) * -0.14;
  const careerRunBonus =
    strikerPlayer && strikerPlayer.seasonStats.runs > 120 ? 2.5 : 0;

  // Pitch + Weather modifiers
  let pitchFactor = (venue.battingFriendliness - 72) * 0.24;
  if (isSpin) pitchFactor -= (venue.spinAssistance - 68) * 0.22;
  else pitchFactor -= (venue.paceAssistance - 68) * 0.18;

  if (venue.boundarySize === 'Small') pitchFactor += 4;
  else if (venue.boundarySize === 'Large') pitchFactor -= 3.5;

  if (conditions.enabled) {
    if (innings.inningsNumber === 2) {
      if (conditions.dewFactor === 'Heavy') pitchFactor += isSpin ? 8 : 4;
      else if (conditions.dewFactor === 'Moderate') pitchFactor += 2.5;
    }
    if (!isSpin && isPP && conditions.cloudCoverPct >= 65) {
      pitchFactor -= 4;
    }
  }

  // Match-pressure & Chase pacing
  let aggressionMod = 1.0;
  let riskMod = 1.0;

  if (isPP) {
    aggressionMod += 0.14;
    riskMod += 0.05;
  } else if (isDeath) {
    aggressionMod += 0.34;
    riskMod += 0.38;
  }

  if (innings.inningsNumber === 2 && innings.target !== null) {
    const runsNeeded = innings.target - innings.runs;
    const ballsLeft = Math.max(1, innings.maxBalls - innings.legalBalls);
    const rrr = (runsNeeded / ballsLeft) * 6;
    if (rrr >= 12) {
      aggressionMod += 0.28;
      riskMod += 0.35;
    } else if (rrr >= 9.5) {
      aggressionMod += 0.14;
      riskMod += 0.14;
    } else if (rrr <= 6.5 && wicketsRemainingPct(innings, inSO ? 2 : 10) > 0.5) {
      aggressionMod -= 0.12;
      riskMod -= 0.18;
    }
  } else if (!inSO && innings.wickets >= 5 && !isDeath) {
    aggressionMod -= 0.18;
    riskMod -= 0.12;
  }

  // Settled batter gets smoother boundary timing; brand new batter slight early vulnerability
  const settledMod = strikerCard.balls >= 12 ? 0.12 : strikerCard.balls <= 3 ? -0.08 : 0;
  const newBatterRisk = strikerCard.balls <= 3 ? 0.15 : 0;

  const batPower =
    (isDeath ? sAttrs.finishing * 0.45 + sAttrs.powerHitting * 0.45 + sAttrs.anchoring * 0.1 :
     isPP ? sAttrs.powerHitting * 0.55 + sAttrs.anchoring * 0.3 + sAttrs.consistency * 0.15 :
     sAttrs.anchoring * 0.45 + sAttrs.powerHitting * 0.35 + sAttrs.consistency * 0.2) +
    formBonus +
    careerRunBonus +
    pitchFactor;

  const netBatEdge = (batPower - phaseBowlSkill) / 100; // typically -0.30 to +0.35

  // Compute unnormalized outcome weights for this single delivery
  const wideWeight = Math.max(1.2, 3.0 - (bAttrs.consistency - 68) * 0.04 + (isDeath ? 0.8 : 0));
  const noBallWeight = Math.max(0.3, 0.7 - (bAttrs.consistency - 68) * 0.01 + (isSpin ? -0.25 : 0.15));
  const byeLegByeWeight = 1.6;

  const wicketWeight = Math.max(
    1.8,
    (4.6 - netBatEdge * 3.8) * (riskMod + newBatterRisk) * (1 - settledMod * 0.4)
  );
  const sixWeight = Math.max(
    1.5,
    (5.2 + netBatEdge * 5.0 + (sAttrs.powerHitting - 68) * 0.08) *
      Math.max(0.55, aggressionMod + settledMod)
  );
  const fourWeight = Math.max(
    4.5,
    (11.0 + netBatEdge * 6.5) * Math.max(0.65, aggressionMod + settledMod * 0.6)
  );
  const threeWeight = venue.boundarySize === 'Large' ? 0.9 : 0.4;
  const twoWeight = Math.max(3.5, 6.8 + (sAttrs.consistency - 68) * 0.05);
  const oneWeight = Math.max(20, 34 + (sAttrs.anchoring - 68) * 0.15);
  const dotWeight = Math.max(18, 33 - netBatEdge * 10 - (aggressionMod - 1) * 14);

  type RawEvent =
    | 'DOT'
    | '1'
    | '2'
    | '3'
    | '4'
    | '6'
    | 'WICKET'
    | 'WIDE'
    | 'NO_BALL'
    | 'BYE_OR_LB';

  const chosen = pickWeighted<RawEvent>(matchState, [
    { item: 'DOT', weight: dotWeight },
    { item: '1', weight: oneWeight },
    { item: '2', weight: twoWeight },
    { item: '3', weight: threeWeight },
    { item: '4', weight: fourWeight },
    { item: '6', weight: sixWeight },
    { item: 'WICKET', weight: wicketWeight },
    { item: 'WIDE', weight: wideWeight },
    { item: 'NO_BALL', weight: noBallWeight },
    { item: 'BYE_OR_LB', weight: byeLegByeWeight }
  ]);

  let legalBall = true;
  let batRuns = 0;
  let extraRuns = 0;
  let extraKind: ExtraKind = 'NONE';
  let isWicket = false;
  let dismissalKind: DismissalKind | null = null;
  let dismissedPlayerId: string | null = null;
  let fielderId: string | null = null;
  let label = '0';

  const bowlActiveXI = getActiveTeamXIIds(matchState, fixture, innings.bowlingFranchise);
  const bowlSel = getTeamSelection(fixture, innings.bowlingFranchise);
  const pickFielder = (preferKeeper = false): TournamentPlayerRecord | undefined => {
    if (preferKeeper) {
      return findPlayer(bowlTeam, bowlSel.wicketkeeperId) ?? bowlerPlayer;
    }
    const pool = bowlActiveXI
      .filter((id) => id !== innings.currentBowlerId)
      .map((id) => findPlayer(bowlTeam, id))
      .filter((p): p is TournamentPlayerRecord => Boolean(p));
    if (pool.length === 0) return bowlerPlayer;
    return pool[Math.floor(nextRand(matchState) * pool.length)];
  };

  if (chosen === 'WIDE') {
    legalBall = false;
    extraKind = 'WIDE';
    extraRuns = nextRand(matchState) < 0.08 ? 2 : 1; // occasional wide + run
    label = extraRuns > 1 ? `Wd+${extraRuns - 1}` : 'Wd';
    innings.extras.wides += extraRuns;
    innings.extras.total += extraRuns;
    bowlerCard.wides += 1;
    bowlerCard.runsConceded += extraRuns;
  } else if (chosen === 'NO_BALL') {
    legalBall = false;
    extraKind = 'NO_BALL';
    extraRuns = 1;
    innings.extras.noBalls += 1;
    innings.extras.total += 1;
    bowlerCard.noBalls += 1;

    // Runs off the no-ball
    batRuns = pickWeighted<number>(matchState, [
      { item: 0, weight: 28 },
      { item: 1, weight: 32 },
      { item: 2, weight: 10 },
      { item: 4, weight: 20 },
      { item: 6, weight: 10 }
    ]);
    strikerCard.balls += 1; // In cricket, batter receives a ball on a no-ball
    strikerCard.runs += batRuns;
    if (batRuns === 4) {
      strikerCard.fours += 1;
      bowlerCard.foursConceded += 1;
    } else if (batRuns === 6) {
      strikerCard.sixes += 1;
      bowlerCard.sixesConceded += 1;
    }
    bowlerCard.runsConceded += 1 + batRuns;
    label = batRuns > 0 ? `Nb+${batRuns}` : 'Nb';
  } else if (chosen === 'BYE_OR_LB') {
    legalBall = true;
    extraKind = nextRand(matchState) < 0.7 ? 'LEG_BYE' : 'BYE';
    extraRuns = nextRand(matchState) < 0.78 ? 1 : nextRand(matchState) < 0.85 ? 2 : 4;
    label = `${extraKind === 'BYE' ? 'B' : 'LB'}${extraRuns}`;
    if (extraKind === 'BYE') innings.extras.byes += extraRuns;
    else innings.extras.legByes += extraRuns;
    innings.extras.total += extraRuns;
    strikerCard.balls += 1;
  } else if (chosen === 'WICKET') {
    legalBall = true;
    isWicket = true;
    label = 'W';
    strikerCard.balls += 1;

    const keeper = findPlayer(bowlTeam, bowlSel.wicketkeeperId);
    const kind = pickWeighted<DismissalKind>(matchState, [
      { item: 'CAUGHT', weight: 58 },
      { item: 'BOWLED', weight: 20 },
      { item: 'LBW', weight: 10 },
      { item: 'RUN_OUT', weight: 7 },
      { item: 'STUMPED', weight: isSpin ? 4 : 0 },
      { item: 'HIT_WICKET', weight: 1 }
    ]);
    dismissalKind = kind;

    if (kind === 'CAUGHT') {
      const catcher = pickFielder(nextRand(matchState) < 0.2);
      fielderId = catcher?.playerId ?? null;
      dismissedPlayerId = innings.strikerId;
      bowlerCard.wickets += 1;
      strikerCard.isOut = true;
      strikerCard.dismissalKind = 'CAUGHT';
      strikerCard.bowlerId = bowlerPlayer?.playerId ?? null;
      strikerCard.fielderId = fielderId;
      strikerCard.dismissalText =
        catcher && catcher.playerId === bowlerPlayer?.playerId
          ? `c & b ${bowlerPlayer.name}`
          : `c ${catcher?.name ?? 'Sub'} b ${bowlerPlayer?.name ?? 'Bowler'}`;
    } else if (kind === 'BOWLED') {
      dismissedPlayerId = innings.strikerId;
      bowlerCard.wickets += 1;
      strikerCard.isOut = true;
      strikerCard.dismissalKind = 'BOWLED';
      strikerCard.bowlerId = bowlerPlayer?.playerId ?? null;
      strikerCard.dismissalText = `b ${bowlerPlayer?.name ?? 'Bowler'}`;
    } else if (kind === 'LBW') {
      dismissedPlayerId = innings.strikerId;
      bowlerCard.wickets += 1;
      strikerCard.isOut = true;
      strikerCard.dismissalKind = 'LBW';
      strikerCard.bowlerId = bowlerPlayer?.playerId ?? null;
      strikerCard.dismissalText = `lbw b ${bowlerPlayer?.name ?? 'Bowler'}`;
    } else if (kind === 'STUMPED') {
      fielderId = keeper?.playerId ?? null;
      dismissedPlayerId = innings.strikerId;
      bowlerCard.wickets += 1;
      strikerCard.isOut = true;
      strikerCard.dismissalKind = 'STUMPED';
      strikerCard.bowlerId = bowlerPlayer?.playerId ?? null;
      strikerCard.fielderId = fielderId;
      strikerCard.dismissalText = `st ${keeper?.name ?? 'WK'} b ${bowlerPlayer?.name ?? 'Bowler'}`;
    } else if (kind === 'HIT_WICKET') {
      dismissedPlayerId = innings.strikerId;
      bowlerCard.wickets += 1;
      strikerCard.isOut = true;
      strikerCard.dismissalKind = 'HIT_WICKET';
      strikerCard.bowlerId = bowlerPlayer?.playerId ?? null;
      strikerCard.dismissalText = `hit wicket b ${bowlerPlayer?.name ?? 'Bowler'}`;
    } else {
      // RUN_OUT (can dismiss non-striker ~30% of the time)
      const fielder = pickFielder(false);
      fielderId = fielder?.playerId ?? null;
      const outNonStriker = nextRand(matchState) < 0.3;
      const victimCard = outNonStriker
        ? innings.battingCard.find((b) => b.playerId === innings.nonStrikerId)!
        : strikerCard;
      dismissedPlayerId = victimCard.playerId;
      victimCard.isOut = true;
      victimCard.dismissalKind = 'RUN_OUT';
      victimCard.fielderId = fielderId;
      victimCard.dismissalText = `run out (${fielder?.name ?? 'Fielder'})`;
    }
  } else {
    legalBall = true;
    batRuns = chosen === 'DOT' ? 0 : Number(chosen);
    label = String(batRuns);
    strikerCard.balls += 1;
    strikerCard.runs += batRuns;
    bowlerCard.runsConceded += batRuns;
    if (batRuns === 0) {
      bowlerCard.dots += 1;
    } else if (batRuns === 4) {
      strikerCard.fours += 1;
      bowlerCard.foursConceded += 1;
    } else if (batRuns === 6) {
      strikerCard.sixes += 1;
      bowlerCard.sixesConceded += 1;
    }
  }

  const prevRuns = strikerCard.runs - batRuns;
  const prevBowlerWickets = bowlerCard.wickets - (isWicket && dismissalKind !== 'RUN_OUT' ? 1 : 0);

  const totalBallRuns = batRuns + extraRuns;
  innings.runs += totalBallRuns;
  innings.currentOverRuns += totalBallRuns;
  if (isWicket) {
    innings.wickets += 1;
  }

  if (legalBall) {
    innings.legalBalls += 1;
    bowlerCard.legalBalls += 1;
    innings.currentPartnershipBalls += 1;
  }
  innings.currentPartnershipRuns += totalBallRuns;

  matchState.deliveryCounter += 1;
  const oversAfterText = formatOversFromBalls(innings.legalBalls);
  const overNum = Math.floor((Math.max(0, innings.legalBalls - (legalBall ? 1 : 0))) / 6) + 1;
  const ballInOver = legalBall ? ((innings.legalBalls - 1) % 6) + 1 : (innings.legalBalls % 6) + 1;

  const event: DeliveryBallEvent = {
    sequence: matchState.deliveryCounter,
    overNumber: overNum,
    ballInOver,
    legalBall,
    strikerId: strikerCard.playerId,
    strikerName: strikerCard.name,
    nonStrikerId: nonStrikerPlayer?.playerId ?? '',
    bowlerId: bowlerCard.playerId,
    bowlerName: bowlerCard.name,
    batRuns,
    extraRuns,
    totalRuns: totalBallRuns,
    extraKind,
    isBoundaryFour: batRuns === 4,
    isSix: batRuns === 6,
    isWicket,
    dismissalKind,
    dismissedPlayerId,
    fielderId,
    scoreAfter: innings.runs,
    wicketsAfter: innings.wickets,
    oversAfterText,
    label
  };

  innings.deliveries.push(event);
  innings.currentOverEvents.push(event);

  // Record Fall of Wicket & clear dismissed batter slot
  if (isWicket && dismissedPlayerId) {
    const outCard = innings.battingCard.find((b) => b.playerId === dismissedPlayerId)!;
    innings.fallOfWickets.push({
      wicketNumber: innings.wickets,
      score: innings.runs,
      oversText: oversAfterText,
      batterId: outCard.playerId,
      batterName: outCard.name,
      dismissalText: outCard.dismissalText
    });
    innings.currentPartnershipRuns = 0;
    innings.currentPartnershipBalls = 0;

    if (innings.strikerId === dismissedPlayerId) innings.strikerId = null;
    else if (innings.nonStrikerId === dismissedPlayerId) innings.nonStrikerId = null;
  }

  // Commentary line
  const scoreStr = `${innings.runs}/${innings.wickets}`;
  if (isWicket) {
    const outCard = innings.battingCard.find((b) => b.playerId === dismissedPlayerId)!;
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'WICKET',
        `${soTag}OUT! ${bowlerCard.name} strikes — ${outCard.name} ${outCard.dismissalText} for ${outCard.runs} (${outCard.balls}b)! ${innings.battingFranchise} ${scoreStr}.`,
        scoreStr
      )
    );
  } else if (batRuns === 6) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'SIX',
        `${soTag}MAXIMUM! ${strikerCard.name} launches ${bowlerCard.name} over the ropes for SIX!`,
        scoreStr
      )
    );
  } else if (batRuns === 4) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'FOUR',
        `${soTag}FOUR! ${strikerCard.name} finds the gap off ${bowlerCard.name} cleanly.`,
        scoreStr
      )
    );
  } else if (extraKind !== 'NONE') {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'EXTRA',
        `${soTag}${extraKind === 'WIDE' ? 'Wide ball' : extraKind === 'NO_BALL' ? 'No-ball!' : extraKind === 'BYE' ? 'Byes' : 'Leg byes'} from ${bowlerCard.name} (+${totalBallRuns}).`,
        scoreStr
      )
    );
  } else if (batRuns === 0) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'DOT',
        `${soTag}${bowlerCard.name} beats the bat — dot ball to ${strikerCard.name}.`,
        scoreStr
      )
    );
  } else {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'RUN',
        `${soTag}${strikerCard.name} tucks ${bowlerCard.name} away for ${batRuns === 1 ? 'a single' : `${batRuns} runs`}.`,
        scoreStr
      )
    );
  }

  // Milestones (regulation innings only)
  if (!inSO && !isWicket && prevRuns < 50 && strikerCard.runs >= 50) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'MILESTONE',
        `FIFTY UP! ${strikerCard.name} reaches a brilliant half-century (${strikerCard.runs}* off ${strikerCard.balls} balls).`,
        scoreStr
      )
    );
  } else if (!inSO && !isWicket && prevRuns < 100 && strikerCard.runs >= 100) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'MILESTONE',
        `CENTURY! Sensational ton from ${strikerCard.name} (${strikerCard.runs}* off ${strikerCard.balls} balls)!`,
        scoreStr
      )
    );
  }
  if (!inSO && isWicket && prevBowlerWickets < 3 && bowlerCard.wickets >= 3 && bowlerCard.wickets < 5) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'MILESTONE',
        `${bowlerCard.name} claims his 3rd wicket of the innings (${bowlerCard.wickets}/${bowlerCard.runsConceded}).`,
        scoreStr
      )
    );
  } else if (!inSO && isWicket && prevBowlerWickets < 5 && bowlerCard.wickets >= 5) {
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'MILESTONE',
        `FIVE-WICKET HAUL! Unbelievable spell from ${bowlerCard.name} (${bowlerCard.wickets}/${bowlerCard.runsConceded})!`,
        scoreStr
      )
    );
  }

  // Strike rotation from runs (batRuns + extraRuns off-ball excluding wide/nb base penalty)
  const swapEligibleRuns =
    extraKind === 'WIDE'
      ? Math.max(0, extraRuns - 1)
      : extraKind === 'NO_BALL'
        ? batRuns
        : batRuns + extraRuns;

  if (swapEligibleRuns % 2 === 1 && !isWicket) {
    const tmp = innings.strikerId;
    innings.strikerId = innings.nonStrikerId;
    innings.nonStrikerId = tmp;
  }

  // Check Innings Completion Conditions (Super Over: 2 wickets all out, 6 legal balls)
  const targetChased =
    innings.inningsNumber === 2 &&
    innings.target !== null &&
    innings.runs >= innings.target;
  const allOut = innings.wickets >= (inSO ? 2 : 10);
  const oversDone = legalBall && innings.legalBalls >= innings.maxBalls;

  if (targetChased || allOut || oversDone) {
    innings.isCompleted = true;
    innings.completionReason = targetChased
      ? 'TARGET_CHASED'
      : allOut
        ? 'ALL_OUT'
        : 'OVERS_COMPLETED';

    if (legalBall && innings.legalBalls % 6 === 0) {
      const bowlerOverRuns = innings.currentOverEvents.reduce(
        (s, e) => s + e.batRuns + (e.extraKind === 'WIDE' || e.extraKind === 'NO_BALL' ? e.extraRuns : 0),
        0
      );
      if (bowlerOverRuns === 0 && innings.currentOverEvents.filter((e) => e.legalBall).length === 6) {
        bowlerCard.maidens += 1;
      }
      innings.currentOverEvents = [];
      innings.currentOverRuns = 0;
    }

    matchState.pendingDecision = null;
    matchState.updatedAt = new Date().toISOString();

    if (activeRound) {
      handleSuperOverInningsCompleted(matchState, season, fixture, activeRound, innings);
    } else if (innings.inningsNumber === 1) {
      matchState.phase = 'INNINGS_BREAK';
      matchState.commentary.push(
        buildComment(
          matchState,
          1,
          oversAfterText,
          'OVER_END',
          `END OF 1ST INNINGS: ${innings.battingFranchise} finish on ${innings.runs}/${innings.wickets} (${oversAfterText} overs). ${innings.bowlingFranchise} need ${innings.runs + 1} to win.`,
          scoreStr
        )
      );
      evaluateSecondInningsStartAIImpactPlayers(matchState, season, fixture);
    } else {
      finalizeMatchOutcome(matchState, season, fixture);
    }

    syncFixtureResultFromLiveState(fixture, matchState);
    return matchState;
  }

  // End of over checks (when innings continues)
  if (legalBall && innings.legalBalls % 6 === 0) {
    const bowlerOverRuns = innings.currentOverEvents.reduce(
      (s, e) => s + e.batRuns + (e.extraKind === 'WIDE' || e.extraKind === 'NO_BALL' ? e.extraRuns : 0),
      0
    );
    if (bowlerOverRuns === 0) {
      bowlerCard.maidens += 1;
    }

    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        oversAfterText,
        'OVER_END',
        `End of Over ${Math.floor(innings.legalBalls / 6)}: ${innings.currentOverRuns} runs off ${bowlerCard.name}. ${innings.battingFranchise} ${scoreStr}.`,
        scoreStr
      )
    );

    innings.lastOverBowlerId = innings.currentBowlerId;
    innings.currentBowlerId = null;
    innings.currentOverEvents = [];
    innings.currentOverRuns = 0;

    // Swap ends at over completion (preserves null slot for new batter at right end)
    const tmp = innings.strikerId;
    innings.strikerId = innings.nonStrikerId;
    innings.nonStrikerId = tmp;
  }

  // Prompt next batter / impact / next bowler as needed
  ensureNextReadyState(matchState, season, fixture);
  matchState.updatedAt = new Date().toISOString();
  syncFixtureResultFromLiveState(fixture, matchState);
  return matchState;
}

export function applyManualNextBatterSelection(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  batterId: string
): LiveMatchState {
  if (
    matchState.phase !== 'WAITING_NEXT_BATTER' ||
    matchState.pendingDecision?.type !== 'SELECT_NEXT_BATTER'
  ) {
    throw new Error('Match is not currently waiting for next batter selection.');
  }
  if (!matchState.pendingDecision.eligiblePlayerIds.includes(batterId)) {
    throw new Error('Selected batter is not eligible or already dismissed.');
  }

  const activeRound = getActiveSuperOverRound(matchState);
  const innings = getActiveInnings(matchState)!;
  if (!innings.strikerId) innings.strikerId = batterId;
  else if (!innings.nonStrikerId) innings.nonStrikerId = batterId;
  else throw new Error('Crease already has two batters.');

  if (activeRound) {
    const side = getSuperOverInningsSide(activeRound);
    if (!activeRound.nominatedBatters[side].includes(batterId)) {
      activeRound.nominatedBatters[side].push(batterId);
    }
  }

  const batTeam = season.franchises[innings.battingFranchise];
  const pName = findPlayer(batTeam, batterId)?.name ?? batterId;
  const soTag = activeRound ? `[SO #${activeRound.roundNumber}] ` : '';

  matchState.pendingDecision = null;
  matchState.commentary.push(
    buildComment(
      matchState,
      innings.inningsNumber,
      formatOversFromBalls(innings.legalBalls),
      'INFO',
      `${soTag}TACTICAL CALL: ${pName} walks out to bat for ${innings.battingFranchise}.`,
      `${innings.runs}/${innings.wickets}`
    )
  );

  ensureNextReadyState(matchState, season, fixture);
  matchState.updatedAt = new Date().toISOString();
  syncFixtureResultFromLiveState(fixture, matchState);
  return matchState;
}

export function applyManualBowlerSelection(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  bowlerId: string
): LiveMatchState {
  if (
    matchState.phase !== 'WAITING_BOWLER' ||
    matchState.pendingDecision?.type !== 'SELECT_BOWLER'
  ) {
    throw new Error('Match is not currently waiting for bowler selection.');
  }
  if (!matchState.pendingDecision.eligiblePlayerIds.includes(bowlerId)) {
    throw new Error('Selected bowler is ineligible (quota reached or bowled previous over).');
  }

  const activeRound = getActiveSuperOverRound(matchState);
  const innings = getActiveInnings(matchState)!;
  const bowlTeam = season.franchises[innings.bowlingFranchise];
  const bowlerPlayer = findPlayer(bowlTeam, bowlerId);
  if (!bowlerPlayer) {
    throw new Error('Bowler not found in franchise squad.');
  }

  ensureBowlerCardEntry(innings, bowlerPlayer);
  innings.currentBowlerId = bowlerId;
  if (activeRound) {
    const side = getSuperOverInningsSide(activeRound);
    activeRound.designatedBowlers[side] = bowlerId;
  }
  matchState.pendingDecision = null;

  const overNum = Math.floor(innings.legalBalls / 6) + 1;
  const soTag = activeRound ? `[SO #${activeRound.roundNumber}] ` : '';
  matchState.commentary.push(
    buildComment(
      matchState,
      innings.inningsNumber,
      formatOversFromBalls(innings.legalBalls),
      'INFO',
      activeRound
        ? `${soTag}SUPER OVER BOWLER: Captain selects ${bowlerPlayer.name} for Super Over #${activeRound.roundNumber}.`
        : `BOWLING CHANGE: Captain brings on ${bowlerPlayer.name} for Over ${overNum}.`,
      `${innings.runs}/${innings.wickets}`
    )
  );

  ensureNextReadyState(matchState, season, fixture);
  matchState.updatedAt = new Date().toISOString();
  syncFixtureResultFromLiveState(fixture, matchState);
  return matchState;
}

export function openManualImpactWindow(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): LiveMatchState {
  if (!season.tournamentConfig.impactPlayerEnabled) {
    throw new Error('Impact Player rule is disabled for this tournament.');
  }
  if (matchState.phase === 'COMPLETED') {
    throw new Error('Cannot activate Impact Player after the match is completed.');
  }
  if (isInActiveSuperOver(matchState) || matchState.phase === 'SUPER_OVER_BREAK') {
    throw new Error('Impact Player substitutions are not permitted during a Super Over.');
  }
  if (
    matchState.controlMode !== 'MANUAL_SINGLE_TEAM' ||
    !matchState.controlledFranchise ||
    matchState.controlSettings.fullAutoMatch ||
    matchState.controlSettings.autoImpactPlayer
  ) {
    throw new Error('Manual Impact Player activation is unavailable in auto simulation mode.');
  }

  const teamCode = matchState.controlledFranchise;
  const side = getTeamSide(fixture, teamCode);
  if (matchState.impactSubUsed[side]) {
    throw new Error(`${teamCode} has already used its Impact Player for this match.`);
  }

  if (
    matchState.phase === 'WAITING_IMPACT_PLAYER' &&
    matchState.pendingDecision?.type === 'IMPACT_PLAYER_DECISION' &&
    matchState.pendingDecision.teamCode === teamCode
  ) {
    return matchState;
  }

  const opts = getImpactSwapOptions(matchState, season, fixture, teamCode);
  if (!opts.canUse) {
    throw new Error(
      `No eligible Impact Player substitution is currently available for ${teamCode}.`
    );
  }

  matchState.impactPreviousState = {
    phase: matchState.phase,
    pendingDecision: matchState.pendingDecision
      ? {
          ...matchState.pendingDecision,
          eligiblePlayerIds: [...matchState.pendingDecision.eligiblePlayerIds],
          replaceablePlayerIds: matchState.pendingDecision.replaceablePlayerIds
            ? [...matchState.pendingDecision.replaceablePlayerIds]
            : undefined
        }
      : null
  };

  matchState.phase = 'WAITING_IMPACT_PLAYER';
  matchState.pendingDecision = {
    type: 'IMPACT_PLAYER_DECISION',
    teamCode,
    promptTitle: `Impact Player Window — ${teamCode}`,
    promptDescription: `Select a nominated substitute and a Playing XI player to replace (${opts.currentOverseasCount}/${opts.maxOverseasInXI} overseas used).`,
    eligiblePlayerIds: opts.eligibleSubs.map((p) => p.playerId),
    replaceablePlayerIds: opts.replaceablePlayers.map((p) => p.playerId)
  };
  matchState.updatedAt = new Date().toISOString();
  syncFixtureResultFromLiveState(fixture, matchState);
  return matchState;
}

export function applyManualImpactDecision(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  decision: { skip?: boolean; subInPlayerId?: string; replacePlayerId?: string }
): LiveMatchState {
  if (
    matchState.phase !== 'WAITING_IMPACT_PLAYER' ||
    matchState.pendingDecision?.type !== 'IMPACT_PLAYER_DECISION'
  ) {
    throw new Error('Impact Player prompt is not active.');
  }

  const teamCode = matchState.pendingDecision.teamCode;
  const prev = matchState.impactPreviousState ?? null;

  if (decision.skip) {
    matchState.impactPreviousState = null;
    matchState.pendingDecision = null;
    const innings = matchState.innings[matchState.currentInningsIndex]!;
    matchState.commentary.push(
      buildComment(
        matchState,
        innings.inningsNumber,
        formatOversFromBalls(innings.legalBalls),
        'INFO',
        `${teamCode} cancelled the Impact Player window and continued with the current XI.`,
        `${innings.runs}/${innings.wickets}`
      )
    );

    if (prev?.phase === 'INNINGS_BREAK') {
      matchState.phase = 'INNINGS_BREAK';
      matchState.pendingDecision = null;
    } else if (
      (prev?.phase === 'WAITING_BOWLER' || prev?.phase === 'WAITING_NEXT_BATTER') &&
      prev.pendingDecision
    ) {
      matchState.phase = prev.phase;
      matchState.pendingDecision = prev.pendingDecision;
    } else {
      matchState.phase = 'LIVE';
      ensureNextReadyState(matchState, season, fixture);
    }
  } else {
    if (!decision.subInPlayerId || !decision.replacePlayerId) {
      throw new Error('Select both an Impact substitute and a Playing XI player to replace.');
    }
    executeImpactSubstitution(
      matchState,
      season,
      fixture,
      teamCode,
      decision.subInPlayerId,
      decision.replacePlayerId,
      'User tactical Impact Player substitution.'
    );
    matchState.impactPreviousState = null;
    matchState.pendingDecision = null;

    if (prev?.phase === 'INNINGS_BREAK') {
      matchState.phase = 'INNINGS_BREAK';
      matchState.pendingDecision = null;
    } else {
      matchState.phase = 'LIVE';
      ensureNextReadyState(matchState, season, fixture);
    }
  }

  matchState.updatedAt = new Date().toISOString();
  syncFixtureResultFromLiveState(fixture, matchState);
  return matchState;
}

export function advanceLiveMatch(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  mode: 'BALL' | 'OVER' | 'FAST',
  options?: { autoContinueInningsBreak?: boolean }
): LiveMatchState {
  const getPhase = (): LiveMatchPhase => matchState.phase;
  if (getPhase() === 'COMPLETED') return matchState;

  const canAutoContinueBreak = () =>
    Boolean(
      options?.autoContinueInningsBreak ||
        matchState.controlMode === 'AI_SIMULATE_BOTH' ||
        matchState.controlSettings.fullAutoMatch
    );

  if (getPhase() === 'INNINGS_BREAK' || getPhase() === 'SUPER_OVER_BREAK') {
    if (canAutoContinueBreak()) {
      startSecondInnings(matchState, season, fixture);
      if (getPhase() !== 'LIVE') return matchState;
    } else {
      return matchState;
    }
  }

  if (getPhase() !== 'LIVE') {
    return matchState;
  }

  matchState.speed = mode === 'BALL' ? 'BALL_BY_BALL' : mode === 'OVER' ? 'OVER_BY_OVER' : 'FAST';

  if (mode === 'BALL') {
    resolveSingleDelivery(matchState, season, fixture);
    return matchState;
  }

  const innings = getActiveInnings(matchState)!;
  const startLegalBalls = innings.legalBalls;
  const startOver = Math.floor(startLegalBalls / 6);

  // Safety upper bound prevents infinite loops even across multiple tied Super Overs
  for (let guard = 0; guard < 1200; guard++) {
    const phaseNow = getPhase();
    if (phaseNow === 'INNINGS_BREAK' || phaseNow === 'SUPER_OVER_BREAK') {
      if (mode === 'FAST' && canAutoContinueBreak()) {
        startSecondInnings(matchState, season, fixture);
        if (getPhase() !== 'LIVE') break;
      } else {
        break;
      }
    }

    if (getPhase() !== 'LIVE') {
      break;
    }

    resolveSingleDelivery(matchState, season, fixture);

    if (mode === 'OVER') {
      const currInnings = getActiveInnings(matchState);
      if (!currInnings || getPhase() !== 'LIVE') break;
      if (
        currInnings.legalBalls > startLegalBalls &&
        Math.floor(currInnings.legalBalls / 6) > startOver
      ) {
        break;
      }
    }
  }

  syncFixtureResultFromLiveState(fixture, matchState);
  return matchState;
}

export function simulateEntireMatchToCompletion(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): LiveMatchState {
  // Force full auto execution cleanly inside this match state without mutating global season settings
  matchState.controlMode = 'AI_SIMULATE_BOTH';
  matchState.controlledFranchise = null;
  matchState.controlSettings = {
    manualControl: false,
    autoPlayingXI: true,
    autoBattingOrder: true,
    autoBowlingChanges: true,
    autoImpactPlayer: true,
    fullAutoMatch: true
  };
  matchState.speed = 'FAST';
  matchState.impactPreviousState = null;

  if (matchState.pendingDecision) {
    const pd = matchState.pendingDecision;
    matchState.pendingDecision = null;
    matchState.phase = 'LIVE';
    if (pd.type === 'SELECT_BOWLER' || pd.type === 'SELECT_NEXT_BATTER') {
      ensureNextReadyState(matchState, season, fixture);
    } else if (pd.type === 'IMPACT_PLAYER_DECISION') {
      const side = getTeamSide(fixture, pd.teamCode);
      matchState.impactPromptShown[side] = true;
      ensureNextReadyState(matchState, season, fixture);
    }
  }

  advanceLiveMatch(matchState, season, fixture, 'FAST', { autoContinueInningsBreak: true });
  return matchState;
}

function wicketsRemainingPct(innings: InningsScorecard, maxWickets = 10): number {
  return Math.max(0, (maxWickets - innings.wickets) / maxWickets);
}
