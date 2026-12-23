import { FRANCHISE_BY_CODE } from '../data/franchises.ts';
import type {
  ControlSettings,
  FranchiseCode,
  MatchControlMode,
  MatchPreparationState,
  MatchSelectionValidationResult,
  SeasonFranchiseSnapshot,
  SimulatedMatchConditions,
  TeamMatchSelection,
  TossDecision,
  TournamentFixture,
  TournamentPlayerRecord,
  TournamentSetupConfig,
  VenueProfile
} from '../shared/types.ts';
import {
  AI_XI_REQUIREMENTS,
  classifyBowlingOption,
  evaluatePlayingXIComposition,
  getSpinStyleCategory,
  isEligibleAIWicketkeeper,
  isGenuinePaceOption,
  isGenuineSpinOption,
  isLeftHandedBatter,
  selectComplementaryLeadershipPair,
  type PlayingXICompositionReport,
  type SpinStyleCategory
} from './squadOptimizer.ts';
import {
  isStrategicCaptaincyCandidateName,
  isStrategicViceCaptaincyCandidateName
} from './valuation.ts';

export function getPlayerBattingRating(p: TournamentPlayerRecord): number {
  return Math.round(
    p.attributes.powerHitting * 0.4 +
      p.attributes.anchoring * 0.35 +
      p.attributes.finishing * 0.25
  );
}

export function getPlayerBowlingRating(p: TournamentPlayerRecord): number {
  const primaryBowl = Math.max(p.attributes.paceBowling, p.attributes.spinBowling);
  return Math.round(
    primaryBowl * 0.65 + p.attributes.deathBowling * 0.25 + p.attributes.consistency * 0.1
  );
}

export function isEligibleBowler(p: TournamentPlayerRecord): boolean {
  if (
    p.role === 'Fast Bowler' ||
    p.role === 'Spin Bowler' ||
    p.role === 'Bowling All-rounder' ||
    p.role === 'Batting All-rounder'
  ) {
    return true;
  }
  const style = (p.bowlingStyle || '').trim();
  const hasRealBowlingStyle =
    style.length > 0 && !/does not bowl|none|^[-–—]$/i.test(style);
  return (
    hasRealBowlingStyle &&
    Math.max(p.attributes.paceBowling, p.attributes.spinBowling) >= 45
  );
}

export function isSpecialistWicketkeeper(p: TournamentPlayerRecord): boolean {
  return p.role === 'Wicketkeeper Batter';
}

export function isPureBatter(p: TournamentPlayerRecord): boolean {
  return p.role === 'Batter';
}

export function isEligibleWicketkeeper(p: TournamentPlayerRecord): boolean {
  return isSpecialistWicketkeeper(p) || isPureBatter(p);
}

export function selectDefaultWicketkeeper(
  players: TournamentPlayerRecord[]
): TournamentPlayerRecord | null {
  const available = players.filter((p) => p.isAvailable);
  const pool = available.length > 0 ? available : players;
  return (
    pool.find((p) => isSpecialistWicketkeeper(p)) ??
    pool.find((p) => isPureBatter(p)) ??
    null
  );
}

export function isSpinBowlerProfile(p: TournamentPlayerRecord): boolean {
  if (p.role === 'Spin Bowler') return true;
  if (!isEligibleBowler(p)) return false;
  if (
    /offbreak|legbreak|orthodox|wrist|chinaman|slow|spin/i.test(p.bowlingStyle || '')
  ) {
    return true;
  }
  return (
    p.attributes.spinBowling > p.attributes.paceBowling &&
    p.attributes.spinBowling >= 45
  );
}

export function getBattingPositionLabel(index: number): string {
  if (index === 0) return 'Opener 1';
  if (index === 1) return 'Opener 2';
  if (index === 2) return 'Number Three';
  if (index === 3 || index === 4) return 'Middle Order';
  if (index === 5 || index === 6) return 'Finisher';
  return 'Lower Order';
}

export function isPlayerImpactEligible(
  player: TournamentPlayerRecord,
  overseasInXI: number,
  config: TournamentSetupConfig
): { eligible: boolean; reason: string } {
  if (!config.impactPlayerEnabled) {
    return { eligible: false, reason: 'Impact Player rule is disabled for this season.' };
  }
  if (!player.isAvailable) {
    return { eligible: false, reason: 'Player is currently unavailable.' };
  }
  if (player.isOverseas && overseasInXI >= config.maxOverseasInXI) {
    return {
      eligible: false,
      reason: `XI already has ${overseasInXI}/${config.maxOverseasInXI} overseas players — only Indian bench substitutes can replace.`
    };
  }
  return { eligible: true, reason: 'Eligible for Impact Player swap.' };
}

export function createEmptyHumanSelection(team: SeasonFranchiseSnapshot): TeamMatchSelection {
  const availableBench = team.squad.filter((p) => p.isAvailable).map((p) => p.playerId);
  return {
    franchiseCode: team.code,
    isHuman: true,
    playingXIIds: [],
    captainId: '',
    viceCaptainId: '',
    wicketkeeperId: '',
    battingOrderIds: [],
    preferredBowlerIds: [],
    substituteBenchIds: availableBench,
    impactPlayerCandidateIds: [],
    primaryImpactPlayerId: null,
    isConfirmed: false
  };
}

