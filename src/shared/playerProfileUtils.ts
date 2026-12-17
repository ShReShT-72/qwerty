import type {
  CareerFormatStatsSet,
  IplFranchiseStint,
  PlayerStats
} from './types.ts';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
] as const;

export function parseIsoDateParts(
  dob: string | null | undefined
): { year: number; month: number; day: number } | null {
  if (!dob || typeof dob !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Dynamically calculates current age in full years from YYYY-MM-DD date of birth.
 */
export function calculateAgeFromDob(
  dob: string | null | undefined,
  referenceDate: Date = new Date()
): number | null {
  const parts = parseIsoDateParts(dob);
  if (!parts) return null;

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();

  let age = refYear - parts.year;
  if (refMonth < parts.month || (refMonth === parts.month && refDay < parts.day)) {
    age -= 1;
  }
  return age >= 0 && age <= 100 ? age : null;
}

export function formatDateOfBirth(dob: string | null | undefined): string | null {
  const parts = parseIsoDateParts(dob);
  if (!parts) return null;
  return `${String(parts.day).padStart(2, '0')} ${MONTH_NAMES[parts.month - 1]} ${parts.year}`;
}

export function getDynamicPlayerAge(
  player: { dateOfBirth?: string | null; age: number | null },
  referenceDate: Date = new Date()
): number | null {
  const fromDob = calculateAgeFromDob(player.dateOfBirth, referenceDate);
  if (fromDob !== null) return fromDob;
  return player.age ?? null;
}

export function formatSeasonRanges(seasons: number[]): string {
  if (!Array.isArray(seasons) || seasons.length === 0) return '';
  const sorted = [...new Set(seasons)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
  return ranges.join(', ');
}

export function summarizeIplStintsText(
  stints: IplFranchiseStint[] | undefined,
  fallbackCodes?: readonly string[]
): string {
  if (stints && stints.length > 0) {
    return stints
      .map((s) => `${s.franchiseCode} (${formatSeasonRanges(s.seasons)})`)
      .join(' · ');
  }
  if (fallbackCodes && fallbackCodes.length > 0) {
    return fallbackCodes.join(', ');
  }
  return 'No IPL appearances recorded';
}

export interface SummaryDisplayStats {
  sourceFormat: 'IPL' | 'T20' | 'BASELINE' | 'NONE';
  matches: number | null;
  runs: number | null;
  battingAvg: number | null;
  strikeRate: number | null;
  wickets: number | null;
  bowlingAvg: number | null;
  economy: number | null;
}

/**
 * Returns authoritative display stats for compact cards/strips without altering
 * underlying valuation/simulation attributes. Prefers verified IPL stats, falling back
 * to T20I / T20 if the player has no IPL record, or legacy baseline stats if unavailable.
 */
export function getSummaryFormatStats(
  legacyStats: PlayerStats,
  formatStats?: CareerFormatStatsSet | null
): SummaryDisplayStats {
  const ipl = formatStats?.ipl ?? null;
  if (ipl) {
    return {
      sourceFormat: 'IPL',
      matches: ipl.batting.matches ?? ipl.bowling.matches,
      runs: ipl.batting.runs,
      battingAvg: ipl.batting.battingAvg,
      strikeRate: ipl.batting.strikeRate,
      wickets: ipl.bowling.wickets,
      bowlingAvg: ipl.bowling.bowlingAvg,
      economy: ipl.bowling.economy
    };
  }

  const t20 = formatStats?.t20 ?? null;
  if (t20) {
    return {
      sourceFormat: 'T20',
      matches: t20.batting.matches ?? t20.bowling.matches,
      runs: t20.batting.runs,
      battingAvg: t20.batting.battingAvg,
      strikeRate: t20.batting.strikeRate,
      wickets: t20.bowling.wickets,
      bowlingAvg: t20.bowling.bowlingAvg,
      economy: t20.bowling.economy
    };
  }

  if (legacyStats.matches !== null) {
    return {
      sourceFormat: 'BASELINE',
      matches: legacyStats.matches,
      runs: legacyStats.runs,
      battingAvg: legacyStats.battingAvg,
      strikeRate: legacyStats.strikeRate,
      wickets: legacyStats.wickets,
      bowlingAvg: legacyStats.bowlingAvg,
      economy: legacyStats.economy
    };
  }

  return {
    sourceFormat: 'NONE',
    matches: null,
    runs: null,
    battingAvg: null,
    strikeRate: null,
    wickets: null,
    bowlingAvg: null,
    economy: null
  };
}
