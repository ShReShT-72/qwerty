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

export type AuctionMode = 'MEGA_AUCTION';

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

export interface FormatBattingStats {
  matches: number;
  innings: number;
  runs: number | null;
  highestScore: string | null;
  battingAvg: number | null;
  strikeRate: number | null;
  centuries: number | null;
  halfCenturies: number | null;
  fours: number | null;
  sixes: number | null;
}

export interface FormatBowlingStats {
  matches: number;
  innings: number;
  wickets: number | null;
  bowlingAvg: number | null;
  economy: number | null;
  bowlingStrikeRate: number | null;
  bestBowling: string | null;
  fiveWickets: number | null;
}

export interface FormatCareerRecord {
  batting: FormatBattingStats;
  bowling: FormatBowlingStats;
}

export interface CareerFormatStatsSet {
  ipl: FormatCareerRecord | null;
  t20: FormatCareerRecord | null;
  odi: FormatCareerRecord | null;
  test: FormatCareerRecord | null;
}

export interface IplFranchiseStint {
  franchiseCode: string;
  franchiseName: string;
  seasons: number[];
  matches: number;
  isCurrent?: boolean;
}

export type ProfileAuditStatus = 'VERIFIED' | 'PARTIAL' | 'REVIEW_REQUIRED';

export interface PlayerProfile {
  id: string;
  name: string;
  nationality: string;
  isOverseas: boolean;
  dateOfBirth?: string | null;
  age: number | null;
  iplFranchiseHistory: FranchiseCode[];
  iplFranchiseStints?: IplFranchiseStint[];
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
  formatStats?: CareerFormatStatsSet | null;
  profileAuditStatus?: ProfileAuditStatus;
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
  urgentSalaryCapLakhs?: number;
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
  minSquadSize: number; // e.g., 24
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
  | 'SET_TRANSITION'
  | 'PAUSED'
  | 'COMPLETED';

export interface AuctionSetTransitionState {
  id: string;
  completedSetNumber: number;
  totalSets: number;
  completedSetName: AuctionSet;
  completedSetCategory: string;
  playersProcessedCount: number;
  playersTotalInSet: number;
  playersSoldCount: number;
  playersUnsoldCount: number;
  totalSpentLakhs: number;
  highestSale: {
    playerName: string;
    franchiseCode: FranchiseCode;
    priceLakhs: number;
  } | null;
  isFinalSet: boolean;
  completionReason: 'SET_EXHAUSTED' | 'ALL_SQUADS_FULL';
  nextSetNumber: number | null;
  nextSetName: AuctionSet | null;
  nextSetCategory: string | null;
  nextSetPlayerCount: number;
  nextSetPreviewPlayers: Array<{
    playerId: string;
    name: string;
    role: PlayingRole;
    nationality: string;
    isOverseas?: boolean;
    basePriceLakhs: number;
  }>;
  nextPlayerIndex: number | null;
  enteredAt: string;
}

export interface AuctionState {
  id: string;
  createdAt: string;
  updatedAt: string;
  config: AuctionConfig;
  seed: number;
  phase: AuctionLifecyclePhase;
  phaseBeforePause: AuctionLifecyclePhase | null;
  setTransition?: AuctionSetTransitionState | null;
  lotNumber: number;
  queuePlayerIds: string[];
  currentPlayerIndex: number;
  currentPlayer: AuctionPlayer | null;
  currentBidLakhs: number;
  highestBidder: FranchiseCode | null;
  hasActiveBid: boolean;
  countdownSeconds: number;
  maxCountdownSeconds: number;
  stateVersion?: number;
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

export type AuctionSimulationMode = 'CURRENT_SET' | 'REST_OF_AUCTION';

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

export type MatchSimSpeed = 'BALL_BY_BALL' | 'OVER_BY_OVER' | 'FAST';

export type VenueDistributionMode = 'HOME_AND_AWAY' | 'NEUTRAL_ROTATION';

export interface ControlSettings {
  manualControl: boolean; // True by default
  autoPlayingXI: boolean;
  autoBattingOrder: boolean;
  autoBowlingChanges: boolean;
  autoImpactPlayer: boolean;
  fullAutoMatch: boolean;
}

export interface TournamentSetupConfig {
  tournamentName: string;
  startDate: string;
  oversPerInnings: number;
  leagueMatchesPerTeam: number;
  totalLeagueMatches: number;
  playoffMatches: number;
  playoffQualifiers: number;
  maxOverseasInXI: number;
  maxOversPerBowler: number;
  impactPlayerEnabled: boolean;
  pointsPerWin: number;
  pointsPerNoResult: number;
  matchSpeed: MatchSimSpeed;
  venueDistribution: VenueDistributionMode;
  minRestDays: number;
  matchesPerDay: number;
  controlSettings: ControlSettings;
}

export type TournamentStage = 'PRE_TOURNAMENT' | 'LEAGUE_STAGE' | 'PLAYOFFS' | 'COMPLETED';

export type MatchStatus = 'UPCOMING' | 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';

export interface MatchResultSummary {
  winner: FranchiseCode | null;
  loser: FranchiseCode | null;
  isTie: boolean;
  isNoResult: boolean;
  superOverPlayed?: boolean;
  superOverCount?: number;
  regulationScoreText?: string;
  superOverSummaryText?: string;
  marginText: string;
  homeScoreText: string;
  awayScoreText: string;
  playerOfTheMatchId?: string;
  playerOfTheMatchName?: string;
}

export type MatchPrepStage =
  | 'SELECTING_XI'
  | 'TOSS'
  | 'MATCH_READY'
  | 'IN_PROGRESS'
  | 'COMPLETED';

export type TossDecision = 'BAT' | 'BOWL';

export type MatchControlMode = 'MANUAL_SINGLE_TEAM' | 'AI_SIMULATE_BOTH';

export type FixtureMatchType =
  | 'LEAGUE'
  | 'QUALIFIER_1'
  | 'ELIMINATOR'
  | 'QUALIFIER_2'
  | 'FINAL';

export interface TeamMatchSelection {
  franchiseCode: FranchiseCode;
  isHuman: boolean;
  playingXIIds: string[];
  captainId: string;
  viceCaptainId: string;
  wicketkeeperId: string;
  battingOrderIds: string[];
  preferredBowlerIds: string[];
  substituteBenchIds: string[];
  impactPlayerCandidateIds: string[];
  primaryImpactPlayerId: string | null;
  isConfirmed: boolean;
  selectionReasoning?: string;
}

export interface MatchPreparationState {
  fixtureId: string;
  matchNumber: number;
  stage: MatchPrepStage;
  controlMode?: MatchControlMode;
  controlledFranchise?: FranchiseCode | null;
  controlSettingsOverride?: ControlSettings | null;
  homeSelection: TeamMatchSelection;
  awaySelection: TeamMatchSelection;
  tossWinner: FranchiseCode | null;
  tossCaller: FranchiseCode | null;
  tossCoinFace: 'HEADS' | 'TAILS' | null;
  tossDecision: TossDecision | null;
  tossReasoning: string | null;
  tossCompletedAt: string | null;
  readyAt: string | null;
  updatedAt: string;
}

export interface MatchSelectionValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  metrics: {
    selectedCount: number;
    overseasCount: number;
    eligibleBowlersCount: number;
    wicketkeepersInXI: number;
    benchCount: number;
    impactCandidatesCount: number;
  };
}

export type DismissalKind =
  | 'BOWLED'
  | 'CAUGHT'
  | 'LBW'
  | 'RUN_OUT'
  | 'STUMPED'
  | 'HIT_WICKET';

export type ExtraKind = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';

export type LiveMatchPhase =
  | 'LIVE'
  | 'WAITING_NEXT_BATTER'
  | 'WAITING_BOWLER'
  | 'WAITING_IMPACT_PLAYER'
  | 'INNINGS_BREAK'
  | 'SUPER_OVER_BREAK'
  | 'COMPLETED';

export interface BatterInningsEntry {
  playerId: string;
  name: string;
  role: PlayingRole;
  isOverseas: boolean;
  battingPosition: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissalKind: DismissalKind | null;
  dismissalText: string;
  bowlerId: string | null;
  fielderId: string | null;
}

export interface BowlerInningsEntry {
  playerId: string;
  name: string;
  role: PlayingRole;
  isOverseas: boolean;
  legalBalls: number;
  maidens: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  dots: number;
  foursConceded: number;
  sixesConceded: number;
}

export interface FallOfWicketEntry {
  wicketNumber: number;
  score: number;
  oversText: string;
  batterId: string;
  batterName: string;
  dismissalText: string;
}

export interface DeliveryBallEvent {
  sequence: number;
  overNumber: number; // 1-indexed over
  ballInOver: number; // legal ball index (1-6) or current index before legal increment
  legalBall: boolean;
  strikerId: string;
  strikerName: string;
  nonStrikerId: string;
  bowlerId: string;
  bowlerName: string;
  batRuns: number;
  extraRuns: number;
  totalRuns: number;
  extraKind: ExtraKind;
  isBoundaryFour: boolean;
  isSix: boolean;
  isWicket: boolean;
  dismissalKind: DismissalKind | null;
  dismissedPlayerId: string | null;
  fielderId: string | null;
  scoreAfter: number;
  wicketsAfter: number;
  oversAfterText: string;
  label: string; // e.g., "0", "1", "4", "6", "W", "Wd", "Nb+4"
}

export interface InningsScorecard {
  inningsNumber: 1 | 2;
  battingFranchise: FranchiseCode;
  bowlingFranchise: FranchiseCode;
  runs: number;
  wickets: number;
  legalBalls: number;
  maxBalls: number;
  target: number | null;
  isCompleted: boolean;
  completionReason: 'TARGET_CHASED' | 'ALL_OUT' | 'OVERS_COMPLETED' | null;
  extras: {
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
    penalties: number;
    total: number;
  };
  activeXIIds: string[];
  battingOrderIds: string[];
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
  lastOverBowlerId: string | null;
  currentOverRuns: number;
  currentOverEvents: DeliveryBallEvent[];
  currentPartnershipRuns: number;
  currentPartnershipBalls: number;
  battingCard: BatterInningsEntry[];
  bowlingCard: BowlerInningsEntry[];
  fallOfWickets: FallOfWicketEntry[];
  deliveries: DeliveryBallEvent[];
}

export interface ImpactSubstitutionRecord {
  franchiseCode: FranchiseCode;
  inningsNumber: 1 | 2;
  subInPlayerId: string;
  subInPlayerName: string;
  subInRole?: PlayingRole;
  replacedPlayerId: string;
  replacedPlayerName: string;
  replacedRole?: PlayingRole;
  overText: string;
  reason: string;
  usedPrimaryImpactPlayer?: boolean;
  nextInningsRole?: 'BAT' | 'BOWL';
}

export interface MatchCommentaryEntry {
  id: string;
  inningsNumber: 1 | 2;
  overText: string;
  eventType: 'INFO' | 'DOT' | 'RUN' | 'FOUR' | 'SIX' | 'WICKET' | 'EXTRA' | 'OVER_END' | 'MILESTONE' | 'RESULT';
  text: string;
  scoreText: string;
}

export interface PendingMatchDecision {
  type: 'SELECT_NEXT_BATTER' | 'SELECT_BOWLER' | 'IMPACT_PLAYER_DECISION';
  teamCode: FranchiseCode;
  promptTitle: string;
  promptDescription: string;
  eligiblePlayerIds: string[];
  replaceablePlayerIds?: string[];
  dismissedPlayerId?: string;
  dismissalText?: string;
  overNumber?: number;
  isSuperOver?: boolean;
  superOverNumber?: number;
}

export interface SuperOverRound {
  roundNumber: number;
  firstBattingFranchise: FranchiseCode;
  secondBattingFranchise: FranchiseCode;
  currentInningsIndex: 0 | 1;
  innings: [InningsScorecard, InningsScorecard | null];
  nominatedBatters: {
    first: string[];
    second: string[];
  };
  designatedBowlers: {
    first: string | null;
    second: string | null;
  };
  isTied: boolean;
  winner: FranchiseCode | null;
}

export interface SuperOverState {
  currentRoundNumber: number;
  rounds: SuperOverRound[];
  regulationHomeScoreText: string;
  regulationAwayScoreText: string;
  regulationRuns: number;
  winner: FranchiseCode | null;
  loser: FranchiseCode | null;
}

export interface LiveMatchState {
  seasonId: string;
  fixtureId: string;
  matchNumber: number;
  controlMode: MatchControlMode;
  controlledFranchise: FranchiseCode | null;
  opposingFranchise: FranchiseCode | null;
  controlSettings: ControlSettings;
  speed: MatchSimSpeed;
  phase: LiveMatchPhase;
  currentInningsIndex: 0 | 1;
  innings: [InningsScorecard, InningsScorecard | null];
  superOver?: SuperOverState | null;
  impactSubUsed: {
    home: ImpactSubstitutionRecord | null;
    away: ImpactSubstitutionRecord | null;
  };
  impactPromptShown: {
    home: boolean;
    away: boolean;
  };
  pendingDecision: PendingMatchDecision | null;
  impactPreviousState?: {
    phase: LiveMatchPhase;
    pendingDecision: PendingMatchDecision | null;
  } | null;
  commentary: MatchCommentaryEntry[];
  result: MatchResultSummary | null;
  deliveryCounter: number;
  rngState: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface StandingsRow {
  position: number;
  franchiseCode: FranchiseCode;
  franchiseName: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  netRunRate: number;
  qualified: boolean;
  recentForm: Array<'W' | 'L' | 'T' | 'NR'>;
}

export interface TournamentLeaderEntry {
  playerId: string;
  playerName: string;
  franchiseCode: FranchiseCode;
  role: PlayingRole;
  isOverseas: boolean;
  matches: number;
  innings: number;
  runs: number;
  highestScore: number;
  battingAverage: number;
  strikeRate: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  wickets: number;
  oversText: string;
  runsConceded: number;
  bowlingAverage: number;
  economy: number;
  bowlingStrikeRate: number;
  bestBowlingText: string;
}

export interface TournamentFixture {
  id: string;
  matchNumber: number;
  matchday: number;
  scheduledDate: string;
  homeFranchise: FranchiseCode;
  awayFranchise: FranchiseCode;
  venueId: string;
  venueName: string;
  venueCity: string;
  pairType: 'DOUBLE_LEG_1' | 'DOUBLE_LEG_2' | 'SINGLE_CROSS';
  matchType?: FixtureMatchType;
  playoffLabel?: string;
  status: MatchStatus;
  result: MatchResultSummary | null;
  preparation?: MatchPreparationState | null;
  matchState?: LiveMatchState | null;
  statsApplied?: boolean;
}

export interface FranchiseScheduleValidationStats {
  total: number;
  home: number;
  away: number;
  uniqueOpponents: number;
  twicePlayedOpponents: number;
  oncePlayedOpponents: number;
}

export interface FixtureValidationSummary {
  valid: boolean;
  totalFixtures: number;
  roundsCount: number;
  teamCounts: Record<FranchiseCode, FranchiseScheduleValidationStats>;
  doubleLegPairsCount: number;
  singleLegPairsCount: number;
  oppositeHomeAwayVerified: boolean;
  duplicateOrderedFixtures: number;
  missingPairMatchups: number;
  sameRoundOverlaps: number;
  sameDayOverlaps: number;
  minRestDaysConfigured: number;
  minRestDaysObserved: number;
  invalidFranchiseRefs: number;
  invalidVenueRefs: number;
  venueCounts: Record<string, number>;
  errors: string[];
}

export interface TournamentPlayerSeasonStats {
  matches: number;
  inningsBatted: number;
  runs: number;
  ballsFaced: number;
  notOuts: number;
  highestScore: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  inningsBowled: number;
  oversBowledBalls: number;
  runsConceded: number;
  wickets: number;
  maidens: number;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  catches: number;
  runOuts: number;
  stumpings: number;
  playerOfTheMatchAwards: number;
}

export interface TournamentPlayerRecord extends AcquiredPlayer {
  battingStyle: string;
  bowlingStyle: string;
  dateOfBirth?: string | null;
  age: number | null;
  iplFranchiseHistory?: FranchiseCode[];
  iplFranchiseStints?: IplFranchiseStint[];
  attributes: PlayerAttributes;
  careerStats: PlayerStats;
  formatStats?: CareerFormatStatsSet | null;
  profileAuditStatus?: ProfileAuditStatus;
  seasonStats: TournamentPlayerSeasonStats;
  isAvailable: boolean;
}

export interface SquadComplianceIssue {
  franchiseCode: FranchiseCode;
  severity: 'ERROR' | 'WARNING';
  code: 'MIN_SQUAD_SHORT' | 'OVERSEAS_EXCEEDED' | 'NO_WICKETKEEPER' | 'LOW_BOWLERS' | 'ROLE_IMBALANCE';
  message: string;
}

export interface SeasonFranchiseSnapshot {
  code: FranchiseCode;
  name: string;
  shortName: string;
  city: string;
  homeVenueId: string;
  primaryColor: string;
  secondaryColor: string;
  titles: number;
  isHuman: boolean;
  strategy: AIStrategyProfile;
  initialPurseLakhs: number;
  purseRemainingLakhs: number;
  totalSpentLakhs: number;
  squad: TournamentPlayerRecord[];
  analysis: SquadAnalysis;
}

export type SeasonLifecycleStatus =
  | 'SQUAD_FINALIZED'
  | 'TOURNAMENT_SETUP_READY'
  | 'TOURNAMENT_ACTIVE';

export interface SeasonSnapshot {
  id: string;
  sourceAuctionId: string;
  createdAt: string;
  updatedAt: string;
  status: SeasonLifecycleStatus;
  tournamentStage: TournamentStage;
  auctionConfig: AuctionConfig;
  auctionSeed: number;
  userFranchise: FranchiseCode;
  franchises: Record<FranchiseCode, SeasonFranchiseSnapshot>;
  unsoldPoolIds: string[];
  auctionSummary: {
    auctionName: string;
    totalPlayersAuctioned: number;
    totalSold: number;
    totalUnsold: number;
    totalMoneySpentLakhs: number;
    highestPricedPlayers: AuctionResultsReport['highestPricedPlayers'];
  };
  tournamentConfig: TournamentSetupConfig;
  complianceIssues: SquadComplianceIssue[];
  fixtures: TournamentFixture[];
  scheduleGeneratedAt: string | null;
  scheduleValidation: FixtureValidationSummary | null;
  champion?: FranchiseCode | null;
  runnerUp?: FranchiseCode | null;
}

export interface SavedSeasonMeta {
  id: string;
  sourceAuctionId: string;
  tournamentName: string;
  auctionName: string;
  userFranchise: FranchiseCode;
  status: SeasonLifecycleStatus;
  tournamentStage: TournamentStage;
  totalFixtures: number;
  completedFixtures: number;
  userSquadCount: number;
  userPurseRemainingLakhs: number;
  updatedAt: string;
  createdAt: string;
}

export type PortableGameStage =
  | 'AUCTION_INTRO'
  | 'AUCTION_ACTIVE'
  | 'AUCTION_PAUSED'
  | 'AUCTION_SET_TRANSITION'
  | 'AUCTION_COMPLETED'
  | 'SQUADS_FINALISED'
  | 'TOURNAMENT_SETUP'
  | 'TOURNAMENT_ACTIVE'
  | 'MATCH_PREP'
  | 'MATCH_TOSS'
  | 'MATCH_READY'
  | 'LIVE_MATCH'
  | 'TOURNAMENT_COMPLETED';

export type PortableSaveRestoreMode = 'NEW_GAME' | 'REPLACE_EXISTING';

export interface PortableSaveMetadata {
  format: 'ipl-franchise-portable-save';
  schemaVersion: number;
  appVersion: string;
  catalogVersion: string;
  saveId: string;
  gameName: string;
  originalAuctionId: string | null;
  originalSeasonId: string | null;
  activeFixtureId: string | null;
  activeRouteHint: string | null;
  savedAt: string;
  stage: PortableGameStage;
  stageLabel: string;
  currentAuctionSet: string | null;
  currentAuctionLot: number | null;
  currentMatchNumber: number | null;
  checksumSha256: string;
}

export interface PortableSavePlayerCatalogSnapshot {
  catalogVersion: string;
  totalPlayers: number;
  totalSets: number;
  setOrder: AuctionSet[];
  playerIds: string[];
}

export interface PortableSaveDerivedStats {
  standings: StandingsRow[];
  orangeCap: TournamentLeaderEntry[];
  purpleCap: TournamentLeaderEntry[];
  mostSixes: TournamentLeaderEntry[];
  mvpLeaders: Array<TournamentLeaderEntry & { mvpPoints: number }>;
  completedFixturesCount: number;
  totalFixturesCount: number;
}

export interface PortableGameSaveFile {
  metadata: PortableSaveMetadata;
  playerCatalog: PortableSavePlayerCatalogSnapshot;
  auction: AuctionState | null;
  season: SeasonSnapshot | null;
  derivedStats: PortableSaveDerivedStats | null;
}

export interface PortableSavePreview {
  valid: boolean;
  migratedFromVersion: number | null;
  migrationNotes: string[];
  checksumVerified: boolean | null;
  gameName: string;
  savedAt: string;
  saveId: string;
  originalAuctionId: string | null;
  originalSeasonId: string | null;
  activeFixtureId: string | null;
  stage: PortableGameStage;
  stageLabel: string;
  hasAuction: boolean;
  hasSeason: boolean;
  hasActiveMatch: boolean;
  auctionSummary: {
    auctionName: string;
    phase: AuctionLifecyclePhase;
    lotNumber: number;
    totalLots: number;
    currentSet: string | null;
    userFranchise: FranchiseCode;
  } | null;
  seasonSummary: {
    tournamentName: string;
    tournamentStage: TournamentStage;
    completedMatches: number;
    totalMatches: number;
    userFranchise: FranchiseCode;
    champion: FranchiseCode | null;
  } | null;
  liveMatchSummary: {
    fixtureId: string;
    matchNumber: number;
    title: string;
    phase: string;
    scoreLine: string;
    pendingDecisionType: string | null;
  } | null;
  existingConflict: {
    auctionExists: boolean;
    existingAuctionName: string | null;
    seasonExists: boolean;
    existingSeasonName: string | null;
  };
  verificationSummary?: {
    auctionCompleted: boolean | null;
    soldPlayersCount: number | null;
    totalOwnedPlayersCount: number;
    franchiseSquadCounts: Array<{ code: FranchiseCode; squadCount: number }>;
    standingsSummary: Array<{
      code: FranchiseCode;
      played: number;
      points: number;
      nrr: number;
    }> | null;
    orangeCap: { playerName: string; teamCode: FranchiseCode; runs: number } | null;
    purpleCap: { playerName: string; teamCode: FranchiseCode; wickets: number } | null;
    pendingDecisionType: string | null;
    pendingDecisionTeam: FranchiseCode | null;
  };
}

export interface PortableSaveSessionHistoryEntry {
  saveId: string;
  filename: string;
  gameName: string;
  savedAt: string;
  stageLabel: string;
  auctionId: string | null;
  seasonId: string | null;
  activeFixtureId: string | null;
  snapshot: PortableGameSaveFile;
}

