import type {
  AcquiredPlayer,
  AuctionConfig,
  FranchiseCode,
  SquadAnalysis
} from '../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../data/franchises.ts';

export interface SquadRoleCounts {
  totalPlayers: number;
  indianCount: number;
  overseasCount: number;
  wicketkeepers: number;
  batters: number;
  battingAllRounders: number;
  bowlingAllRounders: number;
  allRounders: number;
  purePaceBowlers: number;
  pureSpinBowlers: number;
  specialistBowlers: number;
}

export interface SquadCompositionRequirements {
  minWicketkeepers: number;
  targetWicketkeepers: number;
  maxPreferredWicketkeepers: number;
  minBatters: number;
  targetBatters: number;
  maxPreferredBatters: number;
  minAllRounders: number;
  targetAllRounders: number;
  maxPreferredAllRounders: number;
  minPaceBowlers: number;
  targetPaceBowlers: number;
  maxPreferredPaceBowlers: number;
  minSpinBowlers: number;
  targetSpinBowlers: number;
  maxPreferredSpinBowlers: number;
  minSpecialistBowlers: number;
  targetSpecialistBowlers: number;
  maxPreferredSpecialistBowlers: number;
}

export function getSquadRoleCounts(
  squad: Array<Pick<AcquiredPlayer, 'role' | 'isOverseas'>>
): SquadRoleCounts {
  let indianCount = 0;
  let overseasCount = 0;
  let wicketkeepers = 0;
  let batters = 0;
  let battingAllRounders = 0;
  let bowlingAllRounders = 0;
  let purePaceBowlers = 0;
  let pureSpinBowlers = 0;

  for (const p of squad) {
    if (p.isOverseas) overseasCount++;
    else indianCount++;

    switch (p.role) {
      case 'Wicketkeeper Batter':
        wicketkeepers++;
        break;
      case 'Batter':
        batters++;
        break;
      case 'Batting All-rounder':
        battingAllRounders++;
        break;
      case 'Bowling All-rounder':
        bowlingAllRounders++;
        break;
      case 'Fast Bowler':
        purePaceBowlers++;
        break;
      case 'Spin Bowler':
        pureSpinBowlers++;
        break;
    }
  }

  return {
    totalPlayers: squad.length,
    indianCount,
    overseasCount,
    wicketkeepers,
    batters,
    battingAllRounders,
    bowlingAllRounders,
    allRounders: battingAllRounders + bowlingAllRounders,
    purePaceBowlers,
    pureSpinBowlers,
    specialistBowlers: purePaceBowlers + pureSpinBowlers
  };
}

