import crypto from 'node:crypto';
import type {
  AuctionState,
  ControlSettings,
  FranchiseCode,
  LiveMatchState,
  MatchControlMode,
  MatchSelectionValidationResult,
  MatchSimSpeed,
  PlayerStats,
  SeasonFranchiseSnapshot,
  SeasonSnapshot,
  SquadComplianceIssue,
  TeamMatchSelection,
  TossDecision,
  TournamentFixture,
  TournamentPlayerRecord,
  TournamentPlayerSeasonStats,
  TournamentSetupConfig,
  VenueDistributionMode
} from '../shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../data/franchises.ts';
import { PLAYER_BY_ID } from '../data/players.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../data/venues.ts';
import {
  analyzeSquad,
  getMandatoryRoleGaps,
  getSquadCompositionRequirements,
  getSquadRoleCounts
} from './squadOptimizer.ts';
import { buildAuctionResultsReport } from './auctionEngine.ts';
import {
  advanceLiveMatch,
  applyManualBowlerSelection,
  applyManualImpactDecision,
  applyManualNextBatterSelection,
  createLiveMatchState,
  openManualImpactWindow,
  simulateEntireMatchToCompletion,
  startSecondInnings,
  syncFixtureResultFromLiveState
} from './cricketMatchEngine.ts';
import { generateLeagueFixtures } from './fixtureGenerator.ts';
import {
  cloneSelectionForNewMatch,
  createEmptyHumanSelection,
  executeCoinToss,
  initializeFixturePreparation,
  resolveControlledFranchise,
  selectAIPlayingXI,
  validateTeamMatchSelection
} from './matchPrepEngine.ts';
import { getDefaultControlSettings } from './rules.ts';
import {
  recalculateAllSeasonStatsFromCompletedFixtures,
  reconcileSeasonProgress
} from './tournamentStatsEngine.ts';

export { getDefaultControlSettings };

export function emptySeasonStats(): TournamentPlayerSeasonStats {
  return {
    matches: 0,
    inningsBatted: 0,
    runs: 0,
    ballsFaced: 0,
    notOuts: 0,
    highestScore: 0,
    fours: 0,
    sixes: 0,
    fifties: 0,
    hundreds: 0,
    inningsBowled: 0,
    oversBowledBalls: 0,
    runsConceded: 0,
    wickets: 0,
    maidens: 0,
    bestBowlingWickets: 0,
    bestBowlingRuns: 0,
    catches: 0,
    runOuts: 0,
    stumpings: 0,
    playerOfTheMatchAwards: 0
  };
}

export function getDefaultTournamentConfig(auctionName: string): TournamentSetupConfig {
  const cleanBase = auctionName.replace(/auction/i, '').trim() || 'IPL';
  const matchSpeed: MatchSimSpeed = 'BALL_BY_BALL';
  const venueDistribution: VenueDistributionMode = 'HOME_AND_AWAY';

  return {
    tournamentName: `${cleanBase} Championship Season`,
    startDate: '2026-03-22',
    oversPerInnings: 20,
    leagueMatchesPerTeam: 18,
    totalLeagueMatches: 90,
    playoffMatches: 4,
    playoffQualifiers: 4,
    maxOverseasInXI: 4,
    maxOversPerBowler: 4,
    impactPlayerEnabled: true,
    pointsPerWin: 2,
    pointsPerNoResult: 1,
    matchSpeed,
    venueDistribution,
    minRestDays: 3,
    matchesPerDay: 2,
    controlSettings: getDefaultControlSettings()
  };
}

