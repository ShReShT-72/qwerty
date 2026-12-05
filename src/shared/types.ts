export type FranchiseCode =
  | 'CSK'
  | 'MI'
  | 'RCB'
  | 'KKR'
  | 'DC'
  | 'RR'
  | 'SRH'
  | 'PBKS'
  | 'GT'
  | 'LSG';

export type PlayingRole =
  | 'Batter'
  | 'Wicketkeeper Batter'
  | 'Batting All-rounder'
  | 'Bowling All-rounder'
  | 'Fast Bowler'
  | 'Spin Bowler';

export type TacticalRoleTag =
  | 'Opener'
  | 'Top Order'
  | 'Middle Order'
  | 'Finisher'
  | 'Powerplay Bowler'
  | 'Death Bowler'
  | 'Mystery Spin'
  | 'Wrist Spin'
  | 'Finger Spin'
  | 'Express Pace'
  | 'Swing Bowler'
  | 'Part-time Bowl'
  | 'Captaincy';

export type AuctionMode = 'MEGA_AUCTION' | 'MOCK_2026';

export type AuctionSpeed = 'RELAXED' | 'STANDARD' | 'FAST';

export type PoolPreset = 'FULL' | 'STARTERS' | 'COMPACT';

export type DataOrigin = 'VERIFIED_PROFILE' | 'CATALOG_ENTRY' | 'DEMO_PROSPECT';

export type CappedStatus = 'Capped' | 'Uncapped';

export type NationalAvailabilityStatus =
  | 'Active National Regular'
  | 'Full IPL Specialist (T20I Retired)'
  | 'Active Squad / Fringe'
  | 'Uncapped Domestic'
  | 'Partial Availability Risk';

export type AuctionSet = string;

export interface PlayerStats {
  matches: number | null;
  runs: number | null;
  battingAvg: number | null;
  strikeRate: number | null;
  centuries: number | null;
  halfCenturies: number | null;
  wickets: number | null;
  bowlingAvg: number | null;
  economy: number | null;
  bowlingStrikeRate: number | null;
  catches: number | null;
  stumpings: number | null;
}

export interface PlayerAttributes {
  powerHitting: number; // 1-100
  anchoring: number; // 1-100
  finishing: number; // 1-100
  paceBowling: number; // 1-100
  spinBowling: number; // 1-100
  deathBowling: number; // 1-100
  fielding: number; // 1-100
  experience: number; // 1-100
  consistency: number; // 1-100
  recentForm: number; // 1-100
}

export interface PlayerProfile {
  id: string;
  name: string;
  nationality: string;
  isOverseas: boolean;
  age: number | null;
  iplFranchiseHistory: FranchiseCode[];
  role: PlayingRole;
  tacticalTags: TacticalRoleTag[];
  battingStyle: string;
  bowlingStyle: string;
  defaultBasePriceLakhs: number;
  dataOrigin: DataOrigin;
  dataNote: string;
  nationalTeamStatus: NationalAvailabilityStatus;
  nationalAvailabilityScore: number; // 0.85 to 1.10
  iccT20Rank: number | null; // Verified top ICC Men's T20I ranking where applicable, null if unranked
  iccT20Category: 'Batting' | 'Bowling' | 'All-Rounder' | null;
  lastYearForm: number; // 1-100 prior-year T20 form score
  isPremiumMarqueeTier: boolean; // True => Tier-1 marquee star; False => Standard tier
  customFairPriceMinLakhs?: number | null;
  customFairPriceMaxLakhs?: number | null;
  stats: PlayerStats;
  recentPerformance: string;
  attributes: PlayerAttributes;
}

export interface SeasonEligibility {
  seasonId: AuctionMode;
  playerId: string;
  isEligible: boolean;
  cappedStatus: CappedStatus;
  auctionSet: AuctionSet;
  basePriceLakhs: number;
  priorFranchise: FranchiseCode | null;
  eligibilityNote: string;
}

