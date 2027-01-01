import type {
  AcquiredPlayer,
  AuctionConfig,
  FranchiseCode,
  PlayingRole,
  SquadAnalysis,
  TacticalRoleTag,
  TournamentPlayerRecord
} from '../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../data/franchises.ts';

export interface PlayerCatalogFallbackEntry {
  battingStyle?: string;
  bowlingStyle?: string;
  age?: number | null;
  auctionSet?: string;
  attributes?: TournamentPlayerRecord['attributes'];
}

let catalogFallbackLookup:
  | ((id: string) => PlayerCatalogFallbackEntry | undefined)
  | null = null;

/**
 * Registers an optional runtime player-catalog lookup (used on Node/server and in tests
 * to resolve fields missing from AcquiredPlayer without pulling node:fs/node:path into
 * browser bundles).
 */
export function registerPlayerCatalogLookup(
  fn: ((id: string) => PlayerCatalogFallbackEntry | undefined) | null
): void {
  catalogFallbackLookup = fn;
}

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

// ============================================================================
// Advanced AI Squad Composition, Playing XI Rules & Leadership Complementarity
// (Single source of truth used by auction valuation, XI selection & validation)
// ============================================================================

export const MARQUEE_SET_1_NAME = 'Marquee Set 1';
export const SET_1_NAME = 'Set 1';
export const ELIGIBLE_AI_WK_SETS = [MARQUEE_SET_1_NAME, SET_1_NAME] as const;
export const MIN_GENUINE_AR_BOWLING_RATING = 55;

export const AI_XI_REQUIREMENTS = {
  squadSize: 11,
  minPaceOptions: 4,
  minSpinOptions: 2,
  minEligibleWks: 1,
  minLeftHandBatters: 3,
  maxLeftHandBatters: 4
} as const;

export type BowlingOptionCategory =
  | 'SPECIALIST_FAST'
  | 'SPECIALIST_FAST_MEDIUM'
  | 'PACE_ALL_ROUNDER'
  | 'SPECIALIST_SPIN'
  | 'SPIN_ALL_ROUNDER'
  | 'NONE';

export type SpinStyleCategory = 'SLA' | 'LWS' | 'LEG' | 'OFF' | 'MIXED';
export type LeadershipBowlingDiscipline = 'PACE' | 'SPIN' | 'NONE';

export interface ComposablePlayerRef {
  id?: string;
  playerId?: string;
  name: string;
  role: PlayingRole;
  isOverseas: boolean;
  tacticalTags: TacticalRoleTag[];
  battingStyle?: string;
  bowlingStyle?: string;
  age?: number | null;
  auctionSet?: string;
  eligibility?: { auctionSet: string };
  attributes?: TournamentPlayerRecord['attributes'];
}

function getComposableId(p: ComposablePlayerRef): string {
  return p.playerId ?? p.id ?? '';
}

export function resolvePlayerBattingStyle(p: ComposablePlayerRef): string {
  if (p.battingStyle && p.battingStyle.trim().length > 0) return p.battingStyle;
  return catalogFallbackLookup?.(getComposableId(p))?.battingStyle ?? 'Right-hand bat';
}

export function resolvePlayerBowlingStyle(p: ComposablePlayerRef): string {
  if (p.bowlingStyle && p.bowlingStyle.trim().length > 0) return p.bowlingStyle;
  return catalogFallbackLookup?.(getComposableId(p))?.bowlingStyle ?? 'Does not bowl';
}

export function resolvePlayerAuctionSet(p: ComposablePlayerRef): string {
  if (p.auctionSet && p.auctionSet.trim().length > 0) return p.auctionSet;
  if (p.eligibility?.auctionSet) return p.eligibility.auctionSet;
  return catalogFallbackLookup?.(getComposableId(p))?.auctionSet ?? '';
}

export function resolvePlayerAttributes(
  p: ComposablePlayerRef
): TournamentPlayerRecord['attributes'] | null {
  return p.attributes ?? catalogFallbackLookup?.(getComposableId(p))?.attributes ?? null;
}