function emptyCareerStats(): PlayerStats {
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

export function evaluateSeasonCompliance(
  franchises: Record<FranchiseCode, SeasonFranchiseSnapshot>,
  minSquadSize: number,
  maxOverseas: number,
  maxSquadSize: number = 25
): SquadComplianceIssue[] {
  const issues: SquadComplianceIssue[] = [];

  for (const f of FRANCHISES) {
    const team = franchises[f.code];
    if (!team) continue;

    const reqs = getSquadCompositionRequirements(f.code, { minSquadSize, maxSquadSize });
    const counts = getSquadRoleCounts(team.squad);

    if (team.squad.length < minSquadSize) {
      issues.push({
        franchiseCode: f.code,
        severity: 'ERROR',
        code: 'MIN_SQUAD_SHORT',
        message: `${f.code} has ${team.squad.length} players (minimum ${minSquadSize} required).`
      });
    }

    if (team.analysis.overseasCount > maxOverseas) {
      issues.push({
        franchiseCode: f.code,
        severity: 'ERROR',
        code: 'OVERSEAS_EXCEEDED',
        message: `${f.code} has ${team.analysis.overseasCount} overseas players (max ${maxOverseas}).`
      });
    }

    if (counts.wicketkeepers < reqs.minWicketkeepers) {
      issues.push({
        franchiseCode: f.code,
        severity: 'ERROR',
        code: 'NO_WICKETKEEPER',
        message: `${f.code} has ${counts.wicketkeepers} wicketkeeper(s) (${reqs.minWicketkeepers} required).`
      });
    }

    const bowlingOptions =
      team.analysis.paceBowlers + team.analysis.spinBowlers + team.analysis.allRounders;
    if (team.isHuman) {
      // Human-controlled franchises are exempt from minimum squad role-mix quotas
      // (batters, all-rounders, specialist/pace/spin counts). Only enforce the bare
      // 5-bowling-option minimum required to complete a 20-over innings.
      if (bowlingOptions < 5) {
        issues.push({
          franchiseCode: f.code,
          severity: 'ERROR',
          code: 'LOW_BOWLERS',
          message: `${f.code} has only ${bowlingOptions} bowling option(s) (minimum 5 required).`
        });
      }
      continue;
    }

    if (
      bowlingOptions < 5 ||
      counts.specialistBowlers < reqs.minSpecialistBowlers ||
      counts.purePaceBowlers < reqs.minPaceBowlers ||
      counts.pureSpinBowlers < reqs.minSpinBowlers
    ) {
      const bowlParts: string[] = [];
      if (counts.specialistBowlers < reqs.minSpecialistBowlers) {
        bowlParts.push(`${counts.specialistBowlers}/${reqs.minSpecialistBowlers} specialist bowlers`);
      }
      if (counts.purePaceBowlers < reqs.minPaceBowlers) {
        bowlParts.push(`${counts.purePaceBowlers}/${reqs.minPaceBowlers} pace`);
      }
      if (counts.pureSpinBowlers < reqs.minSpinBowlers) {
        bowlParts.push(`${counts.pureSpinBowlers}/${reqs.minSpinBowlers} spin`);
      }
      issues.push({
        franchiseCode: f.code,
        severity: 'ERROR',
        code: 'LOW_BOWLERS',
        message: `${f.code} bowling depth shortfall (${bowlParts.join(', ') || `${counts.specialistBowlers} specialist bowlers`}).`
      });
    }

    if (counts.batters < reqs.minBatters || counts.allRounders < reqs.minAllRounders) {
      const parts: string[] = [];
      if (counts.batters < reqs.minBatters) {
        parts.push(`${counts.batters}/${reqs.minBatters} batters`);
      }
      if (counts.allRounders < reqs.minAllRounders) {
        parts.push(`${counts.allRounders}/${reqs.minAllRounders} all-rounders`);
      }
      issues.push({
        franchiseCode: f.code,
        severity: 'ERROR',
        code: 'ROLE_IMBALANCE',
        message: `${f.code} squad role mix shortfall (${parts.join(', ')}).`
      });
    }
  }

  return issues;
}

export function buildSeasonSnapshotFromAuction(
  auctionState: AuctionState,
  seasonId?: string
): SeasonSnapshot {
  if (auctionState.phase !== 'COMPLETED') {
    throw new Error('Complete the Mega Auction before finalizing squads for the tournament.');
  }

  const now = new Date().toISOString();
  const report = buildAuctionResultsReport(auctionState);
  const franchises = {} as Record<FranchiseCode, SeasonFranchiseSnapshot>;

  for (const info of FRANCHISES) {
    const fState = auctionState.franchises[info.code];
    const squadRecords: TournamentPlayerRecord[] = fState.squad.map((acq) => {
      const profile = PLAYER_BY_ID[acq.playerId];
      return {
        ...acq,
        battingStyle: profile?.battingStyle ?? 'Right-hand bat',
        bowlingStyle: profile?.bowlingStyle ?? 'Does not bowl',
        dateOfBirth: profile?.dateOfBirth ?? null,
        age: profile?.age ?? null,
        iplFranchiseHistory: profile?.iplFranchiseHistory ?? [],
        iplFranchiseStints: profile?.iplFranchiseStints ?? [],
        attributes: profile?.attributes ?? {
          powerHitting: 68,
          anchoring: 68,
          finishing: 66,
          paceBowling: 55,
          spinBowling: 55,
          deathBowling: 55,
          fielding: 72,
          experience: 65,
          consistency: 68,
          recentForm: 72
        },
        careerStats: profile ? { ...profile.stats } : emptyCareerStats(),
        formatStats: profile?.formatStats ?? null,
        profileAuditStatus: profile?.profileAuditStatus ?? 'REVIEW_REQUIRED',
        seasonStats: emptySeasonStats(),
        isAvailable: true
      };
    });

    const totalSpentLakhs = fState.initialPurseLakhs - fState.purseRemainingLakhs;

    franchises[info.code] = {
      code: info.code,
      name: info.name,
      shortName: info.shortName,
      city: info.city,
      homeVenueId: info.homeVenueId,
      primaryColor: info.primaryColor,
      secondaryColor: info.secondaryColor,
      titles: info.titles,
      isHuman: Boolean(fState.isHuman),
      strategy: FRANCHISE_BY_CODE[info.code].strategy,
      initialPurseLakhs: fState.initialPurseLakhs,
      purseRemainingLakhs: fState.purseRemainingLakhs,
      totalSpentLakhs,
      squad: squadRecords,
      analysis: analyzeSquad(squadRecords, info.code, auctionState.config)
    };
  }

  const complianceIssues = evaluateSeasonCompliance(
    franchises,
    auctionState.config.minSquadSize,
    auctionState.config.maxOverseas,
    auctionState.config.maxSquadSize
  );

  return {
    id: seasonId ?? crypto.randomUUID(),
    sourceAuctionId: auctionState.id,
    createdAt: now,
    updatedAt: now,
    status: 'SQUAD_FINALIZED',
    tournamentStage: 'PRE_TOURNAMENT',
    auctionConfig: { ...auctionState.config, mode: 'MEGA_AUCTION' },
    auctionSeed: auctionState.seed,
    userFranchise: auctionState.config.userFranchise,
    franchises,
    unsoldPoolIds: [...auctionState.unsoldPlayerIds],
    auctionSummary: {
      auctionName: report.auctionName,
      totalPlayersAuctioned: report.totalPlayersAuctioned,
      totalSold: report.totalSold,
      totalUnsold: report.totalUnsold,
      totalMoneySpentLakhs: report.totalMoneySpentLakhs,
      highestPricedPlayers: report.highestPricedPlayers
    },
    tournamentConfig: getDefaultTournamentConfig(auctionState.config.auctionName),
    complianceIssues,
    fixtures: [],
    scheduleGeneratedAt: null,
    scheduleValidation: null
  };
}

export function ensureSeasonSchedule(
  season: SeasonSnapshot,
  forceReset = false
): { season: SeasonSnapshot; reused: boolean } {
  if (season.fixtures.length > 0 && !forceReset) {
    return { season, reused: true };
  }

  season.complianceIssues = evaluateSeasonCompliance(
    season.franchises,
    season.auctionConfig.minSquadSize,
    season.auctionConfig.maxOverseas,
    season.auctionConfig.maxSquadSize
  );
  const blocking = season.complianceIssues.filter((i) => i.severity === 'ERROR');
  if (blocking.length > 0) {
    throw new Error('Resolve all squad compliance errors before generating tournament fixtures.');
  }

  const seedOffset = forceReset ? Math.floor(Date.now() % 100000) : 0;
  const { fixtures, validation } = generateLeagueFixtures(
    season.franchises,
    season.tournamentConfig,
    season.auctionSeed + seedOffset
  );

  const now = new Date().toISOString();
  season.fixtures = fixtures;
  season.scheduleValidation = validation;
  season.scheduleGeneratedAt = now;
  season.status = 'TOURNAMENT_ACTIVE';
  season.tournamentStage = 'LEAGUE_STAGE';
  if (forceReset) {
    season.champion = null;
    season.runnerUp = null;
    recalculateAllSeasonStatsFromCompletedFixtures(season);
  }
  season.updatedAt = now;

  return { season, reused: false };
}

export function signUnsoldPlayerToSeasonFranchise(
  season: SeasonSnapshot,
  franchiseCode: FranchiseCode,
  playerId: string
): SeasonSnapshot {
  const team = season.franchises[franchiseCode];
  if (!team) {
    throw new Error('Franchise not found in season snapshot.');
  }
  const idx = season.unsoldPoolIds.indexOf(playerId);
  if (idx === -1) {
    throw new Error('Selected player is not available in the unsold pool.');
  }
  const profile = PLAYER_BY_ID[playerId];
  if (!profile) {
    throw new Error('Player profile not found.');
  }

  if (team.squad.length >= season.auctionConfig.maxSquadSize) {
    throw new Error(`${team.code} has already reached the maximum squad size (${season.auctionConfig.maxSquadSize}).`);
  }
  if (profile.isOverseas && team.analysis.overseasCount >= season.auctionConfig.maxOverseas) {
    throw new Error(`${team.code} has reached its overseas quota (${season.auctionConfig.maxOverseas}).`);
  }

  const {
    counts,
    totalMandatoryGaps,
    missingRoleLabels,
    doesRoleFillGap
  } = getMandatoryRoleGaps(team.code, team.squad, season.auctionConfig);
  if (!team.isHuman && totalMandatoryGaps > 0) {
    const slotsRemainingInMaxAfter = Math.max(
      0,
      season.auctionConfig.maxSquadSize - (counts.totalPlayers + 1)
    );
    const gapsRemainingAfter = totalMandatoryGaps - (doesRoleFillGap(profile.role) ? 1 : 0);
    if (slotsRemainingInMaxAfter < gapsRemainingAfter) {
      throw new Error(
        `${team.code} must reserve remaining squad slots for required team mix (needs ${missingRoleLabels.join(', ')}).`
      );
    }
  }

  const priceLakhs = Math.min(profile.defaultBasePriceLakhs, Math.max(30, team.purseRemainingLakhs));
  if (team.purseRemainingLakhs < priceLakhs) {
    throw new Error(`${team.code} does not have enough remaining purse for this signing.`);
  }

  const acquiredRecord: TournamentPlayerRecord = {
    playerId: profile.id,
    name: profile.name,
    nationality: profile.nationality,
    isOverseas: profile.isOverseas,
    role: profile.role,
    tacticalTags: profile.tacticalTags,
    cappedStatus: 'Capped',
    dataOrigin: profile.dataOrigin,
    basePriceLakhs: profile.defaultBasePriceLakhs,
    purchasePriceLakhs: priceLakhs,
    fairMarketValueLakhs: profile.defaultBasePriceLakhs,
    acquiredAtLot: 999,
    auctionSet: 'Supplementary Draft',
    battingStyle: profile.battingStyle,
    bowlingStyle: profile.bowlingStyle,
    dateOfBirth: profile.dateOfBirth ?? null,
    age: profile.age,
    iplFranchiseHistory: profile.iplFranchiseHistory,
    iplFranchiseStints: profile.iplFranchiseStints ?? [],
    attributes: profile.attributes,
    careerStats: { ...profile.stats },
    formatStats: profile.formatStats ?? null,
    profileAuditStatus: profile.profileAuditStatus ?? 'REVIEW_REQUIRED',
    seasonStats: emptySeasonStats(),
    isAvailable: true
  };

  team.squad.push(acquiredRecord);
  team.purseRemainingLakhs -= priceLakhs;
  team.totalSpentLakhs = team.initialPurseLakhs - team.purseRemainingLakhs;
  team.analysis = analyzeSquad(team.squad, team.code, season.auctionConfig);

  season.unsoldPoolIds.splice(idx, 1);
  season.complianceIssues = evaluateSeasonCompliance(
    season.franchises,
    season.auctionConfig.minSquadSize,
    season.auctionConfig.maxOverseas,
    season.auctionConfig.maxSquadSize
  );
  season.updatedAt = new Date().toISOString();
  return season;
}

export function autoResolveSeasonCompliance(
  season: SeasonSnapshot,
  targetFranchise?: FranchiseCode
): SeasonSnapshot {
  const codes = targetFranchise ? [targetFranchise] : FRANCHISES.map((f) => f.code);

  const pickBestUnsoldForRole = (
    team: SeasonFranchiseSnapshot,
    predicate: (p: NonNullable<(typeof PLAYER_BY_ID)[string]>) => boolean
  ): string | undefined => {
    const candidates = season.unsoldPoolIds.filter((pid) => {
      const p = PLAYER_BY_ID[pid];
      if (!p || !predicate(p)) return false;
      if (p.isOverseas && team.analysis.overseasCount >= season.auctionConfig.maxOverseas) return false;
      return team.purseRemainingLakhs >= 30;
    });
    if (candidates.length === 0) return undefined;
    const wantsOverseas = team.analysis.overseasCount < season.auctionConfig.maxOverseas;
    candidates.sort((idA, idB) => {
      const a = PLAYER_BY_ID[idA]!;
      const b = PLAYER_BY_ID[idB]!;
      const priceDiff = a.defaultBasePriceLakhs - b.defaultBasePriceLakhs;
      if (wantsOverseas && priceDiff !== 0) return priceDiff;
      if (a.isOverseas !== b.isOverseas) {
        return wantsOverseas ? (a.isOverseas ? -1 : 1) : a.isOverseas ? 1 : -1;
      }
      return priceDiff;
    });
    return candidates[0];
  };

  for (const code of codes) {
    const team = season.franchises[code];
    if (!team) continue;

    const reqs = getSquadCompositionRequirements(code, season.auctionConfig);

    // 1. Ensure 3 wicketkeepers if missing
    while (
      team.analysis.wicketkeepers < reqs.minWicketkeepers &&
      team.squad.length < season.auctionConfig.maxSquadSize &&
      season.unsoldPoolIds.length > 0 &&
      team.purseRemainingLakhs >= 30
    ) {
      const wkId = pickBestUnsoldForRole(team, (p) => p.role === 'Wicketkeeper Batter');
      if (!wkId) break;
      signUnsoldPlayerToSeasonFranchise(season, code, wkId);
    }

    // 2. Fill remaining minimum squad slots and open role balance gaps up to minSquadSize (or maxSquadSize for missing core roles)
    while (
      season.unsoldPoolIds.length > 0 &&
      team.purseRemainingLakhs >= 30 &&
      team.squad.length < season.auctionConfig.maxSquadSize
    ) {
      const counts = getSquadRoleCounts(team.squad);
      const belowMinSquad = team.squad.length < season.auctionConfig.minSquadSize;
      const enforceRoleMix = !team.isHuman;
      const needPace = enforceRoleMix && counts.purePaceBowlers < reqs.minPaceBowlers;
      const needSpin = enforceRoleMix && counts.pureSpinBowlers < reqs.minSpinBowlers;
      const needBowlers = enforceRoleMix && counts.specialistBowlers < reqs.minSpecialistBowlers;
      const needAllRounders = enforceRoleMix && counts.allRounders < reqs.minAllRounders;
      const needBatters = enforceRoleMix && counts.batters < reqs.minBatters;
      const hasRoleGap = needPace || needSpin || needBowlers || needAllRounders || needBatters;

      if (!belowMinSquad && !hasRoleGap) break;

      let candidateId: string | undefined;
      if (needPace) {
        candidateId = pickBestUnsoldForRole(team, (p) => p.role === 'Fast Bowler');
      }
      if (!candidateId && needSpin) {
        candidateId = pickBestUnsoldForRole(team, (p) => p.role === 'Spin Bowler');
      }
      if (!candidateId && needBowlers) {
        candidateId = pickBestUnsoldForRole(
          team,
          (p) => p.role === 'Fast Bowler' || p.role === 'Spin Bowler'
        );
      }
      if (!candidateId && needAllRounders) {
        candidateId = pickBestUnsoldForRole(
          team,
          (p) => p.role === 'Batting All-rounder' || p.role === 'Bowling All-rounder'
        );
      }
      if (!candidateId && needBatters) {
        candidateId = pickBestUnsoldForRole(team, (p) => p.role === 'Batter');
      }
      if (!candidateId && belowMinSquad) {
        candidateId = pickBestUnsoldForRole(team, (p) => p.role !== 'Wicketkeeper Batter');
      }
      if (!candidateId && belowMinSquad) {
        candidateId = pickBestUnsoldForRole(team, () => true);
      }

      if (!candidateId) break;
      signUnsoldPlayerToSeasonFranchise(season, code, candidateId);
    }
  }

  season.complianceIssues = evaluateSeasonCompliance(
    season.franchises,
    season.auctionConfig.minSquadSize,
    season.auctionConfig.maxOverseas,
    season.auctionConfig.maxSquadSize
  );
  season.updatedAt = new Date().toISOString();
  return season;
}

// ==================== PHASE 3: PLAYING XI, TEAM MANAGEMENT & TOSS ====================

function findFixtureOrThrow(season: SeasonSnapshot, fixtureId: string): TournamentFixture {
  const fixture = season.fixtures.find((f) => f.id === fixtureId);
  if (!fixture) {
    throw new Error(`Fixture ${fixtureId} not found in season ${season.id}.`);
  }
  return fixture;
}

export function findPreviousSelectionForFranchise(
  season: SeasonSnapshot,
  currentFixtureId: string,
  franchiseCode: FranchiseCode
): TeamMatchSelection | null {
  const currentFixture = season.fixtures.find((f) => f.id === currentFixtureId);
  const currentNum = currentFixture?.matchNumber ?? Number.MAX_SAFE_INTEGER;

  const candidates: Array<{ matchNumber: number; confirmed: boolean; selection: TeamMatchSelection }> = [];

  for (const f of season.fixtures) {
    if (f.id === currentFixtureId || !f.preparation) continue;
    const sel =
      f.preparation.homeSelection.franchiseCode === franchiseCode
        ? f.preparation.homeSelection
        : f.preparation.awaySelection.franchiseCode === franchiseCode
          ? f.preparation.awaySelection
          : null;
    if (!sel || sel.playingXIIds.length !== 11) continue;
    candidates.push({
      matchNumber: f.matchNumber,
      confirmed: sel.isConfirmed,
      selection: sel
    });
  }

  if (candidates.length === 0) return null;

  // Prefer confirmed earlier matches, then latest matchNumber
  candidates.sort((a, b) => {
    const aPrior = a.matchNumber < currentNum ? 1 : 0;
    const bPrior = b.matchNumber < currentNum ? 1 : 0;
    if (aPrior !== bPrior) return bPrior - aPrior;
    if (a.confirmed !== b.confirmed) return (b.confirmed ? 1 : 0) - (a.confirmed ? 1 : 0);
    return b.matchNumber - a.matchNumber;
  });

  return candidates[0].selection;
}

export function prepareMatchForSeason(
  season: SeasonSnapshot,
  fixtureId: string
): { fixture: TournamentFixture; previousSelectionAvailable: boolean; initialized: boolean } {
  const fixture = findFixtureOrThrow(season, fixtureId);
  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  if (!homeTeam || !awayTeam) {
    throw new Error('Franchise data missing for fixture.');
  }
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];

  let initialized = false;
  if (!fixture.preparation) {
    fixture.preparation = initializeFixturePreparation(
      fixture,
      homeTeam,
      awayTeam,
      venue,
      season.tournamentConfig,
      season.auctionSeed
    );
    season.updatedAt = new Date().toISOString();
    initialized = true;
  }

  const ctrl = resolveControlledFranchise(fixture, homeTeam, awayTeam);
  const lookupTeam = ctrl.controlledFranchise ?? season.userFranchise;
  const prev = findPreviousSelectionForFranchise(season, fixtureId, lookupTeam);
  return {
    fixture,
    previousSelectionAvailable: Boolean(prev),
    initialized
  };
}