export function cloneSelectionForNewMatch(
  previous: TeamMatchSelection,
  team: SeasonFranchiseSnapshot,
  config: TournamentSetupConfig
): TeamMatchSelection {
  const byId = new Map(team.squad.map((p) => [p.playerId, p]));
  const xi = previous.playingXIIds.filter((id) => {
    const p = byId.get(id);
    return Boolean(p && p.isAvailable);
  });
  const xiSet = new Set(xi);

  const battingOrder = previous.battingOrderIds.filter((id) => xiSet.has(id));
  for (const id of xi) {
    if (!battingOrder.includes(id)) battingOrder.push(id);
  }

  const bowlers = previous.preferredBowlerIds.filter((id) => {
    const p = byId.get(id);
    return Boolean(p && xiSet.has(id) && isEligibleBowler(p));
  });

  const captainId = xiSet.has(previous.captainId) ? previous.captainId : '';
  const viceCaptainId =
    xiSet.has(previous.viceCaptainId) && previous.viceCaptainId !== captainId
      ? previous.viceCaptainId
      : '';
  const xiPlayers = xi
    .map((id) => byId.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const prevWk = xiSet.has(previous.wicketkeeperId)
    ? byId.get(previous.wicketkeeperId)
    : undefined;
  const wicketkeeperId =
    prevWk && isEligibleWicketkeeper(prevWk)
      ? prevWk.playerId
      : (selectDefaultWicketkeeper(xiPlayers)?.playerId ?? '');

  const bench = team.squad
    .filter((p) => p.isAvailable && !xiSet.has(p.playerId))
    .map((p) => p.playerId);
  const benchSet = new Set(bench);

  const overseasInXI = xi.filter((id) => byId.get(id)?.isOverseas).length;
  const impactCandidates = config.impactPlayerEnabled
    ? previous.impactPlayerCandidateIds
        .filter((id) => benchSet.has(id))
        .slice(0, 5)
    : [];

  let primaryImpactPlayerId =
    config.impactPlayerEnabled &&
    previous.primaryImpactPlayerId &&
    impactCandidates.includes(previous.primaryImpactPlayerId)
      ? previous.primaryImpactPlayerId
      : null;

  if (primaryImpactPlayerId) {
    const imp = byId.get(primaryImpactPlayerId);
    if (imp && !isPlayerImpactEligible(imp, overseasInXI, config).eligible) {
      primaryImpactPlayerId = null;
    }
  }

  // Review required — never auto-confirm on copy
  return {
    franchiseCode: team.code,
    isHuman: team.isHuman,
    playingXIIds: xi,
    captainId,
    viceCaptainId,
    wicketkeeperId,
    battingOrderIds: battingOrder,
    preferredBowlerIds: bowlers,
    substituteBenchIds: bench,
    impactPlayerCandidateIds: impactCandidates,
    primaryImpactPlayerId,
    isConfirmed: false
  };
}

export function validateTeamMatchSelection(
  selection: TeamMatchSelection,
  team: SeasonFranchiseSnapshot,
  config: TournamentSetupConfig
): MatchSelectionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const squadMap = new Map(team.squad.map((p) => [p.playerId, p]));

  if (selection.franchiseCode !== team.code) {
    errors.push(`Selection franchise (${selection.franchiseCode}) does not match ${team.code}.`);
  }

  // 1. Validate Playing XI membership, availability, and duplicates
  const seenXI = new Set<string>();
  const validXIPlayers: TournamentPlayerRecord[] = [];
  let duplicateFound = false;

  for (const id of selection.playingXIIds) {
    if (seenXI.has(id)) {
      duplicateFound = true;
      continue;
    }
    seenXI.add(id);
    const player = squadMap.get(id);
    if (!player) {
      errors.push(`Player ${id} does not belong to ${team.code}'s auction squad.`);
    } else if (!player.isAvailable) {
      errors.push(`${player.name} is unavailable for selection.`);
    } else {
      validXIPlayers.push(player);
    }
  }

  if (duplicateFound) {
    errors.push('Duplicate players detected in Playing XI.');
  }
  if (selection.playingXIIds.length !== 11) {
    errors.push(`Playing XI must contain exactly 11 players (currently ${selection.playingXIIds.length}/11).`);
  }

  // 2. Overseas quota
  const overseasCount = validXIPlayers.filter((p) => p.isOverseas).length;
  if (overseasCount > config.maxOverseasInXI) {
    errors.push(
      `Overseas limit exceeded: ${overseasCount} selected (maximum ${config.maxOverseasInXI} allowed).`
    );
  }

  // 3. Wicketkeeper validation (Wicketkeeper Batter preferred; Pure Batter eligible; All-rounders/Bowlers ineligible)
  const squadHasKeeper = team.squad.some((p) => p.isAvailable && isSpecialistWicketkeeper(p));
  const wicketkeepersInXI = validXIPlayers.filter((p) => isSpecialistWicketkeeper(p)).length;
  const eligibleKeepersInXI = validXIPlayers.filter((p) => isEligibleWicketkeeper(p));

  if (!selection.wicketkeeperId) {
    if (validXIPlayers.length > 0 && eligibleKeepersInXI.length === 0) {
      errors.push(
        'Playing XI must include at least one Wicketkeeper Batter or Pure Batter to fill the Wicketkeeper role.'
      );
    } else {
      errors.push(
        'Assign an eligible Wicketkeeper (Wicketkeeper Batter or Pure Batter) from your Playing XI.'
      );
    }
  } else if (!seenXI.has(selection.wicketkeeperId)) {
    errors.push('Designated Wicketkeeper must be part of the selected Playing XI.');
  } else {
    const wkPlayer = squadMap.get(selection.wicketkeeperId);
    if (wkPlayer && !isEligibleWicketkeeper(wkPlayer)) {
      if (wkPlayer.role === 'Batting All-rounder' || wkPlayer.role === 'Bowling All-rounder') {
        errors.push(
          `${wkPlayer.name} (${wkPlayer.role}) is not eligible to fill the Wicketkeeper role — All-rounders cannot keep wicket.`
        );
      } else {
        errors.push(
          `${wkPlayer.name} (${wkPlayer.role}) is not eligible to fill the Wicketkeeper role. Select a Wicketkeeper Batter or Pure Batter.`
        );
      }
    } else if (wkPlayer && !isSpecialistWicketkeeper(wkPlayer)) {
      if (squadHasKeeper) {
        warnings.push(
          `${wkPlayer.name} (Pure Batter) is assigned as Wicketkeeper while designated Wicketkeeper Batter(s) exist in squad.`
        );
      } else {
        warnings.push(
          `Fallback wicketkeeper assigned (${wkPlayer.name}, Pure Batter) as squad has no designated Wicketkeeper Batter.`
        );
      }
    }
  }

  // 4. Bowling options validation
  const eligibleBowlersInXI = validXIPlayers.filter((p) => isEligibleBowler(p));
  const eligibleBowlersCount = eligibleBowlersInXI.length;
  if (eligibleBowlersCount < 1) {
    errors.push('Playing XI must include at least 1 eligible bowling option.');
  } else {
    const recommendedBowlers = Math.ceil(
      config.oversPerInnings / Math.max(1, config.maxOversPerBowler)
    );
    if (eligibleBowlersCount < recommendedBowlers) {
      warnings.push(
        `Only ${eligibleBowlersCount} regular bowlers selected (${recommendedBowlers} recommended for ${config.oversPerInnings}-over quota).`
      );
    }
  }

  // Preferred bowlers list validation (tactical order for Phase 4)
  const seenPrefBowlers = new Set<string>();
  for (const id of selection.preferredBowlerIds) {
    if (seenPrefBowlers.has(id)) {
      errors.push('Duplicate entry in preferred bowling order.');
      break;
    }
    seenPrefBowlers.add(id);
    if (!seenXI.has(id)) {
      errors.push('Preferred bowlers must all be in the selected Playing XI.');
      break;
    }
    const p = squadMap.get(id);
    if (p && !isEligibleBowler(p)) {
      errors.push(`${p.name} is not an eligible bowling option.`);
    }
  }
  if (eligibleBowlersCount >= 1 && selection.preferredBowlerIds.length === 0) {
    errors.push('Select at least one preferred bowling option from your Playing XI.');
  }

  // 5. Captain & Vice-Captain validation
  if (!selection.captainId) {
    errors.push('Select a Captain from the Playing XI.');
  } else if (!seenXI.has(selection.captainId)) {
    errors.push('Captain must be inside the selected Playing XI.');
  }

  if (!selection.viceCaptainId) {
    errors.push('Select a Vice-Captain from the Playing XI.');
  } else if (!seenXI.has(selection.viceCaptainId)) {
    errors.push('Vice-Captain must be inside the selected Playing XI.');
  } else if (selection.viceCaptainId === selection.captainId && selection.captainId) {
    errors.push('Captain and Vice-Captain cannot be the same player.');
  }

  // 6. Batting order & opening pair validation
  const seenBat = new Set<string>();
  let batDup = false;
  let batMissingFromXI = false;
  for (const id of selection.battingOrderIds) {
    if (seenBat.has(id)) {
      batDup = true;
    }
    seenBat.add(id);
    if (!seenXI.has(id)) {
      batMissingFromXI = true;
    }
  }
  if (batDup) {
    errors.push('Duplicate players detected in the batting order.');
  }
  if (batMissingFromXI) {
    errors.push('Batting order contains players not in the selected Playing XI.');
  }
  if (selection.playingXIIds.length === 11) {
    if (
      selection.battingOrderIds.length !== 11 ||
      seenXI.size !== seenBat.size ||
      [...seenXI].some((id) => !seenBat.has(id))
    ) {
      errors.push('Batting order must include all 11 Playing XI players exactly once.');
    }
    if (
      !selection.battingOrderIds[0] ||
      !selection.battingOrderIds[1] ||
      selection.battingOrderIds[0] === selection.battingOrderIds[1]
    ) {
      errors.push('Opening pair (Opener 1 and Opener 2) must be two distinct Playing XI batters.');
    }
  }

  // 7. Substitute bench & Impact Player validation
  const seenBench = new Set<string>();
  for (const id of selection.substituteBenchIds) {
    if (seenBench.has(id)) {
      errors.push('Duplicate player in substitute bench.');
      break;
    }
    seenBench.add(id);
    const p = squadMap.get(id);
    if (!p) {
      errors.push(`Substitute ${id} does not belong to ${team.code}'s squad.`);
    } else if (!p.isAvailable) {
      errors.push(`Substitute ${p.name} is unavailable.`);
    } else if (seenXI.has(id)) {
      errors.push(`${p.name} cannot be both in Playing XI and on the substitute bench.`);
    }
  }

  const seenImpact = new Set<string>();
  for (const id of selection.impactPlayerCandidateIds) {
    if (seenImpact.has(id)) {
      errors.push('Duplicate player in Impact Player candidate list.');
      break;
    }
    seenImpact.add(id);
    const p = squadMap.get(id);
    if (!p) {
      errors.push(`Impact Player candidate ${id} is not in ${team.code}'s squad.`);
    } else if (!p.isAvailable) {
      errors.push(`Impact Player candidate ${p.name} is unavailable.`);
    } else if (seenXI.has(id)) {
      errors.push(`${p.name} is already in the Playing XI and cannot be an Impact substitute.`);
    }
  }

  if (!config.impactPlayerEnabled) {
    if (selection.impactPlayerCandidateIds.length > 0 || selection.primaryImpactPlayerId) {
      errors.push('Impact Player nominations are not permitted when the rule is disabled.');
    }
  } else {
    if (selection.impactPlayerCandidateIds.length > 5) {
      errors.push('At most 5 Impact Player substitutes may be nominated.');
    }
    if (selection.primaryImpactPlayerId) {
      const imp = squadMap.get(selection.primaryImpactPlayerId);
      if (!imp || seenXI.has(imp.playerId)) {
        errors.push('Designated Impact Player candidate must be an available bench substitute.');
      } else if (!selection.impactPlayerCandidateIds.includes(imp.playerId)) {
        errors.push('Designated Impact Player must be listed among Impact Player substitutes.');
      } else {
        const elig = isPlayerImpactEligible(imp, overseasCount, config);
        if (!elig.eligible) {
          errors.push(elig.reason);
        }
      }
    } else if (seenBench.size > 0 && validXIPlayers.length === 11) {
      warnings.push('No primary Impact Player candidate designated from the substitute bench.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    metrics: {
      selectedCount: validXIPlayers.length,
      overseasCount,
      eligibleBowlersCount,
      wicketkeepersInXI,
      benchCount: seenBench.size,
      impactCandidatesCount: seenImpact.size
    }
  };
}

function deterministicJitter(seed: number, key: string): number {
  let h = seed ^ 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return ((h >>> 0) % 1000) / 1000;
}

function scorePlayerForAI(
  p: TournamentPlayerRecord,
  team: SeasonFranchiseSnapshot,
  opponent: SeasonFranchiseSnapshot,
  venue: VenueProfile,
  seed: number
): number {
  const strat = FRANCHISE_BY_CODE[team.code].strategy;
  const batRating = getPlayerBattingRating(p);
  const bowlRating = getPlayerBowlingRating(p);

  // Recent tournament performance bonus when matches have been played
  const formBonus =
    p.seasonStats.matches > 0
      ? Math.min(
          12,
          (p.seasonStats.runs / Math.max(1, p.seasonStats.matches)) * 0.15 +
            (p.seasonStats.wickets / Math.max(1, p.seasonStats.matches)) * 4
        )
      : 0;

  let score =
    p.attributes.recentForm * 0.25 +
    p.attributes.consistency * 0.2 +
    formBonus +
    p.attributes.fielding * 0.08;

  // Experience bias (e.g. CSK favors veterans, RR favors youth)
  score += ((p.attributes.experience - 68) * strat.experienceBias) * 0.25;

  // Batting & power-hitting weighted by venue friendliness
  const batScale = 0.7 + (venue.battingFriendliness / 100) * 0.45;
  score += batRating * 0.35 * batScale * (0.85 + (strat.powerHittingPriority - 1) * 0.35);

  // Bowling & spin/pace fit to venue + team philosophy
  if (isEligibleBowler(p)) {
    const isSpin = isSpinBowlerProfile(p);
    const venueFactor = isSpin
      ? 0.75 + (venue.spinAssistance / 100) * 0.65
      : 0.75 + (venue.paceAssistance / 100) * 0.65;
    const stratFactor = isSpin ? strat.spinPriority : strat.pacePriority;
    score += bowlRating * 0.4 * venueFactor * stratFactor;
  }

  if (p.role === 'Batting All-rounder' || p.role === 'Bowling All-rounder') {
    score += 7 * strat.allRounderPriority;
  }

  if (!p.isOverseas) {
    score += 4 * strat.indianCorePriority;
  }

  // Slight adaptation to opposition pace vs spin heaviness
  const oppSpinHeavy =
    opponent.analysis.spinBowlers > opponent.analysis.paceBowlers ? 1 : 0;
  if (oppSpinHeavy && p.attributes.spinBowling >= 65) {
    score += 1.5;
  }

  // Deterministic tie-breaker per franchise/match
  score += deterministicJitter(seed, `${team.code}:${p.playerId}`) * 1.25;
  return score;
}

interface AICandidateMeta {
  player: TournamentPlayerRecord;
  score: number;
  isOS: boolean;
  isLHB: boolean;
  isPace: boolean;
  isSpin: boolean;
  spinMask: number; // bitmask: 1=SLA, 2=LWS, 4=LEG, 8=OFF, 16=MIXED
  isSpecSpin: boolean;
  isSpinAR: boolean;
  isSpecPace: boolean;
  isPaceAR: boolean;
  isMarquee1Wk: boolean;
  isSpecWk: boolean;
  isEligWk: boolean;
  isOpener: boolean;
  isFinisher: boolean;
  isDeathBowler: boolean;
}

function spinStyleToBit(style: SpinStyleCategory | null): number {
  switch (style) {
    case 'SLA':
      return 1;
    case 'LWS':
      return 2;
    case 'LEG':
      return 4;
    case 'OFF':
      return 8;
    case 'MIXED':
      return 16;
    default:
      return 0;
  }
}

function countBits(mask: number): number {
  let m = mask;
  let c = 0;
  while (m !== 0) {
    c += m & 1;
    m >>>= 1;
  }
  return c;
}

function solveConstrainedAIXI(
  scored: Array<{ player: TournamentPlayerRecord; score: number }>,
  maxOverseas: number,
  constraints: {
    minPace: number;
    minSpin: number;
    minSpecSpin: number;
    minSpinAR: number;
    minDistinctSpinStyles: number;
    minMarquee1Wk: number;
    minSpecWk: number;
    minEligWk: number;
    minLhb: number;
    maxLhb: number;
  }
): TournamentPlayerRecord[] | null {
  const metas: AICandidateMeta[] = scored.map(({ player, score }) => {
    const bowlCat = classifyBowlingOption(player);
    const spinStyle = getSpinStyleCategory(player);
    const isSpecSpin = bowlCat === 'SPECIALIST_SPIN';
    const isSpinAR = bowlCat === 'SPIN_ALL_ROUNDER';
    const isSpecPace =
      bowlCat === 'SPECIALIST_FAST' || bowlCat === 'SPECIALIST_FAST_MEDIUM';
    const isPaceAR = bowlCat === 'PACE_ALL_ROUNDER';
    const isPace = isSpecPace || isPaceAR;
    const isSpin = isSpecSpin || isSpinAR;
    return {
      player,
      score,
      isOS: player.isOverseas,
      isLHB: isLeftHandedBatter(player),
      isPace,
      isSpin,
      spinMask: isSpin ? spinStyleToBit(spinStyle) : 0,
      isSpecSpin,
      isSpinAR,
      isSpecPace,
      isPaceAR,
      isMarquee1Wk: isEligibleAIWicketkeeper(player),
      isSpecWk: isSpecialistWicketkeeper(player),
      isEligWk: isEligibleWicketkeeper(player),
      isOpener: player.tacticalTags.includes('Opener'),
      isFinisher: player.tacticalTags.includes('Finisher'),
      isDeathBowler: player.tacticalTags.includes('Death Bowler')
    };
  });

  const n = metas.length;
  if (n < 11) return null;

  // Suffix counts for exact pruning
  const remOS = new Int16Array(n + 1);
  const remInd = new Int16Array(n + 1);
  const remLhb = new Int16Array(n + 1);
  const remRhb = new Int16Array(n + 1);
  const remPace = new Int16Array(n + 1);
  const remSpin = new Int16Array(n + 1);
  const remSpecSpin = new Int16Array(n + 1);
  const remSpinAR = new Int16Array(n + 1);
  const remSpinMask = new Int32Array(n + 1);
  const remM1Wk = new Int16Array(n + 1);
  const remSpecWk = new Int16Array(n + 1);
  const remEligWk = new Int16Array(n + 1);

  for (let i = n - 1; i >= 0; i--) {
    const m = metas[i];
    remOS[i] = remOS[i + 1] + (m.isOS ? 1 : 0);
    remInd[i] = remInd[i + 1] + (m.isOS ? 0 : 1);
    remLhb[i] = remLhb[i + 1] + (m.isLHB ? 1 : 0);
    remRhb[i] = remRhb[i + 1] + (m.isLHB ? 0 : 1);
    remPace[i] = remPace[i + 1] + (m.isPace ? 1 : 0);
    remSpin[i] = remSpin[i + 1] + (m.isSpin ? 1 : 0);
    remSpecSpin[i] = remSpecSpin[i + 1] + (m.isSpecSpin ? 1 : 0);
    remSpinAR[i] = remSpinAR[i + 1] + (m.isSpinAR ? 1 : 0);
    remSpinMask[i] = remSpinMask[i + 1] | m.spinMask;
    remM1Wk[i] = remM1Wk[i + 1] + (m.isMarquee1Wk ? 1 : 0);
    remSpecWk[i] = remSpecWk[i + 1] + (m.isSpecWk ? 1 : 0);
    remEligWk[i] = remEligWk[i + 1] + (m.isEligWk ? 1 : 0);
  }

  // Verify global feasibility before branching
  if (
    remPace[0] < constraints.minPace ||
    remSpin[0] < constraints.minSpin ||
    remSpecSpin[0] < constraints.minSpecSpin ||
    remSpinAR[0] < constraints.minSpinAR ||
    countBits(remSpinMask[0]) < constraints.minDistinctSpinStyles ||
    remM1Wk[0] < constraints.minMarquee1Wk ||
    remSpecWk[0] < constraints.minSpecWk ||
    remEligWk[0] < constraints.minEligWk ||
    remLhb[0] < constraints.minLhb ||
    remRhb[0] < 11 - constraints.maxLhb ||
    remInd[0] < 11 - maxOverseas
  ) {
    return null;
  }

  // Precompute simple upper bound: metas is sorted descending by score
  const suffixTopSum = (start: number, k: number): number => {
    let s = 0;
    const end = Math.min(n, start + k);
    for (let i = start; i < end; i++) s += metas[i].score;
    return s;
  };

  // Max bonus = 26 (4 distinct spin styles) + 16 (specSpin+spinAR) + 9 (openers) + 4 (finisher) + 3 (death) + 4 (specPace) + 4 (specPace+paceAR) = 66
  const MAX_BONUS = 66;
  const MAX_NODES = 65000;
  let nodes = 0;
  let bestObjective = -Infinity;
  let bestIndices: number[] | null = null;
  const chosen: number[] = [];

  const dfs = (
    idx: number,
    picked: number,
    os: number,
    lhb: number,
    pace: number,
    spin: number,
    spinMask: number,
    specSpin: number,
    spinAR: number,
    specPace: number,
    paceAR: number,
    m1Wk: number,
    specWk: number,
    eligWk: number,
    openers: number,
    finishers: number,
    deathBowlers: number,
    sumScore: number
  ): void => {
    if (nodes++ > MAX_NODES) return;

    const need = 11 - picked;
    if (need === 0) {
      if (
        pace < constraints.minPace ||
        spin < constraints.minSpin ||
        specSpin < constraints.minSpecSpin ||
        spinAR < constraints.minSpinAR ||
        countBits(spinMask) < constraints.minDistinctSpinStyles ||
        m1Wk < constraints.minMarquee1Wk ||
        specWk < constraints.minSpecWk ||
        eligWk < constraints.minEligWk ||
        lhb < constraints.minLhb ||
        lhb > constraints.maxLhb
      ) {
        return;
      }
      const distinctStyles = countBits(spinMask);
      let bonus = 0;
      if (distinctStyles >= 2) bonus += 20 + Math.min(2, distinctStyles - 2) * 3;
      if (specSpin >= 1 && spinAR >= 1) bonus += 16;
      if (openers >= 2) bonus += 9;
      else if (openers === 1) bonus += 4;
      if (finishers >= 1) bonus += 4;
      if (deathBowlers >= 1) bonus += 3;
      if (specPace >= 1) bonus += 4;
      if (specPace >= 1 && paceAR >= 1) bonus += 4;

      const obj = sumScore + bonus;
      if (obj > bestObjective) {
        bestObjective = obj;
        bestIndices = [...chosen];
      }
      return;
    }

    if (idx >= n || n - idx < need) return;
    if (remInd[idx] < Math.max(0, need - (maxOverseas - os))) return;
    if (lhb + remLhb[idx] < constraints.minLhb) return;
    const minFutureLhb = Math.max(0, need - remRhb[idx]);
    if (lhb + minFutureLhb > constraints.maxLhb) return;
    if (pace + remPace[idx] < constraints.minPace) return;
    if (spin + remSpin[idx] < constraints.minSpin) return;
    if (specSpin + remSpecSpin[idx] < constraints.minSpecSpin) return;
    if (spinAR + remSpinAR[idx] < constraints.minSpinAR) return;
    if (countBits(spinMask | remSpinMask[idx]) < constraints.minDistinctSpinStyles) return;
    if (m1Wk + remM1Wk[idx] < constraints.minMarquee1Wk) return;
    if (specWk + remSpecWk[idx] < constraints.minSpecWk) return;
    if (eligWk + remEligWk[idx] < constraints.minEligWk) return;

    if (bestIndices !== null) {
      if (sumScore + suffixTopSum(idx, need) + MAX_BONUS <= bestObjective) {
        return;
      }
    }

    const m = metas[idx];

    // Branch 1: Include metas[idx] if legal against hard upper bounds
    const canPickOs = !m.isOS || os < maxOverseas;
    const canPickLhb = !m.isLHB || lhb < constraints.maxLhb;
    if (canPickOs && canPickLhb) {
      chosen.push(idx);
      dfs(
        idx + 1,
        picked + 1,
        os + (m.isOS ? 1 : 0),
        lhb + (m.isLHB ? 1 : 0),
        pace + (m.isPace ? 1 : 0),
        spin + (m.isSpin ? 1 : 0),
        spinMask | m.spinMask,
        specSpin + (m.isSpecSpin ? 1 : 0),
        spinAR + (m.isSpinAR ? 1 : 0),
        specPace + (m.isSpecPace ? 1 : 0),
        paceAR + (m.isPaceAR ? 1 : 0),
        m1Wk + (m.isMarquee1Wk ? 1 : 0),
        specWk + (m.isSpecWk ? 1 : 0),
        eligWk + (m.isEligWk ? 1 : 0),
        openers + (m.isOpener ? 1 : 0),
        finishers + (m.isFinisher ? 1 : 0),
        deathBowlers + (m.isDeathBowler ? 1 : 0),
        sumScore + m.score
      );
      chosen.pop();
    }

    // Branch 2: Skip metas[idx] only if all constraints remain feasible without it
    if (
      n - (idx + 1) >= need &&
      (!m.isMarquee1Wk || m1Wk + remM1Wk[idx + 1] >= constraints.minMarquee1Wk) &&
      (!m.isSpecWk || specWk + remSpecWk[idx + 1] >= constraints.minSpecWk) &&
      (!m.isEligWk || eligWk + remEligWk[idx + 1] >= constraints.minEligWk) &&
      (!m.isPace || pace + remPace[idx + 1] >= constraints.minPace) &&
      (!m.isSpin || spin + remSpin[idx + 1] >= constraints.minSpin) &&
      (!m.isSpecSpin || specSpin + remSpecSpin[idx + 1] >= constraints.minSpecSpin) &&
      (!m.isSpinAR || spinAR + remSpinAR[idx + 1] >= constraints.minSpinAR) &&
      (!m.isLHB || lhb + remLhb[idx + 1] >= constraints.minLhb)
    ) {
      dfs(
        idx + 1,
        picked,
        os,
        lhb,
        pace,
        spin,
        spinMask,
        specSpin,
        spinAR,
        specPace,
        paceAR,
        m1Wk,
        specWk,
        eligWk,
        openers,
        finishers,
        deathBowlers,
        sumScore
      );
    }
  };

  dfs(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);

  if (!bestIndices) return null;
  return (bestIndices as number[]).map((i) => metas[i].player);
}

export function validateAIPlayingXIComposition(
  selection: TeamMatchSelection,
  team: SeasonFranchiseSnapshot,
  config: TournamentSetupConfig
): PlayingXICompositionReport {
  const byId = new Map(team.squad.map((p) => [p.playerId, p]));
  const xiPlayers = selection.playingXIIds
    .map((id) => byId.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  return evaluatePlayingXIComposition(xiPlayers, config.maxOverseasInXI);
}

export function selectAIPlayingXI(
  team: SeasonFranchiseSnapshot,
  opponent: SeasonFranchiseSnapshot,
  venue: VenueProfile,
  config: TournamentSetupConfig,
  seed = 202601,
  markConfirmed = true,
  options?: { enforceAIComposition?: boolean }
): TeamMatchSelection {
  const enforceAIComposition = options?.enforceAIComposition ?? !team.isHuman;
  const available = team.squad.filter((p) => p.isAvailable);
  const scored = available
    .map((p) => ({
      player: p,
      score: scorePlayerForAI(p, team, opponent, venue, seed)
    }))
    .sort((a, b) => b.score - a.score);

  let selected: TournamentPlayerRecord[] = [];
  const selectedIds = new Set<string>();
  let overseasCount = 0;

  if (enforceAIComposition && available.length >= 11) {
    const availEligibleWks = available.filter((p) => isEligibleAIWicketkeeper(p)).length;
    const availSpecWks = available.filter((p) => isSpecialistWicketkeeper(p)).length;
    const availEligWks = available.filter((p) => isEligibleWicketkeeper(p)).length;
    const availPace = available.filter((p) => isGenuinePaceOption(p)).length;
    const availSpin = available.filter((p) => isGenuineSpinOption(p)).length;
    const availLhb = available.filter((p) => isLeftHandedBatter(p)).length;
    const availRhb = available.length - availLhb;

    const reqM1Wk = availEligibleWks >= AI_XI_REQUIREMENTS.minEligibleWks ? AI_XI_REQUIREMENTS.minEligibleWks : 0;
    const reqSpecWk = availSpecWks >= 1 ? 1 : 0;
    const reqEligWk = availEligWks >= 1 ? 1 : 0;
    const reqPace = Math.min(AI_XI_REQUIREMENTS.minPaceOptions, availPace);
    const reqSpin = Math.min(AI_XI_REQUIREMENTS.minSpinOptions, availSpin);
    const reqMinLhb = Math.min(AI_XI_REQUIREMENTS.minLeftHandBatters, availLhb);
    const reqMaxLhb = Math.max(reqMinLhb, Math.min(AI_XI_REQUIREMENTS.maxLeftHandBatters, Math.max(0, 11 - Math.min(availRhb, 11 - AI_XI_REQUIREMENTS.maxLeftHandBatters))));

    const availSpecSpin = available.filter((p) => classifyBowlingOption(p) === 'SPECIALIST_SPIN').length;
    const availSpinAR = available.filter((p) => classifyBowlingOption(p) === 'SPIN_ALL_ROUNDER').length;
    const availSpinStyles = new Set<SpinStyleCategory>();
    for (const p of available) {
      if (isGenuineSpinOption(p)) {
        const s = getSpinStyleCategory(p);
        if (s) availSpinStyles.add(s);
      }
    }
    const reqSpecSpin = availSpecSpin >= 1 ? 1 : 0;
    const reqSpinAR = availSpinAR >= 1 ? 1 : 0;
    const reqDistinctSpinStyles = availSpinStyles.size >= 2 ? 2 : 0;

    // Progressive attempt ladder: strongly prefer spin AR + specialist spinner + 2 distinct spin styles
    // while NEVER weakening mandatory pace, spin, eligible WK, or LHB requirements.
    const strictMaxLhb = Math.max(reqMinLhb, AI_XI_REQUIREMENTS.maxLeftHandBatters);
    const attempts = [
      {
        minPace: reqPace,
        minSpin: reqSpin,
        minSpecSpin: reqSpecSpin,
        minSpinAR: reqSpinAR,
        minDistinctSpinStyles: reqDistinctSpinStyles,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: reqMinLhb,
        maxLhb: strictMaxLhb
      },
      {
        minPace: reqPace,
        minSpin: reqSpin,
        minSpecSpin: reqSpecSpin,
        minSpinAR: reqSpinAR,
        minDistinctSpinStyles: 0,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: reqMinLhb,
        maxLhb: strictMaxLhb
      },
      {
        minPace: reqPace,
        minSpin: reqSpin,
        minSpecSpin: 0,
        minSpinAR: 0,
        minDistinctSpinStyles: reqDistinctSpinStyles,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: reqMinLhb,
        maxLhb: strictMaxLhb
      },
      {
        minPace: reqPace,
        minSpin: reqSpin,
        minSpecSpin: 0,
        minSpinAR: 0,
        minDistinctSpinStyles: 0,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: reqMinLhb,
        maxLhb: strictMaxLhb
      },
      {
        minPace: reqPace,
        minSpin: reqSpin,
        minSpecSpin: 0,
        minSpinAR: 0,
        minDistinctSpinStyles: 0,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: reqMinLhb,
        maxLhb: reqMaxLhb
      },
      {
        minPace: reqPace,
        minSpin: reqSpin,
        minSpecSpin: 0,
        minSpinAR: 0,
        minDistinctSpinStyles: 0,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: Math.max(0, reqMinLhb - 1),
        maxLhb: Math.min(11, AI_XI_REQUIREMENTS.maxLeftHandBatters + 1)
      },
      {
        minPace: Math.max(0, reqPace - 1),
        minSpin: Math.max(0, reqSpin - 1),
        minSpecSpin: 0,
        minSpinAR: 0,
        minDistinctSpinStyles: 0,
        minMarquee1Wk: reqM1Wk,
        minSpecWk: reqSpecWk,
        minEligWk: reqEligWk,
        minLhb: 0,
        maxLhb: 11
      }
    ];

    for (const c of attempts) {
      const solved = solveConstrainedAIXI(scored, config.maxOverseasInXI, c);
      if (solved && solved.length === 11) {
        selected = solved;
        for (const p of solved) {
          selectedIds.add(p.playerId);
          if (p.isOverseas) overseasCount++;
        }
        break;
      }
    }
  }

  // Standard greedy selection (used for human Auto Playing XI suggestions OR extreme fallback)
  if (selected.length < 11) {
    selected = [];
    selectedIds.clear();
    overseasCount = 0;

    const canAdd = (p: TournamentPlayerRecord) => {
      if (selectedIds.has(p.playerId)) return false;
      if (selected.length >= 11) return false;
      if (p.isOverseas && overseasCount >= config.maxOverseasInXI) return false;
      return true;
    };

    const addPlayer = (p: TournamentPlayerRecord) => {
      selected.push(p);
      selectedIds.add(p.playerId);
      if (p.isOverseas) overseasCount++;
    };

    // Step 1: Mandatory wicketkeeper (prefer Marquee Set 1 / Set 1 WK, then designated WK, fallback to Pure Batter)
    const topWK =
      scored.find((s) => isEligibleAIWicketkeeper(s.player) && canAdd(s.player)) ??
      scored.find((s) => isSpecialistWicketkeeper(s.player) && canAdd(s.player)) ??
      scored.find((s) => isPureBatter(s.player) && canAdd(s.player));
    if (topWK) addPlayer(topWK.player);

    // Step 2: Ensure 2 openers if possible
    for (const s of scored) {
      if (selected.filter((p) => p.tacticalTags.includes('Opener')).length >= 2) break;
      if (s.player.tacticalTags.includes('Opener') && canAdd(s.player)) {
        addPlayer(s.player);
      }
    }

    // Step 3: Build bowling attack (aim for at least 5 bowlers / all-rounders)
    const targetSpin =
      venue.spinAssistance >= 75 || FRANCHISE_BY_CODE[team.code].strategy.spinPriority >= 1.25 ? 2 : 1;
    let pickedSpin = selected.filter((p) => isEligibleBowler(p) && isSpinBowlerProfile(p)).length;
    for (const s of scored) {
      if (pickedSpin >= targetSpin) break;
      if (isEligibleBowler(s.player) && isSpinBowlerProfile(s.player) && canAdd(s.player)) {
        addPlayer(s.player);
        pickedSpin++;
      }
    }

    for (const s of scored) {
      if (selected.filter((p) => isEligibleBowler(p)).length >= 5) break;
      if (isEligibleBowler(s.player) && canAdd(s.player)) {
        addPlayer(s.player);
      }
    }

    // Step 4: Fill remaining slots up to 11 by highest tactical score
    for (const s of scored) {
      if (selected.length >= 11) break;
      if (canAdd(s.player)) addPlayer(s.player);
    }

    // Emergency fallback if overseas constraint somehow left <11 (rare)
    if (selected.length < 11) {
      for (const s of scored) {
        if (selected.length >= 11) break;
        if (!selectedIds.has(s.player.playerId)) {
          addPlayer(s.player);
        }
      }
    }
  }

  // Assign Wicketkeeper:
  // If AI team has an eligible WK (Marquee Set 1 or Set 1) in XI, strictly assign them (never displaced by a later-set WK).
  const scoredSelected = scored
    .filter((s) => selectedIds.has(s.player.playerId))
    .map((s) => s.player);
  const wk =
    (enforceAIComposition
      ? scoredSelected.find((p) => isEligibleAIWicketkeeper(p))
      : undefined) ?? selectDefaultWicketkeeper(scoredSelected);

  // Assign complementary Captain & Vice-Captain partnership
  const { captain, viceCaptain } = selectComplementaryLeadershipPair(selected, {
    isStrategicCap: isStrategicCaptaincyCandidateName,
    isStrategicVc: isStrategicViceCaptaincyCandidateName
  });

  // Order Batting XI: Openers -> Top Order -> Middle Order -> Finishers -> All-rounders -> Tail bowlers
  const batSlotWeight = (p: TournamentPlayerRecord): number => {
    if (p.tacticalTags.includes('Opener')) return 10;
    if (p.tacticalTags.includes('Top Order')) return 20;
    if (p.role === 'Batter' || p.role === 'Wicketkeeper Batter') {
      return p.tacticalTags.includes('Finisher') ? 45 : 30;
    }
    if (p.role === 'Batting All-rounder') return 50;
    if (p.role === 'Bowling All-rounder') return 65;
    return 80 + (100 - getPlayerBattingRating(p)) * 0.1;
  };

  const orderedBatting = [...selected].sort((a, b) => {
    const wDiff = batSlotWeight(a) - batSlotWeight(b);
    if (wDiff !== 0) return wDiff;
    return getPlayerBattingRating(b) - getPlayerBattingRating(a);
  });

  // Preferred bowling order: genuine pace/spin options ahead of occasional part-timers
  const preferredBowlers = selected
    .filter((p) => isEligibleBowler(p))
    .sort((a, b) => {
      const aGenuine = isGenuinePaceOption(a) || isGenuineSpinOption(a) ? 1 : 0;
      const bGenuine = isGenuinePaceOption(b) || isGenuineSpinOption(b) ? 1 : 0;
      if (aGenuine !== bGenuine) return bGenuine - aGenuine;
      return getPlayerBowlingRating(b) - getPlayerBowlingRating(a);
    })
    .map((p) => p.playerId);

  // Substitute bench & Impact Player candidates
  const benchPlayers = scored
    .map((s) => s.player)
    .filter((p) => !selectedIds.has(p.playerId));
  const substituteBenchIds = benchPlayers.map((p) => p.playerId);

  let impactPlayerCandidateIds: string[] = [];
  let primaryImpactPlayerId: string | null = null;
  if (config.impactPlayerEnabled && benchPlayers.length > 0) {
    const eligibleSubs = benchPlayers.filter(
      (p) => isPlayerImpactEligible(p, overseasCount, config).eligible
    );
    const nonEligibleSubs = benchPlayers.filter(
      (p) => !isPlayerImpactEligible(p, overseasCount, config).eligible
    );
    impactPlayerCandidateIds = [...eligibleSubs, ...nonEligibleSubs]
      .slice(0, 5)
      .map((p) => p.playerId);
    primaryImpactPlayerId = eligibleSubs[0]?.playerId ?? null;
  }

  const strat = FRANCHISE_BY_CODE[team.code].strategy;
  const compReport = evaluatePlayingXIComposition(selected, config.maxOverseasInXI);

  const selection: TeamMatchSelection = {
    franchiseCode: team.code,
    isHuman: team.isHuman,
    playingXIIds: orderedBatting.map((p) => p.playerId),
    captainId: captain.playerId,
    viceCaptainId: viceCaptain.playerId,
    wicketkeeperId: wk?.playerId ?? '',
    battingOrderIds: orderedBatting.map((p) => p.playerId),
    preferredBowlerIds: preferredBowlers,
    substituteBenchIds,
    impactPlayerCandidateIds,
    primaryImpactPlayerId,
    isConfirmed: markConfirmed,
    selectionReasoning: `${strat.philosophyTitle} tailored for ${venue.city} (${compReport.paceOptions.length} pace, ${compReport.spinOptions.length} spin, ${compReport.leftHandBatters.length} LHB, ${overseasCount}/${config.maxOverseasInXI} overseas).`
  };

  return selection;
}

export function resolveEffectiveControlSettings(
  config: TournamentSetupConfig,
  prep?: MatchPreparationState | null
): ControlSettings {
  return prep?.controlSettingsOverride ?? config.controlSettings;
}

export function resolveControlledFranchise(
  fixture: TournamentFixture,
  homeTeam: SeasonFranchiseSnapshot,
  awayTeam: SeasonFranchiseSnapshot
): { controlMode: MatchControlMode; controlledFranchise: FranchiseCode | null } {
  const prep = fixture.preparation;
  if (prep?.controlMode === 'AI_SIMULATE_BOTH') {
    return { controlMode: 'AI_SIMULATE_BOTH', controlledFranchise: null };
  }
  if (
    prep?.controlMode === 'MANUAL_SINGLE_TEAM' &&
    prep.controlledFranchise &&
    (prep.controlledFranchise === fixture.homeFranchise ||
      prep.controlledFranchise === fixture.awayFranchise)
  ) {
    return {
      controlMode: 'MANUAL_SINGLE_TEAM',
      controlledFranchise: prep.controlledFranchise
    };
  }
  if (homeTeam.isHuman) {
    return { controlMode: 'MANUAL_SINGLE_TEAM', controlledFranchise: homeTeam.code };
  }
  if (awayTeam.isHuman) {
    return { controlMode: 'MANUAL_SINGLE_TEAM', controlledFranchise: awayTeam.code };
  }
  return { controlMode: 'AI_SIMULATE_BOTH', controlledFranchise: null };
}

export function initializeFixturePreparation(
  fixture: TournamentFixture,
  homeTeam: SeasonFranchiseSnapshot,
  awayTeam: SeasonFranchiseSnapshot,
  venue: VenueProfile,
  config: TournamentSetupConfig,
  seed: number,
  options?: {
    controlMode?: MatchControlMode;
    controlledFranchise?: FranchiseCode | null;
    controlSettingsOverride?: ControlSettings | null;
  }
): MatchPreparationState {
  const now = new Date().toISOString();
  const controlSettings = options?.controlSettingsOverride ?? config.controlSettings;
  let controlMode: MatchControlMode = options?.controlMode ?? (
    homeTeam.isHuman || awayTeam.isHuman ? 'MANUAL_SINGLE_TEAM' : 'AI_SIMULATE_BOTH'
  );
  let controlledFranchise: FranchiseCode | null =
    controlMode === 'AI_SIMULATE_BOTH'
      ? null
      : options?.controlledFranchise !== undefined
        ? options.controlledFranchise
        : homeTeam.isHuman
          ? homeTeam.code
          : awayTeam.isHuman
            ? awayTeam.code
            : null;

  if (
    controlMode === 'MANUAL_SINGLE_TEAM' &&
    controlledFranchise !== fixture.homeFranchise &&
    controlledFranchise !== fixture.awayFranchise
  ) {
    controlledFranchise = null;
    controlMode = 'AI_SIMULATE_BOTH';
  }

  const buildSide = (
    team: SeasonFranchiseSnapshot,
    opp: SeasonFranchiseSnapshot
  ): TeamMatchSelection => {
    const isSideHuman =
      controlMode === 'MANUAL_SINGLE_TEAM' && controlledFranchise === team.code;

    if (!isSideHuman) {
      const aiSel = selectAIPlayingXI(team, opp, venue, config, seed + fixture.matchNumber, true, {
        enforceAIComposition: true
      });
      aiSel.isHuman = false;
      return aiSel;
    }

    // In Auto Playing XI mode, suggest a valid XI for user to review & confirm
    if (controlSettings.autoPlayingXI || controlSettings.fullAutoMatch) {
      const suggested = selectAIPlayingXI(
        team,
        opp,
        venue,
        config,
        seed + fixture.matchNumber,
        false,
        { enforceAIComposition: false }
      );
      suggested.isHuman = true;
      return suggested;
    }

    const empty = createEmptyHumanSelection(team);
    empty.isHuman = true;
    return empty;
  };

  const homeSelection = buildSide(homeTeam, awayTeam);
  const awaySelection = buildSide(awayTeam, homeTeam);

  return {
    fixtureId: fixture.id,
    matchNumber: fixture.matchNumber,
    stage: homeSelection.isConfirmed && awaySelection.isConfirmed ? 'TOSS' : 'SELECTING_XI',
    controlMode,
    controlledFranchise,
    controlSettingsOverride: options?.controlSettingsOverride ?? null,
    homeSelection,
    awaySelection,
    tossWinner: null,
    tossCaller: null,
    tossCoinFace: null,
    tossDecision: null,
    tossReasoning: null,
    tossCompletedAt: null,
    readyAt: null,
    updatedAt: now
  };
}

function secureCoinBit(): number {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] & 1;
  }
  return Math.random() < 0.5 ? 0 : 1;
}