export function resolvePlayerAge(p: ComposablePlayerRef): number | null {
  if (p.age !== undefined) return p.age;
  return catalogFallbackLookup?.(getComposableId(p))?.age ?? null;
}

const MAX_STYLE_CACHE_SIZE = 512;
const leftHandStyleCache = new Map<string, boolean>();
const spinStyleCache = new Map<string, SpinStyleCategory | null>();
const paceStyleCache = new Map<string, boolean>();
const expressFastStyleCache = new Map<string, boolean>();
const doesNotBowlCache = new Map<string, boolean>();

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V): V {
  if (cache.size >= MAX_STYLE_CACHE_SIZE) {
    cache.clear();
  }
  cache.set(key, value);
  return value;
}

/**
 * Strictly checks batting handedness (never bowling style or bowling handedness).
 */
export function isLeftHandedBatter(p: ComposablePlayerRef): boolean {
  const style = resolvePlayerBattingStyle(p);
  const cached = leftHandStyleCache.get(style);
  if (cached !== undefined) return cached;
  return setBoundedCache(leftHandStyleCache, style, /\bleft\b/i.test(style));
}

/**
 * Extracts normalized spin variety from actual bowling style string.
 */
export function getSpinStyleCategory(p: ComposablePlayerRef): SpinStyleCategory | null {
  const style = resolvePlayerBowlingStyle(p);
  const cached = spinStyleCache.get(style);
  if (cached !== undefined) return cached;
  const low = style.toLowerCase();
  let result: SpinStyleCategory | null = null;
  if (/offbreak|legbreak|orthodox|wrist|chinaman|slow|spin|googly/.test(low)) {
    if (/left-arm wrist|chinaman/.test(low)) result = 'LWS';
    else if (/left-arm orthodox|\bsla\b/.test(low)) result = 'SLA';
    else if (/legbreak|googly/.test(low) && /offbreak/.test(low)) result = 'MIXED';
    else if (/legbreak|googly/.test(low)) result = 'LEG';
    else if (/offbreak/.test(low)) result = 'OFF';
  }
  return setBoundedCache(spinStyleCache, style, result);
}

function isPaceStyleString(style: string): boolean {
  const cached = paceStyleCache.get(style);
  if (cached !== undefined) return cached;
  const low = style.toLowerCase();
  const result =
    !/offbreak|legbreak|orthodox|wrist|chinaman|slow|spin|googly|does not bowl|none/.test(low) &&
    /fast|medium|seam|pace/.test(low);
  return setBoundedCache(paceStyleCache, style, result);
}

function isExpressFastStyleString(style: string): boolean {
  const cached = expressFastStyleCache.get(style);
  if (cached !== undefined) return cached;
  const low = style.toLowerCase();
  const result = /\bfast\b/.test(low) && !/fast-medium|medium-fast|medium/.test(low);
  return setBoundedCache(expressFastStyleCache, style, result);
}

function isDoesNotBowlString(style: string): boolean {
  const cached = doesNotBowlCache.get(style);
  if (cached !== undefined) return cached;
  return setBoundedCache(doesNotBowlCache, style, /does not bowl|none/i.test(style.trim()));
}

/**
 * Classifies genuine bowling capability using actual role, bowling style, and bowling attribute.
 * - Batters & Wicketkeepers are NEVER counted as genuine pace/spin options.
 * - All-rounders with occasional bowling ratings (< 55) are excluded from mandatory counts.
 * - Pace-bowling all-rounders are NEVER counted as spin options and vice versa.
 */
