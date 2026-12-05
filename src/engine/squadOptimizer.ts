import type {
  AcquiredPlayer,
  AuctionConfig,
  FranchiseCode,
  SquadAnalysis
} from '../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../data/franchises.ts';

export function analyzeSquad(
  squad: AcquiredPlayer[],
  franchiseCode: FranchiseCode,
  config?: AuctionConfig
): SquadAnalysis {
  const maxOverseas = config?.maxOverseas ?? 8;
  const minSquad = config?.minSquadSize ?? 18;
  const targets = FRANCHISE_BY_CODE[franchiseCode].strategy.targetRoleQuotas;

  let indianCount = 0;
  let overseasCount = 0;
  let openers = 0;
  let middleOrder = 0;
  let finishers = 0;
  let wicketkeepers = 0;
  let paceBowlers = 0;
  let spinBowlers = 0;
  let allRounders = 0;
  let deathBowlers = 0;

  for (const p of squad) {
    if (p.isOverseas) overseasCount++;
    else indianCount++;

    if (p.tacticalTags.includes('Opener')) openers++;
    if (p.tacticalTags.includes('Middle Order') || p.tacticalTags.includes('Top Order')) middleOrder++;
    if (p.tacticalTags.includes('Finisher')) finishers++;
    if (p.role === 'Wicketkeeper Batter') wicketkeepers++;
    if (p.role === 'Fast Bowler') paceBowlers++;
    if (p.role === 'Spin Bowler') spinBowlers++;
    if (p.role === 'Batting All-rounder' || p.role === 'Bowling All-rounder') allRounders++;
    if (p.tacticalTags.includes('Death Bowler')) deathBowlers++;
  }

  // Also count bowling all-rounders toward pace/spin bowling depth where tagged
  for (const p of squad) {
    if (p.role === 'Bowling All-rounder') {
      if (p.tacticalTags.includes('Powerplay Bowler') || p.tacticalTags.includes('Swing Bowler') || p.tacticalTags.includes('Death Bowler')) {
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

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (wicketkeepers === 0) weaknesses.push('No specialist wicketkeeper');
  else if (wicketkeepers >= 2) strengths.push('Keeper depth covered');

  if (openers === 0) weaknesses.push('Missing specialist opening batter');
  else if (openers >= targets.openers) strengths.push('Strong opening options');

  if (middleOrder < 2) weaknesses.push('Thin middle-order core');
  else if (middleOrder >= targets.middleOrder) strengths.push('Reliable middle-order spine');

  if (finishers === 0) weaknesses.push('No dedicated finisher');
  else if (finishers >= 2) strengths.push('Explosive finishing depth');

  if (deathBowlers < 2) weaknesses.push('Insufficient death bowling');
  else strengths.push('Proven death-overs coverage');

  if (paceRounded < 3) weaknesses.push('Light pace bowling attack');
  else if (paceRounded >= 5) strengths.push('Deep pace battery');

  if (spinRounded < 2) weaknesses.push('Insufficient spin options');
  else if (spinRounded >= 3) strengths.push('Balanced spin attack');

  if (allRounders >= 3) strengths.push('Multi-dimensional all-rounders');
  else if (allRounders === 0) weaknesses.push('Lacks all-round flexibility');

  if (overseasCount >= maxOverseas) weaknesses.push('Overseas quota full');

  if (squad.length < minSquad) {
    weaknesses.push(`Needs ${minSquad - squad.length} more for min squad`);
  }

  // Deterministic Squad Balance Index (0-100) based on role quota fulfillment
  const coverage = [
    Math.min(1, openers / Math.max(1, targets.openers - 1)),
    Math.min(1, middleOrder / Math.max(1, targets.middleOrder - 1)),
    Math.min(1, finishers / Math.max(1, targets.finishers - 1)),
    Math.min(1, wicketkeepers / 2),
    Math.min(1, paceRounded / Math.max(1, targets.paceBowlers - 1)),
    Math.min(1, spinRounded / Math.max(1, targets.spinBowlers - 1)),
    Math.min(1, allRounders / Math.max(1, targets.allRounders - 1)),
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