export function getSquadCompositionRequirements(
  franchiseCode: FranchiseCode,
  config?: Pick<AuctionConfig, 'minSquadSize' | 'maxSquadSize'>
): SquadCompositionRequirements {
  const minSquad = config?.minSquadSize ?? 24;
  const maxSquad = config?.maxSquadSize ?? 25;
  const targets = FRANCHISE_BY_CODE[franchiseCode].strategy.targetRoleQuotas;

  const targetWicketkeepers = Math.min(maxSquad, Math.max(3, targets.wicketkeepers ?? 3));
  const scale = minSquad >= 24 ? 1 : Math.max(0.5, minSquad / 24);

  let minBatters = minSquad >= 24 ? 5 : Math.max(2, Math.round(5 * scale));
  let minAllRounders = minSquad >= 24 ? 5 : Math.max(2, Math.round(5 * scale));
  const minPaceBowlers = minSquad >= 24 ? 4 : Math.max(2, Math.floor(4 * scale));
  const minSpinBowlers = minSquad >= 24 ? 2 : Math.max(1, Math.floor(2 * scale));
  let minSpecialistBowlers =
    minSquad >= 24
      ? 7
      : Math.max(minPaceBowlers + minSpinBowlers, Math.round(7 * scale));

  // Ensure mandatory minimum sum always fits within minSquad (and maxSquad)
  const nonWkCapacity = Math.max(0, minSquad - targetWicketkeepers);
  if (minBatters + minAllRounders + minSpecialistBowlers > nonWkCapacity) {
    minSpecialistBowlers = Math.max(
      minPaceBowlers + minSpinBowlers,
      nonWkCapacity - minBatters - minAllRounders
    );
    while (minBatters + minAllRounders + minSpecialistBowlers > nonWkCapacity) {
      if (minSpecialistBowlers > minPaceBowlers + minSpinBowlers) {
        minSpecialistBowlers--;
      } else if (minBatters > minAllRounders && minBatters > 2) {
        minBatters--;
      } else if (minAllRounders > 2) {
        minAllRounders--;
      } else if (minBatters > 2) {
        minBatters--;
      } else {
        break;
      }
    }
  }

  return {
    minWicketkeepers: targetWicketkeepers,
    targetWicketkeepers,
    maxPreferredWicketkeepers: Math.max(targetWicketkeepers + 2, Math.round(5 * scale)),
    minBatters,
    targetBatters: Math.max(minBatters, Math.round(6 * scale)),
    maxPreferredBatters: Math.max(minBatters + 1, Math.round(7 * scale)),
    minAllRounders,
    targetAllRounders: Math.max(minAllRounders, Math.round((targets.allRounders ?? 5) * scale)),
    maxPreferredAllRounders: Math.max(minAllRounders + 2, Math.round(7 * scale)),
    minPaceBowlers,
    targetPaceBowlers: Math.max(minPaceBowlers, Math.round((targets.paceBowlers ?? 5) * scale)),
    maxPreferredPaceBowlers: Math.max(minPaceBowlers + 2, Math.round(7 * scale)),
    minSpinBowlers,
    targetSpinBowlers: Math.max(minSpinBowlers, Math.round((targets.spinBowlers ?? 3) * scale)),
    maxPreferredSpinBowlers: Math.max(minSpinBowlers + 2, Math.round(5 * scale)),
    minSpecialistBowlers,
    targetSpecialistBowlers: Math.max(
      minSpecialistBowlers,
      Math.round(((targets.paceBowlers ?? 5) + (targets.spinBowlers ?? 3)) * scale)
    ),
    maxPreferredSpecialistBowlers: Math.max(minSpecialistBowlers + 2, Math.round(10 * scale))
  };
}

export interface MandatoryRoleGapsSummary {
  reqs: SquadCompositionRequirements;
  counts: SquadRoleCounts;
  wkGap: number;
  batGap: number;
  arGap: number;
  paceGap: number;
  spinGap: number;
  flexBowlerGap: number;
  bowlerGapTotal: number;
  totalMandatoryGaps: number;
  missingRoleLabels: string[];
  doesRoleFillGap: (role: AcquiredPlayer['role']) => boolean;
}

