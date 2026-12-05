import type { SimulatedMatchConditions, VenueProfile } from '../shared/types.ts';

export const IPL_VENUES: VenueProfile[] = [
  {
    id: 'chepauk',
    name: 'MA Chidambaram Stadium',
    city: 'Chennai',
    homeFranchise: 'CSK',
    pitchBehaviour: 'Dry clay surface with grip and variable turn as innings progress.',
    battingFriendliness: 66,
    spinAssistance: 88,
    paceAssistance: 54,
    boundarySize: 'Large',
    avgFirstInningsScore: 168,
    historicalPattern: 'Spinners control middle overs; tactical 165–175 totals are frequently defended.'
  },
  {
    id: 'wankhede',
    name: 'Wankhede Stadium',
    city: 'Mumbai',
    homeFranchise: 'MI',
    pitchBehaviour: 'Red-soil bounce with true pace carry and coastal evening sea breeze.',
    battingFriendliness: 88,
    spinAssistance: 46,
    paceAssistance: 78,
    boundarySize: 'Small',
    avgFirstInningsScore: 189,
    historicalPattern: 'Powerplay swing early followed by high-scoring chases aided by evening dew.'
  },
  {
    id: 'chinnaswamy',
    name: 'M. Chinnaswamy Stadium',
    city: 'Bengaluru',
    homeFranchise: 'RCB',
    pitchBehaviour: 'Flat batting deck with rapid outfield and minimal margin for bowling error.',
    battingFriendliness: 95,
    spinAssistance: 42,
    paceAssistance: 52,
    boundarySize: 'Small',
    avgFirstInningsScore: 196,
    historicalPattern: 'Highest boundary frequency in the league; death-overs variation and six-hitters dominate.'
  },
  {
    id: 'eden_gardens',
    name: 'Eden Gardens',
    city: 'Kolkata',
    homeFranchise: 'KKR',
    pitchBehaviour: 'True bounce with brisk pace carry and subtle grip for wrist and mystery spin.',
    battingFriendliness: 85,
    spinAssistance: 68,
    paceAssistance: 72,
    boundarySize: 'Medium',
    avgFirstInningsScore: 184,
    historicalPattern: 'Rewards aggressive stroke-makers and high-spin-rate bowlers through overs 7–15.'
  },
  {
    id: 'arun_jaitley',
    name: 'Arun Jaitley Stadium',
    city: 'Delhi',
    homeFranchise: 'DC',
    pitchBehaviour: 'Quick outfield with shorter square boundaries and occasional two-paced grip.',
    battingFriendliness: 82,
    spinAssistance: 64,
    paceAssistance: 60,
    boundarySize: 'Small',
    avgFirstInningsScore: 181,
    historicalPattern: 'High scoring in recent seasons; cutters and accurate middle-overs spin remain vital.'
  },
  {
    id: 'sawai_mansingh',
    name: 'Sawai Mansingh Stadium',
    city: 'Jaipur',
    homeFranchise: 'RR',
    pitchBehaviour: 'Balanced sporting surface with expansive straight and square boundaries.',
    battingFriendliness: 74,
    spinAssistance: 72,
    paceAssistance: 64,
    boundarySize: 'Large',
    avgFirstInningsScore: 173,
    historicalPattern: 'Large square boundaries reward hard running, smart gaps, and wrist spinners.'
  },
  {
    id: 'uppala',
    name: 'Rajiv Gandhi International Cricket Stadium',
    city: 'Hyderabad',
    homeFranchise: 'SRH',
    pitchBehaviour: 'Hard flat surface favoring clean ball-striking and high-pace seam movement.',
    battingFriendliness: 89,
    spinAssistance: 48,
    paceAssistance: 68,
    boundarySize: 'Medium',
    avgFirstInningsScore: 188,
    historicalPattern: 'Explosive powerplays and flat evening conditions often yield 200+ contests.'
  },
  {
    id: 'narendra_modi',
    name: 'Narendra Modi Stadium',
    city: 'Ahmedabad',
    homeFranchise: 'GT',
    pitchBehaviour: 'Black and red soil tracks offering balanced bounce, pace carry, and huge boundaries.',
    battingFriendliness: 79,
    spinAssistance: 62,
    paceAssistance: 74,
    boundarySize: 'Large',
    avgFirstInningsScore: 180,
    historicalPattern: 'Rewards disciplined seamers hitting hard lengths and deep-set top-order batters.'
  },
  {
    id: 'mullanpur',
    name: 'Maharaja Yadavindra Singh International Cricket Stadium',
    city: 'Mullanpur',
    homeFranchise: 'PBKS',
    pitchBehaviour: 'Fresh northern clay surface with brisk early bounce and seam movement under lights.',
    battingFriendliness: 76,
    spinAssistance: 54,
    paceAssistance: 79,
    boundarySize: 'Medium',
    avgFirstInningsScore: 177,
    historicalPattern: 'Fast bowlers extract steep bounce in powerplays before batting settles in.'
  },
  {
    id: 'ekana',
    name: 'Bharat Ratna Shri Atal Bihari Vajpayee Ekana Cricket Stadium',
    city: 'Lucknow',
    homeFranchise: 'LSG',
    pitchBehaviour: 'Black-soil surface providing grip, lower bounce, and tactical defense opportunities.',
    battingFriendliness: 65,
    spinAssistance: 82,
    paceAssistance: 66,
    boundarySize: 'Large',
    avgFirstInningsScore: 165,
    historicalPattern: 'Slower bowlers, back-of-a-length seamers, and adaptable middle-order anchors thrive.'
  }
];

export const VENUE_BY_ID: Record<string, VenueProfile> = Object.fromEntries(
  IPL_VENUES.map((v) => [v.id, v])
);

export const DEFAULT_SIMULATED_CONDITIONS: SimulatedMatchConditions = {
  enabled: false,
  isSimulatedNotice: true,
  temperatureC: 31,
  humidityPct: 58,
  rainProbabilityPct: 10,
  dewFactor: 'Moderate',
  windKph: 14,
  cloudCoverPct: 25
};