export interface AuctionPlayer extends PlayerProfile {
  eligibility: SeasonEligibility;
  salaryCapLakhs: number;
  fairMarketValueLakhs: number;
}

export interface VenueProfile {
  id: string;
  name: string;
  city: string;
  homeFranchise: FranchiseCode;
  pitchBehaviour: string;
  battingFriendliness: number; // 1-100
  spinAssistance: number; // 1-100
  paceAssistance: number; // 1-100
  boundarySize: 'Small' | 'Medium' | 'Large';
  avgFirstInningsScore: number;
  historicalPattern: string;
}

export interface SimulatedMatchConditions {
  enabled: boolean;
  isSimulatedNotice: true;
  temperatureC: number;
  humidityPct: number;
  rainProbabilityPct: number;
  dewFactor: 'Low' | 'Moderate' | 'Heavy';
  windKph: number;
  cloudCoverPct: number;
}

export interface AIStrategyProfile {
  franchiseCode: FranchiseCode;
  philosophyTitle: string;
  description: string;
  experienceBias: number; // -1 (youth) to +1 (veterans)
  aggression: number; // 0.6 to 1.35
  starChasing: number; // 0.6 to 1.35
  spinPriority: number; // 0.7 to 1.4
  pacePriority: number; // 0.7 to 1.4
  powerHittingPriority: number; // 0.7 to 1.4
  allRounderPriority: number; // 0.7 to 1.4
  indianCorePriority: number; // 0.7 to 1.4
  targetRoleQuotas: {
    openers: number;
    middleOrder: number;
    finishers: number;
    wicketkeepers: number;
    paceBowlers: number;
    spinBowlers: number;
    allRounders: number;
  };
}

export interface FranchiseInfo {
  code: FranchiseCode;
  name: string;
  shortName: string;
  city: string;
  homeVenueId: string;
  primaryColor: string;
  secondaryColor: string;
  titles: number;
  strategy: AIStrategyProfile;
}

export interface AcquiredPlayer {
  playerId: string;
  name: string;
  nationality: string;
  isOverseas: boolean;
  role: PlayingRole;
  tacticalTags: TacticalRoleTag[];
  cappedStatus: CappedStatus;
  dataOrigin: DataOrigin;
  basePriceLakhs: number;
  purchasePriceLakhs: number;
  fairMarketValueLakhs: number;
  acquiredAtLot: number;
  auctionSet: AuctionSet;
}

export interface SquadAnalysis {
  totalPlayers: number;
  indianCount: number;
  overseasCount: number;
  openers: number;
  middleOrder: number;
  finishers: number;
  wicketkeepers: number;
  paceBowlers: number;
  spinBowlers: number;
  allRounders: number;
  deathBowlers: number;
  balanceScore: number;
  strengths: string[];
  weaknesses: string[];
}

export interface FranchiseState {
  code: FranchiseCode;
  name: string;
  isHuman: boolean;
  purseRemainingLakhs: number;
  initialPurseLakhs: number;
  squad: AcquiredPlayer[];
  withdrawnCurrentLot: boolean;
  passedCurrentLot: boolean;
  dynamicMode: 'BALANCED' | 'AGGRESSIVE_STAR' | 'VALUE_HUNTER' | 'URGENT_FILL';
  lastDecision: {
    action: 'BID' | 'PASS' | 'WITHDRAW' | 'WAIT' | 'WON';
    reason: string;
    maxWillingnessLakhs: number | null;
    lotNumber: number;
  } | null;
  analysis: SquadAnalysis;
}

export interface AuctionConfig {
  auctionName: string;
  mode: AuctionMode;
  userFranchise: FranchiseCode;
  startingPurseLakhs: number; // e.g., 12000 = ₹120 Cr
  maxSquadSize: number; // e.g., 25
  minSquadSize: number; // e.g., 18
  maxOverseas: number; // e.g., 8
  poolPreset: PoolPreset;
  speed: AuctionSpeed;
  activeVenueId: string;
  venueImpactEnabled: boolean;
  simulatedConditions: SimulatedMatchConditions;
}