export function classifyBowlingOption(p: ComposablePlayerRef): BowlingOptionCategory {
  if (p.role === 'Batter' || p.role === 'Wicketkeeper Batter') {
    return 'NONE';
  }

  const style = resolvePlayerBowlingStyle(p);
  const attrs = resolvePlayerAttributes(p);
  const paceAttr = attrs?.paceBowling ?? 0;
  const spinAttr = attrs?.spinBowling ?? 0;

  if (p.role === 'Fast Bowler') {
    return isExpressFastStyleString(style) ? 'SPECIALIST_FAST' : 'SPECIALIST_FAST_MEDIUM';
  }

  const spinStyle = getSpinStyleCategory(p);
  if (p.role === 'Spin Bowler') {
    return spinStyle !== null || spinAttr >= MIN_GENUINE_AR_BOWLING_RATING
      ? 'SPECIALIST_SPIN'
      : 'NONE';
  }

  // Batting All-rounder or Bowling All-rounder
  if (isDoesNotBowlString(style)) {
    return 'NONE';
  }

  if (spinStyle !== null) {
    return spinAttr >= MIN_GENUINE_AR_BOWLING_RATING && spinAttr >= paceAttr
      ? 'SPIN_ALL_ROUNDER'
      : 'NONE';
  }

  if (isPaceStyleString(style)) {
    return paceAttr >= MIN_GENUINE_AR_BOWLING_RATING && paceAttr > spinAttr
      ? 'PACE_ALL_ROUNDER'
      : 'NONE';
  }

  // Handle generic 'All-round bowling' entries strictly by dominant attribute
  if (paceAttr >= MIN_GENUINE_AR_BOWLING_RATING && paceAttr > spinAttr) {
    return 'PACE_ALL_ROUNDER';
  }
  if (spinAttr >= MIN_GENUINE_AR_BOWLING_RATING && spinAttr > paceAttr) {
    return 'SPIN_ALL_ROUNDER';
  }
  return 'NONE';
}

export function isGenuinePaceOption(p: ComposablePlayerRef): boolean {
  const cat = classifyBowlingOption(p);
  return (
    cat === 'SPECIALIST_FAST' ||
    cat === 'SPECIALIST_FAST_MEDIUM' ||
    cat === 'PACE_ALL_ROUNDER'
  );
}

export function isGenuineSpinOption(p: ComposablePlayerRef): boolean {
  const cat = classifyBowlingOption(p);
  return cat === 'SPECIALIST_SPIN' || cat === 'SPIN_ALL_ROUNDER';
}

/**
 * Checks strictly whether a player is an eligible Wicketkeeper Batter from Marquee Set 1.
 */
export function isMarqueeSet1Wicketkeeper(p: ComposablePlayerRef): boolean {
  return (
    p.role === 'Wicketkeeper Batter' &&
    resolvePlayerAuctionSet(p) === MARQUEE_SET_1_NAME
  );
}

/**
 * Checks strictly whether an auction set identifier qualifies for the AI mandatory Playing XI WK rule.
 */
export function isEligibleAIWicketkeeperSet(auctionSet: string): boolean {
  return auctionSet === MARQUEE_SET_1_NAME || auctionSet === SET_1_NAME;
}

/**
 * Checks strictly whether a player is an eligible Wicketkeeper Batter from Marquee Set 1 or Set 1.
 */
export function isEligibleAIWicketkeeper(p: ComposablePlayerRef): boolean {
  return (
    p.role === 'Wicketkeeper Batter' &&
    isEligibleAIWicketkeeperSet(resolvePlayerAuctionSet(p))
  );
}

export function getLeadershipBowlingDiscipline(
  p: ComposablePlayerRef
): LeadershipBowlingDiscipline {
  const spinStyle = getSpinStyleCategory(p);
  const style = resolvePlayerBowlingStyle(p);
  const attrs = resolvePlayerAttributes(p);
  if (p.role === 'Spin Bowler') return 'SPIN';
  if (p.role === 'Fast Bowler') return 'PACE';
  // Pure batters and wicketkeepers never count occasional part-time bowling as a discipline
  if (p.role === 'Wicketkeeper Batter' || p.role === 'Batter') return 'NONE';
  if (/does not bowl|none/i.test(style.trim())) return 'NONE';
  const maxBowl = Math.max(attrs?.paceBowling ?? 0, attrs?.spinBowling ?? 0);
  if (maxBowl < 45) return 'NONE';
  if (spinStyle !== null) return 'SPIN';
  if (isPaceStyleString(style)) return 'PACE';
  if ((attrs?.spinBowling ?? 0) > (attrs?.paceBowling ?? 0)) return 'SPIN';
  if ((attrs?.paceBowling ?? 0) > (attrs?.spinBowling ?? 0)) return 'PACE';
  return 'NONE';
}