export function getMandatoryRoleGaps(
  franchiseCode: FranchiseCode,
  squad: Array<Pick<AcquiredPlayer, 'role' | 'isOverseas'>>,
  config?: Pick<AuctionConfig, 'minSquadSize' | 'maxSquadSize'>
): MandatoryRoleGapsSummary {
  const reqs = getSquadCompositionRequirements(franchiseCode, config);
  const counts = getSquadRoleCounts(squad);

  const wkGap = Math.max(0, reqs.minWicketkeepers - counts.wicketkeepers);
  const batGap = Math.max(0, reqs.minBatters - counts.batters);
  const arGap = Math.max(0, reqs.minAllRounders - counts.allRounders);
  const paceGap = Math.max(0, reqs.minPaceBowlers - counts.purePaceBowlers);
  const spinGap = Math.max(0, reqs.minSpinBowlers - counts.pureSpinBowlers);
  const flexBowlerGap = Math.max(
    0,
    reqs.minSpecialistBowlers - counts.specialistBowlers - paceGap - spinGap
  );
  const bowlerGapTotal = paceGap + spinGap + flexBowlerGap;
  const totalMandatoryGaps = wkGap + batGap + arGap + bowlerGapTotal;

  const missingRoleLabels: string[] = [];
  if (wkGap > 0) missingRoleLabels.push(`${wkGap} Wicketkeeper${wkGap > 1 ? 's' : ''}`);
  if (batGap > 0) missingRoleLabels.push(`${batGap} Batter${batGap > 1 ? 's' : ''}`);
  if (arGap > 0) missingRoleLabels.push(`${arGap} All-rounder${arGap > 1 ? 's' : ''}`);
  if (bowlerGapTotal > 0) {
    missingRoleLabels.push(`${bowlerGapTotal} Bowler${bowlerGapTotal > 1 ? 's' : ''}`);
  }

  const doesRoleFillGap = (role: AcquiredPlayer['role']): boolean =>
    (role === 'Wicketkeeper Batter' && wkGap > 0) ||
    (role === 'Batter' && batGap > 0) ||
    ((role === 'Batting All-rounder' || role === 'Bowling All-rounder') && arGap > 0) ||
    (role === 'Fast Bowler' && (paceGap > 0 || flexBowlerGap > 0)) ||
    (role === 'Spin Bowler' && (spinGap > 0 || flexBowlerGap > 0));

  return {
    reqs,
    counts,
    wkGap,
    batGap,
    arGap,
    paceGap,
    spinGap,
    flexBowlerGap,
    bowlerGapTotal,
    totalMandatoryGaps,
    missingRoleLabels,
    doesRoleFillGap
  };
}

