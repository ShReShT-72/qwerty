import fs from 'node:fs';
import path from 'node:path';
import type {
  AuctionMode,
  AuctionPlayer,
  AuctionSet,
  CappedStatus,
  FranchiseCode,
  NationalAvailabilityStatus,
  PlayerAttributes,
  PlayerProfile,
  PlayerStats,
  PlayingRole,
  SeasonEligibility,
  TacticalRoleTag
} from '../shared/types.ts';
import { calculateAgeFromDob } from '../shared/playerProfileUtils.ts';
import { registerPlayerCatalogLookup } from '../engine/squadOptimizer.ts';
import { PLAYER_CAREER_ENRICHMENT } from './playerCareerEnrichment.ts';
import { PLAYER_PROFILE_CORRECTIONS } from './playerProfileCorrections.ts';

function nullStats(): PlayerStats {
  return {
    matches: null,
    runs: null,
    battingAvg: null,
    strikeRate: null,
    centuries: null,
    halfCenturies: null,
    wickets: null,
    bowlingAvg: null,
    economy: null,
    bowlingStrikeRate: null,
    catches: null,
    stumpings: null
  };
}

export function normalizePlayerName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const normalizeName = normalizePlayerName;

// Explicitly excluded from auction pool per user configuration
const EXCLUDED_NORMALIZED_NAMES = new Set([
  'ajinkya rahane',
  'rahane',
  'marco jansen',
  'jansen',
  'ks bharat',
  'k s bharat',
  'mustafizur rahman',
  'taskin ahmed',
  'nahid rana',
  'tanzim hasan sakib',
  'md shoriful islam',
  'shoriful islam',
  'rishad hossain',
  'mitchell marsh',
  'mitch marsh',
  'liam livingstone'
]);

// Tier-1 Superstars permitted above 20 Cr (up to 25 Cr cap); all others cap at 15 Cr
const PREMIUM_MARQUEE_NAMES = new Set([
  'virat kohli',
  'jasprit bumrah',
  'hardik pandya',
  'abhishek sharma',
  'ishan kishan',
  'suryakumar yadav',
  'rishabh pant',
  'rashid khan',
  'heinrich klaasen',
  'nicholas pooran',
  'shubman gill',
  'yashasvi jaiswal',
  'shreyas iyer',
  'jos buttler',
  'arshdeep singh',
  'pat cummins',
  'sunil narine',
  'travis head',
  'varun chakravarthy',
  'varun chakaravarthy',
  'kl rahul',
  'sanju samson',
  'axar patel'
]);

const ICC_T20_RANKINGS_BY_NAME: Record<
  string,
  { rank: number; category: 'Batting' | 'Bowling' | 'All-Rounder'; lastYearForm: number }
> = {
  'ishan kishan': { rank: 1, category: 'Batting', lastYearForm: 95 },
  'abhishek sharma': { rank: 2, category: 'Batting', lastYearForm: 96 },
  'tilak varma': { rank: 4, category: 'Batting', lastYearForm: 91 },
  'phil salt': { rank: 4, category: 'Batting', lastYearForm: 91 },
  'travis head': { rank: 5, category: 'Batting', lastYearForm: 92 },
  'suryakumar yadav': { rank: 6, category: 'Batting', lastYearForm: 91 },
  'jos buttler': { rank: 7, category: 'Batting', lastYearForm: 90 },
  'sanju samson': { rank: 8, category: 'Batting', lastYearForm: 91 },
  'rinku singh': { rank: 10, category: 'Batting', lastYearForm: 85 },
  'yashasvi jaiswal': { rank: 11, category: 'Batting', lastYearForm: 91 },
  'shubman gill': { rank: 12, category: 'Batting', lastYearForm: 91 },
  'kl rahul': { rank: 14, category: 'Batting', lastYearForm: 90 },
  'rishabh pant': { rank: 15, category: 'Batting', lastYearForm: 90 },
  'shreyas iyer': { rank: 16, category: 'Batting', lastYearForm: 92 },
  'varun chakravarthy': { rank: 1, category: 'Bowling', lastYearForm: 95 },
  'varun chakaravarthy': { rank: 1, category: 'Bowling', lastYearForm: 95 },
  'jasprit bumrah': { rank: 2, category: 'Bowling', lastYearForm: 96 },
  'rashid khan': { rank: 3, category: 'Bowling', lastYearForm: 91 },
  'arshdeep singh': { rank: 5, category: 'Bowling', lastYearForm: 92 },
  'wanindu hasaranga': { rank: 7, category: 'Bowling', lastYearForm: 86 },
  'josh hazlewood': { rank: 8, category: 'Bowling', lastYearForm: 90 },
  'ravi bishnoi': { rank: 9, category: 'Bowling', lastYearForm: 86 },
  'adam zampa': { rank: 10, category: 'Bowling', lastYearForm: 86 },
  'kuldeep yadav': { rank: 11, category: 'Bowling', lastYearForm: 90 },
  'pat cummins': { rank: 12, category: 'Bowling', lastYearForm: 89 },
  'hardik pandya': { rank: 1, category: 'All-Rounder', lastYearForm: 93 },
  'axar patel': { rank: 4, category: 'All-Rounder', lastYearForm: 91 },
  'liam livingstone': { rank: 6, category: 'All-Rounder', lastYearForm: 83 },
  'mitchell santner': { rank: 8, category: 'All-Rounder', lastYearForm: 87 },
  'marcus stoinis': { rank: 9, category: 'All-Rounder', lastYearForm: 84 }
};

const LAST_YEAR_FORM_OVERRIDES: Record<string, number> = {
  'virat kohli': 94,
  'heinrich klaasen': 93,
  'nicholas pooran': 94,
  'sunil narine': 93,
  'trent boult': 88,
  'rohit sharma': 85,
  'ravindra jadeja': 86
};

// User-specified fair price ranges (in lakhs) and explicit Tier-1 classifications
const CUSTOM_FAIR_PRICE_RANGES: Record<
  string,
  { minLakhs: number; maxLakhs: number; tier1?: boolean }
> = {
  'aiden markram': { minLakhs: 200, maxLakhs: 400, tier1: false },
  'arshdeep singh': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'axar patel': { minLakhs: 1300, maxLakhs: 1500, tier1: true },
  'ben stokes': { minLakhs: 1000, maxLakhs: 1200, tier1: false },
  'bhuvneshwar kumar': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'hardik pandya': { minLakhs: 2000, maxLakhs: 2500, tier1: true },
  'heinrich klaasen': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'ishan kishan': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'jasprit bumrah': { minLakhs: 2000, maxLakhs: 2500, tier1: true },
  'jofra archer': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'jos buttler': { minLakhs: 1100, maxLakhs: 1350, tier1: false },
  'josh hazlewood': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'kagiso rabada': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'kl rahul': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'kuldeep yadav': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'cameron green': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'abhishek sharma': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'mitchell marsh': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'mitchell starc': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'mohammad shami': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'mohammad siraj': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'nicholas pooran': { minLakhs: 800, maxLakhs: 1100, tier1: false },
  'noor ahmad': { minLakhs: 800, maxLakhs: 1100, tier1: false },
  'pat cummins': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'phil salt': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'rashid khan': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'ravindra jadeja': { minLakhs: 1000, maxLakhs: 1200, tier1: false },
  'rinku singh': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'rishabh pant': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'rohit sharma': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'ruturaj gaikwad': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'tilak varma': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'sanju samson': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'devdutt padikkal': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'shivam dube': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'shreyas iyer': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'shubman gill': { minLakhs: 1500, maxLakhs: 1700, tier1: true },
  'sunil narine': { minLakhs: 1300, maxLakhs: 1500, tier1: false },
  'suryakumar yadav': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'tim david': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'travis head': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'trent boult': { minLakhs: 800, maxLakhs: 1100, tier1: false },
  'varun chakravarthy': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'varun chakaravarthy': { minLakhs: 1000, maxLakhs: 1300, tier1: false },
  'virat kohli': { minLakhs: 2000, maxLakhs: 2500, tier1: true },
  'will jacks': { minLakhs: 800, maxLakhs: 1000, tier1: false },
  'yashasvi jaiswal': { minLakhs: 1200, maxLakhs: 1400, tier1: false },
  'yuzvendra chahal': { minLakhs: 1000, maxLakhs: 1300, tier1: false }
};

interface VerifiedSeed {
  id: string;
  name: string;
  aliases?: string[];
  nationality: string;
  isOverseas: boolean;
  age: number | null;
  iplFranchiseHistory: FranchiseCode[];
  role: PlayingRole;
  tacticalTags: TacticalRoleTag[];
  battingStyle: string;
  bowlingStyle: string;
  basePriceLakhs: number;
  cappedStatus: CappedStatus;
  priorFranchise: FranchiseCode | null;
  nationalTeamStatus: NationalAvailabilityStatus;
  nationalAvailabilityScore: number;
  stats: Partial<PlayerStats>;
  recentPerformance: string;
  attributes: PlayerAttributes;
}