export interface SquadAdvancedCompositionSummary {
  totalPlayers: number;
  genuinePaceCount: number;
  specialistFastCount: number;
  specialistFastMediumCount: number;
  paceAllRounderCount: number;
  genuineSpinCount: number;
  specialistSpinCount: number;
  spinAllRounderCount: number;
  spinStyles: SpinStyleCategory[];
  spinStyleCounts: Record<SpinStyleCategory, number>;
  specialistSpinStyleCounts: Record<SpinStyleCategory, number>;
  spinAllRounderStyleCounts: Record<SpinStyleCategory, number>;
  mostDuplicatedSpinStyle: SpinStyleCategory | null;
  maxSpinStyleCount: number;
  hasPreferredSpinCombo: boolean;
  hasComplementarySpinPair: boolean;
  eligibleWkCount: number;
  otherWkCount: number;
  leftHandBatterCount: number;
  leftHandBattingCapableCount: number;
  rightHandBatterCount: number;
}

export function getSquadAdvancedComposition(
  squad: ComposablePlayerRef[]
): SquadAdvancedCompositionSummary {
  let specialistFastCount = 0;
  let specialistFastMediumCount = 0;
  let paceAllRounderCount = 0;
  let specialistSpinCount = 0;
  let spinAllRounderCount = 0;
  let eligibleWkCount = 0;
  let otherWkCount = 0;
  let leftHandBatterCount = 0;
  let leftHandBattingCapableCount = 0;
  let rightHandBatterCount = 0;
  const spinStyleCounts: Record<SpinStyleCategory, number> = {
    SLA: 0,
    LWS: 0,
    LEG: 0,
    OFF: 0,
    MIXED: 0
  };
  const specialistSpinStyleCounts: Record<SpinStyleCategory, number> = {
    SLA: 0,
    LWS: 0,
    LEG: 0,
    OFF: 0,
    MIXED: 0
  };
  const spinAllRounderStyleCounts: Record<SpinStyleCategory, number> = {
    SLA: 0,
    LWS: 0,
    LEG: 0,
    OFF: 0,
    MIXED: 0
  };

  for (const p of squad) {
    const bowlCat = classifyBowlingOption(p);
    if (bowlCat === 'SPECIALIST_FAST') specialistFastCount++;
    else if (bowlCat === 'SPECIALIST_FAST_MEDIUM') specialistFastMediumCount++;
    else if (bowlCat === 'PACE_ALL_ROUNDER') paceAllRounderCount++;
    else if (bowlCat === 'SPECIALIST_SPIN') {
      specialistSpinCount++;
      const s = getSpinStyleCategory(p);
      if (s) {
        spinStyleCounts[s]++;
        specialistSpinStyleCounts[s]++;
      }
    } else if (bowlCat === 'SPIN_ALL_ROUNDER') {
      spinAllRounderCount++;
      const s = getSpinStyleCategory(p);
      if (s) {
        spinStyleCounts[s]++;
        spinAllRounderStyleCounts[s]++;
      }
    }

    if (p.role === 'Wicketkeeper Batter') {
      if (isEligibleAIWicketkeeper(p)) eligibleWkCount++;
      else otherWkCount++;
    }

    if (isLeftHandedBatter(p)) {
      leftHandBatterCount++;
      if (p.role !== 'Fast Bowler' && p.role !== 'Spin Bowler') {
        leftHandBattingCapableCount++;
      }
    } else {
      rightHandBatterCount++;
    }
  }

  const spinStyles = (Object.keys(spinStyleCounts) as SpinStyleCategory[]).filter(
    (k) => spinStyleCounts[k] > 0
  );
  let mostDuplicatedSpinStyle: SpinStyleCategory | null = null;
  let maxSpinStyleCount = 0;
  for (const k of spinStyles) {
    if (spinStyleCounts[k] > maxSpinStyleCount) {
      maxSpinStyleCount = spinStyleCounts[k];
      mostDuplicatedSpinStyle = k;
    }
  }
  const hasPreferredSpinCombo = specialistSpinCount >= 1 && spinAllRounderCount >= 1;
  const hasComplementarySpinPair = hasPreferredSpinCombo && spinStyles.length >= 2;

  return {
    totalPlayers: squad.length,
    genuinePaceCount: specialistFastCount + specialistFastMediumCount + paceAllRounderCount,
    specialistFastCount,
    specialistFastMediumCount,
    paceAllRounderCount,
    genuineSpinCount: specialistSpinCount + spinAllRounderCount,
    specialistSpinCount,
    spinAllRounderCount,
    spinStyles,
    spinStyleCounts,
    specialistSpinStyleCounts,
    spinAllRounderStyleCounts,
    mostDuplicatedSpinStyle,
    maxSpinStyleCount,
    hasPreferredSpinCombo,
    hasComplementarySpinPair,
    eligibleWkCount,
    otherWkCount,
    leftHandBatterCount,
    leftHandBattingCapableCount,
    rightHandBatterCount
  };
}