export function configureMatchControlForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  options: {
    controlMode: MatchControlMode;
    controlledFranchise?: FranchiseCode | null;
    controlSettingsOverride?: ControlSettings | null;
  }
): { fixture: TournamentFixture; previousSelectionAvailable: boolean } {
  const fixture = findFixtureOrThrow(season, fixtureId);
  if (fixture.status === 'COMPLETED' || fixture.matchState) {
    throw new Error('Team control cannot be altered after the match has started or completed.');
  }

  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  if (!homeTeam || !awayTeam) {
    throw new Error('Participating franchises missing from Season Snapshot.');
  }

  if (options.controlMode === 'MANUAL_SINGLE_TEAM') {
    const fc = options.controlledFranchise;
    if (!fc || (fc !== fixture.homeFranchise && fc !== fixture.awayFranchise)) {
      throw new Error(
        `Controlled franchise must be either ${fixture.homeFranchise} or ${fixture.awayFranchise}.`
      );
    }
  }

  const effectiveSettings = options.controlSettingsOverride ?? season.tournamentConfig.controlSettings;
  const existing = fixture.preparation;
  const now = new Date().toISOString();

  if (options.controlMode === 'AI_SIMULATE_BOTH') {
    const homeAI = selectAIPlayingXI(
      homeTeam,
      awayTeam,
      venue,
      season.tournamentConfig,
      season.auctionSeed + fixture.matchNumber,
      true,
      { enforceAIComposition: true }
    );
    homeAI.isHuman = false;
    const awayAI = selectAIPlayingXI(
      awayTeam,
      homeTeam,
      venue,
      season.tournamentConfig,
      season.auctionSeed + fixture.matchNumber,
      true,
      { enforceAIComposition: true }
    );
    awayAI.isHuman = false;

    fixture.preparation = {
      fixtureId: fixture.id,
      matchNumber: fixture.matchNumber,
      stage: 'TOSS',
      controlMode: 'AI_SIMULATE_BOTH',
      controlledFranchise: null,
      controlSettingsOverride: options.controlSettingsOverride ?? null,
      homeSelection: homeAI,
      awaySelection: awayAI,
      tossWinner: null,
      tossCaller: null,
      tossCoinFace: null,
      tossDecision: null,
      tossReasoning: null,
      tossCompletedAt: null,
      readyAt: null,
      updatedAt: now
    };

    executeCoinToss(
      fixture.preparation,
      fixture,
      homeTeam,
      awayTeam,
      venue,
      season.auctionConfig.simulatedConditions,
      season.tournamentConfig
    );

    season.updatedAt = now;
    return { fixture, previousSelectionAvailable: false };
  }

  const controlledCode = options.controlledFranchise!;
  const prevControlled = existing?.controlledFranchise ?? null;

  // Preserve valid human draft if reopening the exact same controlled team, else build fresh
  const buildSide = (
    team: SeasonFranchiseSnapshot,
    opp: SeasonFranchiseSnapshot,
    existingSel?: TeamMatchSelection
  ): TeamMatchSelection => {
    const isHuman = team.code === controlledCode;
    if (!isHuman) {
      const aiSel = selectAIPlayingXI(
        team,
        opp,
        venue,
        season.tournamentConfig,
        season.auctionSeed + fixture.matchNumber,
        true,
        { enforceAIComposition: true }
      );
      aiSel.isHuman = false;
      return aiSel;
    }

    if (existingSel && prevControlled === controlledCode && existingSel.franchiseCode === team.code) {
      return { ...existingSel, isHuman: true };
    }

    if (effectiveSettings.autoPlayingXI || effectiveSettings.fullAutoMatch) {
      const suggested = selectAIPlayingXI(
        team,
        opp,
        venue,
        season.tournamentConfig,
        season.auctionSeed + fixture.matchNumber,
        false,
        { enforceAIComposition: false }
      );
      suggested.isHuman = true;
      return suggested;
    }

    const empty = createEmptyHumanSelection(team);
    empty.isHuman = true;
    return empty;
  };

  const homeSelection = buildSide(homeTeam, awayTeam, existing?.homeSelection);
  const awaySelection = buildSide(awayTeam, homeTeam, existing?.awaySelection);

  const sameSetupAndReady =
    existing &&
    prevControlled === controlledCode &&
    existing.controlMode === 'MANUAL_SINGLE_TEAM' &&
    homeSelection.isConfirmed &&
    awaySelection.isConfirmed;

  fixture.preparation = {
    fixtureId: fixture.id,
    matchNumber: fixture.matchNumber,
    stage: sameSetupAndReady
      ? existing.stage
      : homeSelection.isConfirmed && awaySelection.isConfirmed
        ? 'TOSS'
        : 'SELECTING_XI',
    controlMode: 'MANUAL_SINGLE_TEAM',
    controlledFranchise: controlledCode,
    controlSettingsOverride: options.controlSettingsOverride ?? existing?.controlSettingsOverride ?? null,
    homeSelection,
    awaySelection,
    tossWinner: sameSetupAndReady ? existing.tossWinner : null,
    tossCaller: sameSetupAndReady ? existing.tossCaller : null,
    tossCoinFace: sameSetupAndReady ? existing.tossCoinFace : null,
    tossDecision: sameSetupAndReady ? existing.tossDecision : null,
    tossReasoning: sameSetupAndReady ? existing.tossReasoning : null,
    tossCompletedAt: sameSetupAndReady ? existing.tossCompletedAt : null,
    readyAt: sameSetupAndReady ? existing.readyAt : null,
    updatedAt: now
  };

  season.updatedAt = now;
  const prev = findPreviousSelectionForFranchise(season, fixtureId, controlledCode);
  return { fixture, previousSelectionAvailable: Boolean(prev) };
}

