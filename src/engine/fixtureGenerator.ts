import type {
  FixtureValidationSummary,
  FranchiseCode,
  FranchiseScheduleValidationStats,
  SeasonFranchiseSnapshot,
  TournamentFixture,
  TournamentSetupConfig
} from '../shared/types.ts';
import { FRANCHISES } from '../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../data/venues.ts';

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function addDaysUtc(isoDate: string, daysToAdd: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const baseMs = match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : Date.UTC(2026, 2, 22);
  const target = new Date(baseMs + daysToAdd * 86400_000);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysUtc(laterIso: string, earlierIso: string): number {
  const a = Date.parse(`${laterIso}T00:00:00Z`);
  const b = Date.parse(`${earlierIso}T00:00:00Z`);
  return Math.round((a - b) / 86400_000);
}

interface RawMatchPair {
  home: FranchiseCode;
  away: FranchiseCode;
  pairType: 'DOUBLE_LEG_1' | 'DOUBLE_LEG_2';
}

/**
 * Generates a complete 10-team, 18-round, 90-match full double round-robin IPL league schedule:
 * - Builds a complete 9-round 1-factorization of K_10 via the Circle Method (all 45 unique pairs).
 * - Leg 1 (Rounds 1..9): Every franchise faces each of the other 9 franchises once (balanced 4H/5A or 5H/4A).
 * - Leg 2 (Rounds 10..18): Replays every matchup with exact Home/Away reversal.
 * - Combined total per franchise: exactly 18 matches = 9 Home + 9 Away, facing all 9 opponents twice.
 * - Schedules dates chronologically while strictly enforcing configurable minRestDays and matchesPerDay.
 */
export function generateLeagueFixtures(
  franchises: Record<FranchiseCode, SeasonFranchiseSnapshot>,
  config: TournamentSetupConfig,
  seed = 202601
): { fixtures: TournamentFixture[]; validation: FixtureValidationSummary } {
  const activeCodes = FRANCHISES.map((f) => f.code).filter((code) => Boolean(franchises[code]));
  if (activeCodes.length !== 10) {
    throw new Error(
      `IPL schedule generator requires exactly 10 active franchises (found ${activeCodes.length}).`
    );
  }

  // Deterministic seed-based permutation so each season has a fresh yet reproducible match sequence
  const rng = mulberry32(seed ^ 0x51a7b3);
  const teams = [...activeCodes];
  for (let i = teams.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [teams[i], teams[j]] = [teams[j], teams[i]];
  }

  // 1. Circle Method 1-factorization of K_10 -> 9 rounds of 5 disjoint pairs (45 unique pairs)
  const pivot = teams[9];
  const ring = teams.slice(0, 9);
  const circleRounds: Array<Array<[FranchiseCode, FranchiseCode]>> = [];

  for (let r = 0; r < 9; r++) {
    const rot = ring.map((_, idx) => ring[(idx + r) % 9]);
    const roundPairs: Array<[FranchiseCode, FranchiseCode]> = [
      [pivot, rot[0]],
      [rot[1], rot[8]],
      [rot[2], rot[7]],
      [rot[3], rot[6]],
      [rot[4], rot[5]]
    ];
    circleRounds.push(roundPairs);
  }

  // Shuffle the 9 round slots independently for Leg 1 and Leg 2 ordering
  const roundOrder = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  for (let i = roundOrder.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [roundOrder[i], roundOrder[j]] = [roundOrder[j], roundOrder[i]];
  }

  const leg1Rounds: RawMatchPair[][] = [];
  const leg2Rounds: RawMatchPair[][] = [];

  roundOrder.forEach((rId, rPos) => {
    const pairs = circleRounds[rId];
    const r1: RawMatchPair[] = [];
    const r2: RawMatchPair[] = [];
    pairs.forEach(([a, b], pIdx) => {
      // Alternate H/A so every team stays balanced 4H/5A in Leg 1, then exact reversal yields 9H/9A total
      const flip = (rPos + pIdx) % 2 === 1;
      const home = flip ? b : a;
      const away = flip ? a : b;
      r1.push({ home, away, pairType: 'DOUBLE_LEG_1' });
      r2.push({ home: away, away: home, pairType: 'DOUBLE_LEG_2' });
    });
    leg1Rounds.push(r1);
    leg2Rounds.push(r2);
  });

  // Combine into 18 rounds (90 matches total)
  const allRounds: RawMatchPair[][] = [...leg1Rounds, ...leg2Rounds];

  // 2. Assign chronological calendar dates with strict rest-interval & overlap enforcement
  const minRestDays = Math.max(1, Math.min(5, Math.round(config.minRestDays || 3)));
  const matchesPerDay = Math.max(1, Math.min(2, Math.round(config.matchesPerDay || 2)));

  const matchesOnDay = new Map<number, number>();
  const teamsOnDay = new Map<number, Set<FranchiseCode>>();
  const lastPlayedDay = new Map<FranchiseCode, number>();
  let lastAssignedDay = 0;

  const neutralVenueCounts = new Map<string, number>(IPL_VENUES.map((v) => [v.id, 0]));

  const fixtures: TournamentFixture[] = [];
  let matchNumber = 1;

  allRounds.forEach((roundMatches, roundIdx) => {
    const matchday = roundIdx + 1;

    const orderedMatches = [...roundMatches].sort((mA, mB) => {
      const readyA = Math.max(
        lastPlayedDay.has(mA.home) ? lastPlayedDay.get(mA.home)! + minRestDays : 0,
        lastPlayedDay.has(mA.away) ? lastPlayedDay.get(mA.away)! + minRestDays : 0
      );
      const readyB = Math.max(
        lastPlayedDay.has(mB.home) ? lastPlayedDay.get(mB.home)! + minRestDays : 0,
        lastPlayedDay.has(mB.away) ? lastPlayedDay.get(mB.away)! + minRestDays : 0
      );
      return readyA - readyB;
    });

    for (const pair of orderedMatches) {
      let day = lastAssignedDay;
      while (true) {
        const countToday = matchesOnDay.get(day) ?? 0;
        const playingToday = teamsOnDay.get(day);
        const homeLast = lastPlayedDay.get(pair.home);
        const awayLast = lastPlayedDay.get(pair.away);

        const homeRestOk = homeLast === undefined || day - homeLast >= minRestDays;
        const awayRestOk = awayLast === undefined || day - awayLast >= minRestDays;
        const noOverlapToday = !playingToday?.has(pair.home) && !playingToday?.has(pair.away);

        if (countToday < matchesPerDay && noOverlapToday && homeRestOk && awayRestOk) {
          break;
        }
        day++;
      }

      lastAssignedDay = day;
      matchesOnDay.set(day, (matchesOnDay.get(day) ?? 0) + 1);
      if (!teamsOnDay.has(day)) teamsOnDay.set(day, new Set());
      teamsOnDay.get(day)!.add(pair.home);
      teamsOnDay.get(day)!.add(pair.away);
      lastPlayedDay.set(pair.home, day);
      lastPlayedDay.set(pair.away, day);

      let venueId = franchises[pair.home].homeVenueId;
      if (config.venueDistribution === 'NEUTRAL_ROTATION') {
        const candidates = [...IPL_VENUES].sort((v1, v2) => {
          const c1 = neutralVenueCounts.get(v1.id) ?? 0;
          const c2 = neutralVenueCounts.get(v2.id) ?? 0;
          if (c1 !== c2) return c1 - c2;
          const bias1 = v1.homeFranchise === pair.home || v1.homeFranchise === pair.away ? 1 : 0;
          const bias2 = v2.homeFranchise === pair.home || v2.homeFranchise === pair.away ? 1 : 0;
          return bias1 - bias2;
        });
        venueId = candidates[0].id;
        neutralVenueCounts.set(venueId, (neutralVenueCounts.get(venueId) ?? 0) + 1);
      }

      const venue = VENUE_BY_ID[venueId] ?? IPL_VENUES[0];
      const scheduledDate = addDaysUtc(config.startDate, day);

      fixtures.push({
        id: `M${String(matchNumber).padStart(2, '0')}`,
        matchNumber,
        matchday,
        scheduledDate,
        homeFranchise: pair.home,
        awayFranchise: pair.away,
        venueId: venue.id,
        venueName: venue.name,
        venueCity: venue.city,
        pairType: pair.pairType,
        matchType: 'LEAGUE',
        status: 'UPCOMING',
        result: null
      });
      matchNumber++;
    }
  });

  const validation = validateLeagueSchedule(fixtures, franchises, config);
  if (!validation.valid) {
    throw new Error(
      `Generated fixture schedule failed validation: ${validation.errors.join(' | ')}`
    );
  }

  return { fixtures, validation };
}

export function validateLeagueSchedule(
  fixtures: TournamentFixture[],
  franchises: Record<FranchiseCode, SeasonFranchiseSnapshot>,
  config: TournamentSetupConfig,
  expectedLeagueMatches: 90 | 70 = 90
): FixtureValidationSummary {
  const errors: string[] = [];
  const teamCodes = FRANCHISES.map((f) => f.code);
  const teamCounts = {} as Record<FranchiseCode, FranchiseScheduleValidationStats>;
  const opponentsByTeam = new Map<FranchiseCode, Map<FranchiseCode, number>>();
  const orderedMatchups = new Map<string, number>();
  const unorderedPairMatches = new Map<string, TournamentFixture[]>();
  const roundTeams = new Map<number, Set<FranchiseCode>>();
  const dateTeams = new Map<string, Set<FranchiseCode>>();
  const datesByTeam = new Map<FranchiseCode, string[]>();
  const venueCounts: Record<string, number> = {};
  const seenIds = new Set<string>();
  let duplicateIds = 0;

  for (const code of teamCodes) {
    teamCounts[code] = {
      total: 0,
      home: 0,
      away: 0,
      uniqueOpponents: 0,
      twicePlayedOpponents: 0,
      oncePlayedOpponents: 0
    };
    opponentsByTeam.set(code, new Map());
    datesByTeam.set(code, []);
  }

  let sameRoundOverlaps = 0;
  let sameDayOverlaps = 0;
  let invalidFranchiseRefs = 0;
  let invalidVenueRefs = 0;

  const leagueFixtures = fixtures.filter((f) => !f.matchType || f.matchType === 'LEAGUE');

  for (const f of leagueFixtures) {
    if (seenIds.has(f.id)) duplicateIds++;
    seenIds.add(f.id);

    if (
      !franchises[f.homeFranchise] ||
      !franchises[f.awayFranchise] ||
      f.homeFranchise === f.awayFranchise
    ) {
      invalidFranchiseRefs++;
    } else {
      teamCounts[f.homeFranchise].total++;
      teamCounts[f.homeFranchise].home++;
      teamCounts[f.awayFranchise].total++;
      teamCounts[f.awayFranchise].away++;

      const homeOpps = opponentsByTeam.get(f.homeFranchise)!;
      homeOpps.set(f.awayFranchise, (homeOpps.get(f.awayFranchise) ?? 0) + 1);
      const awayOpps = opponentsByTeam.get(f.awayFranchise)!;
      awayOpps.set(f.homeFranchise, (awayOpps.get(f.homeFranchise) ?? 0) + 1);

      datesByTeam.get(f.homeFranchise)!.push(f.scheduledDate);
      datesByTeam.get(f.awayFranchise)!.push(f.scheduledDate);
    }

    if (!VENUE_BY_ID[f.venueId]) {
      invalidVenueRefs++;
    } else {
      venueCounts[f.venueId] = (venueCounts[f.venueId] ?? 0) + 1;
    }

    const orderedKey = `${f.homeFranchise}->${f.awayFranchise}`;
    orderedMatchups.set(orderedKey, (orderedMatchups.get(orderedKey) ?? 0) + 1);

    const unorderedKey =
      f.homeFranchise < f.awayFranchise
        ? `${f.homeFranchise}::${f.awayFranchise}`
        : `${f.awayFranchise}::${f.homeFranchise}`;
    const list = unorderedPairMatches.get(unorderedKey) ?? [];
    list.push(f);
    unorderedPairMatches.set(unorderedKey, list);

    if (!roundTeams.has(f.matchday)) roundTeams.set(f.matchday, new Set());
    const rSet = roundTeams.get(f.matchday)!;
    if (rSet.has(f.homeFranchise) || rSet.has(f.awayFranchise)) {
      sameRoundOverlaps++;
    }
    rSet.add(f.homeFranchise);
    rSet.add(f.awayFranchise);

    if (!dateTeams.has(f.scheduledDate)) dateTeams.set(f.scheduledDate, new Set());
    const dSet = dateTeams.get(f.scheduledDate)!;
    if (dSet.has(f.homeFranchise) || dSet.has(f.awayFranchise)) {
      sameDayOverlaps++;
    }
    dSet.add(f.homeFranchise);
    dSet.add(f.awayFranchise);
  }

  let duplicateOrderedFixtures = 0;
  for (const count of orderedMatchups.values()) {
    if (count > 1) {
      duplicateOrderedFixtures += count - 1;
    }
  }

  let doubleLegPairsCount = 0;
  let singleLegPairsCount = 0;
  let oppositeHomeAwayVerified = true;

  for (const matches of unorderedPairMatches.values()) {
    if (matches.length === 2) {
      doubleLegPairsCount++;
      if (
        matches[0].homeFranchise !== matches[1].awayFranchise ||
        matches[0].awayFranchise !== matches[1].homeFranchise
      ) {
        oppositeHomeAwayVerified = false;
      }
    } else if (matches.length === 1) {
      singleLegPairsCount++;
    } else {
      oppositeHomeAwayVerified = false;
      errors.push(`Invalid pair meeting count (${matches.length}) detected.`);
    }
  }

  const totalUniquePairsPossible = 45;
  const missingPairMatchups = Math.max(0, totalUniquePairsPossible - unorderedPairMatches.size);

  const targetMatchesPerTeam = expectedLeagueMatches === 70 ? 14 : 18;
  const targetHomeAwayPerTeam = targetMatchesPerTeam / 2;
  const targetRounds = targetMatchesPerTeam;

  let minRestDaysObserved = Number.POSITIVE_INFINITY;
  for (const code of teamCodes) {
    const oppMap = opponentsByTeam.get(code)!;
    teamCounts[code].uniqueOpponents = oppMap.size;
    for (const c of oppMap.values()) {
      if (c === 2) teamCounts[code].twicePlayedOpponents++;
      else if (c === 1) teamCounts[code].oncePlayedOpponents++;
    }

    const dates = [...datesByTeam.get(code)!].sort();
    for (let i = 1; i < dates.length; i++) {
      const gap = diffDaysUtc(dates[i], dates[i - 1]);
      if (gap < minRestDaysObserved) minRestDaysObserved = gap;
    }

    if (teamCounts[code].total !== targetMatchesPerTeam) {
      errors.push(
        `${code} has ${teamCounts[code].total} matches instead of ${targetMatchesPerTeam}.`
      );
    }
    if (
      teamCounts[code].home !== targetHomeAwayPerTeam ||
      teamCounts[code].away !== targetHomeAwayPerTeam
    ) {
      errors.push(
        `${code} has ${teamCounts[code].home}H/${teamCounts[code].away}A instead of ${targetHomeAwayPerTeam}H/${targetHomeAwayPerTeam}A.`
      );
    }
    if (teamCounts[code].uniqueOpponents !== 9) {
      errors.push(`${code} faces ${teamCounts[code].uniqueOpponents} unique opponents instead of 9.`);
    }
  }

  if (duplicateIds > 0) errors.push(`${duplicateIds} duplicate fixture ID(s) detected.`);
  if (leagueFixtures.length !== expectedLeagueMatches) {
    errors.push(`Expected ${expectedLeagueMatches} league fixtures, got ${leagueFixtures.length}.`);
  }
  if (roundTeams.size !== targetRounds) {
    errors.push(`Expected ${targetRounds} matchdays/rounds, got ${roundTeams.size}.`);
  }
  if (expectedLeagueMatches === 90 && doubleLegPairsCount !== 45) {
    errors.push(`Expected all 45 franchise pairs to meet twice, found ${doubleLegPairsCount}.`);
  }
  if (duplicateOrderedFixtures > 0) {
    errors.push(`${duplicateOrderedFixtures} duplicate ordered fixture(s) detected.`);
  }
  if (missingPairMatchups > 0) errors.push(`${missingPairMatchups} franchise pair(s) missing.`);
  if (!oppositeHomeAwayVerified) {
    errors.push('Double-leg pairs do not cleanly reverse home and away assignments.');
  }
  if (sameRoundOverlaps > 0) errors.push(`${sameRoundOverlaps} same-round franchise overlap(s) detected.`);
  if (sameDayOverlaps > 0) errors.push(`${sameDayOverlaps} same-day franchise overlap(s) detected.`);
  if (invalidFranchiseRefs > 0) errors.push(`${invalidFranchiseRefs} invalid franchise reference(s).`);
  if (invalidVenueRefs > 0) errors.push(`${invalidVenueRefs} invalid venue reference(s).`);

  const configuredRest = Math.max(1, Math.round(config.minRestDays || 3));
  if (minRestDaysObserved < configuredRest) {
    errors.push(
      `Observed minimum rest ${minRestDaysObserved}d is below configured ${configuredRest}d.`
    );
  }

  return {
    valid: errors.length === 0,
    totalFixtures: leagueFixtures.length,
    roundsCount: roundTeams.size,
    teamCounts,
    doubleLegPairsCount,
    singleLegPairsCount,
    oppositeHomeAwayVerified,
    duplicateOrderedFixtures,
    missingPairMatchups,
    sameRoundOverlaps,
    sameDayOverlaps,
    minRestDaysConfigured: configuredRest,
    minRestDaysObserved: Number.isFinite(minRestDaysObserved) ? minRestDaysObserved : 0,
    invalidFranchiseRefs,
    invalidVenueRefs,
    venueCounts,
    errors
  };
}