export interface PlayingXICompositionReport {
  valid: boolean;
  size: number;
  overseasCount: number;
  paceOptions: ComposablePlayerRef[];
  specialistFastCount: number;
  specialistFastMediumCount: number;
  paceAllRounderCount: number;
  spinOptions: ComposablePlayerRef[];
  specialistSpinCount: number;
  spinAllRounderCount: number;
  spinStyles: SpinStyleCategory[];
  distinctSpinStyleCount: number;
  hasPreferredSpinCombo: boolean;
  eligibleWks: ComposablePlayerRef[];
  otherWks: ComposablePlayerRef[];
  leftHandBatters: ComposablePlayerRef[];
  rightHandBatters: ComposablePlayerRef[];
  violations: string[];
}

export function evaluatePlayingXIComposition(
  xiPlayers: ComposablePlayerRef[],
  maxOverseasInXI = 4
): PlayingXICompositionReport {
  const paceOptions: ComposablePlayerRef[] = [];
  const spinOptions: ComposablePlayerRef[] = [];
  const spinStyleSet = new Set<SpinStyleCategory>();
  const eligibleWks: ComposablePlayerRef[] = [];
  const otherWks: ComposablePlayerRef[] = [];
  const leftHandBatters: ComposablePlayerRef[] = [];
  const rightHandBatters: ComposablePlayerRef[] = [];

  let specialistFastCount = 0;
  let specialistFastMediumCount = 0;
  let paceAllRounderCount = 0;
  let specialistSpinCount = 0;
  let spinAllRounderCount = 0;
  let overseasCount = 0;

  for (const p of xiPlayers) {
    if (p.isOverseas) overseasCount++;
    const cat = classifyBowlingOption(p);
    if (cat === 'SPECIALIST_FAST') {
      paceOptions.push(p);
      specialistFastCount++;
    } else if (cat === 'SPECIALIST_FAST_MEDIUM') {
      paceOptions.push(p);
      specialistFastMediumCount++;
    } else if (cat === 'PACE_ALL_ROUNDER') {
      paceOptions.push(p);
      paceAllRounderCount++;
    } else if (cat === 'SPECIALIST_SPIN') {
      spinOptions.push(p);
      specialistSpinCount++;
      const s = getSpinStyleCategory(p);
      if (s) spinStyleSet.add(s);
    } else if (cat === 'SPIN_ALL_ROUNDER') {
      spinOptions.push(p);
      spinAllRounderCount++;
      const s = getSpinStyleCategory(p);
      if (s) spinStyleSet.add(s);
    }

    if (p.role === 'Wicketkeeper Batter') {
      if (isEligibleAIWicketkeeper(p)) eligibleWks.push(p);
      else otherWks.push(p);
    }

    if (isLeftHandedBatter(p)) leftHandBatters.push(p);
    else rightHandBatters.push(p);
  }

  const violations: string[] = [];
  if (xiPlayers.length !== AI_XI_REQUIREMENTS.squadSize) {
    violations.push(
      `Playing XI size must be ${AI_XI_REQUIREMENTS.squadSize} (got ${xiPlayers.length}).`
    );
  }
  if (overseasCount > maxOverseasInXI) {
    violations.push(
      `Overseas limit exceeded (${overseasCount}/${maxOverseasInXI}).`
    );
  }
  if (paceOptions.length < AI_XI_REQUIREMENTS.minPaceOptions) {
    violations.push(
      `Needs at least ${AI_XI_REQUIREMENTS.minPaceOptions} genuine pace-bowling options (got ${paceOptions.length}).`
    );
  }
  if (spinOptions.length < AI_XI_REQUIREMENTS.minSpinOptions) {
    violations.push(
      `Needs at least ${AI_XI_REQUIREMENTS.minSpinOptions} genuine spin-bowling options (got ${spinOptions.length}).`
    );
  }
  if (eligibleWks.length < AI_XI_REQUIREMENTS.minEligibleWks) {
    violations.push(
      `Needs at least ${AI_XI_REQUIREMENTS.minEligibleWks} wicketkeeper from Marquee Set 1 or Set 1 (got ${eligibleWks.length}).`
    );
  }
  if (leftHandBatters.length < AI_XI_REQUIREMENTS.minLeftHandBatters) {
    violations.push(
      `Needs at least ${AI_XI_REQUIREMENTS.minLeftHandBatters} left-handed batters (got ${leftHandBatters.length}).`
    );
  }
  if (leftHandBatters.length > AI_XI_REQUIREMENTS.maxLeftHandBatters) {
    violations.push(
      `Exceeds maximum ${AI_XI_REQUIREMENTS.maxLeftHandBatters} left-handed batters (got ${leftHandBatters.length}).`
    );
  }

  const spinStyles = Array.from(spinStyleSet);
  const distinctSpinStyleCount = spinStyles.length;
  const hasPreferredSpinCombo = specialistSpinCount >= 1 && spinAllRounderCount >= 1;

  return {
    valid: violations.length === 0,
    size: xiPlayers.length,
    overseasCount,
    paceOptions,
    specialistFastCount,
    specialistFastMediumCount,
    paceAllRounderCount,
    spinOptions,
    specialistSpinCount,
    spinAllRounderCount,
    spinStyles,
    distinctSpinStyleCount,
    hasPreferredSpinCombo,
    eligibleWks,
    otherWks,
    leftHandBatters,
    rightHandBatters,
    violations
  };
}