export interface BidLogEntry {
  id: string;
  lotNumber: number;
  playerId: string;
  playerName: string;
  type: 'INTRO' | 'BID' | 'PASS' | 'WITHDRAW' | 'SOLD' | 'UNSOLD' | 'SYSTEM';
  franchiseCode: FranchiseCode | null;
  amountLakhs: number | null;
  message: string;
  timestamp: string;
}

export type AuctionLifecyclePhase =
  | 'INTRO'
  | 'BIDDING'
  | 'GOING_ONCE'
  | 'GOING_TWICE'
  | 'SOLD'
  | 'UNSOLD'
  | 'PAUSED'
  | 'COMPLETED';

export interface AuctionState {
  id: string;
  createdAt: string;
  updatedAt: string;
  config: AuctionConfig;
  seed: number;
  phase: AuctionLifecyclePhase;
  phaseBeforePause: AuctionLifecyclePhase | null;
  lotNumber: number;
  queuePlayerIds: string[];
  currentPlayerIndex: number;
  currentPlayer: AuctionPlayer | null;
  currentBidLakhs: number;
  highestBidder: FranchiseCode | null;
  hasActiveBid: boolean;
  countdownSeconds: number;
  maxCountdownSeconds: number;
  franchises: Record<FranchiseCode, FranchiseState>;
  soldPlayers: Array<{
    player: AuctionPlayer;
    franchiseCode: FranchiseCode;
    priceLakhs: number;
    lotNumber: number;
  }>;
  unsoldPlayerIds: string[];
  activityFeed: BidLogEntry[];
  aiEvaluationsForLot: Record<
    FranchiseCode,
    {
      action: 'BID' | 'PASS' | 'WITHDRAW' | 'WAIT';
      willingnessLakhs: number;
      reason: string;
    } | null
  >;
}

export interface SavedAuctionMeta {
  id: string;
  auctionName: string;
  mode: AuctionMode;
  userFranchise: FranchiseCode;
  phase: AuctionLifecyclePhase;
  lotNumber: number;
  totalLots: number;
  userPurseRemainingLakhs: number;
  userSquadCount: number;
  updatedAt: string;
  createdAt: string;
}

export interface SimulationRequest {
  mode: AuctionMode;
  seed: number;
  startingPurseLakhs?: number;
  maxSquadSize?: number;
  minSquadSize?: number;
  maxOverseas?: number;
  poolPreset?: PoolPreset;
  activeVenueId?: string;
  venueImpactEnabled?: boolean;
  simulatedConditions?: SimulatedMatchConditions;
}

export interface FranchiseResultSummary {
  code: FranchiseCode;
  name: string;
  totalSpentLakhs: number;
  purseRemainingLakhs: number;
  squadCount: number;
  overseasCount: number;
  indianCount: number;
  avgPurchasePriceLakhs: number;
  topPurchase: AcquiredPlayer | null;
  bestValuePurchase: (AcquiredPlayer & { valueSurplusLakhs: number }) | null;
  analysis: SquadAnalysis;
  squad: AcquiredPlayer[];
}

export interface AuctionResultsReport {
  auctionName: string;
  mode: AuctionMode;
  seed: number;
  totalPlayersAuctioned: number;
  totalSold: number;
  totalUnsold: number;
  totalMoneySpentLakhs: number;
  highestPricedPlayers: Array<{
    playerName: string;
    role: PlayingRole;
    nationality: string;
    franchiseCode: FranchiseCode;
    priceLakhs: number;
    fairMarketValueLakhs: number;
  }>;
  bestValuePurchases: Array<{
    playerName: string;
    role: PlayingRole;
    franchiseCode: FranchiseCode;
    priceLakhs: number;
    fairMarketValueLakhs: number;
    surplusLakhs: number;
  }>;
  unsoldPlayers: AuctionPlayer[];
  franchiseSummaries: FranchiseResultSummary[];
}