export function decideAIToss(
  winnerCode: FranchiseCode,
  winnerTeam: SeasonFranchiseSnapshot,
  winnerSelection: TeamMatchSelection,
  opponentSelection: TeamMatchSelection,
  venue: VenueProfile,
  conditions: SimulatedMatchConditions
): { decision: TossDecision; reasoning: string } {
  const strat = FRANCHISE_BY_CODE[winnerCode].strategy;
  const squadMap = new Map(winnerTeam.squad.map((p) => [p.playerId, p]));
  const xiPlayers = winnerSelection.playingXIIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));

  const avgBat =
    xiPlayers.reduce((sum, p) => sum + getPlayerBattingRating(p), 0) /
    Math.max(1, xiPlayers.length);
  const bowlers = xiPlayers.filter((p) => isEligibleBowler(p));
  const avgBowl =
    bowlers.reduce((sum, p) => sum + getPlayerBowlingRating(p), 0) /
    Math.max(1, bowlers.length);

  let chaseBias = 0;

  // Dew & flat pitch favor bowling first (chasing)
  if (conditions.enabled) {
    if (conditions.dewFactor === 'Heavy') chaseBias += 28;
    else if (conditions.dewFactor === 'Moderate') chaseBias += 14;
    if (conditions.cloudCoverPct >= 60) chaseBias += 10;
  } else {
    // Evening IPL matches tend to favor chasing slightly unless Chepauk/Ekana slow turner
    if (venue.battingFriendliness >= 85) chaseBias += 12;
  }

  // Dry spin tracks & high spin advantage encourage batting first to defend score
  if (venue.spinAssistance >= 78 && conditions.dewFactor !== 'Heavy') {
    chaseBias -= 20;
  }

  // Strong bowling unit on tricky track -> slight defend bias; strong batting lineup -> chase bias
  chaseBias += (avgBat - avgBowl) * 0.35;
  chaseBias += (opponentSelection.playingXIIds.length ? 0 : 0); // kept explicit for signature parity

  // Subtle franchise aggression push
  if (strat.aggression >= 1.15) chaseBias += 5;

  const decision: TossDecision = chaseBias >= 0 ? 'BOWL' : 'BAT';

  const factors: string[] = [];
  if (conditions.enabled && conditions.dewFactor !== 'Low') {
    factors.push(`${conditions.dewFactor.toLowerCase()} evening dew`);
  }
  if (venue.spinAssistance >= 78) {
    factors.push(`spin-friendly ${venue.city} surface (${venue.spinAssistance}/100 turn)`);
  } else if (venue.battingFriendliness >= 85) {
    factors.push(`high-scoring ${venue.city} track (avg 1st inn ${venue.avgFirstInningsScore})`);
  } else {
    factors.push(`balanced ${venue.city} pitch conditions`);
  }

  const reasoning =
    decision === 'BOWL'
      ? `${winnerTeam.name} elected to bowl first citing ${factors.join(' and ')} to target a chase.`
      : `${winnerTeam.name} elected to bat first given ${factors.join(' and ')} to put runs on the board early.`;

  return { decision, reasoning };
}