export interface LeadershipPairEvaluation {
  totalScore: number;
  complementarityScore: number;
  reasons: string[];
  experienceDiff: number;
  differentBattingHand: boolean;
  differentBowlingDiscipline: boolean;
  differentRole: boolean;
}

export interface LeadershipCandidatePredicates {
  isStrategicCap?: (name: string) => boolean;
  isStrategicVc?: (name: string) => boolean;
}

function getBasePlayerQuality(p: ComposablePlayerRef): number {
  const attrs = resolvePlayerAttributes(p);
  if (!attrs) return 65;
  const bat = attrs.powerHitting * 0.4 + attrs.anchoring * 0.35 + attrs.finishing * 0.25;
  const bowl = Math.max(attrs.paceBowling, attrs.spinBowling) * 0.65 + attrs.deathBowling * 0.25 + attrs.consistency * 0.1;
  return Math.max(bat, bowl) * 0.55 + attrs.recentForm * 0.25 + attrs.consistency * 0.2;
}

function getCaptainSuitability(
  p: ComposablePlayerRef,
  preds?: LeadershipCandidatePredicates
): number {
  const attrs = resolvePlayerAttributes(p);
  const exp = attrs?.experience ?? 65;
  const isTagCap = p.tacticalTags.includes('Captaincy');
  const isStratCap = preds?.isStrategicCap?.(p.name) ?? false;
  const isStratVc = preds?.isStrategicVc?.(p.name) ?? false;

  return (
    (isStratCap ? 26 : isStratVc ? 10 : 0) +
    (isTagCap ? 22 : 0) +
    exp * 0.55 +
    getBasePlayerQuality(p) * 0.22
  );
}