const VERIFIED_SEEDS: VerifiedSeed[] = [
  {
    id: 'p_kohli',
    name: 'Virat Kohli',
    nationality: 'India',
    isOverseas: false,
    age: 37,
    iplFranchiseHistory: ['RCB'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.08,
    stats: { matches: 252, runs: 8004, battingAvg: 38.67, strikeRate: 131.97, centuries: 8, halfCenturies: 55, wickets: 4 },
    recentPerformance: 'Peak IPL chase consistency with full-season availability after T20I retirement.',
    attributes: { powerHitting: 86, anchoring: 98, finishing: 84, paceBowling: 12, spinBowling: 5, deathBowling: 5, fielding: 92, experience: 99, consistency: 96, recentForm: 94 }
  },
  {
    id: 'p_rohit',
    name: 'Rohit Sharma',
    nationality: 'India',
    isOverseas: false,
    age: 38,
    iplFranchiseHistory: ['MI'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.06,
    stats: { matches: 257, runs: 6628, battingAvg: 29.72, strikeRate: 131.14, centuries: 2, halfCenturies: 43, wickets: 15 },
    recentPerformance: 'Aggressive powerplay captaincy profile with full-season availability.',
    attributes: { powerHitting: 90, anchoring: 85, finishing: 78, paceBowling: 5, spinBowling: 18, deathBowling: 5, fielding: 84, experience: 99, consistency: 82, recentForm: 84 }
  },
  {
    id: 'p_bumrah',
    name: 'Jasprit Bumrah',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['MI'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Express Pace'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.09,
    stats: { matches: 133, wickets: 165, bowlingAvg: 22.51, economy: 7.30, bowlingStrikeRate: 18.5 },
    recentPerformance: 'World-leading all-phase fast bowler in peak international form.',
    attributes: { powerHitting: 22, anchoring: 18, finishing: 20, paceBowling: 99, spinBowling: 5, deathBowling: 99, fielding: 80, experience: 95, consistency: 98, recentForm: 97 }
  },
  {
    id: 'p_surya',
    name: 'Suryakumar Yadav',
    nationality: 'India',
    isOverseas: false,
    age: 35,
    iplFranchiseHistory: ['MI', 'KKR'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 150, runs: 3594, battingAvg: 32.38, strikeRate: 145.33, centuries: 2, halfCenturies: 24 },
    recentPerformance: 'India T20I captain and 360-degree middle-overs match-winner.',
    attributes: { powerHitting: 95, anchoring: 82, finishing: 90, paceBowling: 5, spinBowling: 10, deathBowling: 5, fielding: 88, experience: 93, consistency: 89, recentForm: 92 }
  },
  {
    id: 'p_hardik',
    name: 'Hardik Pandya',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['MI', 'GT'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher', 'Middle Order', 'Captaincy', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.08,
    stats: { matches: 137, runs: 2525, battingAvg: 28.69, strikeRate: 145.62, halfCenturies: 10, wickets: 64, economy: 9.05 },
    recentPerformance: 'Premier Indian pace-bowling all-rounder in strong white-ball form.',
    attributes: { powerHitting: 93, anchoring: 76, finishing: 94, paceBowling: 82, spinBowling: 5, deathBowling: 78, fielding: 90, experience: 94, consistency: 85, recentForm: 91 }
  },
  {
    id: 'p_rashid',
    name: 'Rashid Khan',
    nationality: 'Afghanistan',
    isOverseas: true,
    age: 27,
    iplFranchiseHistory: ['SRH', 'GT'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Wrist Spin', 'Finisher', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak googly',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.06,
    stats: { matches: 121, wickets: 149, bowlingAvg: 21.83, economy: 6.82, bowlingStrikeRate: 19.2, runs: 545, strikeRate: 162.69 },
    recentPerformance: 'Elite global T20 wrist-spinner with full-tournament availability.',
    attributes: { powerHitting: 78, anchoring: 45, finishing: 82, paceBowling: 5, spinBowling: 97, deathBowling: 85, fielding: 91, experience: 95, consistency: 94, recentForm: 91 }
  },
  {
    id: 'p_pant',
    name: 'Rishabh Pant',
    nationality: 'India',
    isOverseas: false,
    age: 28,
    iplFranchiseHistory: ['DC', 'LSG'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order', 'Finisher', 'Captaincy'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.05,
    stats: { matches: 111, runs: 3284, battingAvg: 35.31, strikeRate: 148.93, centuries: 1, halfCenturies: 18 },
    recentPerformance: 'Dynamic Indian keeper-captain with match-turning middle-overs pace.',
    attributes: { powerHitting: 92, anchoring: 82, finishing: 90, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 88, experience: 92, consistency: 86, recentForm: 89 }
  },
  {
    id: 'p_shreyas',
    name: 'Shreyas Iyer',
    nationality: 'India',
    isOverseas: false,
    age: 31,
    iplFranchiseHistory: ['DC', 'KKR', 'PBKS'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.06,
    stats: { matches: 115, runs: 3127, battingAvg: 32.24, strikeRate: 127.48, halfCenturies: 21 },
    recentPerformance: 'Proven IPL championship captain in strong white-ball form.',
    attributes: { powerHitting: 84, anchoring: 90, finishing: 80, paceBowling: 5, spinBowling: 12, deathBowling: 5, fielding: 88, experience: 91, consistency: 88, recentForm: 92 }
  },
  {
    id: 'p_buttler',
    name: 'Jos Buttler',
    nationality: 'England',
    isOverseas: true,
    age: 35,
    iplFranchiseHistory: ['MI', 'RR', 'GT'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener', 'Finisher', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 107, runs: 3582, battingAvg: 38.11, strikeRate: 147.53, centuries: 7, halfCenturies: 19 },
    recentPerformance: 'Destructive T20 opener and keeper with seven IPL centuries.',
    attributes: { powerHitting: 94, anchoring: 87, finishing: 88, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 95, consistency: 90, recentForm: 90 }
  },
  {
    id: 'p_cummins',
    name: 'Pat Cummins',
    nationality: 'Australia',
    isOverseas: true,
    age: 32,
    iplFranchiseHistory: ['KKR', 'DC', 'SRH'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 58, wickets: 63, bowlingAvg: 29.97, economy: 8.75, runs: 515, strikeRate: 149.71 },
    recentPerformance: 'Championship-caliber overseas captain and high-impact pace leader.',
    attributes: { powerHitting: 76, anchoring: 52, finishing: 78, paceBowling: 91, spinBowling: 5, deathBowling: 86, fielding: 86, experience: 94, consistency: 87, recentForm: 89 }
  },
  {
    id: 'p_starc',
    name: 'Mitchell Starc',
    nationality: 'Australia',
    isOverseas: true,
    age: 35,
    iplFranchiseHistory: ['RCB', 'KKR', 'DC'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Express Pace', 'Swing Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.98,
    stats: { matches: 41, wickets: 51, bowlingAvg: 22.29, economy: 8.21, bowlingStrikeRate: 16.3 },
    recentPerformance: 'Left-arm express swing bowler renowned for big-match spells.',
    attributes: { powerHitting: 45, anchoring: 30, finishing: 42, paceBowling: 93, spinBowling: 5, deathBowling: 88, fielding: 78, experience: 95, consistency: 82, recentForm: 86 }
  },
  {
    id: 'p_arshdeep',
    name: 'Arshdeep Singh',
    nationality: 'India',
    isOverseas: false,
    age: 27,
    iplFranchiseHistory: ['PBKS'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Swing Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm medium-fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.09,
    stats: { matches: 65, wickets: 76, bowlingAvg: 27.00, economy: 9.03, bowlingStrikeRate: 17.9 },
    recentPerformance: 'India’s leading T20I left-arm swing and death-overs strike bowler.',
    attributes: { powerHitting: 20, anchoring: 16, finishing: 20, paceBowling: 91, spinBowling: 5, deathBowling: 93, fielding: 78, experience: 85, consistency: 89, recentForm: 93 }
  },
  {
    id: 'p_gill',
    name: 'Shubman Gill',
    nationality: 'India',
    isOverseas: false,
    age: 26,
    iplFranchiseHistory: ['KKR', 'GT'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 103, runs: 3216, battingAvg: 37.84, strikeRate: 135.70, centuries: 4, halfCenturies: 20 },
    recentPerformance: 'Franchise captain and all-format Indian batting pillar.',
    attributes: { powerHitting: 86, anchoring: 93, finishing: 78, paceBowling: 5, spinBowling: 8, deathBowling: 5, fielding: 88, experience: 87, consistency: 91, recentForm: 91 }
  },
  {
    id: 'p_jaiswal',
    name: 'Yashasvi Jaiswal',
    nationality: 'India',
    isOverseas: false,
    age: 24,
    iplFranchiseHistory: ['RR'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 53, runs: 1607, battingAvg: 32.14, strikeRate: 150.61, centuries: 2, halfCenturies: 9 },
    recentPerformance: 'Fearless left-handed powerplay striker with high ceiling.',
    attributes: { powerHitting: 92, anchoring: 83, finishing: 76, paceBowling: 5, spinBowling: 12, deathBowling: 5, fielding: 86, experience: 79, consistency: 86, recentForm: 91 }
  },
  {
    id: 'p_gaikwad',
    name: 'Ruturaj Gaikwad',
    nationality: 'India',
    isOverseas: false,
    age: 29,
    iplFranchiseHistory: ['CSK'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 66, runs: 2380, battingAvg: 41.75, strikeRate: 136.86, centuries: 2, halfCenturies: 18 },
    recentPerformance: 'Reliable top-order accumulator and franchise captain.',
    attributes: { powerHitting: 82, anchoring: 93, finishing: 74, paceBowling: 5, spinBowling: 8, deathBowling: 5, fielding: 85, experience: 84, consistency: 92, recentForm: 86 }
  },
  {
    id: 'p_head',
    name: 'Travis Head',
    nationality: 'Australia',
    isOverseas: true,
    age: 32,
    iplFranchiseHistory: ['RCB', 'SRH'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Part-time Bowl'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 25, runs: 772, battingAvg: 36.76, strikeRate: 173.48, centuries: 1, halfCenturies: 5 },
    recentPerformance: 'Explosive powerplay disruptor in top international white-ball form.',
    attributes: { powerHitting: 96, anchoring: 76, finishing: 78, paceBowling: 5, spinBowling: 38, deathBowling: 5, fielding: 84, experience: 88, consistency: 84, recentForm: 93 }
  },
  {
    id: 'p_abhishek',
    name: 'Abhishek Sharma',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['DC', 'SRH'],
    role: 'Batting All-rounder',
    tacticalTags: ['Opener', 'Finger Spin'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.09,
    stats: { matches: 63, runs: 1377, battingAvg: 25.50, strikeRate: 155.24, halfCenturies: 7, wickets: 11 },
    recentPerformance: 'India T20I explosive opener in blistering form with handy left-arm spin.',
    attributes: { powerHitting: 96, anchoring: 74, finishing: 80, paceBowling: 5, spinBowling: 62, deathBowling: 5, fielding: 85, experience: 79, consistency: 83, recentForm: 96 }
  },
  {
    id: 'p_tilak',
    name: 'Tilak Varma',
    nationality: 'India',
    isOverseas: false,
    age: 23,
    iplFranchiseHistory: ['MI'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.06,
    stats: { matches: 38, runs: 1156, battingAvg: 39.86, strikeRate: 146.33, halfCenturies: 6 },
    recentPerformance: 'Composed left-handed Indian middle-order star; capped under standard ₹15 Cr ceiling for fairer squad parity.',
    attributes: { powerHitting: 86, anchoring: 87, finishing: 84, paceBowling: 5, spinBowling: 30, deathBowling: 5, fielding: 87, experience: 76, consistency: 88, recentForm: 90 }
  },
  {
    id: 'p_rinku',
    name: 'Rinku Singh',
    nationality: 'India',
    isOverseas: false,
    age: 28,
    iplFranchiseHistory: ['PBKS', 'KKR'],
    role: 'Batter',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 46, runs: 893, battingAvg: 30.79, strikeRate: 143.34, halfCenturies: 4 },
    recentPerformance: 'Specialist Indian death-overs finisher.',
    attributes: { powerHitting: 92, anchoring: 76, finishing: 96, paceBowling: 5, spinBowling: 12, deathBowling: 5, fielding: 92, experience: 80, consistency: 85, recentForm: 84 }
  },
  {
    id: 'p_sai_sudharsan',
    name: 'Sai Sudharsan',
    nationality: 'India',
    isOverseas: false,
    age: 24,
    iplFranchiseHistory: ['GT'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 25, runs: 1034, battingAvg: 47.00, strikeRate: 139.17, centuries: 1, halfCenturies: 6 },
    recentPerformance: 'Remarkably consistent left-handed top-order accumulator.',
    attributes: { powerHitting: 80, anchoring: 93, finishing: 76, paceBowling: 5, spinBowling: 15, deathBowling: 5, fielding: 84, experience: 72, consistency: 93, recentForm: 89 }
  },
  {
    id: 'p_dube',
    name: 'Shivam Dube',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['RCB', 'RR', 'CSK'],
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 65, runs: 1502, battingAvg: 30.04, strikeRate: 146.68, halfCenturies: 9, wickets: 5 },
    recentPerformance: 'Middle-overs spin destroyer and T20 World Cup winner.',
    attributes: { powerHitting: 94, anchoring: 74, finishing: 88, paceBowling: 46, spinBowling: 5, deathBowling: 38, fielding: 76, experience: 83, consistency: 82, recentForm: 85 }
  },
  {
    id: 'p_patidar',
    name: 'Rajat Patidar',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['RCB'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 27, runs: 799, battingAvg: 34.74, strikeRate: 158.85, centuries: 1, halfCenturies: 7 },
    recentPerformance: 'High-impact middle-overs aggressor particularly strong against spin.',
    attributes: { powerHitting: 90, anchoring: 80, finishing: 82, paceBowling: 5, spinBowling: 10, deathBowling: 5, fielding: 84, experience: 76, consistency: 83, recentForm: 87 }
  },
  {
    id: 'p_stubbs',
    name: 'Tristan Stubbs',
    nationality: 'South Africa',
    isOverseas: true,
    age: 25,
    iplFranchiseHistory: ['MI', 'DC'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Finisher', 'Part-time Bowl'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 18, runs: 405, battingAvg: 40.50, strikeRate: 176.09, halfCenturies: 3 },
    recentPerformance: 'Explosive finishing talent with elite death-overs strike rate.',
    attributes: { powerHitting: 94, anchoring: 76, finishing: 93, paceBowling: 5, spinBowling: 35, deathBowling: 5, fielding: 90, experience: 75, consistency: 82, recentForm: 89 }
  },
  {
    id: 'p_miller',
    name: 'David Miller',
    nationality: 'South Africa',
    isOverseas: true,
    age: 36,
    iplFranchiseHistory: ['PBKS', 'RR', 'GT', 'LSG'],
    role: 'Batter',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 130, runs: 2924, battingAvg: 36.55, strikeRate: 139.24, centuries: 1, halfCenturies: 13 },
    recentPerformance: 'Veteran left-handed chase finisher with vast pressure experience.',
    attributes: { powerHitting: 90, anchoring: 78, finishing: 95, paceBowling: 5, spinBowling: 8, deathBowling: 5, fielding: 89, experience: 96, consistency: 87, recentForm: 83 }
  },
  {
    id: 'p_conway',
    name: 'Devon Conway',
    nationality: 'New Zealand',
    isOverseas: true,
    age: 34,
    iplFranchiseHistory: ['CSK'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 23, runs: 924, battingAvg: 48.63, strikeRate: 141.28, halfCenturies: 9 },
    recentPerformance: 'Composed left-handed opener adept against both swing and spin.',
    attributes: { powerHitting: 80, anchoring: 91, finishing: 74, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 85, consistency: 89, recentForm: 80 }
  },
  {
    id: 'p_rachin',
    name: 'Rachin Ravindra',
    nationality: 'New Zealand',
    isOverseas: true,
    age: 26,
    iplFranchiseHistory: ['CSK'],
    role: 'Batting All-rounder',
    tacticalTags: ['Opener', 'Top Order', 'Finger Spin'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 10, runs: 222, battingAvg: 22.20, strikeRate: 160.87, halfCenturies: 1 },
    recentPerformance: 'Versatile left-handed top-order striker with left-arm spin.',
    attributes: { powerHitting: 85, anchoring: 82, finishing: 74, paceBowling: 5, spinBowling: 62, deathBowling: 5, fielding: 88, experience: 75, consistency: 80, recentForm: 85 }
  },
  {
    id: 'p_parag',
    name: 'Riyan Parag',
    nationality: 'India',
    isOverseas: false,
    age: 24,
    iplFranchiseHistory: ['RR'],
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finisher', 'Part-time Bowl'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 70, runs: 1173, battingAvg: 24.44, strikeRate: 135.14, halfCenturies: 6, wickets: 4 },
    recentPerformance: 'Breakout Indian #4 batter offering six-hitting and spin overs.',
    attributes: { powerHitting: 89, anchoring: 80, finishing: 86, paceBowling: 5, spinBowling: 48, deathBowling: 5, fielding: 90, experience: 79, consistency: 82, recentForm: 87 }
  },
  {
    id: 'p_shashank',
    name: 'Shashank Singh',
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['DC', 'RR', 'SRH', 'PBKS'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 24, runs: 423, battingAvg: 38.45, strikeRate: 160.23, halfCenturies: 2 },
    recentPerformance: 'Proven uncapped finisher capable of anchoring collapses and clearing ropes.',
    attributes: { powerHitting: 88, anchoring: 78, finishing: 91, paceBowling: 28, spinBowling: 5, deathBowling: 18, fielding: 84, experience: 76, consistency: 84, recentForm: 87 }
  },
  {
    id: 'p_markram',
    name: 'Aiden Markram',
    nationality: 'South Africa',
    isOverseas: true,
    age: 31,
    iplFranchiseHistory: ['PBKS', 'SRH', 'LSG'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Part-time Bowl', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 44, runs: 995, battingAvg: 29.26, strikeRate: 129.73, halfCenturies: 5, wickets: 2 },
    recentPerformance: 'South Africa T20I captain offering reliable middle-order runs and off-spin.',
    attributes: { powerHitting: 82, anchoring: 86, finishing: 77, paceBowling: 5, spinBowling: 50, deathBowling: 5, fielding: 92, experience: 87, consistency: 82, recentForm: 84 }
  },
  {
    id: 'p_hetmyer',
    name: 'Shimron Hetmyer',
    nationality: 'West Indies',
    isOverseas: true,
    age: 29,
    iplFranchiseHistory: ['RCB', 'DC', 'RR'],
    role: 'Batter',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 72, runs: 1243, battingAvg: 31.87, strikeRate: 153.08, halfCenturies: 4 },
    recentPerformance: 'Specialist left-handed death-overs finisher.',
    attributes: { powerHitting: 93, anchoring: 70, finishing: 94, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 85, consistency: 83, recentForm: 83 }
  },
  {
    id: 'p_david',
    name: 'Tim David',
    nationality: 'Australia',
    isOverseas: true,
    age: 29,
    iplFranchiseHistory: ['RCB', 'MI'],
    role: 'Batter',
    tacticalTags: ['Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 38, runs: 659, battingAvg: 29.95, strikeRate: 170.28 },
    recentPerformance: 'Pure power finisher built for overs 15–20 boundary bursts.',
    attributes: { powerHitting: 96, anchoring: 58, finishing: 93, paceBowling: 5, spinBowling: 18, deathBowling: 5, fielding: 88, experience: 83, consistency: 78, recentForm: 85 }
  },
  {
    id: 'p_ashutosh',
    name: 'Ashutosh Sharma',
    nationality: 'India',
    isOverseas: false,
    age: 27,
    iplFranchiseHistory: ['PBKS', 'DC'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 11, runs: 189, battingAvg: 27.00, strikeRate: 167.26, halfCenturies: 1 },
    recentPerformance: 'Fearless uncapped finisher specializing in sweeping pace.',
    attributes: { powerHitting: 90, anchoring: 64, finishing: 91, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 82, experience: 62, consistency: 77, recentForm: 86 }
  },
  {
    id: 'p_nitish_rana',
    name: 'Nitish Rana',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['MI', 'KKR', 'RR'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Part-time Bowl'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 107, runs: 2636, battingAvg: 28.65, strikeRate: 135.04, halfCenturies: 18, wickets: 10 },
    recentPerformance: 'Experienced left-handed middle-order aggressor with handy off-breaks.',
    attributes: { powerHitting: 84, anchoring: 80, finishing: 80, paceBowling: 5, spinBowling: 42, deathBowling: 5, fielding: 80, experience: 88, consistency: 81, recentForm: 80 }
  },
  {
    id: 'p_tripathi',
    name: 'Rahul Tripathi',
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['RR', 'KKR', 'SRH', 'CSK'],
    role: 'Batter',
    tacticalTags: ['Top Order', 'Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.99,
    stats: { matches: 95, runs: 2236, battingAvg: 26.94, strikeRate: 139.31, halfCenturies: 12 },
    recentPerformance: 'High-intent #3 aggressor.',
    attributes: { powerHitting: 84, anchoring: 76, finishing: 74, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 88, experience: 86, consistency: 78, recentForm: 78 }
  },
  {
    id: 'p_powell',
    name: 'Rovman Powell',
    nationality: 'West Indies',
    isOverseas: true,
    age: 32,
    iplFranchiseHistory: ['DC', 'RR', 'KKR'],
    role: 'Batter',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 27, runs: 360, battingAvg: 21.18, strikeRate: 147.54, halfCenturies: 1 },
    recentPerformance: 'Heavy six-hitting lower-middle finisher.',
    attributes: { powerHitting: 93, anchoring: 62, finishing: 89, paceBowling: 32, spinBowling: 5, deathBowling: 22, fielding: 88, experience: 84, consistency: 74, recentForm: 80 }
  },
  {
    id: 'p_padikkal',
    name: 'Devdutt Padikkal',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['RCB', 'RR', 'LSG'],
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 64, runs: 1559, battingAvg: 25.15, strikeRate: 124.22, centuries: 1, halfCenturies: 9 },
    recentPerformance: 'Elegant left-handed top-order batter.',
    attributes: { powerHitting: 77, anchoring: 84, finishing: 66, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 80, experience: 77, consistency: 78, recentForm: 81 }
  },
  {
    id: 'p_brevis',
    name: 'Dewald Brevis',
    nationality: 'South Africa',
    isOverseas: true,
    age: 22,
    iplFranchiseHistory: ['MI', 'CSK'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 10, runs: 230, battingAvg: 23.00, strikeRate: 133.72 },
    recentPerformance: 'High-upside young South African striker.',
    attributes: { powerHitting: 88, anchoring: 72, finishing: 82, paceBowling: 5, spinBowling: 35, deathBowling: 5, fielding: 86, experience: 64, consistency: 74, recentForm: 85 }
  },
  {
    id: 'p_raghuvanshi',
    name: 'Angkrish Raghuvanshi',
    nationality: 'India',
    isOverseas: false,
    age: 21,
    iplFranchiseHistory: ['KKR'],
    role: 'Batter',
    tacticalTags: ['Top Order', 'Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 10, runs: 163, battingAvg: 23.29, strikeRate: 155.24, halfCenturies: 1 },
    recentPerformance: 'Composed young Indian #3 prospect.',
    attributes: { powerHitting: 82, anchoring: 80, finishing: 72, paceBowling: 5, spinBowling: 18, deathBowling: 5, fielding: 84, experience: 58, consistency: 78, recentForm: 84 }
  },
  {
    id: 'p_klrahul',
    name: 'KL Rahul',
    nationality: 'India',
    isOverseas: false,
    age: 33,
    iplFranchiseHistory: ['RCB', 'SRH', 'PBKS', 'LSG', 'DC'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener', 'Middle Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 132, runs: 4683, battingAvg: 45.47, strikeRate: 134.61, centuries: 4, halfCenturies: 37 },
    recentPerformance: 'High-average Indian keeper-batter adaptable across top and middle order.',
    attributes: { powerHitting: 86, anchoring: 95, finishing: 82, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 94, consistency: 93, recentForm: 89 }
  },
  {
    id: 'p_samson',
    name: 'Sanju Samson',
    nationality: 'India',
    isOverseas: false,
    age: 31,
    iplFranchiseHistory: ['RR', 'DC'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener', 'Top Order', 'Captaincy'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 168, runs: 4419, battingAvg: 30.69, strikeRate: 138.96, centuries: 3, halfCenturies: 25 },
    recentPerformance: 'Explosive Indian T20I keeper-opener in strong international scoring form.',
    attributes: { powerHitting: 92, anchoring: 84, finishing: 80, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 88, experience: 93, consistency: 85, recentForm: 92 }
  },
  {
    id: 'p_klaasen',
    name: 'Heinrich Klaasen',
    nationality: 'South Africa',
    isOverseas: true,
    age: 34,
    iplFranchiseHistory: ['RR', 'RCB', 'SRH'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 35, runs: 993, battingAvg: 38.19, strikeRate: 168.31, centuries: 1, halfCenturies: 6 },
    recentPerformance: 'Destructive T20 middle-overs spin hitter with full franchise availability.',
    attributes: { powerHitting: 98, anchoring: 80, finishing: 95, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 85, experience: 89, consistency: 89, recentForm: 93 }
  },
  {
    id: 'p_pooran',
    name: 'Nicholas Pooran',
    nationality: 'West Indies',
    isOverseas: true,
    age: 30,
    iplFranchiseHistory: ['MI', 'PBKS', 'SRH', 'LSG'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order', 'Finisher', 'Captaincy'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 76, runs: 1769, battingAvg: 32.16, strikeRate: 162.29, halfCenturies: 9 },
    recentPerformance: 'Elite left-handed middle-order destroyer with full T20 availability.',
    attributes: { powerHitting: 97, anchoring: 78, finishing: 95, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 89, experience: 89, consistency: 87, recentForm: 94 }
  },
  {
    id: 'p_kishan',
    name: 'Ishan Kishan',
    nationality: 'India',
    isOverseas: false,
    age: 27,
    iplFranchiseHistory: ['MI', 'SRH'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.09,
    stats: { matches: 105, runs: 2644, battingAvg: 28.43, strikeRate: 135.87, halfCenturies: 16 },
    recentPerformance: 'India #1 T20I batter combining destructive powerplay scoring with front-line keeping.',
    attributes: { powerHitting: 94, anchoring: 83, finishing: 84, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 88, experience: 87, consistency: 89, recentForm: 95 }
  },
  {
    id: 'p_salt',
    name: 'Phil Salt',
    nationality: 'England',
    isOverseas: true,
    age: 29,
    iplFranchiseHistory: ['DC', 'KKR', 'RCB'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 21, runs: 653, battingAvg: 34.37, strikeRate: 175.54, halfCenturies: 6 },
    recentPerformance: 'Blistering powerplay wicketkeeper-opener.',
    attributes: { powerHitting: 95, anchoring: 72, finishing: 76, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 84, consistency: 84, recentForm: 91 }
  },
  {
    id: 'p_de_kock',
    name: 'Quinton de Kock',
    aliases: ['Quinton De Kock'],
    nationality: 'South Africa',
    isOverseas: true,
    age: 33,
    iplFranchiseHistory: ['SRH', 'DC', 'RCB', 'MI', 'LSG', 'KKR'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 107, runs: 3157, battingAvg: 31.26, strikeRate: 134.28, centuries: 2, halfCenturies: 23 },
    recentPerformance: 'Two-time IPL champion keeper-opener.',
    attributes: { powerHitting: 87, anchoring: 82, finishing: 74, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 90, experience: 94, consistency: 83, recentForm: 80 }
  },
  {
    id: 'p_jurel',
    name: 'Dhruv Jurel',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['RR'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 27, runs: 347, battingAvg: 24.79, strikeRate: 151.53, halfCenturies: 2 },
    recentPerformance: 'Composed Indian keeper-finisher.',
    attributes: { powerHitting: 84, anchoring: 80, finishing: 87, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 88, experience: 72, consistency: 82, recentForm: 84 }
  },
  {
    id: 'p_jitesh',
    name: 'Jitesh Sharma',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['PBKS', 'RCB'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.01,
    stats: { matches: 40, runs: 730, battingAvg: 22.81, strikeRate: 151.14 },
    recentPerformance: 'Intent-driven Indian finisher-keeper.',
    attributes: { powerHitting: 88, anchoring: 66, finishing: 89, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 77, consistency: 77, recentForm: 84 }
  },
  {
    id: 'p_prabhsimran',
    name: 'Prabhsimran Singh',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['PBKS'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 34, runs: 756, battingAvg: 22.91, strikeRate: 146.23, centuries: 1, halfCenturies: 3 },
    recentPerformance: 'Aggressive uncapped keeper-opener.',
    attributes: { powerHitting: 87, anchoring: 72, finishing: 74, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 82, experience: 70, consistency: 76, recentForm: 85 }
  },
  {
    id: 'p_inglis',
    name: 'Josh Inglis',
    nationality: 'Australia',
    isOverseas: true,
    age: 30,
    iplFranchiseHistory: ['PBKS'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Top Order', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.99,
    stats: { matches: null, runs: null, battingAvg: null, strikeRate: null },
    recentPerformance: 'Versatile Australian white-ball keeper-batter.',
    attributes: { powerHitting: 86, anchoring: 80, finishing: 82, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 89, experience: 83, consistency: 82, recentForm: 87 }
  },
  {
    id: 'p_gurbaz',
    name: 'Rahmanullah Gurbaz',
    nationality: 'Afghanistan',
    isOverseas: true,
    age: 24,
    iplFranchiseHistory: ['KKR', 'GT'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 150,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 14, runs: 289, battingAvg: 20.64, strikeRate: 133.80, halfCenturies: 2 },
    recentPerformance: 'Dynamic Afghan opener and sharp keeper.',
    attributes: { powerHitting: 86, anchoring: 72, finishing: 74, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 86, experience: 79, consistency: 76, recentForm: 84 }
  },
  {
    id: 'p_rickelton',
    name: 'Ryan Rickelton',
    nationality: 'South Africa',
    isOverseas: true,
    age: 29,
    iplFranchiseHistory: ['MI'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    stats: { matches: null, runs: null, battingAvg: null, strikeRate: null },
    recentPerformance: 'Left-handed T20 powerplay aggressor with clean keeping skills.',
    attributes: { powerHitting: 87, anchoring: 78, finishing: 76, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 85, experience: 76, consistency: 81, recentForm: 86 }
  },
  {
    id: 'p_porel',
    name: 'Abhishek Porel',
    aliases: ['Abishek Porel'],
    nationality: 'India',
    isOverseas: false,
    age: 23,
    iplFranchiseHistory: ['DC'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 18, runs: 360, battingAvg: 27.69, strikeRate: 151.90, halfCenturies: 2 },
    recentPerformance: 'Agile left-handed Indian keeper-batter.',
    attributes: { powerHitting: 84, anchoring: 76, finishing: 78, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 84, experience: 64, consistency: 79, recentForm: 84 }
  },
  {
    id: 'p_jadeja',
    name: 'Ravindra Jadeja',
    nationality: 'India',
    isOverseas: false,
    age: 37,
    iplFranchiseHistory: ['RR', 'CSK'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Finisher', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.06,
    stats: { matches: 240, runs: 2959, battingAvg: 27.40, strikeRate: 129.72, halfCenturies: 3, wickets: 160, economy: 7.62 },
    recentPerformance: 'World-class fielder, economical left-arm spinner, and clutch finisher.',
    attributes: { powerHitting: 82, anchoring: 76, finishing: 88, paceBowling: 5, spinBowling: 91, deathBowling: 76, fielding: 99, experience: 98, consistency: 91, recentForm: 86 }
  },
  {
    id: 'p_narine',
    name: 'Sunil Narine',
    nationality: 'West Indies',
    isOverseas: true,
    age: 37,
    iplFranchiseHistory: ['KKR'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Mystery Spin', 'Opener', 'Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 177, wickets: 180, bowlingAvg: 25.39, economy: 6.73, runs: 1534, strikeRate: 165.84, centuries: 1 },
    recentPerformance: 'Two-way IPL legend combining sub-7 economy mystery spin with explosive opening.',
    attributes: { powerHitting: 90, anchoring: 56, finishing: 78, paceBowling: 5, spinBowling: 96, deathBowling: 88, fielding: 78, experience: 98, consistency: 93, recentForm: 92 }
  },
  {
    id: 'p_axar',
    name: 'Axar Patel',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['PBKS', 'DC'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Middle Order', 'Finisher', 'Captaincy'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.07,
    stats: { matches: 150, runs: 1653, battingAvg: 21.47, strikeRate: 130.88, wickets: 123, economy: 7.28 },
    recentPerformance: 'Lockdown powerplay and middle-overs left-arm spinner with versatile batting.',
    attributes: { powerHitting: 82, anchoring: 78, finishing: 82, paceBowling: 5, spinBowling: 92, deathBowling: 76, fielding: 89, experience: 92, consistency: 91, recentForm: 91 }
  },
  {
    id: 'p_green',
    name: 'Cameron Green',
    nationality: 'Australia',
    isOverseas: true,
    age: 26,
    iplFranchiseHistory: ['MI', 'RCB'],
    role: 'Batting All-rounder',
    tacticalTags: ['Top Order', 'Middle Order', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 29, runs: 707, battingAvg: 41.59, strikeRate: 153.70, centuries: 1, wickets: 16, economy: 9.07 },
    recentPerformance: 'Tall high-ceiling seam-bowling all-rounder.',
    attributes: { powerHitting: 90, anchoring: 84, finishing: 84, paceBowling: 82, spinBowling: 5, deathBowling: 74, fielding: 91, experience: 81, consistency: 84, recentForm: 84 }
  },
  {
    id: 'p_curran',
    name: 'Sam Curran',
    nationality: 'England',
    isOverseas: true,
    age: 27,
    iplFranchiseHistory: ['PBKS', 'CSK'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Middle Order', 'Captaincy'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm medium-fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.98,
    stats: { matches: 59, runs: 883, battingAvg: 24.53, strikeRate: 136.48, wickets: 58, economy: 9.65 },
    recentPerformance: 'Scrappy left-arm cutter bowler who floats across the batting lineup.',
    attributes: { powerHitting: 79, anchoring: 76, finishing: 82, paceBowling: 84, spinBowling: 5, deathBowling: 84, fielding: 86, experience: 86, consistency: 81, recentForm: 82 }
  },
  {
    id: 'p_stoinis',
    name: 'Marcus Stoinis',
    nationality: 'Australia',
    isOverseas: true,
    age: 36,
    iplFranchiseHistory: ['PBKS', 'RCB', 'DC', 'LSG'],
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.01,
    stats: { matches: 96, runs: 1866, battingAvg: 28.27, strikeRate: 142.01, centuries: 1, wickets: 43, economy: 9.55 },
    recentPerformance: 'Physical power-hitter who chips in with heavy-ball medium pace.',
    attributes: { powerHitting: 91, anchoring: 76, finishing: 89, paceBowling: 75, spinBowling: 5, deathBowling: 72, fielding: 84, experience: 91, consistency: 81, recentForm: 84 }
  },
  {
    id: 'p_livingstone',
    name: 'Liam Livingstone',
    nationality: 'England',
    isOverseas: true,
    age: 32,
    iplFranchiseHistory: ['RR', 'PBKS', 'RCB'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher', 'Middle Order', 'Part-time Bowl'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak & offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.99,
    stats: { matches: 39, runs: 939, battingAvg: 28.45, strikeRate: 162.46, halfCenturies: 6, wickets: 11 },
    recentPerformance: 'Dual-spin option with monumental six-hitting distance.',
    attributes: { powerHitting: 94, anchoring: 66, finishing: 90, paceBowling: 5, spinBowling: 68, deathBowling: 5, fielding: 86, experience: 84, consistency: 76, recentForm: 81 }
  },
  {
    id: 'p_venkatesh',
    name: 'Venkatesh Iyer',
    nationality: 'India',
    isOverseas: false,
    age: 31,
    iplFranchiseHistory: ['KKR'],
    role: 'Batting All-rounder',
    tacticalTags: ['Top Order', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 51, runs: 1326, battingAvg: 31.57, strikeRate: 137.13, centuries: 1, halfCenturies: 11, wickets: 3 },
    recentPerformance: 'Big-match left-handed top/middle-order batter.',
    attributes: { powerHitting: 86, anchoring: 82, finishing: 80, paceBowling: 56, spinBowling: 5, deathBowling: 45, fielding: 84, experience: 81, consistency: 82, recentForm: 83 }
  },
  {
    id: 'p_nitish_reddy',
    name: 'Nitish Kumar Reddy',
    nationality: 'India',
    isOverseas: false,
    age: 22,
    iplFranchiseHistory: ['SRH'],
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 15, runs: 303, battingAvg: 33.67, strikeRate: 142.92, halfCenturies: 2, wickets: 3 },
    recentPerformance: 'Rising Indian pace-bowling all-rounder with fearless counter-attacking strokes.',
    attributes: { powerHitting: 86, anchoring: 78, finishing: 84, paceBowling: 72, spinBowling: 5, deathBowling: 62, fielding: 86, experience: 68, consistency: 81, recentForm: 88 }
  },
  {
    id: 'p_krunal',
    name: 'Krunal Pandya',
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['MI', 'LSG', 'RCB'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 127, runs: 1647, battingAvg: 22.56, strikeRate: 132.82, wickets: 76, economy: 7.36 },
    recentPerformance: 'Street-smart defensive left-arm spinner who controls scoring rates.',
    attributes: { powerHitting: 76, anchoring: 76, finishing: 78, paceBowling: 5, spinBowling: 84, deathBowling: 72, fielding: 86, experience: 93, consistency: 84, recentForm: 82 }
  },
  {
    id: 'p_sundar',
    name: 'Washington Sundar',
    nationality: 'India',
    isOverseas: false,
    age: 26,
    iplFranchiseHistory: ['RCB', 'SRH', 'GT'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Powerplay Bowler', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 60, runs: 378, battingAvg: 14.54, strikeRate: 116.31, wickets: 37, economy: 7.55 },
    recentPerformance: 'Powerplay off-spinner and Indian all-format utility option.',
    attributes: { powerHitting: 72, anchoring: 78, finishing: 70, paceBowling: 5, spinBowling: 84, deathBowling: 62, fielding: 84, experience: 82, consistency: 81, recentForm: 85 }
  },
  {
    id: 'p_santner',
    name: 'Mitchell Santner',
    nationality: 'New Zealand',
    isOverseas: true,
    age: 33,
    iplFranchiseHistory: ['CSK', 'MI'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 18, wickets: 15, economy: 6.92, runs: 69 },
    recentPerformance: 'New Zealand white-ball captain and disciplined left-arm spinner.',
    attributes: { powerHitting: 72, anchoring: 74, finishing: 76, paceBowling: 5, spinBowling: 87, deathBowling: 72, fielding: 92, experience: 89, consistency: 88, recentForm: 87 }
  },
  {
    id: 'p_tewatia',
    name: 'Rahul Tewatia',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['RR', 'DC', 'GT'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher', 'Wrist Spin'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 75,
    cappedStatus: 'Uncapped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 93, runs: 1013, battingAvg: 28.94, strikeRate: 134.17, wickets: 32, economy: 7.90 },
    recentPerformance: 'Clutch uncapped death-overs chaser.',
    attributes: { powerHitting: 88, anchoring: 66, finishing: 93, paceBowling: 5, spinBowling: 68, deathBowling: 5, fielding: 82, experience: 88, consistency: 82, recentForm: 81 }
  },
  {
    id: 'p_shahbaz',
    name: 'Shahbaz Ahmed',
    nationality: 'India',
    isOverseas: false,
    age: 31,
    iplFranchiseHistory: ['RCB', 'SRH', 'LSG'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 55, runs: 536, strikeRate: 120.45, wickets: 21, economy: 9.03 },
    recentPerformance: 'Utility Indian left-arm spinning all-rounder.',
    attributes: { powerHitting: 74, anchoring: 74, finishing: 76, paceBowling: 5, spinBowling: 77, deathBowling: 62, fielding: 84, experience: 79, consistency: 77, recentForm: 78 }
  },
  {
    id: 'p_romario',
    name: 'Romario Shepherd',
    nationality: 'West Indies',
    isOverseas: true,
    age: 31,
    iplFranchiseHistory: ['SRH', 'LSG', 'MI', 'RCB'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finisher', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 10, runs: 115, strikeRate: 182.54, wickets: 4 },
    recentPerformance: 'Explosive final-overs striker with heavy cutters.',
    attributes: { powerHitting: 92, anchoring: 52, finishing: 90, paceBowling: 76, spinBowling: 5, deathBowling: 75, fielding: 82, experience: 78, consistency: 73, recentForm: 83 }
  },
  {
    id: 'p_samad',
    name: 'Abdul Samad',
    nationality: 'India',
    isOverseas: false,
    age: 24,
    iplFranchiseHistory: ['SRH', 'LSG'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 50, runs: 577, battingAvg: 19.23, strikeRate: 146.08, wickets: 2 },
    recentPerformance: 'Clean six-hitter in the lower-middle order.',
    attributes: { powerHitting: 89, anchoring: 60, finishing: 87, paceBowling: 5, spinBowling: 30, deathBowling: 5, fielding: 86, experience: 74, consistency: 73, recentForm: 81 }
  },
  {
    id: 'p_siraj',
    name: 'Mohammed Siraj',
    aliases: ['Mohammad Siraj'],
    nationality: 'India',
    isOverseas: false,
    age: 31,
    iplFranchiseHistory: ['SRH', 'RCB', 'GT'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Swing Bowler', 'Express Pace'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 93, wickets: 93, bowlingAvg: 30.35, economy: 8.65, bowlingStrikeRate: 21.1 },
    recentPerformance: 'Aggressive Indian new-ball fast bowler with seam movement.',
    attributes: { powerHitting: 18, anchoring: 15, finishing: 18, paceBowling: 90, spinBowling: 5, deathBowling: 80, fielding: 80, experience: 89, consistency: 84, recentForm: 86 }
  },
  {
    id: 'p_shami',
    name: 'Mohammed Shami',
    aliases: ['Mohammad Shami'],
    nationality: 'India',
    isOverseas: false,
    age: 35,
    iplFranchiseHistory: ['KKR', 'DC', 'PBKS', 'GT', 'SRH'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Swing Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 110, wickets: 127, bowlingAvg: 26.87, economy: 8.44, bowlingStrikeRate: 19.1 },
    recentPerformance: 'Upright-seam powerplay wicket-taker.',
    attributes: { powerHitting: 22, anchoring: 18, finishing: 20, paceBowling: 91, spinBowling: 5, deathBowling: 84, fielding: 74, experience: 94, consistency: 88, recentForm: 82 }
  },
  {
    id: 'p_hazlewood',
    name: 'Josh Hazlewood',
    nationality: 'Australia',
    isOverseas: true,
    age: 35,
    iplFranchiseHistory: ['CSK', 'RCB'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.98,
    stats: { matches: 27, wickets: 35, bowlingAvg: 23.14, economy: 8.06, bowlingStrikeRate: 17.2 },
    recentPerformance: 'Relentless hard-length metronome across powerplay and death.',
    attributes: { powerHitting: 16, anchoring: 16, finishing: 16, paceBowling: 93, spinBowling: 5, deathBowling: 88, fielding: 80, experience: 92, consistency: 93, recentForm: 90 }
  },
  {
    id: 'p_rabada',
    name: 'Kagiso Rabada',
    nationality: 'South Africa',
    isOverseas: true,
    age: 30,
    iplFranchiseHistory: ['DC', 'PBKS', 'GT'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.01,
    stats: { matches: 80, wickets: 117, bowlingAvg: 21.97, economy: 8.48, bowlingStrikeRate: 15.5 },
    recentPerformance: 'High-pace strike bowler with elite IPL strike rate.',
    attributes: { powerHitting: 32, anchoring: 22, finishing: 30, paceBowling: 92, spinBowling: 5, deathBowling: 88, fielding: 82, experience: 91, consistency: 88, recentForm: 86 }
  },
  {
    id: 'p_boult',
    name: 'Trent Boult',
    nationality: 'New Zealand',
    isOverseas: true,
    age: 36,
    iplFranchiseHistory: ['SRH', 'KKR', 'DC', 'MI', 'RR'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Swing Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.05,
    stats: { matches: 104, wickets: 121, bowlingAvg: 26.69, economy: 8.29, bowlingStrikeRate: 19.3 },
    recentPerformance: 'Premier first-over swing specialist with full league availability.',
    attributes: { powerHitting: 24, anchoring: 18, finishing: 22, paceBowling: 91, spinBowling: 5, deathBowling: 82, fielding: 84, experience: 95, consistency: 90, recentForm: 87 }
  },
  {
    id: 'p_harshal',
    name: 'Harshal Patel',
    nationality: 'India',
    isOverseas: false,
    age: 35,
    iplFranchiseHistory: ['RCB', 'DC', 'PBKS', 'SRH'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 106, wickets: 135, bowlingAvg: 23.81, economy: 8.74, bowlingStrikeRate: 16.3 },
    recentPerformance: 'Two-time Purple Cap death-overs slower-ball specialist.',
    attributes: { powerHitting: 44, anchoring: 30, finishing: 42, paceBowling: 84, spinBowling: 5, deathBowling: 91, fielding: 78, experience: 90, consistency: 85, recentForm: 85 }
  },
  {
    id: 'p_pathirana',
    name: 'Matheesha Pathirana',
    nationality: 'Sri Lanka',
    isOverseas: true,
    age: 23,
    iplFranchiseHistory: ['CSK'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler', 'Express Pace'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast (slingy)',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.99,
    stats: { matches: 20, wickets: 34, bowlingAvg: 17.41, economy: 7.88, bowlingStrikeRate: 13.2 },
    recentPerformance: 'Lethal slingy death-overs yorker specialist.',
    attributes: { powerHitting: 14, anchoring: 12, finishing: 14, paceBowling: 90, spinBowling: 5, deathBowling: 96, fielding: 76, experience: 74, consistency: 85, recentForm: 87 }
  },
  {
    id: 'p_archer',
    name: 'Jofra Archer',
    nationality: 'England',
    isOverseas: true,
    age: 30,
    iplFranchiseHistory: ['RR', 'MI'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 40, wickets: 48, bowlingAvg: 24.40, economy: 7.44, bowlingStrikeRate: 19.7 },
    recentPerformance: '150kph x-factor pacer returning to regular England white-ball action.',
    attributes: { powerHitting: 52, anchoring: 28, finishing: 50, paceBowling: 93, spinBowling: 5, deathBowling: 89, fielding: 86, experience: 85, consistency: 80, recentForm: 86 }
  },
  {
    id: 'p_prasidh',
    name: 'Prasidh Krishna',
    nationality: 'India',
    isOverseas: false,
    age: 30,
    iplFranchiseHistory: ['KKR', 'RR', 'GT'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 51, wickets: 49, bowlingAvg: 34.76, economy: 8.92, bowlingStrikeRate: 23.4 },
    recentPerformance: 'Tall Indian hit-the-deck fast bowler.',
    attributes: { powerHitting: 15, anchoring: 14, finishing: 15, paceBowling: 87, spinBowling: 5, deathBowling: 81, fielding: 76, experience: 82, consistency: 82, recentForm: 87 }
  },
  {
    id: 'p_bhuvneshwar',
    name: 'Bhuvneshwar Kumar',
    nationality: 'India',
    isOverseas: false,
    age: 36,
    iplFranchiseHistory: ['SRH', 'RCB'],
    role: 'Fast Bowler',
    tacticalTags: ['Swing Bowler', 'Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 176, wickets: 181, bowlingAvg: 27.23, economy: 7.56, bowlingStrikeRate: 21.6 },
    recentPerformance: 'Veteran swing master with two Purple Caps.',
    attributes: { powerHitting: 32, anchoring: 28, finishing: 30, paceBowling: 86, spinBowling: 5, deathBowling: 86, fielding: 80, experience: 97, consistency: 88, recentForm: 82 }
  },
  {
    id: 'p_khaleel',
    name: 'Khaleel Ahmed',
    nationality: 'India',
    isOverseas: false,
    age: 28,
    iplFranchiseHistory: ['SRH', 'DC', 'CSK'],
    role: 'Fast Bowler',
    tacticalTags: ['Swing Bowler', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 57, wickets: 74, bowlingAvg: 25.35, economy: 8.85, bowlingStrikeRate: 17.2 },
    recentPerformance: 'Consistent Indian left-arm new-ball wicket-taker.',
    attributes: { powerHitting: 14, anchoring: 12, finishing: 14, paceBowling: 84, spinBowling: 5, deathBowling: 75, fielding: 74, experience: 82, consistency: 82, recentForm: 84 }
  },
  {
    id: 'p_natarajan',
    name: 'T. Natarajan',
    aliases: ['T Natarajan'],
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['PBKS', 'SRH', 'DC'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm medium-fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 0.99,
    stats: { matches: 61, wickets: 67, bowlingAvg: 29.39, economy: 8.84, bowlingStrikeRate: 19.9 },
    recentPerformance: 'Left-arm wide-yorker death specialist.',
    attributes: { powerHitting: 14, anchoring: 12, finishing: 14, paceBowling: 83, spinBowling: 5, deathBowling: 89, fielding: 74, experience: 84, consistency: 83, recentForm: 82 }
  },
  {
    id: 'p_harshit',
    name: 'Harshit Rana',
    nationality: 'India',
    isOverseas: false,
    age: 24,
    iplFranchiseHistory: ['KKR'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.05,
    stats: { matches: 21, wickets: 25, bowlingAvg: 23.24, economy: 9.05, bowlingStrikeRate: 15.4 },
    recentPerformance: 'Aggressive Indian pace option breaking into national squads.',
    attributes: { powerHitting: 40, anchoring: 22, finishing: 38, paceBowling: 86, spinBowling: 5, deathBowling: 85, fielding: 80, experience: 72, consistency: 82, recentForm: 88 }
  },
  {
    id: 'p_mayank_yadav',
    name: 'Mayank Yadav',
    nationality: 'India',
    isOverseas: false,
    age: 23,
    iplFranchiseHistory: ['LSG'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.92,
    stats: { matches: 4, wickets: 7, bowlingAvg: 12.14, economy: 6.99, bowlingStrikeRate: 10.4 },
    recentPerformance: '155kph express Indian fast bowler with workload monitoring.',
    attributes: { powerHitting: 18, anchoring: 14, finishing: 16, paceBowling: 91, spinBowling: 5, deathBowling: 82, fielding: 78, experience: 58, consistency: 74, recentForm: 83 }
  },
  {
    id: 'p_avesh',
    name: 'Avesh Khan',
    nationality: 'India',
    isOverseas: false,
    age: 29,
    iplFranchiseHistory: ['RCB', 'DC', 'LSG', 'RR'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 63, wickets: 74, bowlingAvg: 27.66, economy: 8.92, bowlingStrikeRate: 18.6 },
    recentPerformance: 'Dependable Indian pace workhorse.',
    attributes: { powerHitting: 22, anchoring: 16, finishing: 22, paceBowling: 84, spinBowling: 5, deathBowling: 85, fielding: 76, experience: 83, consistency: 82, recentForm: 83 }
  },
  {
    id: 'p_deepak_chahar',
    name: 'Deepak Chahar',
    nationality: 'India',
    isOverseas: false,
    age: 33,
    iplFranchiseHistory: ['CSK', 'MI'],
    role: 'Fast Bowler',
    tacticalTags: ['Swing Bowler', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 81, wickets: 77, bowlingAvg: 28.84, economy: 7.98, bowlingStrikeRate: 21.7 },
    recentPerformance: 'Powerplay swing specialist.',
    attributes: { powerHitting: 52, anchoring: 34, finishing: 50, paceBowling: 83, spinBowling: 5, deathBowling: 70, fielding: 76, experience: 88, consistency: 80, recentForm: 79 }
  },
  {
    id: 'p_sandeep',
    name: 'Sandeep Sharma',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['PBKS', 'SRH', 'RR'],
    role: 'Fast Bowler',
    tacticalTags: ['Swing Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 50,
    cappedStatus: 'Uncapped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 127, wickets: 137, bowlingAvg: 27.76, economy: 7.89, bowlingStrikeRate: 21.1 },
    recentPerformance: 'Crafty swing and death-yorker expert.',
    attributes: { powerHitting: 16, anchoring: 14, finishing: 16, paceBowling: 83, spinBowling: 5, deathBowling: 88, fielding: 76, experience: 93, consistency: 88, recentForm: 85 }
  },
  {
    id: 'p_vaibhav',
    name: 'Vaibhav Arora',
    nationality: 'India',
    isOverseas: false,
    age: 28,
    iplFranchiseHistory: ['PBKS', 'KKR'],
    role: 'Fast Bowler',
    tacticalTags: ['Swing Bowler', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 20, wickets: 19, bowlingAvg: 29.05, economy: 9.18, bowlingStrikeRate: 19.0 },
    recentPerformance: 'Sharp outswing new-ball operator.',
    attributes: { powerHitting: 14, anchoring: 12, finishing: 14, paceBowling: 80, spinBowling: 5, deathBowling: 72, fielding: 76, experience: 68, consistency: 78, recentForm: 82 }
  },
  {
    id: 'p_deshpande',
    name: 'Tushar Deshpande',
    nationality: 'India',
    isOverseas: false,
    age: 30,
    iplFranchiseHistory: ['DC', 'CSK', 'RR'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 36, wickets: 42, bowlingAvg: 29.62, economy: 9.65, bowlingStrikeRate: 18.4 },
    recentPerformance: 'Strike-oriented domestic pacer.',
    attributes: { powerHitting: 18, anchoring: 14, finishing: 16, paceBowling: 80, spinBowling: 5, deathBowling: 79, fielding: 76, experience: 76, consistency: 77, recentForm: 81 }
  },
  {
    id: 'p_chahal',
    name: 'Yuzvendra Chahal',
    nationality: 'India',
    isOverseas: false,
    age: 35,
    iplFranchiseHistory: ['MI', 'RCB', 'RR', 'PBKS'],
    role: 'Spin Bowler',
    tacticalTags: ['Wrist Spin', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak googly',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 160, wickets: 205, bowlingAvg: 22.45, economy: 7.84, bowlingStrikeRate: 17.2 },
    recentPerformance: 'All-time leading IPL wicket-taker.',
    attributes: { powerHitting: 12, anchoring: 12, finishing: 12, paceBowling: 5, spinBowling: 94, deathBowling: 82, fielding: 72, experience: 97, consistency: 91, recentForm: 85 }
  },
  {
    id: 'p_varun',
    name: 'Varun Chakravarthy',
    aliases: ['Varun Chakaravarthy'],
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['PBKS', 'KKR'],
    role: 'Spin Bowler',
    tacticalTags: ['Mystery Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak / mystery',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.09,
    stats: { matches: 71, wickets: 83, bowlingAvg: 24.12, economy: 7.56, bowlingStrikeRate: 19.1 },
    recentPerformance: 'India’s frontline T20I mystery spinner in blistering wicket-taking form.',
    attributes: { powerHitting: 12, anchoring: 12, finishing: 12, paceBowling: 5, spinBowling: 96, deathBowling: 86, fielding: 76, experience: 86, consistency: 92, recentForm: 96 }
  },
  {
    id: 'p_bishnoi',
    name: 'Ravi Bishnoi',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['PBKS', 'LSG'],
    role: 'Spin Bowler',
    tacticalTags: ['Wrist Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak googly',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.04,
    stats: { matches: 66, wickets: 63, bowlingAvg: 28.92, economy: 7.82, bowlingStrikeRate: 22.2 },
    recentPerformance: 'Quick-through-the-air googly specialist.',
    attributes: { powerHitting: 16, anchoring: 14, finishing: 16, paceBowling: 5, spinBowling: 88, deathBowling: 74, fielding: 92, experience: 80, consistency: 84, recentForm: 86 }
  },
  {
    id: 'p_noor',
    name: 'Noor Ahmad',
    nationality: 'Afghanistan',
    isOverseas: true,
    age: 21,
    iplFranchiseHistory: ['GT', 'CSK'],
    role: 'Spin Bowler',
    tacticalTags: ['Wrist Spin', 'Mystery Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm wrist spin',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 23, wickets: 24, bowlingAvg: 27.46, economy: 8.04, bowlingStrikeRate: 20.5 },
    recentPerformance: 'Rapid left-arm wrist-spinner.',
    attributes: { powerHitting: 16, anchoring: 14, finishing: 16, paceBowling: 5, spinBowling: 89, deathBowling: 76, fielding: 80, experience: 72, consistency: 83, recentForm: 89 }
  },
  {
    id: 'p_theekshana',
    name: 'Maheesh Theekshana',
    nationality: 'Sri Lanka',
    isOverseas: true,
    age: 25,
    iplFranchiseHistory: ['CSK', 'RR'],
    role: 'Spin Bowler',
    tacticalTags: ['Mystery Spin', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak / mystery',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 27, wickets: 25, bowlingAvg: 31.88, economy: 7.66, bowlingStrikeRate: 25.0 },
    recentPerformance: 'Powerplay and death mystery carrom-ball specialist.',
    attributes: { powerHitting: 16, anchoring: 14, finishing: 14, paceBowling: 5, spinBowling: 84, deathBowling: 78, fielding: 76, experience: 78, consistency: 82, recentForm: 82 }
  },
  {
    id: 'p_hasaranga',
    name: 'Wanindu Hasaranga',
    nationality: 'Sri Lanka',
    isOverseas: true,
    age: 28,
    iplFranchiseHistory: ['RCB', 'RR'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Wrist Spin', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak googly',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'RR',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.98,
    stats: { matches: 26, wickets: 35, bowlingAvg: 21.37, economy: 8.13, bowlingStrikeRate: 15.8 },
    recentPerformance: 'Wicket-taking leg-spinner with handy lower-order batting.',
    attributes: { powerHitting: 68, anchoring: 48, finishing: 72, paceBowling: 5, spinBowling: 89, deathBowling: 78, fielding: 84, experience: 83, consistency: 82, recentForm: 84 }
  },
  {
    id: 'p_sai_kishore',
    name: 'R. Sai Kishore',
    aliases: ['Sai Kishore'],
    nationality: 'India',
    isOverseas: false,
    age: 29,
    iplFranchiseHistory: ['CSK', 'GT'],
    role: 'Spin Bowler',
    tacticalTags: ['Finger Spin'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.01,
    stats: { matches: 10, wickets: 13, bowlingAvg: 20.69, economy: 8.41, bowlingStrikeRate: 14.8 },
    recentPerformance: 'Tall Indian left-arm spinner extracting sharp drift.',
    attributes: { powerHitting: 36, anchoring: 32, finishing: 36, paceBowling: 5, spinBowling: 83, deathBowling: 70, fielding: 82, experience: 72, consistency: 83, recentForm: 85 }
  },
  {
    id: 'p_suyash',
    name: 'Suyash Sharma',
    nationality: 'India',
    isOverseas: false,
    age: 22,
    iplFranchiseHistory: ['KKR', 'RCB'],
    role: 'Spin Bowler',
    tacticalTags: ['Wrist Spin', 'Mystery Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 13, wickets: 10, bowlingAvg: 34.90, economy: 8.65, bowlingStrikeRate: 24.2 },
    recentPerformance: 'Skiddy young Indian wrist-spinner.',
    attributes: { powerHitting: 12, anchoring: 10, finishing: 10, paceBowling: 5, spinBowling: 80, deathBowling: 65, fielding: 76, experience: 64, consistency: 77, recentForm: 81 }
  },
  {
    id: 'p_rahul_chahar',
    name: 'Rahul Chahar',
    nationality: 'India',
    isOverseas: false,
    age: 26,
    iplFranchiseHistory: ['MI', 'PBKS', 'SRH'],
    role: 'Spin Bowler',
    tacticalTags: ['Wrist Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'SRH',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 78, wickets: 75, bowlingAvg: 28.60, economy: 7.72, bowlingStrikeRate: 22.2 },
    recentPerformance: 'High-pace leg-spinner with IPL title pedigree.',
    attributes: { powerHitting: 24, anchoring: 18, finishing: 22, paceBowling: 5, spinBowling: 82, deathBowling: 70, fielding: 78, experience: 82, consistency: 80, recentForm: 79 }
  },
  {
    id: 'p_brar',
    name: 'Harpreet Brar',
    nationality: 'India',
    isOverseas: false,
    age: 30,
    iplFranchiseHistory: ['PBKS'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 41, wickets: 25, bowlingAvg: 34.48, economy: 7.90, runs: 223 },
    recentPerformance: 'Economical uncapped left-arm spinner.',
    attributes: { powerHitting: 58, anchoring: 48, finishing: 62, paceBowling: 5, spinBowling: 80, deathBowling: 65, fielding: 82, experience: 76, consistency: 81, recentForm: 81 }
  },
  {
    id: 'p_marsh',
    name: 'Mitchell Marsh',
    nationality: 'Australia',
    isOverseas: true,
    age: 34,
    iplFranchiseHistory: ['SRH', 'DC', 'LSG'],
    role: 'Batting All-rounder',
    tacticalTags: ['Top Order', 'Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.98,
    stats: { matches: 42, runs: 665, battingAvg: 19.56, strikeRate: 127.88, wickets: 37, economy: 8.51 },
    recentPerformance: 'Australia T20I captain with explosive top-order ball-striking.',
    attributes: { powerHitting: 90, anchoring: 72, finishing: 80, paceBowling: 74, spinBowling: 5, deathBowling: 65, fielding: 84, experience: 89, consistency: 76, recentForm: 85 }
  },
  {
    id: 'p_phillips',
    name: 'Glenn Phillips',
    nationality: 'New Zealand',
    isOverseas: true,
    age: 29,
    iplFranchiseHistory: ['RR', 'SRH', 'GT'],
    role: 'Batter',
    tacticalTags: ['Finisher', 'Middle Order', 'Part-time Bowl'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 8, runs: 65, strikeRate: 118.18, wickets: 2 },
    recentPerformance: 'World-class fielder, handy off-spinner, and explosive finisher.',
    attributes: { powerHitting: 90, anchoring: 70, finishing: 88, paceBowling: 5, spinBowling: 58, deathBowling: 5, fielding: 99, experience: 85, consistency: 79, recentForm: 86 }
  },
  {
    id: 'p_bairstow',
    name: 'Jonny Bairstow',
    nationality: 'England',
    isOverseas: true,
    age: 36,
    iplFranchiseHistory: ['SRH', 'PBKS'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 50, runs: 1589, battingAvg: 34.54, strikeRate: 144.45, centuries: 2, halfCenturies: 9 },
    recentPerformance: 'Powerful powerplay opener.',
    attributes: { powerHitting: 91, anchoring: 78, finishing: 76, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 82, experience: 90, consistency: 82, recentForm: 79 }
  },
  {
    id: 'p_mcgurk',
    name: 'Jake Fraser-McGurk',
    nationality: 'Australia',
    isOverseas: true,
    age: 23,
    iplFranchiseHistory: ['DC'],
    role: 'Batter',
    tacticalTags: ['Opener'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.99,
    stats: { matches: 9, runs: 330, battingAvg: 36.67, strikeRate: 234.04, halfCenturies: 4 },
    recentPerformance: 'Ultra-aggressive powerplay opener.',
    attributes: { powerHitting: 95, anchoring: 52, finishing: 72, paceBowling: 5, spinBowling: 8, deathBowling: 5, fielding: 88, experience: 64, consistency: 68, recentForm: 81 }
  },
  {
    id: 'p_nortje',
    name: 'Anrich Nortje',
    nationality: 'South Africa',
    isOverseas: true,
    age: 32,
    iplFranchiseHistory: ['KKR', 'DC'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.94,
    stats: { matches: 46, wickets: 60, bowlingAvg: 26.27, economy: 8.96, bowlingStrikeRate: 17.6 },
    recentPerformance: '150kph express pacer.',
    attributes: { powerHitting: 16, anchoring: 14, finishing: 16, paceBowling: 89, spinBowling: 5, deathBowling: 82, fielding: 78, experience: 86, consistency: 77, recentForm: 79 }
  },
  {
    id: 'p_coetzee',
    name: 'Gerald Coetzee',
    nationality: 'South Africa',
    isOverseas: true,
    age: 25,
    iplFranchiseHistory: ['MI', 'GT'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.95,
    stats: { matches: 10, wickets: 13, bowlingAvg: 26.23, economy: 10.18, bowlingStrikeRate: 15.5 },
    recentPerformance: 'High-pace strike bowler.',
    attributes: { powerHitting: 38, anchoring: 24, finishing: 36, paceBowling: 86, spinBowling: 5, deathBowling: 80, fielding: 80, experience: 74, consistency: 77, recentForm: 82 }
  },
  {
    id: 'p_ellis',
    name: 'Nathan Ellis',
    nationality: 'Australia',
    isOverseas: true,
    age: 31,
    iplFranchiseHistory: ['PBKS', 'CSK'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    priorFranchise: 'CSK',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 16, wickets: 18, bowlingAvg: 27.61, economy: 8.59, bowlingStrikeRate: 19.3 },
    recentPerformance: 'Crafty death-overs slower-ball specialist.',
    attributes: { powerHitting: 28, anchoring: 20, finishing: 26, paceBowling: 84, spinBowling: 5, deathBowling: 91, fielding: 82, experience: 83, consistency: 85, recentForm: 86 }
  },
  {
    id: 'p_mukesh',
    name: 'Mukesh Kumar',
    nationality: 'India',
    isOverseas: false,
    age: 32,
    iplFranchiseHistory: ['DC'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler', 'Swing Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 20, wickets: 24, bowlingAvg: 28.08, economy: 10.42, bowlingStrikeRate: 16.2 },
    recentPerformance: 'Indian wide-yorker death specialist.',
    attributes: { powerHitting: 14, anchoring: 12, finishing: 14, paceBowling: 82, spinBowling: 5, deathBowling: 86, fielding: 74, experience: 77, consistency: 80, recentForm: 82 }
  },
  {
    id: 'p_akash_deep',
    name: 'Akash Deep',
    nationality: 'India',
    isOverseas: false,
    age: 29,
    iplFranchiseHistory: ['RCB', 'LSG'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Swing Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.01,
    stats: { matches: 8, wickets: 7, bowlingAvg: 40.71, economy: 11.18 },
    recentPerformance: 'Test-capped Indian quick with brisk seam movement.',
    attributes: { powerHitting: 26, anchoring: 18, finishing: 24, paceBowling: 82, spinBowling: 5, deathBowling: 74, fielding: 76, experience: 74, consistency: 77, recentForm: 83 }
  },
  {
    id: 'p_lockie',
    name: 'Lockie Ferguson',
    nationality: 'New Zealand',
    isOverseas: true,
    age: 34,
    iplFranchiseHistory: ['KKR', 'GT', 'RCB', 'PBKS'],
    role: 'Fast Bowler',
    tacticalTags: ['Express Pace', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Full IPL Specialist (T20I Retired)',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 45, wickets: 46, bowlingAvg: 29.74, economy: 8.95, bowlingStrikeRate: 19.9 },
    recentPerformance: '150kph Kiwi speedster.',
    attributes: { powerHitting: 18, anchoring: 14, finishing: 18, paceBowling: 88, spinBowling: 5, deathBowling: 82, fielding: 78, experience: 87, consistency: 80, recentForm: 82 }
  },
  {
    id: 'p_nehal',
    name: 'Nehal Wadhera',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['MI', 'PBKS'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 20, runs: 350, battingAvg: 23.33, strikeRate: 140.00, halfCenturies: 2 },
    recentPerformance: 'Clean-hitting left-handed domestic middle-order batter.',
    attributes: { powerHitting: 84, anchoring: 76, finishing: 82, paceBowling: 5, spinBowling: 12, deathBowling: 5, fielding: 84, experience: 68, consistency: 79, recentForm: 83 }
  },
  {
    id: 'p_naman_dhir',
    name: 'Naman Dhir',
    nationality: 'India',
    isOverseas: false,
    age: 26,
    iplFranchiseHistory: ['MI'],
    role: 'Batting All-rounder',
    tacticalTags: ['Top Order', 'Finisher', 'Finger Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 7, runs: 140, battingAvg: 23.33, strikeRate: 177.22, halfCenturies: 1 },
    recentPerformance: 'Versatile all-rounder & explosive striker.',
    attributes: { powerHitting: 87, anchoring: 72, finishing: 84, paceBowling: 5, spinBowling: 58, deathBowling: 38, fielding: 85, experience: 62, consistency: 78, recentForm: 85 }
  },
  {
    id: 'p_rasikh',
    name: 'Rasikh Salam',
    nationality: 'India',
    isOverseas: false,
    age: 25,
    iplFranchiseHistory: ['MI', 'KKR', 'DC', 'RCB'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 11, wickets: 9, economy: 10.65 },
    recentPerformance: 'Skiddy uncapped death-overs bowler.',
    attributes: { powerHitting: 20, anchoring: 14, finishing: 18, paceBowling: 80, spinBowling: 5, deathBowling: 84, fielding: 78, experience: 64, consistency: 77, recentForm: 83 }
  },
  {
    id: 'p_yash_dayal',
    name: 'Yash Dayal',
    nationality: 'India',
    isOverseas: false,
    age: 28,
    iplFranchiseHistory: ['GT', 'RCB'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Swing Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    basePriceLakhs: 50,
    cappedStatus: 'Uncapped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 28, wickets: 28, bowlingAvg: 33.43, economy: 9.48, bowlingStrikeRate: 21.1 },
    recentPerformance: 'Resilient left-arm pacer trusted with final-over defenses.',
    attributes: { powerHitting: 14, anchoring: 12, finishing: 14, paceBowling: 82, spinBowling: 5, deathBowling: 84, fielding: 76, experience: 74, consistency: 80, recentForm: 84 }
  },
  {
    id: 'p_swapnil',
    name: 'Swapnil Singh',
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['PBKS', 'LSG', 'RCB'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finger Spin', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'RCB',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 14, wickets: 7, economy: 8.64 },
    recentPerformance: 'Domestic left-arm spinning all-rounder.',
    attributes: { powerHitting: 58, anchoring: 52, finishing: 60, paceBowling: 5, spinBowling: 76, deathBowling: 60, fielding: 78, experience: 76, consistency: 78, recentForm: 79 }
  },
  {
    id: 'p_mohsin',
    name: 'Mohsin Khan',
    nationality: 'India',
    isOverseas: false,
    age: 27,
    iplFranchiseHistory: ['MI', 'LSG'],
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm medium-fast',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 0.96,
    stats: { matches: 24, wickets: 27, bowlingAvg: 24.44, economy: 8.51, bowlingStrikeRate: 17.2 },
    recentPerformance: 'Tall left-arm uncapped pacer with sharp bounce.',
    attributes: { powerHitting: 18, anchoring: 14, finishing: 18, paceBowling: 83, spinBowling: 5, deathBowling: 84, fielding: 74, experience: 72, consistency: 81, recentForm: 81 }
  },
  {
    id: 'p_ankul',
    name: 'Anukul Roy',
    nationality: 'India',
    isOverseas: false,
    age: 27,
    iplFranchiseHistory: ['MI', 'KKR'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Finger Spin'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 11, wickets: 5, economy: 7.77 },
    recentPerformance: 'Elite outfielder and tidy left-arm spin option.',
    attributes: { powerHitting: 62, anchoring: 56, finishing: 65, paceBowling: 5, spinBowling: 75, deathBowling: 58, fielding: 92, experience: 68, consistency: 77, recentForm: 78 }
  },
  {
    id: 'p_badoni',
    name: 'Ayush Badoni',
    nationality: 'India',
    isOverseas: false,
    age: 26,
    iplFranchiseHistory: ['LSG'],
    role: 'Batter',
    tacticalTags: ['Middle Order', 'Finisher', 'Part-time Bowl'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 42, runs: 634, battingAvg: 24.38, strikeRate: 134.04, halfCenturies: 4 },
    recentPerformance: 'Versatile uncapped middle-order finisher.',
    attributes: { powerHitting: 82, anchoring: 78, finishing: 84, paceBowling: 5, spinBowling: 36, deathBowling: 5, fielding: 84, experience: 74, consistency: 80, recentForm: 82 }
  },
  {
    id: 'p_ramandeep',
    name: 'Ramandeep Singh',
    nationality: 'India',
    isOverseas: false,
    age: 28,
    iplFranchiseHistory: ['MI', 'KKR'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium',
    basePriceLakhs: 30,
    cappedStatus: 'Capped',
    priorFranchise: 'KKR',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.02,
    stats: { matches: 20, runs: 170, strikeRate: 170.00, wickets: 6 },
    recentPerformance: 'Explosive late-overs striker and athletic boundary catcher.',
    attributes: { powerHitting: 88, anchoring: 64, finishing: 89, paceBowling: 58, spinBowling: 5, deathBowling: 48, fielding: 94, experience: 72, consistency: 79, recentForm: 85 }
  },
  {
    id: 'p_rizvi',
    name: 'Sameer Rizvi',
    nationality: 'India',
    isOverseas: false,
    age: 22,
    iplFranchiseHistory: ['CSK', 'DC'],
    role: 'Batting All-rounder',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'DC',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 8, runs: 51, strikeRate: 118.60 },
    recentPerformance: 'Clean young domestic spin-hitter.',
    attributes: { powerHitting: 85, anchoring: 64, finishing: 82, paceBowling: 5, spinBowling: 18, deathBowling: 5, fielding: 80, experience: 56, consistency: 72, recentForm: 79 }
  },
  {
    id: 'p_vyshak',
    name: 'Vyshak Vijaykumar',
    aliases: ['Vijaykumar Vyshak'],
    nationality: 'India',
    isOverseas: false,
    age: 29,
    iplFranchiseHistory: ['RCB', 'PBKS'],
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 11, wickets: 13, bowlingAvg: 30.85, economy: 10.17 },
    recentPerformance: 'Hard-length domestic pacer with wide slower balls.',
    attributes: { powerHitting: 18, anchoring: 14, finishing: 18, paceBowling: 79, spinBowling: 5, deathBowling: 82, fielding: 78, experience: 68, consistency: 77, recentForm: 80 }
  },
  {
    id: 'p_anuj',
    name: 'Anuj Rawat',
    nationality: 'India',
    isOverseas: false,
    age: 26,
    iplFranchiseHistory: ['RR', 'RCB', 'GT'],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 24, runs: 318, battingAvg: 19.88, strikeRate: 119.10 },
    recentPerformance: 'Left-handed domestic keeper-batter.',
    attributes: { powerHitting: 76, anchoring: 70, finishing: 77, paceBowling: 5, spinBowling: 5, deathBowling: 5, fielding: 84, experience: 68, consistency: 74, recentForm: 76 }
  },
  {
    id: 'p_shardul',
    name: 'Shardul Thakur',
    nationality: 'India',
    isOverseas: false,
    age: 34,
    iplFranchiseHistory: ['PBKS', 'DC', 'KKR', 'CSK', 'LSG'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler', 'Finisher'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'LSG',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    stats: { matches: 95, wickets: 94, bowlingAvg: 30.52, economy: 9.22, runs: 307 },
    recentPerformance: 'Partnership-breaking Indian seam all-rounder.',
    attributes: { powerHitting: 66, anchoring: 48, finishing: 70, paceBowling: 81, spinBowling: 5, deathBowling: 78, fielding: 82, experience: 90, consistency: 77, recentForm: 80 }
  },
  {
    id: 'p_will_jacks',
    name: 'Will Jacks',
    nationality: 'England',
    isOverseas: true,
    age: 27,
    iplFranchiseHistory: ['RCB', 'MI'],
    role: 'Batting All-rounder',
    tacticalTags: ['Opener', 'Top Order', 'Finger Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    priorFranchise: 'MI',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.99,
    stats: { matches: 8, runs: 230, battingAvg: 32.86, strikeRate: 175.57, centuries: 1, wickets: 2 },
    recentPerformance: 'Explosive top-order boundary hitter and handy powerplay off-spinner.',
    attributes: { powerHitting: 92, anchoring: 74, finishing: 80, paceBowling: 5, spinBowling: 68, deathBowling: 5, fielding: 88, experience: 79, consistency: 79, recentForm: 86 }
  },
  {
    id: 'p_omarzai',
    name: 'Azmatullah Omarzai',
    nationality: 'Afghanistan',
    isOverseas: true,
    age: 25,
    iplFranchiseHistory: ['GT', 'PBKS'],
    role: 'Bowling All-rounder',
    tacticalTags: ['Swing Bowler', 'Powerplay Bowler', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'PBKS',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.03,
    stats: { matches: 7, runs: 42, wickets: 4, economy: 8.85 },
    recentPerformance: 'ICC ODI Cricketer-caliber swing-bowling all-rounder.',
    attributes: { powerHitting: 80, anchoring: 72, finishing: 78, paceBowling: 82, spinBowling: 5, deathBowling: 74, fielding: 84, experience: 80, consistency: 82, recentForm: 88 }
  },
  {
    id: 'p_rutherford',
    name: 'Sherfane Rutherford',
    nationality: 'West Indies',
    isOverseas: true,
    age: 27,
    iplFranchiseHistory: ['DC', 'RCB', 'KKR', 'GT'],
    role: 'Batter',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    priorFranchise: 'GT',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.01,
    stats: { matches: 10, runs: 106, strikeRate: 135.90 },
    recentPerformance: 'Left-handed middle-overs power hitter in strong T20I form.',
    attributes: { powerHitting: 90, anchoring: 68, finishing: 88, paceBowling: 36, spinBowling: 5, deathBowling: 20, fielding: 82, experience: 79, consistency: 77, recentForm: 85 }
  }
];

const VERIFIED_BY_NORM_NAME = new Map<string, VerifiedSeed>();
for (const seed of VERIFIED_SEEDS) {
  VERIFIED_BY_NORM_NAME.set(normalizeName(seed.name), seed);
  for (const alias of seed.aliases ?? []) {
    VERIFIED_BY_NORM_NAME.set(normalizeName(alias), seed);
  }
}

// Known Spinners & Fast Bowlers in Mock_list_acfe5d4d.txt outside VERIFIED_SEEDS so role mapping is accurate
const KNOWN_SPINNERS = new Set([
  'kuldeep yadav',
  'allah ghazanfar',
  'm siddharth',
  'harsh dubey',
  'raghu sharma',
  'ajeet',
  'mujeeb rahman',
  'akeal hosein',
  'mohammad waqar salamkheil',
  'qais ahmad',
  'rishad hossain',
  'viyaskanth vijayakanth',
  'karn sharma',
  'kumar kartikeya singh',
  'prashant solanki',
  'shivam shukla',
  'vignesh puthur',
  'wahidullah zadran',
  'yash raj punja',
  'manav suthar',
  'digvesh rathi',
  'mayank markande',
  'shreyas gopal',
  'zeeshan ansari',
  'murugan ashwin',
  'pravin dubey',
  'kc cariappa',
  'himanshu sharma',
  'mohit rathee'
]);

const KNOWN_OPENERS = new Set([
  'prithvi shaw',
  'ben duckett',
  'finn allen',
  'pathum nissanka',
  'reeza hendricks',
  'sediqullah atal',
  'matthew breetzke',
  'mitchell owen',
  'priyansh arya',
  'vaibhav suryavanshi',
  'ayush mhatre',
  'atharva taide',
  'anmolpreet singh',
  'kusal perera',
  'kusal mendis',
  'tim seifert',
  'tom banton',
  'urvil patel',
  'harnoor pannu'
]);

const KNOWN_FINISHERS = new Set([
  'sarfaraz khan',
  'shahrukh khan',
  'abhinav manohar',
  'donovan ferreira',
  'lhuan-dre pretorious',
  'mahipal lomror',
  'cameron green',
  'jamie overton',
  'corbin bosch',
  'dasun shanaka',
  'daniel sams',
  'matthew short',
  'jason holder',
  'liam dawson',
  'kyle mayers',
  'roston chase',
  'robin minz',
  'vishnu vinod',
  'salman nizar'
]);

const KNOWN_PARTIAL_AVAILABILITY = new Set([
  'gus atkinson',
  'jamie smith',
  'ben duckett',
  'joshua tongue',
  'matthew potts',
  'olly stone',
  'saqib mahmood',
  'william orourke',
  "william o'rourke",
  'steve smith',
  'jhye richardson',
  'mustafizur rahman',
  'taskin ahmed',
  'shoriful islam',
  'md shoriful islam',
  'nahid rana',
  'tanzim hasan sakib'
]);

const KNOWN_NATIONAL_REGULARS = new Set([
  'kuldeep yadav',
  'daryl mitchell',
  'matt henry',
  'jacob duffy',
  'ben dwarshuis',
  'michael bracewell',
  'kyle jamieson',
  'lungisani ngidi',
  'adam milne',
  'alzarri joseph',
  'naveen ul haq',
  'shai hope',
  'kusal mendis',
  'pathum nissanka',
  'charith asalanka',
  'kamindu mendis',
  'brydon carse',
  'jacob bethell',
  'fazalhaq farooqi',
  'spencer johnson',
  'mujeeb rahman',
  'akeal hosein',
  'dunith wellalage',
  'roston chase',
  'bevon-john jacobs',
  'cooper connolly'
]);

interface ParsedListEntry {
  setName: string;
  originalSetName: string;
  name: string;
  rawRole: 'Batsman' | 'Bowler' | 'All-Rounder' | 'Wicket-Keeper';
  isOS: boolean;
  baseLakhs: number;
  cappedOverride?: CappedStatus;
  roleOverride?: PlayingRole;
  battingStyleOverride?: string;
  bowlingStyleOverride?: string;
}

interface CatalogVariantOptions {
  includeMitchellMarsh?: boolean;
  includeLiamLivingstone?: boolean;
  includeRishadHossain?: boolean;
  includeMustafizur?: boolean;
  includeOtherBangladeshPacers?: boolean;
  includeKsBharat?: boolean;
  includeMarcoJansen?: boolean;
  includeKuldeep?: boolean;
  includeRecentAdditions5?: boolean;
  applyLateSetSwaps?: boolean;
  mergeSp2Wk2?: boolean;
}

const OTHER_BANGLADESH_PACER_NAMES = new Set([
  'taskin ahmed',
  'nahid rana',
  'tanzim hasan sakib',
  'md shoriful islam',
  'shoriful islam'
]);

function isExcludedForVariant(norm: string, variant?: CatalogVariantOptions): boolean {
  if (!EXCLUDED_NORMALIZED_NAMES.has(norm)) return false;
  if (!variant) return true;
  if (variant.includeMitchellMarsh && (norm === 'mitchell marsh' || norm === 'mitch marsh')) return false;
  if (variant.includeLiamLivingstone && norm === 'liam livingstone') return false;
  if (variant.includeRishadHossain && norm === 'rishad hossain') return false;
  if (variant.includeMustafizur && norm === 'mustafizur rahman') return false;
  if (variant.includeOtherBangladeshPacers && OTHER_BANGLADESH_PACER_NAMES.has(norm)) return false;
  if (variant.includeKsBharat && (norm === 'ks bharat' || norm === 'k s bharat')) return false;
  if (variant.includeMarcoJansen && (norm === 'marco jansen' || norm === 'jansen')) return false;
  return true;
}

let cachedMockListRaw: string | null = null;
function readMockListRaw(): string {
  if (cachedMockListRaw === null) {
    const filePath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'Mock_list_acfe5d4d.txt');
    cachedMockListRaw = fs.readFileSync(filePath, 'utf8');
  }
  return cachedMockListRaw;
}

function parseMegaAuctionFile(variant?: CatalogVariantOptions): { setOrder: string[]; entries: ParsedListEntry[] } {
  const raw = readMockListRaw();
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const setOrder: string[] = [];
  const entries: ParsedListEntry[] = [];
  let currentSet = '';

  const parseChunk = (text: string, setName: string) => {
    const re = /(.+?)(Batsman|Bowler|All-Rounder|Wicket-Keeper)\s*(OS)?\s*(\d+(?:\.\d+)?)\s*(Cr|L)\s*Base/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const name = m[1].trim();
      if (isExcludedForVariant(normalizeName(name), variant)) {
        continue;
      }
      const rawRole = m[2] as ParsedListEntry['rawRole'];
      const isOS = Boolean(m[3]);
      const val = parseFloat(m[4]);
      const unit = m[5];
      const baseLakhs = unit === 'Cr' ? Math.round(val * 100) : Math.round(val);
      entries.push({ setName, originalSetName: setName, name, rawRole, isOS, baseLakhs });
    }
  };

  for (const line of lines) {
    const headerMatch = line.match(/^([A-Za-z0-9 ]+?)\s*\(\d+\s*players\)\s*(.*)$/);
    if (headerMatch) {
      currentSet = headerMatch[1].trim();
      setOrder.push(currentSet);
      if (headerMatch[2]) {
        parseChunk(headerMatch[2], currentSet);
      }
    } else if (currentSet) {
      parseChunk(line, currentSet);
    }
  }

  // Order Set 4 right after Set 3, followed by Set 5
  const set4Idx = setOrder.indexOf('Set 4');
  if (set4Idx !== -1 && !setOrder.includes('Set 5')) {
    setOrder.splice(set4Idx + 1, 0, 'Set 5');
  } else if (!setOrder.includes('Set 5')) {
    setOrder.push('Set 5');
  }

  // Apply explicit set & slot swaps while keeping each player's base price intact
  const swapPairs: Array<[string, string]> = [
    ['lockie ferguson', 'cameron green'],
    ['marcus stoinis', 'abhishek sharma'],
    ['sam curran', 'tilak varma'],
    ['shimron hetmyer', 'devdutt padikkal']
  ];

  for (const [normA, normB] of swapPairs) {
    const idxA = entries.findIndex((e) => normalizeName(e.name) === normA);
    const idxB = entries.findIndex((e) => normalizeName(e.name) === normB);
    if (idxA !== -1 && idxB !== -1) {
      const entryA = entries[idxA];
      const entryB = entries[idxB];
      const setA = entryA.setName;
      const setB = entryB.setName;
      entries[idxA] = { ...entryB, setName: setA };
      entries[idxB] = { ...entryA, setName: setB };
    }
  }

  // Apply explicit set moves, base price updates, and capped status overrides
  const entryUpdates: Record<
    string,
    { setName?: string; baseLakhs?: number; cappedOverride?: CappedStatus }
  > = {
    // Move from Set 4 to Set 3 (Eshan Malinga at 1.5 Cr and Capped)
    'yash thakur': { setName: 'Set 3' },
    'suryansh shedge': { setName: 'Set 3' },
    'ramandeep singh': { setName: 'Set 3' },
    'harsh dubey': { setName: 'Set 3' },
    'donovan ferreira': { setName: 'Set 3', baseLakhs: 150 },
    'eshan malinga': { setName: 'Set 3', baseLakhs: 150, cappedOverride: 'Capped' },

    // Move to new Set 5 with 75 L base price
    'ashutosh sharma': { setName: 'Set 5', baseLakhs: 75 },
    'ayush badoni': { setName: 'Set 5', baseLakhs: 75 },
    'ayush mhatre': { setName: 'Set 5', baseLakhs: 75 },
    'kumar kushagra': { setName: 'Set 5', baseLakhs: 75 },
    'nehal wadhera': { setName: 'Set 5', baseLakhs: 75 },
    'prabhsimran singh': { setName: 'Set 5', baseLakhs: 75 },
    'priyansh arya': { setName: 'Set 5', baseLakhs: 75 },
    'rasikh salam': { setName: 'Set 5', baseLakhs: 75 },
    'shashank singh': { setName: 'Set 5', baseLakhs: 75 },
    'suyash sharma': { setName: 'Set 5', baseLakhs: 75 },
    'urvil patel': { setName: 'Set 5', baseLakhs: 75 },
    'r sai kishore': { setName: 'Set 5', baseLakhs: 75 },
    'shahbaz ahmed': { setName: 'Set 5', baseLakhs: 75 },

    // Move from Set 4 to Set 2 with 2.00 Cr base price and mark Capped
    'vaibhav suryavanshi': { setName: 'Set 2', baseLakhs: 200, cappedOverride: 'Capped' },
    'prince yadav': { setName: 'Set 2', baseLakhs: 200, cappedOverride: 'Capped' },
    'naman dhir': { setName: 'Set 2', baseLakhs: 200, cappedOverride: 'Capped' },
    'manav suthar': { setName: 'Set 2', baseLakhs: 200, cappedOverride: 'Capped' },
    'gurnoor brar': { setName: 'Set 2', baseLakhs: 200, cappedOverride: 'Capped' },
    'anshul kamboj': { setName: 'Set 2', baseLakhs: 200, cappedOverride: 'Capped' },

    // Move from Set 3/Set 2 to Set 1 with 2.00 Cr base price
    'harshit rana': { setName: 'Set 1', baseLakhs: 200 },
    'jitesh sharma': { setName: 'Set 1', baseLakhs: 200 },
    'nitish kumar reddy': { setName: 'Set 1', baseLakhs: 200 },

    // Increase Base price to 2.00 Cr in Set 2
    'corbin bosch': { baseLakhs: 200 },
    'dewald brevis': { baseLakhs: 200 },
    'jacob bethell': { baseLakhs: 200 },
    'jamie overton': { baseLakhs: 200 },
    'nathan ellis': { baseLakhs: 200 },
    'ryan rickelton': { baseLakhs: 200 },
    'xavier bartlett': { baseLakhs: 200 },

    // Increase Base price to 2.00 Cr in Set 1
    'azmatullah omarzai': { baseLakhs: 200 },
    'deepak chahar': { baseLakhs: 200 },
    'dhruv jurel': { baseLakhs: 200 },
    'glenn phillips': { baseLakhs: 200 },
    'krunal pandya': { baseLakhs: 200 },
    'mayank yadav': { baseLakhs: 200 },
    'mitchell santner': { baseLakhs: 200 },
    'prasidh krishna': { baseLakhs: 200 },
    'rajat patidar': { baseLakhs: 200 },
    'romario shepherd': { baseLakhs: 200 },
    'rovman powell': { baseLakhs: 200 },
    'sai sudharsan': { baseLakhs: 200 },
    'sherfane rutherford': { baseLakhs: 200 },
    'tristan stubbs': { baseLakhs: 200 },
    'washington sundar': { baseLakhs: 200 },

    // Set 1 players updated to 1.50 Cr base price
    'avesh khan': { baseLakhs: 150 },
    'harshal patel': { baseLakhs: 150 },
    'khaleel ahmed': { baseLakhs: 150 },
    'riyan parag': { baseLakhs: 150 },
    'shardul thakur': { baseLakhs: 150 },

    // Move Shimron Hetmyer to BA1 and Lockie Ferguson to FA1
    'shimron hetmyer': { setName: 'BA1' },
    'lockie ferguson': { setName: 'FA1' }
  };

  for (let i = 0; i < entries.length; i++) {
    const norm = normalizeName(entries[i].name);
    const update = entryUpdates[norm];
    if (update) {
      entries[i] = {
        ...entries[i],
        setName: update.setName ?? entries[i].setName,
        baseLakhs: update.baseLakhs ?? entries[i].baseLakhs,
        cappedOverride: update.cappedOverride ?? entries[i].cappedOverride
      };
    }
  }

  // Change base price of each and every player in marquee to 2 Cr (200 lakhs)
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].setName === 'Marquee Set 1') {
      entries[i] = { ...entries[i], baseLakhs: 200 };
    }
  }

  // Swap Anshul Kamboj (Set 2) and T. Natarajan (Set 1) keeping each player's base price
  const idxKamboj = entries.findIndex((e) => normalizeName(e.name) === 'anshul kamboj');
  const idxNatarajan = entries.findIndex((e) => normalizeName(e.name) === 't natarajan');
  if (idxKamboj !== -1 && idxNatarajan !== -1) {
    const kamboj = entries[idxKamboj];
    const natarajan = entries[idxNatarajan];
    const setK = kamboj.setName;
    const setN = natarajan.setName;
    entries[idxKamboj] = { ...natarajan, setName: setK };
    entries[idxNatarajan] = { ...kamboj, setName: setN };
  }

  // Move remaining Set 2 players still at 75 L base price into Set 5
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].setName === 'Set 2' && entries[i].baseLakhs === 75) {
      entries[i] = { ...entries[i], setName: 'Set 5' };
    }
  }

  // Everyone in Set 3 except 1.50 Cr players gets 50 L base price
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].setName === 'Set 3' && entries[i].baseLakhs !== 150) {
      entries[i] = { ...entries[i], baseLakhs: 50 };
    }
  }

  // Rename Set 5 -> Set 4 and Set 4 -> Set 5
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].setName === 'Set 4') {
      entries[i] = { ...entries[i], setName: 'Set 5' };
    } else if (entries[i].setName === 'Set 5') {
      entries[i] = { ...entries[i], setName: 'Set 4' };
    }
  }

  // Rename Set 3 -> Set 4 and Set 4 -> Set 3
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].setName === 'Set 3') {
      entries[i] = { ...entries[i], setName: 'Set 4' };
    } else if (entries[i].setName === 'Set 4') {
      entries[i] = { ...entries[i], setName: 'Set 3' };
    }
  }

  // Final post-rename set moves, role overrides, base price & capped updates
  const finalEntryUpdates: Record<
    string,
    {
      setName?: string;
      baseLakhs?: number;
      cappedOverride?: CappedStatus;
      rawRoleOverride?: ParsedListEntry['rawRole'];
      roleOverride?: PlayingRole;
      battingStyleOverride?: string;
      bowlingStyleOverride?: string;
    }
  > = {
    // Move David Miller to Marquee Set 1
    'david miller': { setName: 'Marquee Set 1' },

    // Change Finn Allen to Batter and move to BA1
    'finn allen': { setName: 'BA1', rawRoleOverride: 'Batsman' },

    // Move Matthew Breetzke to BA1
    'matthew breetzke': { setName: 'BA1' },

    // Move Lungisani Ngidi and Mustafizur Rahman to FA1
    'lungisani ngidi': { setName: 'FA1' },
    'mustafizur rahman': { setName: 'FA1' },

    // Update Lhuan-Dre Pretorious as Capped Wicketkeeper Batter in WK1 at 1.50 Cr base
    'lhuan-dre pretorious': {
      setName: 'WK1',
      rawRoleOverride: 'Wicket-Keeper',
      cappedOverride: 'Capped',
      baseLakhs: 150
    },
    // Update Ramakrishna Ghosh as Bowling All-rounder (RHB and RH fast medium)
    'ramakrishna ghosh': {
      rawRoleOverride: 'All-Rounder',
      roleOverride: 'Bowling All-rounder',
      battingStyleOverride: 'Right-hand bat',
      bowlingStyleOverride: 'Right-arm fast-medium'
    },

    // Move Ravi Bishnoi to Set 2
    'ravi bishnoi': { setName: 'Set 2' },

    // Move to Set 4 (Auqib Dar marked Capped at 2.00 Cr base)
    'matheesha pathirana': { setName: 'Set 4' },
    'auqib dar': { setName: 'Set 4', baseLakhs: 200, cappedOverride: 'Capped', roleOverride: 'Bowling All-rounder' },
    'jacob duffy': { setName: 'Set 4' },
    'jason holder': { setName: 'Set 4', roleOverride: 'Bowling All-rounder' },
    'josh inglis': { setName: 'Set 4' },
    'shai hope': { setName: 'Set 4' },
    'tim seifert': { setName: 'Set 4' },
    'cooper connolly': { setName: 'Set 4' },

    // Move to Set 5
    'atharva taide': { setName: 'Set 5' },
    'shivang kumar': { setName: 'Set 5' },
    'mukul choudhary': { setName: 'Set 5' },
    'kartik sharma': { setName: 'Set 5' },
    'ashok sharma': { setName: 'Set 5' },
    'kartik tyagi': { setName: 'Set 5' },
    'vignesh puthur': { setName: 'Set 5' },
    'salil arora': { setName: 'Set 5' },
    'sakib hussain': { setName: 'Set 5' },
    'pvsatyanarayana raju': { setName: 'Set 5' },
    'sahil parakh': { setName: 'Set 5' },

    // Move George Linde, Nathan Smith, and Roston Chase to AL2 (Smith at 1.00 Cr, Chase at 2.00 Cr)
    'george linde': { setName: 'AL2' },
    'nathan smith': { setName: 'AL2', baseLakhs: 100, roleOverride: 'Bowling All-rounder' },
    'roston chase': { setName: 'AL2', baseLakhs: 200 },

    // Requested player pool adjustments (sets, role conversions, batting/bowling styles, and base prices)
    'rovman powell': { setName: 'BA1' },
    'quinton de kock': { setName: 'Set 2', baseLakhs: 200 },
    'ben duckett': { setName: 'BA1', rawRoleOverride: 'Batsman', roleOverride: 'Batter' },
    'xavier bartlett': { setName: 'FA1' },
    'dasun shanaka': { setName: 'AL1', baseLakhs: 200 },
    'michael bracewell': { setName: 'AL1', baseLakhs: 200 },
    'ben dwarshuis': { setName: 'AL1', baseLakhs: 200, roleOverride: 'Bowling All-rounder' },
    'mitchell owen': {
      setName: 'AL1',
      baseLakhs: 100,
      rawRoleOverride: 'All-Rounder',
      roleOverride: 'Batting All-rounder',
      battingStyleOverride: 'Right-hand bat',
      bowlingStyleOverride: 'Right-arm fast-medium'
    },
    'bevon-john jacobs': {
      setName: 'BA1',
      rawRoleOverride: 'Batsman',
      roleOverride: 'Batter',
      baseLakhs: 200
    },
    'shamar joseph': { setName: 'FA1', baseLakhs: 200 },
    'siddharth joon': { setName: 'UWK1' },
    'liam dawson': { setName: 'AL1' },
    'dian forrester': { setName: 'AL1', baseLakhs: 75, roleOverride: 'Batting All-rounder' },
    'jack edwards': { setName: 'AL1', baseLakhs: 75, roleOverride: 'Batting All-rounder' },

    // Additional requested moves and base price updates
    'aiden markram': { setName: 'Set 1' },
    'shivam dube': { setName: 'Set 1' },
    'nicholas pooran': { setName: 'Set 1' },
    'noor ahmad': { setName: 'Set 4' },
    'akeal hosein': { setName: 'Set 3' },
    'joshua tongue': { setName: 'Set 3' },
    'dushmantha chameera': { setName: 'FA2' },
    'nandre burger': { setName: 'FA2' },
    'brydon carse': { setName: 'AL2' },
    'jordan cox': { baseLakhs: 200 },
    'kusal mendis': { baseLakhs: 200 },
    'ashwin hebbar': { setName: 'UBA1', baseLakhs: 30 },
    'uday saharan': { setName: 'UBA1', baseLakhs: 30 },
    'harnoor pannu': { setName: 'UBA1', baseLakhs: 30 },
    'pyla avinash': { setName: 'UBA1', baseLakhs: 30 },
    'wiaan mulder': { setName: 'AL3' },
    'kwena maphaka': { setName: 'FA2', baseLakhs: 75, cappedOverride: 'Capped' },
    'robin minz': { setName: 'UWK1' },

    // Additional requested role updates: Bowling All-rounders
    'corbin bosch': { roleOverride: 'Bowling All-rounder' },
    'jamie overton': { roleOverride: 'Bowling All-rounder' },
    'gus atkinson': { roleOverride: 'Bowling All-rounder' },
    'daniel sams': { roleOverride: 'Bowling All-rounder' },

    // Additional requested role updates: Batting All-rounders
    'suryansh shedge': { roleOverride: 'Batting All-rounder' },
    'arshin kulkarni': { roleOverride: 'Batting All-rounder' },
    'musheer khan': { roleOverride: 'Batting All-rounder' },
    'swapnil singh': { roleOverride: 'Batting All-rounder' },
    'vipraj nigam': { roleOverride: 'Batting All-rounder' },
    'deepak hooda': { roleOverride: 'Batting All-rounder' },
    'mahipal lomror': { roleOverride: 'Batting All-rounder' },
    'prashant veer': { roleOverride: 'Batting All-rounder' },
    'vijay shankar': { roleOverride: 'Batting All-rounder' },
    'kamindu mendis': { roleOverride: 'Batting All-rounder' }
  };

  for (let i = 0; i < entries.length; i++) {
    const norm = normalizeName(entries[i].name);
    if (norm === 'tejasvi singh') {
      entries[i] = { ...entries[i], name: 'Tejasvi Dahiya' };
    }
    const update = finalEntryUpdates[norm];
    if (update) {
      entries[i] = {
        ...entries[i],
        setName: update.setName ?? entries[i].setName,
        baseLakhs: update.baseLakhs ?? entries[i].baseLakhs,
        cappedOverride: update.cappedOverride ?? entries[i].cappedOverride,
        rawRole: update.rawRoleOverride ?? entries[i].rawRole,
        roleOverride: update.roleOverride ?? entries[i].roleOverride,
        battingStyleOverride: update.battingStyleOverride ?? entries[i].battingStyleOverride,
        bowlingStyleOverride: update.bowlingStyleOverride ?? entries[i].bowlingStyleOverride
      };
    }
  }

  // Swap Kamindu Mendis and Roston Chase auction sets keeping each player's own base price intact
  const idxKamindu = entries.findIndex((e) => normalizeName(e.name) === 'kamindu mendis');
  const idxRoston = entries.findIndex((e) => normalizeName(e.name) === 'roston chase');
  if (idxKamindu !== -1 && idxRoston !== -1) {
    const setKamindu = entries[idxKamindu].setName;
    const setRoston = entries[idxRoston].setName;
    entries[idxKamindu] = { ...entries[idxKamindu], setName: setRoston };
    entries[idxRoston] = { ...entries[idxRoston], setName: setKamindu };
  }

  // Swap Azmatullah Omarzai and Venkatesh Iyer auction sets without changing base price
  const idxOmarzai = entries.findIndex((e) => normalizeName(e.name) === 'azmatullah omarzai');
  const idxVenkatesh = entries.findIndex((e) => normalizeName(e.name) === 'venkatesh iyer');
  if (idxOmarzai !== -1 && idxVenkatesh !== -1) {
    const setOmarzai = entries[idxOmarzai].setName;
    const setVenkatesh = entries[idxVenkatesh].setName;
    entries[idxOmarzai] = { ...entries[idxOmarzai], setName: setVenkatesh };
    entries[idxVenkatesh] = { ...entries[idxVenkatesh], setName: setOmarzai };
  }

  const applyLateSetSwaps = variant?.applyLateSetSwaps !== false;
  if (applyLateSetSwaps) {
    // Swap T. Natarajan (1.00 Cr / 100 L base) with Akash Deep (2.00 Cr / 200 L base)
    const idxNatarajanPost = entries.findIndex((e) => normalizeName(e.name) === 't natarajan');
    const idxAkashDeep = entries.findIndex((e) => normalizeName(e.name) === 'akash deep');
    if (idxNatarajanPost !== -1 && idxAkashDeep !== -1) {
      const setNatarajan = entries[idxNatarajanPost].setName;
      const setAkashDeep = entries[idxAkashDeep].setName;
      entries[idxNatarajanPost] = {
        ...entries[idxNatarajanPost],
        setName: setAkashDeep,
        baseLakhs: 100
      };
      entries[idxAkashDeep] = {
        ...entries[idxAkashDeep],
        setName: setNatarajan,
        baseLakhs: 200
      };
    }

    // Replace Jason Holder with Harshal Patel (1.00 Cr / 100 L base) across Set 4 and Set 1
    const idxHolder = entries.findIndex((e) => normalizeName(e.name) === 'jason holder');
    const idxHarshal = entries.findIndex((e) => normalizeName(e.name) === 'harshal patel');
    if (idxHolder !== -1 && idxHarshal !== -1) {
      const setHolder = entries[idxHolder].setName;
      const setHarshal = entries[idxHarshal].setName;
      entries[idxHolder] = {
        ...entries[idxHolder],
        setName: setHarshal
      };
      entries[idxHarshal] = {
        ...entries[idxHarshal],
        setName: setHolder,
        baseLakhs: 100
      };
    }

    // Replace Auqib Dar with Shardul Thakur across Set 4 and Set 1
    const idxAuqib = entries.findIndex((e) => normalizeName(e.name) === 'auqib dar');
    const idxShardul = entries.findIndex((e) => normalizeName(e.name) === 'shardul thakur');
    if (idxAuqib !== -1 && idxShardul !== -1) {
      const setAuqib = entries[idxAuqib].setName;
      const setShardul = entries[idxShardul].setName;
      entries[idxAuqib] = {
        ...entries[idxAuqib],
        setName: setShardul
      };
      entries[idxShardul] = {
        ...entries[idxShardul],
        setName: setAuqib
      };
    }

    // Swap Karun Nair and Sarfaraz Khan auction sets
    const idxKarun = entries.findIndex((e) => normalizeName(e.name) === 'karun nair');
    const idxSarfaraz = entries.findIndex((e) => normalizeName(e.name) === 'sarfaraz khan');
    if (idxKarun !== -1 && idxSarfaraz !== -1) {
      const setKarun = entries[idxKarun].setName;
      const setSarfaraz = entries[idxSarfaraz].setName;
      entries[idxKarun] = { ...entries[idxKarun], setName: setSarfaraz };
      entries[idxSarfaraz] = { ...entries[idxSarfaraz], setName: setKarun };
    }

    // Move Nuwan Thushara, Jaydev Unadkat, Ishant Sharma and Harshal Patel to FA2
    for (let i = 0; i < entries.length; i++) {
      const norm = normalizeName(entries[i].name);
      if (
        norm === 'nuwan thushara' ||
        norm === 'jaydev unadkat' ||
        norm === 'ishant sharma' ||
        norm === 'harshal patel'
      ) {
        entries[i] = { ...entries[i], setName: 'FA2' };
      }
    }
  }

  const mergeSp2Wk2 = variant?.mergeSp2Wk2 !== false;
  let finalSetOrder = setOrder;
  if (mergeSp2Wk2) {
    // Move SP2 players to SP1, WK2 players to WK1
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].setName === 'SP2') {
        entries[i] = { ...entries[i], setName: 'SP1' };
      }
      if (entries[i].setName === 'WK2') {
        entries[i] = { ...entries[i], setName: 'WK1' };
      }
    }
    finalSetOrder = setOrder.filter((s) => s !== 'SP2' && s !== 'WK2');
  }

  const includeRecentAdditions5 = variant?.includeRecentAdditions5 !== false;
  if (includeRecentAdditions5) {
    // Add Narayan Jagadeesan, Sonny Baker, Andries Gous
    if (!entries.some((e) => normalizeName(e.name) === 'narayan jagadeesan')) {
      entries.push({
        setName: 'UWK1',
        originalSetName: 'UWK1',
        name: 'Narayan Jagadeesan',
        rawRole: 'Wicket-Keeper',
        isOS: false,
        baseLakhs: 30,
        cappedOverride: 'Uncapped',
        roleOverride: 'Wicketkeeper Batter',
        battingStyleOverride: 'Right-hand bat',
        bowlingStyleOverride: 'Does not bowl'
      });
    }
    if (!entries.some((e) => normalizeName(e.name) === 'sonny baker')) {
      entries.push({
        setName: 'Set 3',
        originalSetName: 'Set 3',
        name: 'Sonny Baker',
        rawRole: 'Bowler',
        isOS: true,
        baseLakhs: 200,
        cappedOverride: 'Capped',
        roleOverride: 'Fast Bowler',
        battingStyleOverride: 'Right-hand bat',
        bowlingStyleOverride: 'Right-arm fast'
      });
    }
    if (!entries.some((e) => normalizeName(e.name) === 'andries gous')) {
      entries.push({
        setName: 'WK1',
        originalSetName: 'WK1',
        name: 'Andries Gous',
        rawRole: 'Wicket-Keeper',
        isOS: true,
        baseLakhs: 50,
        cappedOverride: 'Capped',
        roleOverride: 'Wicketkeeper Batter',
        battingStyleOverride: 'Right-hand bat',
        bowlingStyleOverride: 'Does not bowl'
      });
    }
    if (!entries.some((e) => normalizeName(e.name) === 'ashwin hebbar')) {
      entries.push({
        setName: 'UBA1',
        originalSetName: 'UBA1',
        name: 'Ashwin Hebbar',
        rawRole: 'Batsman',
        isOS: false,
        baseLakhs: 30,
        cappedOverride: 'Capped',
        roleOverride: 'Batter',
        battingStyleOverride: 'Right-hand bat',
        bowlingStyleOverride: 'Does not bowl'
      });
    }
    if (!entries.some((e) => normalizeName(e.name) === 'uday saharan')) {
      entries.push({
        setName: 'UBA1',
        originalSetName: 'UBA1',
        name: 'Uday Saharan',
        rawRole: 'Batsman',
        isOS: false,
        baseLakhs: 30,
        cappedOverride: 'Uncapped',
        roleOverride: 'Batter',
        battingStyleOverride: 'Right-hand bat',
        bowlingStyleOverride: 'Does not bowl'
      });
    }
  }
  const includeKuldeep = variant?.includeKuldeep !== false;
  if (includeKuldeep && !entries.some((e) => normalizeName(e.name) === 'kuldeep yadav')) {
    entries.push({
      setName: 'Marquee Set 1',
      originalSetName: 'Marquee Set 1',
      name: 'Kuldeep Yadav',
      rawRole: 'Bowler',
      isOS: false,
      baseLakhs: 200,
      cappedOverride: 'Capped',
      roleOverride: 'Spin Bowler',
      battingStyleOverride: 'Left-hand bat',
      bowlingStyleOverride: 'Left-arm wrist spin'
    });
  }

  // Re-bucket entries strictly in finalSetOrder sequence, arranged alphabetically within each set
  const groupedEntries = finalSetOrder.flatMap((setName) =>
    entries
      .filter((entry) => entry.setName === setName)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  );

  return { setOrder: finalSetOrder, entries: groupedEntries };
}

function inferRole(entry: ParsedListEntry): PlayingRole {
  if (entry.roleOverride) return entry.roleOverride;
  const norm = normalizeName(entry.name);
  if (entry.rawRole === 'Batsman') return 'Batter';
  if (entry.rawRole === 'Wicket-Keeper') return 'Wicketkeeper Batter';
  if (entry.rawRole === 'Bowler') {
    if (
      entry.setName.startsWith('SP') ||
      entry.setName.startsWith('USP') ||
      KNOWN_SPINNERS.has(norm)
    ) {
      return 'Spin Bowler';
    }
    return 'Fast Bowler';
  }
  // All-Rounder
  if (
    KNOWN_SPINNERS.has(norm) ||
    entry.setName.startsWith('UAL') && norm.includes('shokeen') ||
    norm.includes('mulani') ||
    norm.includes('kotian') ||
    norm.includes('santner') ||
    norm.includes('dawson') ||
    norm.includes('bracewell') ||
    norm.includes('wellalage') ||
    norm.includes('linde') ||
    norm.includes('chase')
  ) {
    return 'Bowling All-rounder';
  }
  return entry.baseLakhs >= 100 ? 'Batting All-rounder' : 'Bowling All-rounder';
}

function inferTacticalTags(entry: ParsedListEntry, role: PlayingRole): TacticalRoleTag[] {
  const norm = normalizeName(entry.name);
  const tags: TacticalRoleTag[] = [];

  if (KNOWN_OPENERS.has(norm)) tags.push('Opener', 'Top Order');
  if (KNOWN_FINISHERS.has(norm)) tags.push('Finisher');

  if (role === 'Batter' && tags.length === 0) {
    tags.push(entry.baseLakhs >= 75 ? 'Top Order' : 'Middle Order');
    if (entry.setName.startsWith('BA')) tags.push('Middle Order');
  } else if (role === 'Wicketkeeper Batter' && tags.length === 0) {
    tags.push('Middle Order');
  } else if (role === 'Fast Bowler') {
    tags.push('Powerplay Bowler');
    if (entry.baseLakhs >= 75 || entry.setName === 'FA1' || entry.setName === 'FA2') {
      tags.push('Death Bowler');
    }
  } else if (role === 'Spin Bowler') {
    tags.push(norm.includes('mystery') || norm.includes('ghazanfar') || norm.includes('mujeeb') ? 'Mystery Spin' : 'Wrist Spin');
  } else if (role.includes('All-rounder')) {
    if (tags.length === 0) tags.push('Middle Order');
    if (role === 'Bowling All-rounder' && !tags.includes('Finger Spin')) {
      tags.push(KNOWN_SPINNERS.has(norm) ? 'Finger Spin' : 'Powerplay Bowler');
    }
  }
  return tags;
}

function inferAvailabilityAndForm(entry: ParsedListEntry): {
  status: NationalAvailabilityStatus;
  score: number;
  recentForm: number;
} {
  const norm = normalizeName(entry.name);

  if (KNOWN_PARTIAL_AVAILABILITY.has(norm)) {
    return {
      status: 'Partial Availability Risk',
      score: 0.88,
      recentForm: 80
    };
  }
  if (KNOWN_NATIONAL_REGULARS.has(norm)) {
    return {
      status: 'Active National Regular',
      score: 1.03,
      recentForm: entry.baseLakhs >= 150 ? 85 : 81
    };
  }
  const hotYoung =
    norm.includes('vaibhav suryavanshi') ||
    norm.includes('priyansh arya') ||
    norm.includes('ayush mhatre') ||
    norm.includes('urvil patel') ||
    norm.includes('musheer khan') ||
    norm.includes('digvesh rathi') ||
    norm.includes('vipraj nigam');

  if (
    !entry.isOS &&
    entry.cappedOverride !== 'Capped' &&
    (entry.originalSetName.startsWith('U') || entry.originalSetName === 'Set 4')
  ) {
    // Uncapped domestic emerging stars
    return {
      status: 'Uncapped Domestic',
      score: 1.0,
      recentForm: hotYoung ? 86 : 74
    };
  }
  if (!entry.isOS && entry.cappedOverride === 'Capped') {
    return {
      status: 'Active Squad / Fringe',
      score: 1.01,
      recentForm: hotYoung ? 86 : entry.baseLakhs >= 150 ? 81 : 78
    };
  }
  if (entry.isOS) {
    return {
      status: 'Active Squad / Fringe',
      score: 0.97,
      recentForm: entry.baseLakhs >= 150 ? 81 : 76
    };
  }
  return {
    status: 'Active Squad / Fringe',
    score: 0.99,
    recentForm: entry.baseLakhs >= 100 ? 80 : 75
  };
}

function buildCatalogAttributes(
  entry: ParsedListEntry,
  role: PlayingRole,
  tags: TacticalRoleTag[],
  recentForm: number
): PlayerAttributes {
  const tierBoost =
    entry.baseLakhs >= 200
      ? 11
      : entry.baseLakhs >= 100
        ? 7
        : entry.baseLakhs >= 50
          ? 3
          : -2;

  const isBat = role === 'Batter' || role === 'Wicketkeeper Batter';
  const isAll = role === 'Batting All-rounder' || role === 'Bowling All-rounder';
  const styleLower = (entry.bowlingStyleOverride ?? '').toLowerCase();
  const hasSpinSignal =
    tags.includes('Finger Spin') ||
    tags.includes('Wrist Spin') ||
    tags.includes('Mystery Spin') ||
    /offbreak|legbreak|orthodox|wrist|chinaman|spin|slow/.test(styleLower);
  const isPace = role === 'Fast Bowler' || (isAll && !hasSpinSignal);
  const isSpin = role === 'Spin Bowler' || (isAll && hasSpinSignal);

  return {
    powerHitting: isBat ? 76 + tierBoost : isAll ? 73 + tierBoost : 24,
    anchoring: isBat ? 73 + tierBoost : isAll ? 65 + tierBoost : 18,
    finishing: tags.includes('Finisher') ? 79 + tierBoost : isBat ? 68 + tierBoost : 24,
    paceBowling: role === 'Fast Bowler' ? 76 + tierBoost : isAll && isPace ? 69 + tierBoost : 8,
    spinBowling: role === 'Spin Bowler' ? 76 + tierBoost : isAll && isSpin ? 69 + tierBoost : 8,
    deathBowling: tags.includes('Death Bowler') ? 77 + tierBoost : role === 'Fast Bowler' ? 68 + tierBoost : 14,
    fielding: role === 'Wicketkeeper Batter' ? 80 : 75 + Math.max(0, tierBoost),
    experience: entry.baseLakhs >= 150 ? 84 : entry.baseLakhs >= 75 ? 76 : 62,
    consistency: 71 + tierBoost,
    recentForm
  };
}

const { setOrder: MEGA_SET_ORDER, entries: PARSED_MEGA_ENTRIES } = parseMegaAuctionFile();

export const SET_ORDER: AuctionSet[] = MEGA_SET_ORDER;

const BUILT_PROFILES: PlayerProfile[] = [];
const MEGA_ELIGIBILITY: Record<string, SeasonEligibility> = {};

const seenIds = new Set<string>();

PARSED_MEGA_ENTRIES.forEach((entry, index) => {
  const norm = normalizeName(entry.name);
  if (EXCLUDED_NORMALIZED_NAMES.has(norm)) return;

  const verified = VERIFIED_BY_NORM_NAME.get(norm);
  const iccInfo = ICC_T20_RANKINGS_BY_NAME[norm];
  const lastYearForm =
    iccInfo?.lastYearForm ??
    LAST_YEAR_FORM_OVERRIDES[norm] ??
    (verified ? Math.max(60, verified.attributes.recentForm - 1) : 74);
  const customOverride = CUSTOM_FAIR_PRICE_RANGES[norm];
  const isPremium =
    customOverride?.tier1 !== undefined
      ? customOverride.tier1
      : PREMIUM_MARQUEE_NAMES.has(norm) ||
        (iccInfo !== undefined && iccInfo.rank <= 3 && lastYearForm >= 93);
  const defaultCapped: CappedStatus =
    entry.originalSetName.startsWith('U') || entry.originalSetName === 'Set 4'
      ? 'Uncapped'
      : 'Capped';
  const cappedStatus: CappedStatus =
    entry.cappedOverride ?? verified?.cappedStatus ?? defaultCapped;

  if (verified) {
    if (seenIds.has(verified.id)) return;
    seenIds.add(verified.id);

    const base = nullStats();
    const correction = PLAYER_PROFILE_CORRECTIONS[verified.id];
    const enrichment = PLAYER_CAREER_ENRICHMENT[verified.id];
    const resolvedDob = enrichment?.dateOfBirth ?? null;
    const resolvedAge = calculateAgeFromDob(resolvedDob) ?? correction?.age ?? verified.age;
    const profile: PlayerProfile = {
      id: verified.id,
      name: entry.name,
      nationality: entry.isOS ? 'Overseas' : 'Indian',
      isOverseas: entry.isOS,
      dateOfBirth: resolvedDob,
      age: resolvedAge,
      iplFranchiseHistory:
        enrichment && enrichment.profileAuditStatus !== 'REVIEW_REQUIRED'
          ? enrichment.iplFranchiseHistory
          : verified.iplFranchiseHistory,
      iplFranchiseStints: enrichment?.iplFranchiseStints ?? [],
      role: correction?.role ?? entry.roleOverride ?? verified.role,
      tacticalTags: correction?.tacticalTags ?? verified.tacticalTags,
      battingStyle: correction?.battingStyle ?? verified.battingStyle,
      bowlingStyle: correction?.bowlingStyle ?? verified.bowlingStyle,
      defaultBasePriceLakhs: entry.baseLakhs,
      dataOrigin: 'VERIFIED_PROFILE',
      dataNote:
        'Verified cricketer profile & career IPL baseline stats. Unrecorded split metrics remain Unavailable.',
      nationalTeamStatus: verified.nationalTeamStatus,
      nationalAvailabilityScore: verified.nationalAvailabilityScore,
      iccT20Rank: iccInfo?.rank ?? null,
      iccT20Category: iccInfo?.category ?? null,
      lastYearForm,
      isPremiumMarqueeTier: isPremium,
      customFairPriceMinLakhs: customOverride?.minLakhs ?? null,
      customFairPriceMaxLakhs: customOverride?.maxLakhs ?? null,
      stats: { ...base, ...verified.stats },
      formatStats: enrichment?.formatStats ?? null,
      profileAuditStatus: enrichment?.profileAuditStatus ?? 'REVIEW_REQUIRED',
      recentPerformance: verified.recentPerformance,
      attributes: correction?.attributes ?? verified.attributes
    };
    BUILT_PROFILES.push(profile);

    MEGA_ELIGIBILITY[profile.id] = {
      seasonId: 'MEGA_AUCTION',
      playerId: profile.id,
      isEligible: true,
      cappedStatus,
      auctionSet: entry.setName,
      basePriceLakhs: entry.baseLakhs,
      priorFranchise: verified.priorFranchise,
      eligibilityNote: `Listed in ${entry.setName} at ${entry.baseLakhs >= 100 ? `₹${(entry.baseLakhs / 100).toFixed(2)} Cr` : `₹${entry.baseLakhs} L`} base.`
    };

    return;
  }

  // Non-verified catalog entry from Mock_list_acfe5d4d.txt — keep career stats null (Unavailable)
  const id = `cat_${String(index + 1).padStart(3, '0')}`;
  seenIds.add(id);
  const correction = PLAYER_PROFILE_CORRECTIONS[id];
  const baseRole = inferRole(entry);
  const baseTags = inferTacticalTags(entry, baseRole);
  const avail = inferAvailabilityAndForm(entry);
  const role = correction?.role ?? baseRole;
  const tags = correction?.tacticalTags ?? baseTags;
  const fallbackBowlingStyle =
    entry.bowlingStyleOverride ??
    (role === 'Fast Bowler'
      ? 'Right-arm fast-medium'
      : role === 'Spin Bowler'
        ? 'Legbreak / Offbreak'
        : role.includes('All-rounder')
          ? 'All-round bowling'
          : 'Does not bowl');

  const enrichment = PLAYER_CAREER_ENRICHMENT[id];
  const resolvedDob = enrichment?.dateOfBirth ?? null;
  const resolvedAge = calculateAgeFromDob(resolvedDob) ?? correction?.age ?? null;

  const profile: PlayerProfile = {
    id,
    name: entry.name,
    nationality: entry.isOS ? 'Overseas' : 'Indian',
    isOverseas: entry.isOS,
    dateOfBirth: resolvedDob,
    age: resolvedAge,
    iplFranchiseHistory: enrichment?.iplFranchiseHistory ?? [],
    iplFranchiseStints: enrichment?.iplFranchiseStints ?? [],
    role,
    tacticalTags: tags,
    battingStyle: correction?.battingStyle ?? entry.battingStyleOverride ?? 'Right-hand bat',
    bowlingStyle: correction?.bowlingStyle ?? fallbackBowlingStyle,
    defaultBasePriceLakhs: entry.baseLakhs,
    dataOrigin: 'CATALOG_ENTRY',
    dataNote: enrichment?.formatStats
      ? 'Multi-format career statistics and verified IPL appearance history loaded.'
      : 'Auction list player entry (unrecorded career splits remain Unavailable).',
    nationalTeamStatus: avail.status,
    nationalAvailabilityScore: avail.score,
    iccT20Rank: iccInfo?.rank ?? null,
    iccT20Category: iccInfo?.category ?? null,
    lastYearForm: iccInfo?.lastYearForm ?? avail.recentForm,
    isPremiumMarqueeTier: isPremium,
    customFairPriceMinLakhs: customOverride?.minLakhs ?? null,
    customFairPriceMaxLakhs: customOverride?.maxLakhs ?? null,
    stats: nullStats(),
    formatStats: enrichment?.formatStats ?? null,
    profileAuditStatus: enrichment?.profileAuditStatus ?? 'REVIEW_REQUIRED',
    recentPerformance: `${avail.status} · ${entry.setName} pool evaluation driven by form & availability rating.`,
    attributes: correction?.attributes ?? buildCatalogAttributes(entry, role, tags, avail.recentForm)
  };
  BUILT_PROFILES.push(profile);

  MEGA_ELIGIBILITY[id] = {
    seasonId: 'MEGA_AUCTION',
    playerId: id,
    isEligible: true,
    cappedStatus,
    auctionSet: entry.setName,
    basePriceLakhs: entry.baseLakhs,
    priorFranchise: null,
    eligibilityNote: `Listed in ${entry.setName} at ${entry.baseLakhs >= 100 ? `₹${(entry.baseLakhs / 100).toFixed(2)} Cr` : `₹${entry.baseLakhs} L`} base.`
  };

});

// Ensure WK2 is in SET_ORDER below AL2, and move target players to WK2
const al2Index = SET_ORDER.indexOf('AL2');
if (al2Index !== -1 && !SET_ORDER.includes('WK2')) {
  SET_ORDER.splice(al2Index + 1, 0, 'WK2');
}

// Ensure Set 6 is in SET_ORDER immediately before UBA2
const uba2Index = SET_ORDER.indexOf('UBA2');
if (uba2Index !== -1 && !SET_ORDER.includes('Set 6')) {
  SET_ORDER.splice(uba2Index, 0, 'Set 6');
}

const wk2TargetNames = new Set([
  'devon conway',
  'matthew breetzke',
  'kusal mendis',
  'connor esterhuizen',
  'kusal perera',
  'benjamin mcdermott'
]);
for (const profile of BUILT_PROFILES) {
  const norm = normalizeName(profile.name);
  if (wk2TargetNames.has(norm) && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'WK2';
    if (norm === 'connor esterhuizen') {
      profile.defaultBasePriceLakhs = 50;
      MEGA_ELIGIBILITY[profile.id].basePriceLakhs = 50;
      MEGA_ELIGIBILITY[profile.id].cappedStatus = 'Capped';
    }
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in WK2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'siddharth joon' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'salil arora' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UWK1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UWK1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'tejasvi dahiya' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'ravi singh' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UWK1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UWK1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'jayant yadav' && MEGA_ELIGIBILITY[profile.id]) {
    profile.defaultBasePriceLakhs = 30;
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'USP4';
    MEGA_ELIGIBILITY[profile.id].basePriceLakhs = 30;
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = 'Listed in USP4 at ₹30 L base.';
  } else if (norm === 'jacob bethell' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'cooper connolly' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'ashwin hebbar' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'tripurana vijay' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'tristan stubbs' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'josh inglis' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'shai hope' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'ajay mandal' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL3';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL3 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'raj angad bawa' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'mahipal lomror' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'prashant veer' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'uday saharan' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UBA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UBA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'abhinav tejrana' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'bailapudi yeswanth' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'swapnil singh' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'USP2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in USP2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'edhen tom' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UFA3';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UFA3 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'abhinandan singh' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UFA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UFA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'yudhvir charak' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UFA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UFA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'jhathavedh subramanyan' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'USP1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in USP1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'tom curran' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'AL1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in AL1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (
    (norm === 'gerald coetzee' || norm === 'lockie ferguson' || norm === 'matt henry') &&
    MEGA_ELIGIBILITY[profile.id]
  ) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'shivam mavi' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA3';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA3 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'navdeep saini' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'brijesh sharma' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UFA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UFA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if ((norm === 'vansh bedi' || norm === 'ruchit ahir') && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UWK2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UWK2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'ricky bhui' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UBA2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UBA2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'rahul buddhi' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
    profile.recentPerformance =
      'Hyderabad left-handed middle-order batter / right-arm off-break bowler (SMAT: 19M, 336R, SR 128.24) · IPL squad member: MI (2022).';
  } else if (norm === 'kunal chandela' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
    profile.recentPerformance =
      'Uttarakhand (ex-Delhi) right-handed middle-order batter / part-time right-arm medium (T20: 33M, 890R, Avg 30.69, SR 134.85, 6x50; FC: 52M, 2,929R).';
  } else if ((norm === 'kartik sharma' || norm === 'anuj rawat') && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UWK1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UWK1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'azmatullah omarzai' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'joshua tongue' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'william orourke' && MEGA_ELIGIBILITY[profile.id]) {
    profile.name = "William O'Rourke";
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'lungisani ngidi' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 3';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 3 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'fazalhaq farooqi' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA3';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA3 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if ((norm === 'brydon carse' || norm === 'sean abbott') && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA4';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA4 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'prince yadav' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'auqib dar' && MEGA_ELIGIBILITY[profile.id]) {
    profile.name = 'Auqib Nabi';
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'sushant mishra' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UFA2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UFA2 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'onkar tarmale' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UFA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UFA1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'hritik shokeen' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'rajvardhan hangargekar' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL3';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL3 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'khilan patel' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'sanvir singh' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL6';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL6 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (
    (norm === 'vihaan malhotra' || norm === 'kanishk chouhan' || norm === 'krish bhagat') &&
    MEGA_ELIGIBILITY[profile.id]
  ) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UAL1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in UAL1 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if (norm === 'kartik chadha' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'USP1';
    MEGA_ELIGIBILITY[profile.id].basePriceLakhs = 30;
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = 'Listed in USP1 at ₹30 L base.';
  } else if (norm === 'saqib mahmood' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'FA5';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in FA5 at ${
      profile.defaultBasePriceLakhs >= 100
        ? `₹${(profile.defaultBasePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${profile.defaultBasePriceLakhs} L`
    } base.`;
  } else if ((norm === 'manan vohra' || norm === 'salman nizar') && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UBA1';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = 'Listed in UBA1 at ₹30 L base.';
    if (norm === 'salman nizar') {
      profile.recentPerformance =
        'Kerala left-handed middle-order batter (domestic debut 2015) · UBA1 pool evaluation driven by form & availability rating.';
    }
  } else if (
    (norm === 'anmolpreet singh' ||
      norm === 'harnoor pannu' ||
      norm === 'aarya desai' ||
      norm === 'pyla avinash') &&
    MEGA_ELIGIBILITY[profile.id]
  ) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UBA2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = 'Listed in UBA2 at ₹30 L base.';
  } else if (norm === 'tushar raheja' && MEGA_ELIGIBILITY[profile.id]) {
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'UWK2';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = 'Listed in UWK2 at ₹30 L base.';
  }
}

// Dedicated Set 6 pass (runs after earlier per-player set overrides so Navdeep Saini, Shivam Mavi, etc. are not shadowed).
const SET_6_TARGET_IDS = new Set([
  'cat_183', // Karun Nair
  'cat_185', // Prithvi Shaw
  'cat_191', // Deepak Hooda
  'cat_344', // Navdeep Saini
  'p_natarajan', // T. Natarajan
  'p_rahul_chahar', // Rahul Chahar
  'cat_263', // Mayank Agarwal (renamed from Mayank Agarawal)
  'p_tripathi', // Rahul Tripathi
  'cat_280', // Chetan Sakariya
  'p_harshal', // Harshal Patel
  'cat_285', // Kuldeep Sen
  'cat_217', // Shivam Mavi
  'cat_399', // Sandeep Warrier
  'p_nitish_rana' // Nitish Rana
]);
for (const profile of BUILT_PROFILES) {
  if (profile.id === 'cat_263') {
    profile.name = 'Mayank Agarwal';
  }
  if (SET_6_TARGET_IDS.has(profile.id) && MEGA_ELIGIBILITY[profile.id]) {
    let baseLakhs = MEGA_ELIGIBILITY[profile.id].basePriceLakhs;
    if (baseLakhs === 75) {
      baseLakhs = 50;
      profile.defaultBasePriceLakhs = 50;
      MEGA_ELIGIBILITY[profile.id].basePriceLakhs = 50;
    }
    MEGA_ELIGIBILITY[profile.id].auctionSet = 'Set 6';
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in Set 6 at ${
      baseLakhs >= 100
        ? `₹${(baseLakhs / 100).toFixed(2)} Cr`
        : `₹${baseLakhs} L`
    } base.`;
  }
  if (profile.id === 'cat_216' && MEGA_ELIGIBILITY[profile.id]) {
    profile.defaultBasePriceLakhs = 75;
    MEGA_ELIGIBILITY[profile.id].basePriceLakhs = 75;
    MEGA_ELIGIBILITY[profile.id].eligibilityNote = `Listed in ${MEGA_ELIGIBILITY[profile.id].auctionSet} at ₹75 L base.`;
  }
}

if (!seenIds.has('p_sdnv_prasad')) {
  seenIds.add('p_sdnv_prasad');
  const sdnvDob = '2003-01-11';
  BUILT_PROFILES.push({
    id: 'p_sdnv_prasad',
    name: 'SDNV Prasad',
    nationality: 'Indian',
    isOverseas: false,
    dateOfBirth: sdnvDob,
    age: calculateAgeFromDob(sdnvDob),
    iplFranchiseHistory: [],
    iplFranchiseStints: [],
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Does not bowl',
    defaultBasePriceLakhs: 30,
    dataOrigin: 'CATALOG_ENTRY',
    dataNote: 'Auction list player entry (unrecorded career splits remain Unavailable).',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    iccT20Rank: null,
    iccT20Category: null,
    lastYearForm: 74,
    isPremiumMarqueeTier: false,
    customFairPriceMinLakhs: null,
    customFairPriceMaxLakhs: null,
    stats: nullStats(),
    formatStats: null,
    profileAuditStatus: 'VERIFIED',
    recentPerformance: 'Uncapped Domestic · UWK1 pool evaluation driven by form & availability rating.',
    attributes: {
      powerHitting: 74,
      anchoring: 71,
      finishing: 66,
      paceBowling: 5,
      spinBowling: 5,
      deathBowling: 5,
      fielding: 80,
      experience: 62,
      consistency: 69,
      recentForm: 74
    }
  });
  MEGA_ELIGIBILITY['p_sdnv_prasad'] = {
    seasonId: 'MEGA_AUCTION',
    playerId: 'p_sdnv_prasad',
    isEligible: true,
    cappedStatus: 'Uncapped',
    auctionSet: 'UWK1',
    basePriceLakhs: 30,
    priorFranchise: null,
    eligibilityNote: 'Listed in UWK1 at ₹30 L base.'
  };
}

const ADDED_DOMESTIC_BATCH_PLAYERS: Array<{
  id: string;
  name: string;
  dob: string;
  auctionSet: AuctionSet;
  role: PlayingRole;
  tacticalTags: PlayerProfile['tacticalTags'];
  battingStyle: string;
  bowlingStyle: string;
  iplFranchiseHistory?: FranchiseCode[];
  iplFranchiseStints?: PlayerProfile['iplFranchiseStints'];
  attributes: PlayerProfile['attributes'];
  lastYearForm: number;
  recentPerformance: string;
}> = [
  {
    id: 'p_deepesh_devendran',
    name: 'Deepesh Devendran',
    dob: '2008-01-04',
    auctionSet: 'UFA2',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    lastYearForm: 74,
    recentPerformance: 'India U-19 and Tamil Nadu right-arm fast-medium bowler.',
    attributes: {
      powerHitting: 24,
      anchoring: 18,
      finishing: 24,
      paceBowling: 74,
      spinBowling: 5,
      deathBowling: 66,
      fielding: 75,
      experience: 60,
      consistency: 68,
      recentForm: 74
    }
  },
  {
    id: 'p_arzan_nagwaswalla',
    name: 'Arzan Nagwaswalla',
    dob: '1997-10-17',
    auctionSet: 'UFA2',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Swing Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    lastYearForm: 74,
    recentPerformance: 'Gujarat and India A left-arm fast-medium domestic pacer.',
    attributes: {
      powerHitting: 24,
      anchoring: 18,
      finishing: 24,
      paceBowling: 75,
      spinBowling: 5,
      deathBowling: 66,
      fielding: 75,
      experience: 72,
      consistency: 72,
      recentForm: 74
    }
  },
  {
    id: 'p_yash_rathod',
    name: 'Yash Rathod',
    dob: '2000-05-16',
    auctionSet: 'UBA1',
    role: 'Batter',
    tacticalTags: ['Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Slow left-arm orthodox',
    lastYearForm: 76,
    recentPerformance: 'Vidarbha and India A left-handed middle-order batter.',
    attributes: {
      powerHitting: 74,
      anchoring: 76,
      finishing: 66,
      paceBowling: 5,
      spinBowling: 12,
      deathBowling: 5,
      fielding: 76,
      experience: 68,
      consistency: 74,
      recentForm: 76
    }
  },
  {
    id: 'p_shaik_rasheed',
    name: 'Shaik Rasheed',
    dob: '2004-09-24',
    auctionSet: 'UBA1',
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    iplFranchiseHistory: ['CSK'],
    iplFranchiseStints: [
      {
        franchiseCode: 'CSK',
        franchiseName: 'Chennai Super Kings',
        seasons: [2025],
        matches: 5,
        isCurrent: true
      }
    ],
    lastYearForm: 74,
    recentPerformance: 'Andhra and U-19 World Cup winning top-order batter with CSK IPL appearances.',
    attributes: {
      powerHitting: 72,
      anchoring: 75,
      finishing: 62,
      paceBowling: 5,
      spinBowling: 12,
      deathBowling: 5,
      fielding: 78,
      experience: 64,
      consistency: 71,
      recentForm: 74
    }
  },
  {
    id: 'p_aaryavir_sehwag',
    name: 'Aaryavir Sehwag',
    dob: '2007-10-19',
    auctionSet: 'UBA1',
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    lastYearForm: 72,
    recentPerformance: 'Delhi and India U-19 right-handed opening batter.',
    attributes: {
      powerHitting: 74,
      anchoring: 68,
      finishing: 60,
      paceBowling: 5,
      spinBowling: 10,
      deathBowling: 5,
      fielding: 76,
      experience: 58,
      consistency: 66,
      recentForm: 72
    }
  },
  {
    id: 'p_mohit_ulva',
    name: 'Mohit Ulva',
    dob: '2007-11-30',
    auctionSet: 'UAL3',
    role: 'Bowling All-rounder',
    tacticalTags: ['Middle Order', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    lastYearForm: 74,
    recentPerformance: 'Saurashtra and India U-19 right-arm medium-fast bowling all-rounder.',
    attributes: {
      powerHitting: 70,
      anchoring: 62,
      finishing: 48,
      paceBowling: 67,
      spinBowling: 5,
      deathBowling: 54,
      fielding: 75,
      experience: 60,
      consistency: 68,
      recentForm: 74
    }
  },
  {
    id: 'p_aryan_juyal',
    name: 'Aryan Juyal',
    dob: '2001-11-11',
    auctionSet: 'UWK1',
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    iplFranchiseHistory: ['MI', 'LSG'],
    iplFranchiseStints: [
      {
        franchiseCode: 'MI',
        franchiseName: 'Mumbai Indians',
        seasons: [2022],
        matches: 0
      },
      {
        franchiseCode: 'LSG',
        franchiseName: 'Lucknow Super Giants',
        seasons: [2025, 2026],
        matches: 0,
        isCurrent: true
      }
    ],
    lastYearForm: 78,
    recentPerformance:
      'Uttar Pradesh wicketkeeper-batter (T20: 30M, 706R, Avg 30.70, SR 130.98, 6x50; List A Avg 51.36; FC Avg 45.77) · IPL squad member: MI (2022), LSG (2025–26).',
    attributes: {
      powerHitting: 76,
      anchoring: 78,
      finishing: 66,
      paceBowling: 5,
      spinBowling: 5,
      deathBowling: 5,
      fielding: 82,
      experience: 72,
      consistency: 74,
      recentForm: 78
    }
  },
  {
    id: 'p_nikin_jose',
    name: 'Nikin Jose',
    dob: '2000-08-21',
    auctionSet: 'UBA3',
    role: 'Batter',
    tacticalTags: ['Top Order', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    lastYearForm: 75,
    recentPerformance:
      'Karnataka and India A right-handed top/middle-order batter (FC: 25M, 1,094R, Avg 33.15; List A: 31M, 996R, Avg 41.50; Maharaja T20 2026: 358R, Avg 35.80, SR 145.53).',
    attributes: {
      powerHitting: 72,
      anchoring: 77,
      finishing: 64,
      paceBowling: 5,
      spinBowling: 18,
      deathBowling: 5,
      fielding: 78,
      experience: 72,
      consistency: 75,
      recentForm: 75
    }
  },
  {
    id: 'p_balasubramaniam_sachin',
    name: 'Balasubramaniam Sachin',
    dob: '2003-08-30',
    auctionSet: 'UBA3',
    role: 'Batter',
    tacticalTags: ['Top Order', 'Middle Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    lastYearForm: 76,
    recentPerformance:
      'Tamil Nadu and Lyca Kovai Kings (TNPL) left-handed top/middle-order batter (TNPL 2026: 9M, 428R, Avg 53.50, SR 161.50; SMAT Avg 40.83, SR 144.12).',
    attributes: {
      powerHitting: 76,
      anchoring: 76,
      finishing: 66,
      paceBowling: 5,
      spinBowling: 12,
      deathBowling: 5,
      fielding: 77,
      experience: 68,
      consistency: 74,
      recentForm: 76
    }
  },
  {
    id: 'p_karthik_b_nair',
    name: 'Karthik B Nair',
    dob: '1996-08-04',
    auctionSet: 'USP2',
    role: 'Spin Bowler',
    tacticalTags: ['Wrist Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    lastYearForm: 74,
    recentPerformance:
      'Kerala right-arm leg-break bowler (SMAT: 10M, 13W, Avg 25.08, Econ 8.43; KCL Kochi Blue Tigers: 10M, 10W, BBI 3/21).',
    attributes: {
      powerHitting: 38,
      anchoring: 28,
      finishing: 36,
      paceBowling: 5,
      spinBowling: 74,
      deathBowling: 58,
      fielding: 75,
      experience: 68,
      consistency: 70,
      recentForm: 74
    }
  }
];

for (const added of ADDED_DOMESTIC_BATCH_PLAYERS) {
  if (seenIds.has(added.id)) continue;
  seenIds.add(added.id);
  BUILT_PROFILES.push({
    id: added.id,
    name: added.name,
    nationality: 'Indian',
    isOverseas: false,
    dateOfBirth: added.dob,
    age: calculateAgeFromDob(added.dob),
    iplFranchiseHistory: added.iplFranchiseHistory ?? [],
    iplFranchiseStints: added.iplFranchiseStints ?? [],
    role: added.role,
    tacticalTags: added.tacticalTags,
    battingStyle: added.battingStyle,
    bowlingStyle: added.bowlingStyle,
    defaultBasePriceLakhs: 30,
    dataOrigin: 'CATALOG_ENTRY',
    dataNote: 'Auction list player entry (unrecorded career splits remain Unavailable).',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    iccT20Rank: null,
    iccT20Category: null,
    lastYearForm: added.lastYearForm,
    isPremiumMarqueeTier: false,
    customFairPriceMinLakhs: null,
    customFairPriceMaxLakhs: null,
    stats: nullStats(),
    formatStats: null,
    profileAuditStatus: 'VERIFIED',
    recentPerformance: added.recentPerformance,
    attributes: added.attributes
  });
  MEGA_ELIGIBILITY[added.id] = {
    seasonId: 'MEGA_AUCTION',
    playerId: added.id,
    isEligible: true,
    cappedStatus: 'Uncapped',
    auctionSet: added.auctionSet,
    basePriceLakhs: 30,
    priorFranchise: null,
    eligibilityNote: `Listed in ${added.auctionSet} at ₹30 L base.`
  };
}

const ADDED_DOMESTIC_UWK2_KEEPERS: Array<{
  id: string;
  name: string;
  dob: string;
  tacticalTags: PlayerProfile['tacticalTags'];
  battingStyle: string;
  bowlingStyle: string;
  attributes: PlayerProfile['attributes'];
  recentPerformance: string;
}> = [
  {
    id: 'p_baba_indrajith',
    name: 'Baba Indrajith',
    dob: '1994-07-08',
    tacticalTags: ['Middle Order', 'Top Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm legbreak',
    recentPerformance: 'Experienced Tamil Nadu top/middle-order wicketkeeper-batter with prior KKR IPL stint.',
    attributes: {
      powerHitting: 72,
      anchoring: 76,
      finishing: 66,
      paceBowling: 5,
      spinBowling: 12,
      deathBowling: 5,
      fielding: 82,
      experience: 76,
      consistency: 74,
      recentForm: 74
    }
  },
  {
    id: 'p_dinesh_bana',
    name: 'Dinesh Bana',
    dob: '2004-12-15',
    tacticalTags: ['Finisher', 'Middle Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    recentPerformance: 'Explosive Haryana domestic and U-19 World Cup winning wicketkeeper-finisher.',
    attributes: {
      powerHitting: 76,
      anchoring: 68,
      finishing: 74,
      paceBowling: 5,
      spinBowling: 10,
      deathBowling: 5,
      fielding: 80,
      experience: 62,
      consistency: 69,
      recentForm: 74
    }
  }
];

for (const keeper of ADDED_DOMESTIC_UWK2_KEEPERS) {
  if (seenIds.has(keeper.id)) continue;
  seenIds.add(keeper.id);
  const enrichment = PLAYER_CAREER_ENRICHMENT[keeper.id];
  const resolvedDob = enrichment?.dateOfBirth ?? keeper.dob;
  BUILT_PROFILES.push({
    id: keeper.id,
    name: keeper.name,
    nationality: 'Indian',
    isOverseas: false,
    dateOfBirth: resolvedDob,
    age: calculateAgeFromDob(resolvedDob),
    iplFranchiseHistory: enrichment?.iplFranchiseHistory ?? [],
    iplFranchiseStints: enrichment?.iplFranchiseStints ?? [],
    role: 'Wicketkeeper Batter',
    tacticalTags: keeper.tacticalTags,
    battingStyle: keeper.battingStyle,
    bowlingStyle: keeper.bowlingStyle,
    defaultBasePriceLakhs: 30,
    dataOrigin: 'CATALOG_ENTRY',
    dataNote: enrichment?.formatStats
      ? 'Multi-format career statistics and verified IPL appearance history loaded.'
      : 'Auction list player entry (unrecorded career splits remain Unavailable).',
    nationalTeamStatus: 'Uncapped Domestic',
    nationalAvailabilityScore: 1.0,
    iccT20Rank: null,
    iccT20Category: null,
    lastYearForm: 74,
    isPremiumMarqueeTier: false,
    customFairPriceMinLakhs: null,
    customFairPriceMaxLakhs: null,
    stats: nullStats(),
    formatStats: enrichment?.formatStats ?? null,
    profileAuditStatus: enrichment?.profileAuditStatus ?? 'VERIFIED',
    recentPerformance: keeper.recentPerformance,
    attributes: keeper.attributes
  });
  MEGA_ELIGIBILITY[keeper.id] = {
    seasonId: 'MEGA_AUCTION',
    playerId: keeper.id,
    isEligible: true,
    cappedStatus: 'Uncapped',
    auctionSet: 'UWK2',
    basePriceLakhs: 30,
    priorFranchise: null,
    eligibilityNote: 'Listed in UWK2 at ₹30 L base.'
  };
}

const ADDED_OVERSEAS_PLAYERS: Array<{
  id: string;
  name: string;
  role: PlayerProfile['role'];
  tacticalTags: PlayerProfile['tacticalTags'];
  battingStyle: string;
  bowlingStyle: string;
  auctionSet: AuctionSet;
  basePriceLakhs: number;
  cappedStatus?: 'Capped' | 'Uncapped';
  nationalTeamStatus: PlayerProfile['nationalTeamStatus'];
  nationalAvailabilityScore: number;
  lastYearForm: number;
  recentPerformance?: string;
  attributes: PlayerProfile['attributes'];
}> = [
  {
    id: 'p_blessing_muzarabani',
    name: 'Blessing Muzarabani',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'FA1',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 79,
    attributes: {
      powerHitting: 24,
      anchoring: 18,
      finishing: 24,
      paceBowling: 82,
      spinBowling: 5,
      deathBowling: 79,
      fielding: 76,
      experience: 80,
      consistency: 77,
      recentForm: 79
    }
  },
  {
    id: 'p_james_coles',
    name: 'James Coles',
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finger Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm orthodox',
    auctionSet: 'AL2',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.99,
    lastYearForm: 77,
    attributes: {
      powerHitting: 78,
      anchoring: 73,
      finishing: 72,
      paceBowling: 5,
      spinBowling: 71,
      deathBowling: 22,
      fielding: 79,
      experience: 68,
      consistency: 74,
      recentForm: 77
    }
  },
  {
    id: 'p_keshav_maharaj',
    name: 'Keshav Maharaj',
    role: 'Spin Bowler',
    tacticalTags: ['Finger Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm orthodox',
    auctionSet: 'SP1',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 81,
    attributes: {
      powerHitting: 32,
      anchoring: 26,
      finishing: 28,
      paceBowling: 5,
      spinBowling: 84,
      deathBowling: 55,
      fielding: 79,
      experience: 87,
      consistency: 82,
      recentForm: 81
    }
  },
  {
    id: 'p_paul_walter',
    name: 'Paul Walter',
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm medium-fast',
    auctionSet: 'UAL1',
    basePriceLakhs: 50,
    cappedStatus: 'Uncapped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.98,
    lastYearForm: 78,
    attributes: {
      powerHitting: 80,
      anchoring: 72,
      finishing: 78,
      paceBowling: 75,
      spinBowling: 5,
      deathBowling: 62,
      fielding: 78,
      experience: 84,
      consistency: 76,
      recentForm: 78
    }
  },
  {
    id: 'p_jj_basson',
    name: 'JJ Basson',
    role: 'Bowling All-rounder',
    tacticalTags: ['Powerplay Bowler', 'Finisher'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    auctionSet: 'UAL2',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.96,
    lastYearForm: 75,
    attributes: {
      powerHitting: 66,
      anchoring: 62,
      finishing: 64,
      paceBowling: 76,
      spinBowling: 5,
      deathBowling: 68,
      fielding: 76,
      experience: 58,
      consistency: 70,
      recentForm: 75
    }
  },
  {
    id: 'p_jakeem_pollard',
    name: 'Jakeem Pollard',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Swing Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    auctionSet: 'UFA2',
    basePriceLakhs: 30,
    cappedStatus: 'Uncapped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.96,
    lastYearForm: 75,
    attributes: {
      powerHitting: 24,
      anchoring: 18,
      finishing: 24,
      paceBowling: 76,
      spinBowling: 5,
      deathBowling: 68,
      fielding: 75,
      experience: 58,
      consistency: 71,
      recentForm: 75
    }
  },
  {
    id: 'p_ottneil_baartman',
    name: 'Ottneil Baartman',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'FA1',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 83,
    attributes: {
      powerHitting: 24,
      anchoring: 20,
      finishing: 24,
      paceBowling: 84,
      spinBowling: 5,
      deathBowling: 85,
      fielding: 77,
      experience: 83,
      consistency: 82,
      recentForm: 83
    }
  },
  {
    id: 'p_ben_stokes',
    name: 'Ben Stokes',
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finisher', 'Captaincy'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'Marquee Set 1',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 0.98,
    lastYearForm: 84,
    recentPerformance:
      'England captain & Marquee pace all-rounder (IPL: 45M, 935R @ SR 133.95, 28W, BBI 3/15, 2017 MVP; T20I: 43M, 585R, 26W; ODI: 114M, 3463R, 74W; Test: 122M, 7273R, 252W).',
    attributes: {
      powerHitting: 88,
      anchoring: 83,
      finishing: 88,
      paceBowling: 79,
      spinBowling: 5,
      deathBowling: 70,
      fielding: 91,
      experience: 93,
      consistency: 83,
      recentForm: 84
    }
  },
  {
    id: 'p_bas_de_leede',
    name: 'Bas de Leede',
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'AL1',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 79,
    attributes: {
      powerHitting: 77,
      anchoring: 74,
      finishing: 76,
      paceBowling: 77,
      spinBowling: 5,
      deathBowling: 70,
      fielding: 82,
      experience: 80,
      consistency: 77,
      recentForm: 79
    }
  },
  {
    id: 'p_lorcan_tucker',
    name: 'Lorcan Tucker',
    role: 'Wicketkeeper Batter',
    tacticalTags: ['Middle Order', 'Top Order'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Does not bowl',
    auctionSet: 'WK1',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 79,
    attributes: {
      powerHitting: 77,
      anchoring: 76,
      finishing: 73,
      paceBowling: 5,
      spinBowling: 5,
      deathBowling: 5,
      fielding: 86,
      experience: 84,
      consistency: 77,
      recentForm: 79
    }
  },
  {
    id: 'p_gerhard_erasmus',
    name: 'Gerhard Erasmus',
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Finger Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    auctionSet: 'AL2',
    basePriceLakhs: 50,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 80,
    attributes: {
      powerHitting: 79,
      anchoring: 78,
      finishing: 75,
      paceBowling: 5,
      spinBowling: 75,
      deathBowling: 58,
      fielding: 83,
      experience: 85,
      consistency: 80,
      recentForm: 80
    }
  },
  {
    id: 'p_aaron_hardie',
    name: 'Aaron Hardie',
    role: 'Batting All-rounder',
    tacticalTags: ['Middle Order', 'Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm medium-fast',
    auctionSet: 'AL2',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 80,
    attributes: {
      powerHitting: 81,
      anchoring: 76,
      finishing: 77,
      paceBowling: 76,
      spinBowling: 5,
      deathBowling: 65,
      fielding: 83,
      experience: 81,
      consistency: 79,
      recentForm: 80
    }
  },
  {
    id: 'p_mustafizur_rahman',
    name: 'Mustafizur Rahman',
    role: 'Fast Bowler',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Left-arm fast-medium',
    auctionSet: 'FA1',
    basePriceLakhs: 100,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Partial Availability Risk',
    nationalAvailabilityScore: 0.88,
    lastYearForm: 84,
    attributes: {
      powerHitting: 20,
      anchoring: 16,
      finishing: 20,
      paceBowling: 86,
      spinBowling: 5,
      deathBowling: 89,
      fielding: 80,
      experience: 90,
      consistency: 84,
      recentForm: 84
    }
  },
  {
    id: 'p_taskin_ahmed',
    name: 'Taskin Ahmed',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm fast',
    auctionSet: 'FA3',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Partial Availability Risk',
    nationalAvailabilityScore: 0.88,
    lastYearForm: 81,
    attributes: {
      powerHitting: 28,
      anchoring: 22,
      finishing: 26,
      paceBowling: 84,
      spinBowling: 5,
      deathBowling: 81,
      fielding: 78,
      experience: 85,
      consistency: 79,
      recentForm: 81
    }
  },
  {
    id: 'p_keemo_paul',
    name: 'Keemo Paul',
    role: 'Bowling All-rounder',
    tacticalTags: ['Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'AL2',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.94,
    lastYearForm: 79,
    attributes: {
      powerHitting: 72,
      anchoring: 62,
      finishing: 74,
      paceBowling: 81,
      spinBowling: 5,
      deathBowling: 79,
      fielding: 82,
      experience: 82,
      consistency: 76,
      recentForm: 79
    }
  },
  {
    id: 'p_mahli_beardman',
    name: 'Mahli Beardman',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'FA1',
    basePriceLakhs: 200,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.94,
    lastYearForm: 81,
    attributes: {
      powerHitting: 24,
      anchoring: 18,
      finishing: 22,
      paceBowling: 84,
      spinBowling: 5,
      deathBowling: 79,
      fielding: 78,
      experience: 72,
      consistency: 78,
      recentForm: 81
    }
  },
  {
    id: 'p_jordan_hermann',
    name: 'Jordan Hermann',
    role: 'Batter',
    tacticalTags: ['Opener', 'Top Order'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    auctionSet: 'BA1',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.94,
    lastYearForm: 80,
    attributes: {
      powerHitting: 81,
      anchoring: 82,
      finishing: 72,
      paceBowling: 5,
      spinBowling: 18,
      deathBowling: 5,
      fielding: 82,
      experience: 76,
      consistency: 80,
      recentForm: 80
    }
  },
  {
    id: 'p_lance_morris',
    name: 'Lance Morris',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm fast',
    auctionSet: 'FA3',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.94,
    lastYearForm: 81,
    recentPerformance:
      'Australia express right-arm fast bowler (ODI: 3M, 4W, Avg 24.00, Econ 4.68, BBI 2/13; T20/BBL: 35M, 40W, Avg 22.95, BBI 5/24) · Perth Scorchers.',
    attributes: {
      powerHitting: 20,
      anchoring: 16,
      finishing: 20,
      paceBowling: 84,
      spinBowling: 5,
      deathBowling: 82,
      fielding: 78,
      experience: 76,
      consistency: 78,
      recentForm: 81
    }
  },
  {
    id: 'p_jayden_seales',
    name: 'Jayden Seales',
    role: 'Fast Bowler',
    tacticalTags: ['Powerplay Bowler', 'Death Bowler'],
    battingStyle: 'Left-hand bat',
    bowlingStyle: 'Right-arm fast-medium',
    auctionSet: 'FA2',
    basePriceLakhs: 150,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active National Regular',
    nationalAvailabilityScore: 1.0,
    lastYearForm: 81,
    recentPerformance:
      'West Indies frontline right-arm fast-medium bowler (Test: 32M, 113W, Avg 26.14, BBI 6/61; ODI: 36M, 48W, BBI 6/18; T20I: 9M, 7W).',
    attributes: {
      powerHitting: 20,
      anchoring: 16,
      finishing: 20,
      paceBowling: 84,
      spinBowling: 5,
      deathBowling: 84,
      fielding: 78,
      experience: 82,
      consistency: 79,
      recentForm: 81
    }
  },
  {
    id: 'p_chris_green',
    name: 'Chris Green',
    role: 'Bowling All-rounder',
    tacticalTags: ['Powerplay Bowler', 'Finger Spin'],
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Right-arm offbreak',
    auctionSet: 'AL3',
    basePriceLakhs: 75,
    cappedStatus: 'Capped',
    nationalTeamStatus: 'Active Squad / Fringe',
    nationalAvailabilityScore: 0.94,
    lastYearForm: 76,
    recentPerformance:
      'Australia off-break bowling all-rounder (BBL/Sydney Thunder: 123M+, 88W, Econ 7.27, 906R @ SR 134.6; T20I: 1M; IPL: 1M for KKR 2020).',
    attributes: {
      powerHitting: 72,
      anchoring: 64,
      finishing: 66,
      paceBowling: 5,
      spinBowling: 75,
      deathBowling: 62,
      fielding: 84,
      experience: 84,
      consistency: 76,
      recentForm: 76
    }
  }
];

for (const added of ADDED_OVERSEAS_PLAYERS) {
  if (seenIds.has(added.id)) continue;
  seenIds.add(added.id);
  const enrichment = PLAYER_CAREER_ENRICHMENT[added.id];
  const customOverride = CUSTOM_FAIR_PRICE_RANGES[normalizeName(added.name)];
  const resolvedDob = enrichment?.dateOfBirth ?? null;
  BUILT_PROFILES.push({
    id: added.id,
    name: added.name,
    nationality: 'Overseas',
    isOverseas: true,
    dateOfBirth: resolvedDob,
    age: calculateAgeFromDob(resolvedDob),
    iplFranchiseHistory: enrichment?.iplFranchiseHistory ?? [],
    iplFranchiseStints: enrichment?.iplFranchiseStints ?? [],
    role: added.role,
    tacticalTags: added.tacticalTags,
    battingStyle: added.battingStyle,
    bowlingStyle: added.bowlingStyle,
    defaultBasePriceLakhs: added.basePriceLakhs,
    dataOrigin: 'CATALOG_ENTRY',
    dataNote: enrichment?.formatStats
      ? 'Multi-format career statistics and verified IPL appearance history loaded.'
      : 'Auction list player entry (unrecorded career splits remain Unavailable).',
    nationalTeamStatus: added.nationalTeamStatus,
    nationalAvailabilityScore: added.nationalAvailabilityScore,
    iccT20Rank: null,
    iccT20Category: null,
    lastYearForm: added.lastYearForm,
    isPremiumMarqueeTier: customOverride?.tier1 ?? false,
    customFairPriceMinLakhs: customOverride?.minLakhs ?? null,
    customFairPriceMaxLakhs: customOverride?.maxLakhs ?? null,
    stats: nullStats(),
    formatStats: enrichment?.formatStats ?? null,
    profileAuditStatus: enrichment?.profileAuditStatus ?? 'VERIFIED',
    recentPerformance:
      added.recentPerformance ??
      `${added.nationalTeamStatus} · ${added.auctionSet} pool evaluation driven by form & availability rating.`,
    attributes: added.attributes
  });
  MEGA_ELIGIBILITY[added.id] = {
    seasonId: 'MEGA_AUCTION',
    playerId: added.id,
    isEligible: true,
    cappedStatus: added.cappedStatus ?? 'Capped',
    auctionSet: added.auctionSet,
    basePriceLakhs: added.basePriceLakhs,
    priorFranchise: null,
    eligibilityNote: `Listed in ${added.auctionSet} at ${
      added.basePriceLakhs >= 100
        ? `₹${(added.basePriceLakhs / 100).toFixed(2)} Cr`
        : `₹${added.basePriceLakhs} L`
    } base.`
  };
}

// Remove Zak Foulkes (cat_278) after index-based cat_### ID assignment so no other cat_### IDs shift.
// Retain his profile reference strictly for historical catalog candidate reconstruction.
const REMOVED_ZAK_FOULKES_PROFILE: PlayerProfile | null =
  BUILT_PROFILES.find((p) => p.id === 'cat_278') ?? null;
const REMOVED_ZAK_FOULKES_SET = MEGA_ELIGIBILITY['cat_278']?.auctionSet ?? 'AL2';
if (REMOVED_ZAK_FOULKES_PROFILE) {
  const zakIdx = BUILT_PROFILES.indexOf(REMOVED_ZAK_FOULKES_PROFILE);
  if (zakIdx !== -1) BUILT_PROFILES.splice(zakIdx, 1);
  delete MEGA_ELIGIBILITY['cat_278'];
}

// Remove Ishant Sharma (cat_283) after index-based cat_### ID assignment so no other cat_### IDs shift.
// Retain his profile reference strictly for historical catalog candidate reconstruction.
const REMOVED_ISHANT_SHARMA_PROFILE: PlayerProfile | null =
  BUILT_PROFILES.find((p) => p.id === 'cat_283') ?? null;
const REMOVED_ISHANT_SHARMA_SET = MEGA_ELIGIBILITY['cat_283']?.auctionSet ?? 'FA2';
if (REMOVED_ISHANT_SHARMA_PROFILE) {
  const ishantIdx = BUILT_PROFILES.indexOf(REMOVED_ISHANT_SHARMA_PROFILE);
  if (ishantIdx !== -1) BUILT_PROFILES.splice(ishantIdx, 1);
  delete MEGA_ELIGIBILITY['cat_283'];
}

// Remove Umesh Yadav (cat_291) after index-based cat_### ID assignment so no other cat_### IDs shift.
// Retain his profile reference strictly for historical catalog candidate reconstruction.
const REMOVED_UMESH_YADAV_PROFILE: PlayerProfile | null =
  BUILT_PROFILES.find((p) => p.id === 'cat_291') ?? null;
const REMOVED_UMESH_YADAV_SET = MEGA_ELIGIBILITY['cat_291']?.auctionSet ?? 'FA2';
if (REMOVED_UMESH_YADAV_PROFILE) {
  const umeshIdx = BUILT_PROFILES.indexOf(REMOVED_UMESH_YADAV_PROFILE);
  if (umeshIdx !== -1) BUILT_PROFILES.splice(umeshIdx, 1);
  delete MEGA_ELIGIBILITY['cat_291'];
}

// Remove Sunil Narine (p_narine) after index-based cat_### ID assignment so no other IDs shift.
// Retain his profile reference strictly for historical catalog candidate reconstruction.
const REMOVED_SUNIL_NARINE_PROFILE: PlayerProfile | null =
  BUILT_PROFILES.find((p) => p.id === 'p_narine') ?? null;
const REMOVED_SUNIL_NARINE_SET = MEGA_ELIGIBILITY['p_narine']?.auctionSet ?? 'Marquee Set 1';
if (REMOVED_SUNIL_NARINE_PROFILE) {
  const narineIdx = BUILT_PROFILES.indexOf(REMOVED_SUNIL_NARINE_PROFILE);
  if (narineIdx !== -1) BUILT_PROFILES.splice(narineIdx, 1);
  delete MEGA_ELIGIBILITY['p_narine'];
}

const setOrderIndex = new Map<string, number>(SET_ORDER.map((s, idx) => [s, idx]));
BUILT_PROFILES.sort((a, b) => {
  const setA = setOrderIndex.get(MEGA_ELIGIBILITY[a.id]?.auctionSet ?? '') ?? Number.MAX_SAFE_INTEGER;
  const setB = setOrderIndex.get(MEGA_ELIGIBILITY[b.id]?.auctionSet ?? '') ?? Number.MAX_SAFE_INTEGER;
  if (setA !== setB) return setA - setB;
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
});

export const PLAYER_PROFILES: PlayerProfile[] = BUILT_PROFILES;

export const SEASON_ELIGIBILITY_TABLE: Record<AuctionMode, Record<string, SeasonEligibility>> = {
  MEGA_AUCTION: MEGA_ELIGIBILITY
};

export const PLAYER_BY_ID: Record<string, PlayerProfile> = Object.fromEntries(
  PLAYER_PROFILES.map((p) => [p.id, p])
);

export function getCatalogPlayersForMode(
  mode: AuctionMode = 'MEGA_AUCTION'
): Omit<AuctionPlayer, 'fairMarketValueLakhs' | 'salaryCapLakhs' | 'urgentSalaryCapLakhs'>[] {
  const eligMap = SEASON_ELIGIBILITY_TABLE[mode] ?? MEGA_ELIGIBILITY;
  return PLAYER_PROFILES.filter((p) => eligMap[p.id]?.isEligible).map((p) => ({
    ...p,
    eligibility: eligMap[p.id]
  }));
}

export interface HistoricalCatalogCandidate {
  key: string;
  totalPlayers: number;
  totalSets: number;
  setOrder: AuctionSet[];
  playerIds: string[];
  normNameById: Map<string, string>;
  displayNameById: Map<string, string>;
  idByNormName: Map<string, string>;
}

function buildHistoricalCandidate(
  key: string,
  variant: CatalogVariantOptions
): HistoricalCatalogCandidate {
  const { setOrder, entries } = parseMegaAuctionFile(variant);
  const candidateSeen = new Set<string>();
  const playerIds: string[] = [];
  const normNameById = new Map<string, string>();
  const displayNameById = new Map<string, string>();
  const idByNormName = new Map<string, string>();

  entries.forEach((entry, index) => {
    const norm = normalizeName(entry.name);
    if (isExcludedForVariant(norm, variant)) return;
    const verified = VERIFIED_BY_NORM_NAME.get(norm);
    const id = verified ? verified.id : `cat_${String(index + 1).padStart(3, '0')}`;
    if (candidateSeen.has(id)) return;
    candidateSeen.add(id);
    playerIds.push(id);
    normNameById.set(id, norm);
    displayNameById.set(id, entry.name);
    idByNormName.set(norm, id);
  });

  return {
    key,
    totalPlayers: playerIds.length,
    totalSets: setOrder.length,
    setOrder,
    playerIds,
    normNameById,
    displayNameById,
    idByNormName
  };
}

let cachedHistoricalCandidates: HistoricalCatalogCandidate[] | null = null;

export function getHistoricalCatalogCandidates(): HistoricalCatalogCandidate[] {
  if (cachedHistoricalCandidates) {
    return cachedHistoricalCandidates;
  }

  const dedup = new Map<string, HistoricalCatalogCandidate>();
  const register = (key: string, variant: CatalogVariantOptions) => {
    const candidate = buildHistoricalCandidate(key, variant);
    const fingerprint = `${candidate.setOrder.join(',')}||${candidate.playerIds.join(',')}`;
    if (!dedup.has(fingerprint)) {
      dedup.set(fingerprint, candidate);
    }
  };

  // Combinatorial grid covering pre/post Mitchell Marsh, Liam Livingstone, Kuldeep, Rishad, Mustafizur, late swaps, and SP2/WK2 merge
  for (const includeMitchellMarsh of [true, false]) {
    for (const includeLiamLivingstone of [true, false]) {
      for (const mergeSp2Wk2 of [false, true]) {
        for (const applyLateSetSwaps of [false, true]) {
          for (const includeKuldeep of [false, true]) {
            for (const includeRishadHossain of [false, true]) {
              for (const includeMustafizur of [false, true]) {
                register(
                  `marsh=${includeMitchellMarsh},livingstone=${includeLiamLivingstone},merge=${mergeSp2Wk2},swaps=${applyLateSetSwaps},kuldeep=${includeKuldeep},rishad=${includeRishadHossain},fizz=${includeMustafizur}`,
                  {
                    includeMitchellMarsh,
                    includeLiamLivingstone,
                    mergeSp2Wk2,
                    applyLateSetSwaps,
                    includeKuldeep,
                    includeRishadHossain,
                    includeMustafizur,
                    includeRecentAdditions5: true
                  }
                );
              }
            }
          }
        }
      }
    }
  }

  // Earlier baseline milestones before the 5 added players & before Bangladesh/Bharat/Jansen exclusions
  register('pre-additions-with-rishad-48s', {
    includeMitchellMarsh: true,
    includeLiamLivingstone: true,
    mergeSp2Wk2: false,
    applyLateSetSwaps: false,
    includeKuldeep: false,
    includeRecentAdditions5: false,
    includeRishadHossain: true,
    includeMustafizur: true
  });
  register('pre-additions-no-bangladesh-exclusions-48s', {
    includeMitchellMarsh: true,
    includeLiamLivingstone: true,
    mergeSp2Wk2: false,
    applyLateSetSwaps: false,
    includeKuldeep: false,
    includeRecentAdditions5: false,
    includeRishadHossain: true,
    includeMustafizur: true,
    includeOtherBangladeshPacers: true
  });
  register('raw-txt-plus-set5-48s', {
    includeMitchellMarsh: true,
    includeLiamLivingstone: true,
    mergeSp2Wk2: false,
    applyLateSetSwaps: false,
    includeKuldeep: false,
    includeRecentAdditions5: false,
    includeRishadHossain: true,
    includeMustafizur: true,
    includeOtherBangladeshPacers: true,
    includeKsBharat: true,
    includeMarcoJansen: true
  });
  register('with-all-exclusions-off-and-all-additions-48s', {
    includeMitchellMarsh: true,
    includeLiamLivingstone: true,
    mergeSp2Wk2: false,
    applyLateSetSwaps: true,
    includeKuldeep: true,
    includeRecentAdditions5: true,
    includeRishadHossain: true,
    includeMustafizur: true,
    includeOtherBangladeshPacers: true,
    includeKsBharat: true
  });

  const addedTrioIds = new Set(['p_blessing_muzarabani', 'p_james_coles', 'p_keshav_maharaj']);
  const addedLatestOverseasIds = new Set(['p_paul_walter', 'p_jj_basson', 'p_jakeem_pollard']);
  const addedBaartmanIds = new Set(['p_ottneil_baartman']);
  const addedBenStokesIds = new Set(['p_ben_stokes']);
  const addedUwk2KeepersIds = new Set(['p_baba_indrajith', 'p_dinesh_bana']);
  const addedAssociateTrioIds = new Set(['p_bas_de_leede', 'p_lorcan_tucker', 'p_gerhard_erasmus']);
  const addedAaronHardieIds = new Set(['p_aaron_hardie']);
  const addedBangladeshPacersIds = new Set(['p_mustafizur_rahman', 'p_taskin_ahmed']);
  const addedKeemoBeardmanHermannIds = new Set([
    'p_keemo_paul',
    'p_mahli_beardman',
    'p_jordan_hermann'
  ]);
  const addedDomesticBatchIds = new Set([
    ...ADDED_DOMESTIC_BATCH_PLAYERS.map((p) => p.id),
    'p_lance_morris',
    'p_jayden_seales',
    'p_chris_green'
  ]);
  const HISTORICAL_SET_ORDER: AuctionSet[] = SET_ORDER.filter((s) => s !== 'Set 6');
  const PRE_SET_6_PLAYER_SETS: Record<string, string> = {
    cat_291: REMOVED_UMESH_YADAV_SET,
    p_narine: REMOVED_SUNIL_NARINE_SET,
    cat_183: 'BA1',
    cat_185: 'BA1',
    cat_191: 'AL1',
    cat_344: 'FA1',
    p_natarajan: 'FA1',
    p_rahul_chahar: 'SP1',
    cat_263: 'BA2',
    p_tripathi: 'BA2',
    cat_280: 'FA2',
    p_harshal: 'FA2',
    cat_285: 'FA2',
    cat_217: 'FA3',
    cat_399: 'FA4',
    p_nitish_rana: 'Set 3'
  };
  const getPreSet6Set = (p: PlayerProfile): string =>
    PRE_SET_6_PLAYER_SETS[p.id] ?? MEGA_ELIGIBILITY[p.id]?.auctionSet ?? '';

  const historicalBaseProfiles: PlayerProfile[] = [
    ...PLAYER_PROFILES.filter((p) => !addedDomesticBatchIds.has(p.id)),
    ...(REMOVED_ZAK_FOULKES_PROFILE ? [REMOVED_ZAK_FOULKES_PROFILE] : []),
    ...(REMOVED_ISHANT_SHARMA_PROFILE ? [REMOVED_ISHANT_SHARMA_PROFILE] : []),
    ...(REMOVED_UMESH_YADAV_PROFILE ? [REMOVED_UMESH_YADAV_PROFILE] : []),
    ...(REMOVED_SUNIL_NARINE_PROFILE ? [REMOVED_SUNIL_NARINE_PROFILE] : [])
  ];

  const getPreDomesticBatchSet = (p: PlayerProfile): string => {
    if (p.id === 'cat_328') return 'USP2';
    if (p.id === 'cat_290') return 'FA2';
    if (p.id === 'cat_249') return 'UWK1';
    if (p.id === 'cat_352' || p.id === 'cat_313') return 'UBA3';
    if (p.id === 'cat_297' || p.id === 'cat_300') return 'UBA2';
    if (
      p.id === 'cat_230' ||
      p.id === 'cat_232' ||
      p.id === 'cat_227' ||
      p.id === 'cat_233'
    ) {
      return 'UBA1';
    }
    return getPreSet6Set(p);
  };

  const getPreIshantBatchUpdateSet = (p: PlayerProfile): string => {
    if (p.id === 'cat_283') return REMOVED_ISHANT_SHARMA_SET;
    if (p.id === 'cat_255') return 'UFA1';
    if (p.id === 'cat_320') return 'UFA2';
    if (p.id === 'cat_357') return 'UAL3';
    if (p.id === 'cat_240') return 'UAL1';
    if (p.id === 'cat_464') return 'UAL6';
    if (p.id === 'cat_241') return 'UAL1';
    if (p.id === 'cat_469') return 'UAL6';
    if (p.id === 'cat_483') return 'UAL7';
    if (p.id === 'cat_502') return 'UAL9';
    return getPreDomesticBatchSet(p);
  };

  const getPrePrinceAuqibSwapSet = (p: PlayerProfile): string => {
    if (p.id === 'cat_080') return 'Set 2';
    if (p.id === 'cat_045') return 'Set 1';
    if (p.id === 'cat_278') return REMOVED_ZAK_FOULKES_SET;
    return getPreIshantBatchUpdateSet(p);
  };

  const getPreOrourkeTongueSwapSet = (p: PlayerProfile): string => {
    if (p.id === 'cat_292') return 'FA2';
    if (p.id === 'cat_090') return 'FA1';
    return getPrePrinceAuqibSwapSet(p);
  };

  const getPreCarseAbbottFa4Set = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'brydon carse' || norm === 'sean abbott') return 'AL2';
    return getPreOrourkeTongueSwapSet(p);
  };

  const getPreBangladeshPacersMoveSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'fazalhaq farooqi') return 'FA1';
    return getPreCarseAbbottFa4Set(p);
  };

  const getPreAssociateTrioMoveSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'azmatullah omarzai') return 'AL1';
    if (norm === 'joshua tongue') return 'Set 3';
    if (norm === 'lungisani ngidi') return 'FA1';
    if (norm === 'uday saharan') return 'UAL1';
    return getPreBangladeshPacersMoveSet(p);
  };

  const getPreUwk2KeepersMoveSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'vansh bedi' || norm === 'ruchit ahir') return 'UWK1';
    if (norm === 'ricky bhui' || norm === 'rahul buddhi') return 'UWK2';
    if (norm === 'kartik sharma' || norm === 'anuj rawat') return 'Set 5';
    return getPreAssociateTrioMoveSet(p);
  };

  const getPreBrijeshMoveSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'brijesh sharma') return 'UFA6';
    return getPreUwk2KeepersMoveSet(p);
  };

  const getPreBaartmanMovesSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'jhathavedh subramanyan') return 'USP3';
    if (norm === 'tom curran') return 'AL3';
    if (norm === 'gerald coetzee' || norm === 'lockie ferguson' || norm === 'matt henry') return 'FA1';
    if (norm === 'shivam mavi') return 'FA1';
    if (norm === 'navdeep saini') return 'FA3';
    return getPreBrijeshMoveSet(p);
  };

  const getPreLatestMovesSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'bailapudi yeswanth') return 'USP2';
    if (norm === 'swapnil singh') return 'Set 5';
    if (norm === 'edhen tom') return 'UAL1';
    if (norm === 'ajay mandal') return 'UAL1';
    if (norm === 'abhinandan singh') return 'Set 5';
    if (norm === 'yudhvir charak') return 'Set 5';
    return getPreBaartmanMovesSet(p);
  };

  const getPreAllrounderSwapsSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'ajay mandal') return 'Set 5';
    if (norm === 'raj angad bawa') return 'Set 5';
    if (norm === 'mahipal lomror') return 'UAL1';
    if (norm === 'prashant veer') return 'UAL1';
    if (norm === 'uday saharan') return 'UBA1';
    if (norm === 'abhinav tejrana') return 'UBA1';
    return getPreLatestMovesSet(p);
  };

  const getPreSwapsSet = (p: PlayerProfile): string => {
    const norm = normalizeName(p.name);
    if (norm === 'jayant yadav') return 'Set 4';
    if (norm === 'jacob bethell') return 'Set 2';
    if (norm === 'cooper connolly') return 'Set 4';
    if (norm === 'ashwin hebbar') return 'UBA1';
    if (norm === 'tripurana vijay') return 'Set 5';
    return getPreAllrounderSwapsSet(p);
  };

  // 516p-47s (WK2 below AL2 + Siddharth Joon in Set 5, prior to adding SDNV Prasad, Salil/Tejasvi swap, Ravi Singh move, overseas trio, and later set moves)
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const pre516Profiles = historicalBaseProfiles.filter(
      (p) =>
        p.id !== 'p_sdnv_prasad' &&
        !addedTrioIds.has(p.id) &&
        !addedLatestOverseasIds.has(p.id) &&
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const getSet = (p: PlayerProfile) => {
        const norm = normalizeName(p.name);
        if (norm === 'salil arora') return 'Set 5';
        if (norm === 'tejasvi dahiya') return 'UWK1';
        if (norm === 'ravi singh') return 'UWK2';
        return getPreSwapsSet(p);
      };
      const setA = setIdx.get(getSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of pre516Profiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-sdnv-prasad-516p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 517p-47s prior to moving Ravi Singh from UWK2 to UWK1, adding overseas trio, and later set moves
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preRaviUwk1Profiles = historicalBaseProfiles.filter(
      (p) =>
        !addedTrioIds.has(p.id) &&
        !addedLatestOverseasIds.has(p.id) &&
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const getSet = (p: PlayerProfile) => {
        const norm = normalizeName(p.name);
        if (norm === 'ravi singh') return 'UWK2';
        return getPreSwapsSet(p);
      };
      const setA = setIdx.get(getSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preRaviUwk1Profiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-ravi-singh-uwk1-517p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 517p-47s prior to adding Blessing Muzarabani, James Coles, Keshav Maharaj, and later set moves
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preOverseasTrioProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedTrioIds.has(p.id) &&
        !addedLatestOverseasIds.has(p.id) &&
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreSwapsSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreSwapsSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preOverseasTrioProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-overseas-trio-517p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 520p-47s prior to Jayant Yadav, Bethell/Connolly swap, Ashwin Hebbar, and Tripurana Vijay moves
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preSetMovesProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedLatestOverseasIds.has(p.id) &&
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreSwapsSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreSwapsSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preSetMovesProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-set-moves-520p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 520p-47s prior to Ajay Mandal/Raj Angad Bawa <-> Mahipal Lomror/Prashant Veer swap, Uday Saharan, and Abhinav Tejrana moves
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preAllrounderSwapsProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedLatestOverseasIds.has(p.id) &&
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreAllrounderSwapsSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreAllrounderSwapsSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preAllrounderSwapsProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-allrounder-swaps-520p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 520p-47s prior to Bailapudi/Swapnil/Edhen/Ajay/Abhinandan/Yudhvir moves and Walter/Basson/Pollard additions
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preLatestMovesProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedLatestOverseasIds.has(p.id) &&
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreLatestMovesSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreLatestMovesSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preLatestMovesProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-latest-moves-520p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 523p-47s prior to Subramanyan/Curran/Coetzee/Ferguson/Henry/Mavi/Saini moves and Ottneil Baartman addition
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preBaartmanProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedBaartmanIds.has(p.id) &&
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreBaartmanMovesSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreBaartmanMovesSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preBaartmanProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-baartman-523p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 524p-47s prior to Brijesh Sharma move from UFA6 to UFA1 (and prior to Ben Stokes addition)
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preBrijeshProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreBrijeshMoveSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreBrijeshMoveSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preBrijeshProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-brijesh-ufa1-524p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 524p-47s prior to Ben Stokes addition in Marquee Set 1
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preBenStokesProfiles = historicalBaseProfiles.filter(
      (p) =>
        !addedBenStokesIds.has(p.id) &&
        !addedUwk2KeepersIds.has(p.id) &&
        !addedAssociateTrioIds.has(p.id) &&
        !addedAaronHardieIds.has(p.id) &&
        !addedBangladeshPacersIds.has(p.id) &&
        !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreUwk2KeepersMoveSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreUwk2KeepersMoveSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preBenStokesProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-ben-stokes-524p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 525p-47s prior to UWK2 keeper additions (Baba Indrajith, Dinesh Bana) and Bedi/Ahir/Bhui/Buddhi/Sharma/Rawat moves
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preUwk2KeepersProfiles = historicalBaseProfiles.filter(
      (p) => !addedUwk2KeepersIds.has(p.id) && !addedAssociateTrioIds.has(p.id) && !addedAaronHardieIds.has(p.id) && !addedBangladeshPacersIds.has(p.id) && !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreUwk2KeepersMoveSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreUwk2KeepersMoveSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preUwk2KeepersProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-uwk2-keepers-525p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 527p-47s prior to Bas de Leede, Lorcan Tucker, Gerhard Erasmus additions and Omarzai/Tongue/Ngidi/Saharan updates
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preAssociateTrioProfiles = historicalBaseProfiles.filter(
      (p) => !addedAssociateTrioIds.has(p.id) && !addedAaronHardieIds.has(p.id) && !addedBangladeshPacersIds.has(p.id) && !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreAssociateTrioMoveSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreAssociateTrioMoveSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preAssociateTrioProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-associate-trio-527p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 530p-47s prior to Aaron Hardie addition in AL2
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preAaronHardieProfiles = historicalBaseProfiles.filter(
      (p) => !addedAaronHardieIds.has(p.id) && !addedBangladeshPacersIds.has(p.id) && !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreBangladeshPacersMoveSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreBangladeshPacersMoveSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preAaronHardieProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-aaron-hardie-530p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 531p-47s prior to Mustafizur Rahman & Taskin Ahmed additions and Mustafizur <-> Farooqi swap
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preBangladeshPacersProfiles = historicalBaseProfiles.filter(
      (p) => !addedBangladeshPacersIds.has(p.id) && !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const setA = setIdx.get(getPreBangladeshPacersMoveSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreBangladeshPacersMoveSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preBangladeshPacersProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-bangladesh-pacers-531p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 533p-47s prior to removing Zak Foulkes and adding Keemo Paul, Mahli Beardman, and Jordan Hermann
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preKeemoBeardmanHermannProfiles = historicalBaseProfiles.filter(
      (p) => !addedKeemoBeardmanHermannIds.has(p.id)
    ).sort((a, b) => {
      const getSet = (p: PlayerProfile) => getPreCarseAbbottFa4Set(p);
      const setA = setIdx.get(getSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preKeemoBeardmanHermannProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-keemo-beardman-hermann-533p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 535p-47s prior to moving Brydon Carse and Sean Abbott from AL2 to FA4
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preCarseAbbottProfiles = PLAYER_PROFILES.filter((p) => !addedDomesticBatchIds.has(p.id)).sort((a, b) => {
      const setA = setIdx.get(getPreCarseAbbottFa4Set(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreCarseAbbottFa4Set(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preCarseAbbottProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-carse-abbott-fa4-535p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 535p-47s prior to renaming William Orourke -> William O'Rourke and swapping with Joshua Tongue
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preOrourkeTongueProfiles = PLAYER_PROFILES.filter((p) => !addedDomesticBatchIds.has(p.id)).sort((a, b) => {
      const setA = setIdx.get(getPreOrourkeTongueSwapSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreOrourkeTongueSwapSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      const nameA = a.id === 'cat_292' ? 'William Orourke' : a.name;
      const nameB = b.id === 'cat_292' ? 'William Orourke' : b.name;
      return nameA.localeCompare(nameB, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preOrourkeTongueProfiles) {
      const displayName = p.id === 'cat_292' ? 'William Orourke' : p.name;
      const norm = normalizeName(displayName);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, displayName);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-orourke-tongue-swap-535p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 535p-47s prior to renaming Auqib Dar -> Auqib Nabi and swapping with Prince Yadav
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const prePrinceAuqibProfiles = PLAYER_PROFILES.filter((p) => !addedDomesticBatchIds.has(p.id)).sort((a, b) => {
      const setA = setIdx.get(getPrePrinceAuqibSwapSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPrePrinceAuqibSwapSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      const nameA = a.id === 'cat_045' ? 'Auqib Dar' : a.name;
      const nameB = b.id === 'cat_045' ? 'Auqib Dar' : b.name;
      return nameA.localeCompare(nameB, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of prePrinceAuqibProfiles) {
      const displayName = p.id === 'cat_045' ? 'Auqib Dar' : p.name;
      const norm = normalizeName(displayName);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, displayName);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-prince-auqib-swap-535p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 535p-47s prior to removing Ishant Sharma and applying UFA/UAL swaps & UAL2 moves
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preIshantBatchProfiles = [
      ...PLAYER_PROFILES.filter((p) => !addedDomesticBatchIds.has(p.id)),
      ...(REMOVED_ISHANT_SHARMA_PROFILE ? [REMOVED_ISHANT_SHARMA_PROFILE] : []),
      ...(REMOVED_UMESH_YADAV_PROFILE ? [REMOVED_UMESH_YADAV_PROFILE] : []),
      ...(REMOVED_SUNIL_NARINE_PROFILE ? [REMOVED_SUNIL_NARINE_PROFILE] : [])
    ].sort((a, b) => {
      const setA = setIdx.get(getPreIshantBatchUpdateSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreIshantBatchUpdateSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preIshantBatchProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-ishant-batch-update-535p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 534p-47s prior to moving Kartik Chadha to USP1 and adding 6 domestic players at 30L
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preDomesticBatchProfiles = [
      ...PLAYER_PROFILES.filter((p) => !addedDomesticBatchIds.has(p.id)),
      ...(REMOVED_UMESH_YADAV_PROFILE ? [REMOVED_UMESH_YADAV_PROFILE] : []),
      ...(REMOVED_SUNIL_NARINE_PROFILE ? [REMOVED_SUNIL_NARINE_PROFILE] : [])
    ].sort((a, b) => {
      const setA = setIdx.get(getPreDomesticBatchSet(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreDomesticBatchSet(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preDomesticBatchProfiles) {
      const norm = normalizeName(p.name);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, p.name);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-domestic-batch-534p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  // 545p-47s prior to removing Umesh Yadav, renaming Mayank Agarawal -> Mayank Agarwal, and adding Set 6
  {
    const setIdx = new Map<string, number>(HISTORICAL_SET_ORDER.map((s, idx) => [s, idx]));
    const preSet6Profiles = [
      ...PLAYER_PROFILES.filter((p) => p.id !== 'p_jayden_seales' && p.id !== 'p_chris_green'),
      ...(REMOVED_UMESH_YADAV_PROFILE ? [REMOVED_UMESH_YADAV_PROFILE] : []),
      ...(REMOVED_SUNIL_NARINE_PROFILE ? [REMOVED_SUNIL_NARINE_PROFILE] : [])
    ].sort((a, b) => {
      const setA = setIdx.get(getPreSet6Set(a)) ?? Number.MAX_SAFE_INTEGER;
      const setB = setIdx.get(getPreSet6Set(b)) ?? Number.MAX_SAFE_INTEGER;
      if (setA !== setB) return setA - setB;
      const nameA = a.id === 'cat_263' ? 'Mayank Agarawal' : a.name;
      const nameB = b.id === 'cat_263' ? 'Mayank Agarawal' : b.name;
      return nameA.localeCompare(nameB, 'en', { sensitivity: 'base' });
    });
    const normNameById = new Map<string, string>();
    const displayNameById = new Map<string, string>();
    const idByNormName = new Map<string, string>();
    const playerIds: string[] = [];
    for (const p of preSet6Profiles) {
      const displayName = p.id === 'cat_263' ? 'Mayank Agarawal' : p.name;
      const norm = normalizeName(displayName);
      playerIds.push(p.id);
      normNameById.set(p.id, norm);
      displayNameById.set(p.id, displayName);
      idByNormName.set(norm, p.id);
    }
    const fp = `${HISTORICAL_SET_ORDER.join(',')}||${playerIds.join(',')}`;
    if (!dedup.has(fp)) {
      dedup.set(fp, {
        key: 'pre-set6-545p-47s',
        totalPlayers: playerIds.length,
        totalSets: HISTORICAL_SET_ORDER.length,
        setOrder: [...HISTORICAL_SET_ORDER],
        playerIds,
        normNameById,
        displayNameById,
        idByNormName
      });
    }
  }

  cachedHistoricalCandidates = Array.from(dedup.values());
  return cachedHistoricalCandidates;
}

// Register server/Node catalog fallback so browser-safe squadOptimizer.ts never imports players.ts
const catalogFallbackCache = new Map<
  string,
  {
    battingStyle?: string;
    bowlingStyle?: string;
    age?: number | null;
    auctionSet?: string;
    attributes?: PlayerProfile['attributes'];
  } | null
>();

registerPlayerCatalogLookup((id: string) => {
  const cached = catalogFallbackCache.get(id);
  if (cached !== undefined) return cached ?? undefined;
  const profile = PLAYER_BY_ID[id];
  const elig = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[id];
  if (!profile && !elig) {
    catalogFallbackCache.set(id, null);
    return undefined;
  }
  const entry = {
    battingStyle: profile?.battingStyle,
    bowlingStyle: profile?.bowlingStyle,
    age: profile?.age,
    auctionSet: elig?.auctionSet,
    attributes: profile?.attributes
  };
  catalogFallbackCache.set(id, entry);
  return entry;
});