export function analyzeSquad(
  squad: AcquiredPlayer[],
  franchiseCode: FranchiseCode,
  config?: AuctionConfig
): SquadAnalysis {
  const maxOverseas = config?.maxOverseas ?? 8;
  const minSquad = config?.minSquadSize ?? 24;
  const targets = FRANCHISE_BY_CODE[franchiseCode].strategy.targetRoleQuotas;
  const roleCounts = getSquadRoleCounts(squad);
  const reqs = getSquadCompositionRequirements(franchiseCode, config);

  let openers = 0;
  let middleOrder = 0;
  let finishers = 0;
  let paceBowlers = roleCounts.purePaceBowlers;
  let spinBowlers = roleCounts.pureSpinBowlers;
  let deathBowlers = 0;

  for (const p of squad) {
    if (p.tacticalTags.includes('Opener')) openers++;
    if (p.tacticalTags.includes('Middle Order') || p.tacticalTags.includes('Top Order')) middleOrder++;
    if (p.tacticalTags.includes('Finisher')) finishers++;
    if (p.tacticalTags.includes('Death Bowler')) deathBowlers++;

    // Count bowling all-rounders toward pace/spin depth display where tagged
    if (p.role === 'Bowling All-rounder') {
      if (
        p.tacticalTags.includes('Powerplay Bowler') ||
        p.tacticalTags.includes('Swing Bowler') ||
        p.tacticalTags.includes('Death Bowler')
      ) {
        paceBowlers += 0.5;
      }
      if (
        p.tacticalTags.includes('Finger Spin') ||
        p.tacticalTags.includes('Wrist Spin') ||
        p.tacticalTags.includes('Mystery Spin')
      ) {
        spinBowlers += 0.5;
      }
    }
  }

  const paceRounded = Math.floor(paceBowlers);
  const spinRounded = Math.floor(spinBowlers);
  const { indianCount, overseasCount, wicketkeepers, batters, allRounders, specialistBowlers } =
    roleCounts;

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (wicketkeepers === 0) weaknesses.push('No specialist wicketkeeper (needs 3)');
  else if (wicketkeepers < reqs.minWicketkeepers) {
    weaknesses.push(
      `Needs ${reqs.minWicketkeepers - wicketkeepers} more wicketkeeper${reqs.minWicketkeepers - wicketkeepers > 1 ? 's' : ''} (${wicketkeepers}/${reqs.minWicketkeepers})`
    );
  } else {
    strengths.push(`${wicketkeepers} wicketkeepers secured`);
  }

  if (batters < reqs.minBatters) {
    weaknesses.push(`Light specialist batting (${batters}/${reqs.minBatters} batters)`);
  } else if (batters >= reqs.targetBatters) {
    strengths.push('Strong specialist batting depth');
  }

  if (openers === 0) weaknesses.push('Missing specialist opening batter');
  else if (openers >= targets.openers) strengths.push('Strong opening options');

  if (middleOrder < 2) weaknesses.push('Thin middle-order core');
  else if (middleOrder >= targets.middleOrder) strengths.push('Reliable middle-order spine');

  if (finishers === 0) weaknesses.push('No dedicated finisher');
  else if (finishers >= 2) strengths.push('Explosive finishing depth');

  if (deathBowlers < 2) weaknesses.push('Insufficient death bowling');
  else strengths.push('Proven death-overs coverage');

  if (roleCounts.purePaceBowlers < reqs.minPaceBowlers) {
    weaknesses.push(
      `Needs ${reqs.minPaceBowlers - roleCounts.purePaceBowlers} more pace bowler(s) (${roleCounts.purePaceBowlers}/${reqs.minPaceBowlers})`
    );
  } else if (paceRounded >= 5) {
    strengths.push('Deep pace battery');
  }

  if (roleCounts.pureSpinBowlers < reqs.minSpinBowlers) {
    weaknesses.push(
      `Needs ${reqs.minSpinBowlers - roleCounts.pureSpinBowlers} more spin bowler(s) (${roleCounts.pureSpinBowlers}/${reqs.minSpinBowlers})`
    );
  } else if (spinRounded >= 3) {
    strengths.push('Balanced spin attack');
  }

  if (allRounders >= reqs.minAllRounders) {
    strengths.push('Multi-dimensional all-rounders');
  } else if (allRounders === 0) {
    weaknesses.push(`Lacks all-rounders (0/${reqs.minAllRounders})`);
  } else {
    weaknesses.push(`Needs more all-rounders (${allRounders}/${reqs.minAllRounders})`);
  }

  if (specialistBowlers < reqs.minSpecialistBowlers) {
    weaknesses.push(`Light specialist bowling (${specialistBowlers}/${reqs.minSpecialistBowlers})`);
  }

  if (overseasCount >= maxOverseas) weaknesses.push('Overseas quota full');

  if (squad.length < minSquad) {
    weaknesses.push(`Needs ${minSquad - squad.length} more for min squad`);
  }

  // Deterministic Squad Balance Index (0-100) based on role quota fulfillment
  const coverage = [
    Math.min(1, openers / Math.max(1, targets.openers - 1)),
    Math.min(1, middleOrder / Math.max(1, targets.middleOrder - 1)),
    Math.min(1, finishers / Math.max(1, targets.finishers - 1)),
    Math.min(1, batters / Math.max(1, reqs.minBatters)),
    Math.min(1, wicketkeepers / Math.max(1, reqs.minWicketkeepers)),
    Math.min(1, paceRounded / Math.max(1, targets.paceBowlers - 1)),
    Math.min(1, spinRounded / Math.max(1, targets.spinBowlers - 1)),
    Math.min(1, specialistBowlers / Math.max(1, reqs.minSpecialistBowlers)),
    Math.min(1, allRounders / Math.max(1, reqs.minAllRounders)),
    Math.min(1, deathBowlers / 2),
    Math.min(1, squad.length / minSquad)
  ];
  const rawScore = coverage.reduce((acc, v) => acc + v, 0) / coverage.length;
  const balanceScore = Math.round(rawScore * 100);

  return {
    totalPlayers: squad.length,
    indianCount,
    overseasCount,
    openers,
    middleOrder,
    finishers,
    wicketkeepers,
    paceBowlers: paceRounded,
    spinBowlers: spinRounded,
    allRounders,
    deathBowlers,
    balanceScore,
    strengths: strengths.slice(0, 4),
    weaknesses: weaknesses.slice(0, 5)
  };
}