function getViceCaptainSuitability(
  p: ComposablePlayerRef,
  preds?: LeadershipCandidatePredicates
): number {
  const attrs = resolvePlayerAttributes(p);
  const exp = attrs?.experience ?? 65;
  const isTagCap = p.tacticalTags.includes('Captaincy');
  const isStratVc = preds?.isStrategicVc?.(p.name) ?? false;
  const isStratCap = preds?.isStrategicCap?.(p.name) ?? false;

  return (
    (isStratVc ? 22 : isStratCap ? 10 : 0) +
    (isTagCap ? 12 : 0) +
    Math.min(exp, 90) * 0.35 +
    getBasePlayerQuality(p) * 0.25
  );
}

/**
 * Scores the cricketing complementarity of a (Captain, Vice-Captain) pair.
 * Strictly age-neutral: evaluates primary role diversity, batting handedness
 * (from battingStyle), bowling discipline (excluding part-time batters/WKs),
 * and experience balance without using player age or succession-age gaps.
 * Conceptual benchmark: Ben Stokes (LHB pace AR) + Riyan Parag (RHB spin AR).
 */
export function scoreLeadershipPairComplementarity(
  captain: ComposablePlayerRef,
  viceCaptain: ComposablePlayerRef
): LeadershipPairEvaluation {
  const capAttrs = resolvePlayerAttributes(captain);
  const vcAttrs = resolvePlayerAttributes(viceCaptain);
  const capExp = capAttrs?.experience ?? 65;
  const vcExp = vcAttrs?.experience ?? 65;
  const experienceDiff = capExp - vcExp;

  const capLhb = isLeftHandedBatter(captain);
  const vcLhb = isLeftHandedBatter(viceCaptain);
  const differentBattingHand = capLhb !== vcLhb;

  const capDisc = getLeadershipBowlingDiscipline(captain);
  const vcDisc = getLeadershipBowlingDiscipline(viceCaptain);
  const differentBowlingDiscipline = capDisc !== vcDisc;

  const differentRole = captain.role !== viceCaptain.role;

  let comp = 0;
  const reasons: string[] = [];

  const isPaceSpinPair =
    (capDisc === 'PACE' && vcDisc === 'SPIN') ||
    (capDisc === 'SPIN' && vcDisc === 'PACE');

  const capIsAR =
    captain.role === 'Batting All-rounder' || captain.role === 'Bowling All-rounder';
  const vcIsAR =
    viceCaptain.role === 'Batting All-rounder' || viceCaptain.role === 'Bowling All-rounder';
  const capIsBowler = captain.role === 'Fast Bowler' || captain.role === 'Spin Bowler';
  const vcIsBowler = viceCaptain.role === 'Fast Bowler' || viceCaptain.role === 'Spin Bowler';
  const capIsWk = captain.role === 'Wicketkeeper Batter';
  const vcIsWk = viceCaptain.role === 'Wicketkeeper Batter';
  const capIsBat = captain.role === 'Batter';
  const vcIsBat = viceCaptain.role === 'Batter';

  // 1. Primary role diversity (penalize identical responsibilities; reward complementary roles)
  if (!differentRole) {
    if (capIsWk && vcIsWk) {
      comp -= 16;
      reasons.push('same role (wicketkeeper/wicketkeeper)');
    } else if (capIsBat && vcIsBat) {
      comp -= 12;
      reasons.push('same role (batter/batter)');
    } else if (captain.role === 'Fast Bowler') {
      comp -= 12;
      reasons.push('same role (pace bowler/pace bowler)');
    } else if (captain.role === 'Spin Bowler') {
      comp -= 12;
      reasons.push('same role (spin bowler/spin bowler)');
    } else if (capIsAR && vcIsAR && isPaceSpinPair) {
      comp += 18;
      reasons.push('complementary all-rounders (pace/spin)');
    } else {
      comp -= 10;
      reasons.push('same primary role & responsibility');
    }
  } else {
    const isPaceSpinAR = capIsAR && vcIsAR && isPaceSpinPair;
    const isSpecBowlAndAR =
      (capIsBowler && vcIsAR) || (capIsAR && vcIsBowler);
    const isBatOrWkAndBowlAR =
      ((capIsBat || capIsWk) && viceCaptain.role === 'Bowling All-rounder') ||
      (captain.role === 'Bowling All-rounder' && (vcIsBat || vcIsWk));

    if (isPaceSpinAR || (isSpecBowlAndAR && isPaceSpinPair)) {
      comp += 18;
      reasons.push('complementary pace/spin roles');
    } else if (isSpecBowlAndAR) {
      comp += 16;
      reasons.push('complementary specialist bowler/all-rounder');
    } else if (isBatOrWkAndBowlAR) {
      comp += 16;
      reasons.push('complementary batter/bowling all-rounder');
    } else {
      comp += 10;
      reasons.push('complementary roles');
    }
  }

  // 2. Different batting handedness (strictly from battingStyle)
  if (differentBattingHand) {
    comp += 14;
    reasons.push(`handedness balance (${capLhb ? 'LHB' : 'RHB'}/${vcLhb ? 'LHB' : 'RHB'})`);
  }

  // 3. Different bowling disciplines (excluding occasional part-time bowling on batters/WKs)
  if (isPaceSpinPair) {
    comp += 16;
    reasons.push(`bowling discipline (${capDisc.toLowerCase()}/${vcDisc.toLowerCase()})`);
  } else if (differentBowlingDiscipline) {
    comp += 6;
  }

  // 4. Non-age playing experience balance (gentle tie-support from career experience attribute only)
  if (experienceDiff >= 5 && experienceDiff <= 24) {
    comp += 6;
    reasons.push(`experience balance (+${experienceDiff})`);
  }

  return {
    totalScore: comp,
    complementarityScore: comp,
    reasons,
    experienceDiff,
    differentBattingHand,
    differentBowlingDiscipline,
    differentRole
  };
}