export function updateMatchSelectionForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  payload: {
    franchiseCode?: FranchiseCode;
    selection?: Partial<TeamMatchSelection>;
    confirm?: boolean;
    copyFromPrevious?: boolean;
    autoSuggest?: boolean;
  }
): {
  fixture: TournamentFixture;
  validation: MatchSelectionValidationResult;
  accepted: boolean;
} {
  const { fixture } = prepareMatchForSeason(season, fixtureId);
  const prep = fixture.preparation!;

  if (fixture.status !== 'UPCOMING' || prep.stage === 'COMPLETED' || prep.stage === 'IN_PROGRESS') {
    throw new Error('Playing XI cannot be modified once a match is in progress or completed.');
  }

  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  const ctrl = resolveControlledFranchise(fixture, homeTeam, awayTeam);

  // Identify target team (explicit payload franchiseCode first, then selection.franchiseCode, then controlled team)
  let side: 'home' | 'away' =
    ctrl.controlledFranchise === fixture.awayFranchise
      ? 'away'
      : ctrl.controlledFranchise === fixture.homeFranchise
        ? 'home'
        : homeTeam.isHuman
          ? 'home'
          : awayTeam.isHuman
            ? 'away'
            : 'home';

  const requestedCode = payload.franchiseCode ?? payload.selection?.franchiseCode;
  if (requestedCode) {
    if (requestedCode === fixture.homeFranchise) {
      side = 'home';
    } else if (requestedCode === fixture.awayFranchise) {
      side = 'away';
    } else {
      throw new Error(`Franchise ${requestedCode} is not participating in this fixture.`);
    }
  }

  const team = side === 'home' ? homeTeam : awayTeam;
  const oppTeam = side === 'home' ? awayTeam : homeTeam;
  const currentSelection = side === 'home' ? prep.homeSelection : prep.awaySelection;
  const isSideHuman =
    ctrl.controlMode === 'MANUAL_SINGLE_TEAM' && ctrl.controlledFranchise === team.code;

  let nextSelection: TeamMatchSelection;

  if (payload.copyFromPrevious) {
    const prev = findPreviousSelectionForFranchise(season, fixtureId, team.code);
    if (!prev) {
      throw new Error(`No previous match Playing XI found for ${team.code} to reuse.`);
    }
    nextSelection = cloneSelectionForNewMatch(prev, team, season.tournamentConfig);
    nextSelection.isHuman = isSideHuman;
  } else if (payload.autoSuggest) {
    nextSelection = selectAIPlayingXI(
      team,
      oppTeam,
      venue,
      season.tournamentConfig,
      season.auctionSeed + fixture.matchNumber,
      false,
      { enforceAIComposition: !isSideHuman }
    );
    nextSelection.isHuman = isSideHuman;
  } else {
    const raw = payload.selection ?? {};
    const playingXIIds = Array.isArray(raw.playingXIIds)
      ? raw.playingXIIds.filter((id): id is string => typeof id === 'string')
      : currentSelection.playingXIIds;
    const xiSet = new Set(playingXIIds);

    const battingOrderIds = Array.isArray(raw.battingOrderIds)
      ? raw.battingOrderIds.filter((id): id is string => typeof id === 'string')
      : playingXIIds;

    const preferredBowlerIds = Array.isArray(raw.preferredBowlerIds)
      ? raw.preferredBowlerIds.filter((id): id is string => typeof id === 'string')
      : currentSelection.preferredBowlerIds.filter((id) => xiSet.has(id));

    const substituteBenchIds = Array.isArray(raw.substituteBenchIds)
      ? raw.substituteBenchIds.filter((id): id is string => typeof id === 'string')
      : team.squad.filter((p) => p.isAvailable && !xiSet.has(p.playerId)).map((p) => p.playerId);

    const impactPlayerCandidateIds = season.tournamentConfig.impactPlayerEnabled
      ? Array.isArray(raw.impactPlayerCandidateIds)
        ? raw.impactPlayerCandidateIds.filter((id): id is string => typeof id === 'string')
        : currentSelection.impactPlayerCandidateIds.filter((id) => !xiSet.has(id))
      : [];

    const primaryImpactPlayerId = season.tournamentConfig.impactPlayerEnabled
      ? typeof raw.primaryImpactPlayerId === 'string'
        ? raw.primaryImpactPlayerId
        : raw.primaryImpactPlayerId === null
          ? null
          : currentSelection.primaryImpactPlayerId
      : null;

    nextSelection = {
      franchiseCode: team.code,
      isHuman: isSideHuman,
      playingXIIds,
      captainId: typeof raw.captainId === 'string' ? raw.captainId : currentSelection.captainId,
      viceCaptainId:
        typeof raw.viceCaptainId === 'string' ? raw.viceCaptainId : currentSelection.viceCaptainId,
      wicketkeeperId:
        typeof raw.wicketkeeperId === 'string' ? raw.wicketkeeperId : currentSelection.wicketkeeperId,
      battingOrderIds,
      preferredBowlerIds,
      substituteBenchIds,
      impactPlayerCandidateIds,
      primaryImpactPlayerId,
      isConfirmed: false,
      selectionReasoning:
        raw.selectionReasoning ??
        (!isSideHuman ? 'Custom opponent lineup configured manually.' : currentSelection.selectionReasoning)
    };
  }

  const validation = validateTeamMatchSelection(nextSelection, team, season.tournamentConfig);
  const wantConfirm = payload.confirm === true;

  if (wantConfirm && !validation.valid) {
    return {
      fixture,
      validation,
      accepted: false
    };
  }

  nextSelection.isConfirmed = wantConfirm && validation.valid;

  if (side === 'home') {
    prep.homeSelection = nextSelection;
  } else {
    prep.awaySelection = nextSelection;
  }

  // Ensure AI opponent has an up-to-date confirmed selection
  const isOppHuman =
    ctrl.controlMode === 'MANUAL_SINGLE_TEAM' && ctrl.controlledFranchise === oppTeam.code;
  if (!isOppHuman) {
    const oppSelection = side === 'home' ? prep.awaySelection : prep.homeSelection;
    if (!oppSelection.isConfirmed) {
      const rebuiltOpp = selectAIPlayingXI(
        oppTeam,
        team,
        venue,
        season.tournamentConfig,
        season.auctionSeed + fixture.matchNumber,
        true,
        { enforceAIComposition: true }
      );
      rebuiltOpp.isHuman = false;
      if (side === 'home') prep.awaySelection = rebuiltOpp;
      else prep.homeSelection = rebuiltOpp;
    }
  }

  // Reset toss whenever XI changes or re-unlocks
  prep.tossWinner = null;
  prep.tossCaller = null;
  prep.tossCoinFace = null;
  prep.tossDecision = null;
  prep.tossReasoning = null;
  prep.tossCompletedAt = null;
  prep.readyAt = null;
  prep.stage =
    prep.homeSelection.isConfirmed && prep.awaySelection.isConfirmed ? 'TOSS' : 'SELECTING_XI';

  const now = new Date().toISOString();
  prep.updatedAt = now;
  season.updatedAt = now;

  return {
    fixture,
    validation,
    accepted: true
  };
}