export function executeCoinToss(
  prep: MatchPreparationState,
  fixture: TournamentFixture,
  homeTeam: SeasonFranchiseSnapshot,
  awayTeam: SeasonFranchiseSnapshot,
  venue: VenueProfile,
  conditions: SimulatedMatchConditions,
  config: TournamentSetupConfig,
  forcedBit?: 0 | 1
): MatchPreparationState {
  if (!prep.homeSelection.isConfirmed || !prep.awaySelection.isConfirmed) {
    throw new Error('Both franchises must confirm valid Playing XIs before conducting the toss.');
  }

  const bit = forcedBit !== undefined ? forcedBit : (secureCoinBit() as 0 | 1);
  const tossWinner = bit === 0 ? fixture.homeFranchise : fixture.awayFranchise;
  const tossCaller = fixture.awayFranchise;
  const tossCoinFace = bit === 0 ? 'HEADS' : 'TAILS';
  const now = new Date().toISOString();

  const controlMode = prep.controlMode ?? (homeTeam.isHuman || awayTeam.isHuman ? 'MANUAL_SINGLE_TEAM' : 'AI_SIMULATE_BOTH');
  const controlledCode =
    prep.controlledFranchise !== undefined
      ? prep.controlledFranchise
      : homeTeam.isHuman
        ? homeTeam.code
        : awayTeam.isHuman
          ? awayTeam.code
          : null;
  const effectiveSettings = prep.controlSettingsOverride ?? config.controlSettings;

  const winnerIsHuman =
    controlMode === 'MANUAL_SINGLE_TEAM' && controlledCode === tossWinner;

  prep.tossWinner = tossWinner;
  prep.tossCaller = tossCaller;
  prep.tossCoinFace = tossCoinFace;
  prep.updatedAt = now;

  // Pause cleanly for human decision in Manual Control (unless Full Auto Match is enabled)
  if (winnerIsHuman && !effectiveSettings.fullAutoMatch) {
    prep.tossDecision = null;
    prep.tossReasoning = null;
    prep.tossCompletedAt = null;
    prep.stage = 'TOSS';
    return prep;
  }

  // AI franchise won toss OR Auto Mode is active
  const winnerTeam = tossWinner === fixture.homeFranchise ? homeTeam : awayTeam;
  const winnerSelection =
    tossWinner === fixture.homeFranchise ? prep.homeSelection : prep.awaySelection;
  const oppSelection =
    tossWinner === fixture.homeFranchise ? prep.awaySelection : prep.homeSelection;

  const { decision, reasoning } = decideAIToss(
    tossWinner,
    winnerTeam,
    winnerSelection,
    oppSelection,
    venue,
    conditions
  );

  prep.tossDecision = decision;
  prep.tossReasoning = winnerIsHuman
    ? `Auto Mode decision: ${reasoning}`
    : reasoning;
  prep.tossCompletedAt = now;
  prep.readyAt = now;
  prep.stage = 'MATCH_READY';
  return prep;
}