export function selectComplementaryLeadershipPair<T extends ComposablePlayerRef>(
  xiPlayers: T[],
  preds?: LeadershipCandidatePredicates
): { captain: T; viceCaptain: T; evaluation: LeadershipPairEvaluation } {
  if (xiPlayers.length === 0) {
    throw new Error('Cannot select leadership pair from an empty Playing XI.');
  }
  if (xiPlayers.length === 1) {
    return {
      captain: xiPlayers[0],
      viceCaptain: xiPlayers[0],
      evaluation: scoreLeadershipPairComplementarity(xiPlayers[0], xiPlayers[0])
    };
  }

  let bestCap = xiPlayers[0];
  let bestVc = xiPlayers[1];
  let bestEval = scoreLeadershipPairComplementarity(bestCap, bestVc);
  let bestTotal = -Infinity;

  const capScores = xiPlayers.map((p) => getCaptainSuitability(p, preds));
  const vcScores = xiPlayers.map((p) => getViceCaptainSuitability(p, preds));

  for (let i = 0; i < xiPlayers.length; i++) {
    for (let j = 0; j < xiPlayers.length; j++) {
      if (i === j) continue;
      const cap = xiPlayers[i];
      const vc = xiPlayers[j];
      const evalRes = scoreLeadershipPairComplementarity(cap, vc);
      // Individual leadership suitability remains primary; cricketing complementarity breaks ties & guides balance
      const total = capScores[i] + vcScores[j] + evalRes.complementarityScore * 0.72;
      if (total > bestTotal) {
        bestTotal = total;
        bestCap = cap;
        bestVc = vc;
        bestEval = { ...evalRes, totalScore: total };
      }
    }
  }

  return { captain: bestCap, viceCaptain: bestVc, evaluation: bestEval };
}