export function reopenMatchSelectionForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  targetFranchiseCode?: FranchiseCode
): TournamentFixture {
  const { fixture } = prepareMatchForSeason(season, fixtureId);
  const prep = fixture.preparation!;
  if (fixture.status !== 'UPCOMING' || prep.stage === 'COMPLETED' || prep.stage === 'IN_PROGRESS') {
    throw new Error('Cannot reopen Playing XI after match start.');
  }

  if (targetFranchiseCode) {
    if (targetFranchiseCode === fixture.homeFranchise) {
      prep.homeSelection.isConfirmed = false;
    } else if (targetFranchiseCode === fixture.awayFranchise) {
      prep.awaySelection.isConfirmed = false;
    } else {
      throw new Error(`Franchise ${targetFranchiseCode} is not participating in this fixture.`);
    }
  } else {
    if (prep.homeSelection.isHuman) prep.homeSelection.isConfirmed = false;
    if (prep.awaySelection.isHuman) prep.awaySelection.isConfirmed = false;
  }

  prep.tossWinner = null;
  prep.tossCaller = null;
  prep.tossCoinFace = null;
  prep.tossDecision = null;
  prep.tossReasoning = null;
  prep.tossCompletedAt = null;
  prep.readyAt = null;
  prep.stage = 'SELECTING_XI';

  const now = new Date().toISOString();
  prep.updatedAt = now;
  season.updatedAt = now;
  return fixture;
}

