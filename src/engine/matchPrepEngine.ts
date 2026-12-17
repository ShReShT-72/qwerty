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

export function selectAIPlayingXI(
  team: SeasonFranchiseSnapshot,
  opponent: SeasonFranchiseSnapshot,
  venue: VenueProfile,
  config: TournamentSetupConfig,
  seed = 202601,
  markConfirmed = true
): TeamMatchSelection {
  const available = team.squad.filter((p) => p.isAvailable);
  const scored = available
    .map((p) => ({
      player: p,
      score: scorePlayerForAI(p, team, opponent, venue, seed)
    }))
    .sort((a, b) => b.score - a.score);

  const selected: TournamentPlayerRecord[] = [];
  const selectedIds = new Set<string>();
  let overseasCount = 0;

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

  // Step 1: Mandatory wicketkeeper (prefer designated Wicketkeeper Batter, fallback to Pure Batter)
  const topWK =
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

  // Assign Wicketkeeper using existing scored priority: designated WK first, then Pure Batter fallback (never All-rounder/Bowler)
  const scoredSelected = scored
    .filter((s) => selectedIds.has(s.player.playerId))
    .map((s) => s.player);
  const wk = selectDefaultWicketkeeper(scoredSelected);

  // Assign Captain & Vice-Captain
  const captainRank = [...selected].sort((a, b) => {
    const aCap = (a.tacticalTags.includes('Captaincy') ? 25 : 0) + a.attributes.experience * 0.6 + getPlayerBattingRating(a) * 0.2;
    const bCap = (b.tacticalTags.includes('Captaincy') ? 25 : 0) + b.attributes.experience * 0.6 + getPlayerBattingRating(b) * 0.2;
    return bCap - aCap;
  });
  const captain = captainRank[0];
  const viceCaptain = captainRank[1] ?? captainRank[0];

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

  // Preferred bowling order sorted by bowling rating + venue relevance
  const preferredBowlers = selected
    .filter((p) => isEligibleBowler(p))
    .sort((a, b) => getPlayerBowlingRating(b) - getPlayerBowlingRating(a))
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
  const spinPicked = selected.filter((p) => isEligibleBowler(p) && isSpinBowlerProfile(p)).length;
  const pacePicked = selected.filter((p) => isEligibleBowler(p) && !isSpinBowlerProfile(p)).length;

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
    selectionReasoning: `${strat.philosophyTitle} tailored for ${venue.city} (${pacePicked} pace, ${spinPicked} spin, ${overseasCount}/${config.maxOverseasInXI} overseas).`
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
      const aiSel = selectAIPlayingXI(team, opp, venue, config, seed + fixture.matchNumber, true);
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
        false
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