export function conductMatchTossForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  forcedBit?: 0 | 1
): TournamentFixture {
  const { fixture } = prepareMatchForSeason(season, fixtureId);
  const prep = fixture.preparation!;

  if (fixture.status !== 'UPCOMING' || prep.stage === 'COMPLETED' || prep.stage === 'IN_PROGRESS') {
    throw new Error('Cannot conduct toss for a completed or active match.');
  }

  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];

  const homeVal = validateTeamMatchSelection(prep.homeSelection, homeTeam, season.tournamentConfig);
  if (!homeVal.valid || !prep.homeSelection.isConfirmed) {
    throw new Error(`${homeTeam.code} Playing XI must be valid and confirmed before the toss.`);
  }
  const awayVal = validateTeamMatchSelection(prep.awaySelection, awayTeam, season.tournamentConfig);
  if (!awayVal.valid || !prep.awaySelection.isConfirmed) {
    throw new Error(`${awayTeam.code} Playing XI must be valid and confirmed before the toss.`);
  }

  executeCoinToss(
    prep,
    fixture,
    homeTeam,
    awayTeam,
    venue,
    season.auctionConfig.simulatedConditions,
    season.tournamentConfig,
    forcedBit
  );
  season.updatedAt = prep.updatedAt;
  return fixture;
}

export function submitHumanTossDecisionForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  decision: TossDecision
): TournamentFixture {
  const { fixture } = prepareMatchForSeason(season, fixtureId);
  const prep = fixture.preparation!;

  if (prep.stage !== 'TOSS' || !prep.tossWinner) {
    throw new Error('Conduct the coin toss before choosing to bat or bowl.');
  }

  const winnerTeam = season.franchises[prep.tossWinner];
  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const ctrl = resolveControlledFranchise(fixture, homeTeam, awayTeam);

  if (ctrl.controlMode !== 'MANUAL_SINGLE_TEAM' || ctrl.controlledFranchise !== prep.tossWinner) {
    throw new Error('Only the user-controlled toss winner can submit a manual toss decision.');
  }

  const now = new Date().toISOString();
  prep.tossDecision = decision;
  prep.tossReasoning = `${winnerTeam.name} won the toss (${prep.tossCoinFace ?? 'COIN'}) and elected to ${
    decision === 'BAT' ? 'bat' : 'bowl'
  } first.`;
  prep.tossCompletedAt = now;
  prep.readyAt = now;
  prep.stage = 'MATCH_READY';
  prep.updatedAt = now;
  season.updatedAt = now;
  return fixture;
}

// ==================== PHASE 4: LIVE MATCH ENGINE & TOURNAMENT EXECUTION ====================

export function startOrSimulateLiveMatchForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  options?: {
    simulateImmediately?: boolean;
  }
): { fixture: TournamentFixture; liveMatchState: LiveMatchState } {
  const fixture = findFixtureOrThrow(season, fixtureId);

  if (fixture.status === 'COMPLETED' && fixture.matchState) {
    throw new Error(`Match #${fixture.matchNumber} is already completed and locked.`);
  }

  if (options?.simulateImmediately) {
    if (!fixture.matchState) {
      configureMatchControlForSeason(season, fixtureId, {
        controlMode: 'AI_SIMULATE_BOTH',
        controlledFranchise: null
      });
      const live = createLiveMatchState(season, fixture);
      fixture.matchState = live;
    }
    simulateEntireMatchToCompletion(fixture.matchState, season, fixture);
    reconcileSeasonProgress(season);
    season.updatedAt = new Date().toISOString();
    return { fixture, liveMatchState: fixture.matchState };
  }

  if (fixture.matchState) {
    return { fixture, liveMatchState: fixture.matchState };
  }

  const prep = fixture.preparation;
  if (!prep || prep.stage !== 'MATCH_READY') {
    throw new Error('Complete Playing XI selection and the coin toss before starting the live match.');
  }

  const live = createLiveMatchState(season, fixture);
  syncFixtureResultFromLiveState(fixture, live);
  season.updatedAt = live.updatedAt;
  return { fixture, liveMatchState: live };
}

export function stepLiveMatchForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  mode: 'BALL' | 'OVER' | 'FAST',
  autoContinueInningsBreak = false
): { fixture: TournamentFixture; liveMatchState: LiveMatchState } {
  const fixture = findFixtureOrThrow(season, fixtureId);
  if (fixture.status === 'COMPLETED') {
    throw new Error(`Match #${fixture.matchNumber} is already completed and locked.`);
  }
  if (!fixture.matchState) {
    throw new Error('Match has not started yet.');
  }

  advanceLiveMatch(fixture.matchState, season, fixture, mode, {
    autoContinueInningsBreak
  });
  reconcileSeasonProgress(season);
  season.updatedAt = new Date().toISOString();
  return { fixture, liveMatchState: fixture.matchState };
}

export function submitLiveMatchDecisionForSeason(
  season: SeasonSnapshot,
  fixtureId: string,
  payload: {
    type: 'SELECT_NEXT_BATTER' | 'SELECT_BOWLER' | 'IMPACT_PLAYER_DECISION' | 'START_SECOND_INNINGS';
    playerId?: string;
    replacePlayerId?: string;
    skipImpact?: boolean;
  }
): { fixture: TournamentFixture; liveMatchState: LiveMatchState } {
  const fixture = findFixtureOrThrow(season, fixtureId);
  if (fixture.status === 'COMPLETED') {
    throw new Error('Completed fixtures cannot be modified.');
  }
  if (!fixture.matchState) {
    throw new Error('Live match state not found.');
  }

  if (payload.type === 'START_SECOND_INNINGS') {
    startSecondInnings(fixture.matchState, season, fixture);
    syncFixtureResultFromLiveState(fixture, fixture.matchState);
  } else if (payload.type === 'SELECT_NEXT_BATTER') {
    if (!payload.playerId) throw new Error('Select a batter.');
    applyManualNextBatterSelection(fixture.matchState, season, fixture, payload.playerId);
  } else if (payload.type === 'SELECT_BOWLER') {
    if (!payload.playerId) throw new Error('Select a bowler.');
    applyManualBowlerSelection(fixture.matchState, season, fixture, payload.playerId);
  } else if (payload.type === 'IMPACT_PLAYER_DECISION') {
    applyManualImpactDecision(fixture.matchState, season, fixture, {
      skip: Boolean(payload.skipImpact),
      subInPlayerId: payload.playerId,
      replacePlayerId: payload.replacePlayerId
    });
  } else {
    throw new Error('Unsupported match decision type.');
  }

  reconcileSeasonProgress(season);
  season.updatedAt = new Date().toISOString();
  return { fixture, liveMatchState: fixture.matchState };
}

export function requestManualImpactWindowForSeason(
  season: SeasonSnapshot,
  fixtureId: string
): { fixture: TournamentFixture; liveMatchState: LiveMatchState } {
  const fixture = findFixtureOrThrow(season, fixtureId);
  if (fixture.status === 'COMPLETED') {
    throw new Error('Completed fixtures cannot be modified.');
  }
  if (!fixture.matchState) {
    throw new Error('Live match state not found.');
  }

  openManualImpactWindow(fixture.matchState, season, fixture);
  season.updatedAt = new Date().toISOString();
  return { fixture, liveMatchState: fixture.matchState };
}

export function deleteOrResetPlayedMatchForSeason(
  season: SeasonSnapshot,
  fixtureId: string
): { fixture: TournamentFixture } {
  const fixture = findFixtureOrThrow(season, fixtureId);
  const hasPlayedOrActiveData =
    fixture.status === 'COMPLETED' ||
    fixture.status === 'IN_PROGRESS' ||
    Boolean(fixture.matchState) ||
    Boolean(fixture.result);

  if (!hasPlayedOrActiveData) {
    throw new Error(`Match #${fixture.matchNumber} has not been played yet.`);
  }

  fixture.status = 'UPCOMING';
  fixture.result = null;
  fixture.matchState = null;
  fixture.preparation = null;
  fixture.statsApplied = false;

  const isLeague = !fixture.matchType || fixture.matchType === 'LEAGUE';
  if (isLeague) {
    // Removing a league result invalidates any generated Playoff fixtures
    season.fixtures = season.fixtures.filter((f) => !f.matchType || f.matchType === 'LEAGUE');
    season.champion = null;
    season.runnerUp = null;
    season.tournamentStage = 'LEAGUE_STAGE';
  } else if (fixture.matchType === 'QUALIFIER_1' || fixture.matchType === 'ELIMINATOR') {
    season.fixtures = season.fixtures.filter(
      (f) => f.matchType !== 'QUALIFIER_2' && f.matchType !== 'FINAL'
    );
    season.champion = null;
    season.runnerUp = null;
    season.tournamentStage = 'PLAYOFFS';
  } else if (fixture.matchType === 'QUALIFIER_2') {
    season.fixtures = season.fixtures.filter((f) => f.matchType !== 'FINAL');
    season.champion = null;
    season.runnerUp = null;
    season.tournamentStage = 'PLAYOFFS';
  } else if (fixture.matchType === 'FINAL') {
    season.champion = null;
    season.runnerUp = null;
    season.tournamentStage = 'PLAYOFFS';
  }

  recalculateAllSeasonStatsFromCompletedFixtures(season);
  return { fixture };
}
