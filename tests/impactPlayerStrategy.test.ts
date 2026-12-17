import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import {
  advanceLiveMatch,
  applyManualImpactDecision,
  createLiveMatchState,
  getActiveTeamXIIds,
  getImpactSwapOptions,
  openManualImpactWindow,
  recommendImpactSubstitution,
  simulateEntireMatchToCompletion,
  startSecondInnings
} from '../src/engine/cricketMatchEngine.ts';
import {
  getPlayerBattingRating,
  getPlayerBowlingRating
} from '../src/engine/matchPrepEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  conductMatchTossForSeason,
  configureMatchControlForSeason,
  ensureSeasonSchedule,
  submitHumanTossDecisionForSeason,
  updateMatchSelectionForSeason
} from '../src/engine/seasonManager.ts';
import type {
  FranchiseCode,
  LiveMatchState,
  PlayingRole,
  SeasonSnapshot,
  TeamMatchSelection,
  TournamentFixture,
  TournamentPlayerRecord
} from '../src/shared/types.ts';

interface HttpJsonResult<T = any> {
  status: number;
  ok: boolean;
  json: T;
  text: string;
}

async function reqJson<T = any>(
  baseUrl: string,
  route: string,
  init?: RequestInit
): Promise<HttpJsonResult<T>> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Connection: 'close',
      ...(init?.headers ?? {})
    }
  });
  const text = await res.text();
  return {
    status: res.status,
    ok: res.ok,
    json: text ? (JSON.parse(text) as T) : ({} as T),
    text
  };
}

interface SubprocessServer {
  baseUrl: string;
  stop: () => Promise<void>;
}

async function startSubprocessServer(dataDir: string): Promise<SubprocessServer> {
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const script = `
    const http = require('node:http');
    process.env.IPL_DISABLE_AUTO_LISTEN = '1';
    (async () => {
      const mod = await import('./server.ts');
      const srv = http.createServer(mod.app);
      srv.keepAliveTimeout = 65000;
      srv.listen(0, '127.0.0.1', () => {
        const a = srv.address();
        console.log('IMPACT_TEST_READY:' + a.port);
      });
      process.on('SIGTERM', () => srv.close(() => process.exit(0)));
    })();
  `;

  const child: ChildProcess = spawn(tsxBin, ['-e', script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      IPL_DATA_DIR: dataDir,
      IPL_DISABLE_AUTO_LISTEN: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const port = await new Promise<number>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out starting subprocess server. stdout=${stdout} stderr=${stderr}`));
    }, 15000);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
      const match = /IMPACT_TEST_READY:(\d+)/.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Subprocess exited early with code ${code}. stderr=${stderr}`));
    });
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    stop: async () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 4000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };
}

function makePlayer(
  id: string,
  name: string,
  role: PlayingRole,
  bat: number,
  bowl: number,
  options?: {
    isOverseas?: boolean;
    isAvailable?: boolean;
    tacticalTags?: TournamentPlayerRecord['tacticalTags'];
  }
): TournamentPlayerRecord {
  const isSpin = role === 'Spin Bowler';
  return {
    playerId: id,
    name,
    nationality: options?.isOverseas ? 'Australia' : 'India',
    isOverseas: Boolean(options?.isOverseas),
    role,
    tacticalTags: options?.tacticalTags ?? [],
    cappedStatus: 'Capped',
    dataOrigin: 'VERIFIED_PROFILE',
    basePriceLakhs: 200,
    purchasePriceLakhs: 500,
    fairMarketValueLakhs: 600,
    acquiredAtLot: 1,
    auctionSet: 'Set 1',
    battingStyle: 'Right-hand bat',
    bowlingStyle:
      role === 'Batter' || role === 'Wicketkeeper Batter'
        ? 'Does not bowl'
        : isSpin
          ? 'Slow left-arm orthodox'
          : 'Right-arm fast',
    age: 26,
    attributes: {
      powerHitting: bat,
      anchoring: bat,
      finishing: bat,
      paceBowling: isSpin ? 30 : bowl,
      spinBowling: isSpin ? bowl : 30,
      deathBowling: bowl,
      fielding: 75,
      experience: 75,
      consistency: 75,
      recentForm: 75
    },
    careerStats: {
      matches: 40,
      runs: 800,
      battingAvg: 30,
      strikeRate: 135,
      centuries: 0,
      halfCenturies: 4,
      wickets: 25,
      bowlingAvg: 26,
      economy: 8.1,
      bowlingStrikeRate: 19.2,
      catches: 15,
      stumpings: 0
    },
    seasonStats: {
      matches: 0,
      inningsBatted: 0,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      notOuts: 0,
      highestScore: 0,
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
      stumpings: 0,
      runOuts: 0,
      playerOfTheMatchAwards: 0
    },
    isAvailable: options?.isAvailable ?? true
  };
}

function buildControlledScenarioFixture(params?: {
  battingFirst?: FranchiseCode;
  bowlingFirst?: FranchiseCode;
  homeSquad?: TournamentPlayerRecord[];
  awaySquad?: TournamentPlayerRecord[];
  homeSelectionOverrides?: Partial<TeamMatchSelection>;
  awaySelectionOverrides?: Partial<TeamMatchSelection>;
  controlMode?: 'AI_SIMULATE_BOTH' | 'MANUAL_SINGLE_TEAM';
  controlledFranchise?: FranchiseCode | null;
  autoImpactPlayer?: boolean;
  maxOverseasInXI?: number;
  impactPlayerEnabled?: boolean;
}): { season: SeasonSnapshot; fixture: TournamentFixture; matchState: LiveMatchState } {
  const config = getDefaultAuctionConfig('MEGA_AUCTION', 'MI');
  const auction = createInitialAuctionState(config, { seed: 9101, allAI: true });
  accelerateAuctionWithAI(auction, true);
  let season = buildSeasonSnapshotFromAuction(auction);
  season = autoResolveSeasonCompliance(season);
  ensureSeasonSchedule(season, true);

  if (typeof params?.maxOverseasInXI === 'number') {
    season.tournamentConfig.maxOverseasInXI = params.maxOverseasInXI;
  }
  if (typeof params?.impactPlayerEnabled === 'boolean') {
    season.tournamentConfig.impactPlayerEnabled = params.impactPlayerEnabled;
  }

  const batFirst = params?.battingFirst ?? 'MI';
  const bowlFirst = params?.bowlingFirst ?? 'CSK';

  const makeBalancedSquad = (prefix: string): TournamentPlayerRecord[] => [
    makePlayer(`${prefix}_shaw`, `${prefix} Prithvi Shaw`, 'Batter', 84, 28, {
      tacticalTags: ['Opener']
    }),
    makePlayer(`${prefix}_wk`, `${prefix} Keeper WK`, 'Wicketkeeper Batter', 82, 26, {
      tacticalTags: ['Middle Order']
    }),
    makePlayer(`${prefix}_cap`, `${prefix} Captain Bat`, 'Batter', 86, 30, {
      tacticalTags: ['Top Order', 'Captaincy']
    }),
    makePlayer(`${prefix}_vc`, `${prefix} ViceCapt Bat`, 'Batter', 83, 32, {
      tacticalTags: ['Middle Order']
    }),
    makePlayer(`${prefix}_bat5`, `${prefix} Finisher Bat`, 'Batter', 80, 35, {
      tacticalTags: ['Finisher']
    }),
    makePlayer(`${prefix}_batar`, `${prefix} Bat AllRounder`, 'Batting All-rounder', 79, 68),
    makePlayer(`${prefix}_bowlar`, `${prefix} Bowl AllRounder`, 'Bowling All-rounder', 65, 81),
    makePlayer(`${prefix}_p1`, `${prefix} Pace One`, 'Fast Bowler', 40, 86),
    makePlayer(`${prefix}_p2`, `${prefix} Pace Two`, 'Fast Bowler', 35, 84),
    makePlayer(`${prefix}_sp1`, `${prefix} Spin One`, 'Spin Bowler', 38, 85),
    makePlayer(`${prefix}_p3`, `${prefix} Tail Bowler`, 'Fast Bowler', 28, 82),
    // Substitutes:
    makePlayer(`${prefix}_imp_bowl_primary`, `${prefix} Prasidh Krishna`, 'Fast Bowler', 34, 83, {
      tacticalTags: ['Death Bowler']
    }),
    makePlayer(`${prefix}_imp_bowl_stronger`, `${prefix} Backup Speedster`, 'Fast Bowler', 36, 89),
    makePlayer(`${prefix}_imp_bat_primary`, `${prefix} Primary Impact Batter`, 'Batter', 83, 28, {
      tacticalTags: ['Finisher']
    }),
    makePlayer(`${prefix}_imp_bat_stronger`, `${prefix} Higher Generic Batter`, 'Batter', 90, 29)
  ];

  const homeSquad = params?.homeSquad ?? makeBalancedSquad(batFirst);
  const awaySquad = params?.awaySquad ?? makeBalancedSquad(bowlFirst);

  season.franchises[batFirst].squad = homeSquad;
  season.franchises[bowlFirst].squad = awaySquad;

  const baseFixture = season.fixtures.find(
    (f) =>
      (f.homeFranchise === batFirst && f.awayFranchise === bowlFirst) ||
      (f.homeFranchise === bowlFirst && f.awayFranchise === batFirst)
  ) ?? season.fixtures[0];

  baseFixture.homeFranchise = batFirst;
  baseFixture.awayFranchise = bowlFirst;

  const makeSelection = (
    code: FranchiseCode,
    squad: TournamentPlayerRecord[],
    isHuman: boolean,
    overrides?: Partial<TeamMatchSelection>
  ): TeamMatchSelection => {
    const xi = squad.slice(0, 11).map((p) => p.playerId);
    const bench = squad.slice(11).map((p) => p.playerId);
    const bowlers = squad
      .slice(0, 11)
      .filter((p) => p.role === 'Fast Bowler' || p.role === 'Spin Bowler' || p.role === 'Bowling All-rounder' || p.role === 'Batting All-rounder')
      .map((p) => p.playerId);

    const wk = squad.find((p) => p.role === 'Wicketkeeper Batter')?.playerId ?? xi[1];
    const cap = squad.find((p) => p.tacticalTags.includes('Captaincy'))?.playerId ?? xi[2];
    const vc =
      squad.find((p) => p.playerId.endsWith('_vc'))?.playerId ??
      xi.find((id) => id !== cap && id !== wk) ??
      xi[3];

    return {
      franchiseCode: code,
      isHuman,
      playingXIIds: xi,
      captainId: cap,
      viceCaptainId: vc,
      wicketkeeperId: wk,
      battingOrderIds: xi,
      preferredBowlerIds: bowlers,
      substituteBenchIds: bench,
      impactPlayerCandidateIds: bench.slice(0, 5),
      primaryImpactPlayerId: bench[0] ?? null,
      isConfirmed: true,
      ...overrides
    };
  };

  const controlMode = params?.controlMode ?? 'AI_SIMULATE_BOTH';
  const controlledFranchise = params?.controlledFranchise ?? null;
  const autoImpactPlayer = params?.autoImpactPlayer ?? controlMode === 'AI_SIMULATE_BOTH';

  baseFixture.preparation = {
    fixtureId: baseFixture.id,
    matchNumber: baseFixture.matchNumber,
    stage: 'MATCH_READY',
    controlMode,
    controlledFranchise,
    controlSettingsOverride: {
      manualControl: controlMode === 'MANUAL_SINGLE_TEAM',
      autoPlayingXI: true,
      autoBattingOrder: true,
      autoBowlingChanges: true,
      autoImpactPlayer,
      fullAutoMatch: controlMode === 'AI_SIMULATE_BOTH'
    },
    homeSelection: makeSelection(
      batFirst,
      homeSquad,
      controlledFranchise === batFirst,
      params?.homeSelectionOverrides
    ),
    awaySelection: makeSelection(
      bowlFirst,
      awaySquad,
      controlledFranchise === bowlFirst,
      params?.awaySelectionOverrides
    ),
    tossWinner: batFirst,
    tossCaller: bowlFirst,
    tossCoinFace: 'HEADS',
    tossDecision: 'BAT',
    tossReasoning: 'Test toss: home team bats first.',
    tossCompletedAt: new Date().toISOString(),
    readyAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  const matchState = createLiveMatchState(season, baseFixture);
  return { season, fixture: baseFixture, matchState };
}

function playUntilInningsBreak(
  matchState: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture
): void {
  // Step by over through Innings 1 so we stop cleanly at INNINGS_BREAK before 2nd innings auto-continues
  for (let i = 0; i < 40 && matchState.phase !== 'INNINGS_BREAK' && matchState.phase !== 'COMPLETED'; i++) {
    advanceLiveMatch(matchState, season, fixture, 'OVER', { autoContinueInningsBreak: false });
  }
  assert.strictEqual(matchState.phase, 'INNINGS_BREAK', 'Match must reach INNINGS_BREAK cleanly');
}

async function main(): Promise<void> {
  console.log('Running Impact Player Smart Substitution & Primary Priority tests...');

  // ---------------------------------------------------------------------------
  // SCENARIOS 1, 2, 3, 4, 13:
  // Both AI-controlled teams make independent, sensible decisions at 2nd innings start:
  // - No unnecessary sub during Innings 1
  // - Batting 2nd team picks Primary Impact Batter (even if another sub has higher generic rating)
  //   and replaces specialist bowler with lowest batting rating (never C/VC/WK)
  // - Bowling 2nd team picks Primary Impact Bowler (Prasidh Krishna) (even if another bowler has higher rating)
  //   and replaces eligible batter with lowest bowling rating (Prithvi Shaw), NEVER a specialist bowler
  // ---------------------------------------------------------------------------
  {
    const { season, fixture, matchState } = buildControlledScenarioFixture({
      battingFirst: 'MI',
      bowlingFirst: 'CSK',
      // MI bowls 2nd -> designate Prasidh Krishna as Primary Impact Player (even though Backup Speedster has higher bowling rating 89 vs 83)
      homeSelectionOverrides: {
        primaryImpactPlayerId: 'MI_imp_bowl_primary'
      },
      // CSK bats 2nd -> designate Primary Impact Batter (even though Higher Generic Batter has 90 vs 83)
      awaySelectionOverrides: {
        primaryImpactPlayerId: 'CSK_imp_bat_primary'
      }
    });

    // Advance 2 overs in 1st innings -> verify AI does NOT activate Impact Player unnecessarily in 1st innings!
    advanceLiveMatch(matchState, season, fixture, 'OVER');
    advanceLiveMatch(matchState, season, fixture, 'OVER');
    assert.strictEqual(
      matchState.impactSubUsed.home,
      null,
      'Home AI must NOT activate Impact Player unnecessarily during 1st innings'
    );
    assert.strictEqual(
      matchState.impactSubUsed.away,
      null,
      'Away AI must NOT activate Impact Player unnecessarily during 1st innings'
    );

    // Finish 1st innings -> enters INNINGS_BREAK and both AI teams evaluate their 2nd-innings subs
    playUntilInningsBreak(matchState, season, fixture);

    const miSub = matchState.impactSubUsed.home!;
    const cskSub = matchState.impactSubUsed.away!;
    assert.ok(miSub, 'MI (bowling 2nd) should have activated Impact Player at start of 2nd innings');
    assert.ok(cskSub, 'CSK (batting 2nd) should have activated Impact Player at start of 2nd innings');

    // Scenario 2 & 3: MI bowls 2nd -> Primary Impact Bowler Prasidh Krishna replaces Prithvi Shaw (lowest bowling rating eligible batter)
    assert.strictEqual(miSub.subInPlayerId, 'MI_imp_bowl_primary');
    assert.strictEqual(miSub.usedPrimaryImpactPlayer, true);
    assert.strictEqual(miSub.nextInningsRole, 'BOWL');
    assert.strictEqual(miSub.replacedPlayerId, 'MI_shaw', 'Prasidh Krishna must replace Prithvi Shaw (lowest bowling rating batter)');
    assert.strictEqual(miSub.subInRole, 'Fast Bowler');
    assert.ok(miSub.reason.includes('bowling attack'), `Expected bowling explanation, got: ${miSub.reason}`);
    assert.ok(!miSub.replacedRole?.includes('Bowler'), 'Bowling team must not replace a specialist bowler');

    // Scenario 1 & 4: CSK bats 2nd -> Primary Impact Batter replaces tailender bowler (lowest batting rating specialist bowler)
    assert.strictEqual(cskSub.subInPlayerId, 'CSK_imp_bat_primary');
    assert.strictEqual(cskSub.usedPrimaryImpactPlayer, true);
    assert.strictEqual(cskSub.nextInningsRole, 'BAT');
    assert.strictEqual(cskSub.replacedPlayerId, 'CSK_p3', 'Primary Impact Batter must replace tailender bowler with lowest batting rating');
    assert.strictEqual(cskSub.subInRole, 'Batter');
    assert.ok(cskSub.reason.includes('batting lineup'), `Expected batting explanation, got: ${cskSub.reason}`);

    // Start 2nd innings and verify updated XIs, batting order placement, and bowling cards!
    startSecondInnings(matchState, season, fixture);
    const inn2 = matchState.innings[1]!;
    assert.ok(inn2.activeXIIds.includes('CSK_imp_bat_primary'), 'Incoming Impact Batter must be in 2nd innings activeXI');
    assert.ok(!inn2.activeXIIds.includes('CSK_p3'), 'Outgoing bowler must NOT remain active in 2nd innings XI');
    assert.strictEqual(
      new Set(inn2.activeXIIds).size,
      11,
      'Active XI must have 11 unique players with no duplicates'
    );
    const batPos = inn2.battingOrderIds.indexOf('CSK_imp_bat_primary');
    const tailPos = inn2.battingOrderIds.indexOf('CSK_p2');
    assert.ok(
      batPos !== -1 && batPos < tailPos,
      `Impact Batter (pos ${batPos}) should slot ahead of tailender bowlers (pos ${tailPos})`
    );
    assert.ok(
      inn2.bowlingCard.some((b) => b.playerId === 'MI_imp_bowl_primary'),
      'Incoming Impact Bowler must appear in 2nd innings bowlingCard'
    );
    assert.ok(
      !inn2.bowlingCard.some((b) => b.playerId === 'MI_shaw'),
      'Replaced batter must NOT appear in 2nd innings bowlingCard'
    );

    // Complete match cleanly
    simulateEntireMatchToCompletion(matchState, season, fixture);
    assert.strictEqual(matchState.phase, 'COMPLETED');
  }

  // ---------------------------------------------------------------------------
  // SCENARIOS 5, 6, 7:
  // Captain, Vice-Captain, and Wicketkeeper CANNOT be replaced even if they have lowest ratings!
  // ---------------------------------------------------------------------------
  {
    const homeSquad: TournamentPlayerRecord[] = [
      makePlayer('MI_cap', 'MI Captain WeakBowl', 'Batter', 88, 10, { tacticalTags: ['Captaincy'] }), // Lowest bowling rating (10), but CAPTAIN!
      makePlayer('MI_vc', 'MI VC WeakBowl', 'Batter', 85, 12), // 2nd lowest bowling (12), but VC!
      makePlayer('MI_wk', 'MI WK WeakBowl', 'Wicketkeeper Batter', 82, 14), // 3rd lowest bowling (14), but WK!
      makePlayer('MI_reg_bat', 'MI Regular Bat', 'Batter', 84, 30), // Eligible regular batter (30)!
      makePlayer('MI_b5', 'MI Bat5', 'Batter', 80, 40),
      makePlayer('MI_ar1', 'MI BatAR', 'Batting All-rounder', 78, 65),
      makePlayer('MI_ar2', 'MI BowlAR', 'Bowling All-rounder', 65, 80),
      makePlayer('MI_p1', 'MI Pacer1', 'Fast Bowler', 35, 86),
      makePlayer('MI_p2', 'MI Pacer2', 'Fast Bowler', 32, 84),
      makePlayer('MI_sp1', 'MI Spin1', 'Spin Bowler', 34, 83),
      makePlayer('MI_p3', 'MI Pacer3', 'Fast Bowler', 25, 82),
      makePlayer('MI_imp_bowl', 'MI Prasidh', 'Fast Bowler', 30, 88)
    ];

    const { season, fixture, matchState } = buildControlledScenarioFixture({
      battingFirst: 'MI',
      bowlingFirst: 'CSK',
      homeSquad,
      homeSelectionOverrides: {
        captainId: 'MI_cap',
        viceCaptainId: 'MI_vc',
        wicketkeeperId: 'MI_wk',
        primaryImpactPlayerId: 'MI_imp_bowl',
        impactPlayerCandidateIds: ['MI_imp_bowl']
      }
    });

    playUntilInningsBreak(matchState, season, fixture);

    // Check replaceable list excludes C, VC, WK
    assert.ok(matchState.impactSubUsed.home, 'MI should substitute using MI_reg_bat');
    assert.strictEqual(
      matchState.impactSubUsed.home!.replacedPlayerId,
      'MI_reg_bat',
      'Must skip C (10), VC (12), WK (14) and replace eligible regular batter (30)'
    );
    assert.notStrictEqual(matchState.impactSubUsed.home!.replacedPlayerId, 'MI_cap');
    assert.notStrictEqual(matchState.impactSubUsed.home!.replacedPlayerId, 'MI_vc');
    assert.notStrictEqual(matchState.impactSubUsed.home!.replacedPlayerId, 'MI_wk');

    // Also test getImpactSwapOptions directly enforces C/VC/WK exclusion on BAT 2nd side (CSK)
    const cskPrep = fixture.preparation!.awaySelection;
    // Reset CSK sub and verify getImpactSwapOptions never exposes C/VC/WK
    matchState.impactSubUsed.away = null;
    const cskOpts = getImpactSwapOptions(matchState, season, fixture, 'CSK');
    const cskReplaceIds = new Set(cskOpts.replaceablePlayers.map((p) => p.playerId));
    assert.ok(!cskReplaceIds.has(cskPrep.captainId), 'Captain must never be in replaceablePlayers');
    assert.ok(!cskReplaceIds.has(cskPrep.viceCaptainId), 'Vice-Captain must never be in replaceablePlayers');
    assert.ok(!cskReplaceIds.has(cskPrep.wicketkeeperId), 'Wicketkeeper must never be in replaceablePlayers');
  }

  // ---------------------------------------------------------------------------
  // SCENARIO 8 & 9:
  // 8. Primary Impact Player unavailable -> suitable fallback selected
  // 9. Primary Impact Player has wrong role -> suitable fallback selected
  // ---------------------------------------------------------------------------
  {
    // Scenario 8: Primary Impact Bowler is unavailable (`isAvailable: false`)
    const homeSquadUnavail = [
      makePlayer('MI_shaw', 'MI Prithvi Shaw', 'Batter', 84, 24),
      makePlayer('MI_wk', 'MI WK', 'Wicketkeeper Batter', 82, 26),
      makePlayer('MI_cap', 'MI Cap', 'Batter', 86, 30, { tacticalTags: ['Captaincy'] }),
      makePlayer('MI_vc', 'MI VC', 'Batter', 83, 32),
      makePlayer('MI_b5', 'MI Bat5', 'Batter', 80, 42),
      makePlayer('MI_ar1', 'MI BatAR', 'Batting All-rounder', 78, 65),
      makePlayer('MI_ar2', 'MI BowlAR', 'Bowling All-rounder', 65, 80),
      makePlayer('MI_p1', 'MI Pacer1', 'Fast Bowler', 35, 86),
      makePlayer('MI_p2', 'MI Pacer2', 'Fast Bowler', 32, 84),
      makePlayer('MI_sp1', 'MI Spin1', 'Spin Bowler', 34, 83),
      makePlayer('MI_p3', 'MI Pacer3', 'Fast Bowler', 25, 82),
      makePlayer('MI_imp_primary_out', 'Unavailable Primary Bowler', 'Fast Bowler', 30, 95, { isAvailable: false }),
      makePlayer('MI_imp_fallback_bowl', 'Available Fallback Bowler', 'Fast Bowler', 32, 84)
    ];

    const s8 = buildControlledScenarioFixture({
      battingFirst: 'MI',
      bowlingFirst: 'CSK',
      homeSquad: homeSquadUnavail,
      homeSelectionOverrides: {
        primaryImpactPlayerId: 'MI_imp_primary_out',
        impactPlayerCandidateIds: ['MI_imp_primary_out', 'MI_imp_fallback_bowl']
      }
    });
    playUntilInningsBreak(s8.matchState, s8.season, s8.fixture);
    assert.strictEqual(
      s8.matchState.impactSubUsed.home?.subInPlayerId,
      'MI_imp_fallback_bowl',
      'When Primary Impact Bowler is unavailable, suitable fallback bowler must be chosen'
    );
    assert.strictEqual(s8.matchState.impactSubUsed.home?.usedPrimaryImpactPlayer, false);

    // Scenario 9: Primary Impact Player has wrong role
    // (a) MI bowls 2nd, Primary Impact Player is a Batter -> must select fallback bowler
    // (b) CSK bats 2nd, Primary Impact Player is a Fast Bowler -> must select fallback batter
    const s9 = buildControlledScenarioFixture({
      battingFirst: 'MI',
      bowlingFirst: 'CSK',
      homeSelectionOverrides: {
        primaryImpactPlayerId: 'MI_imp_bat_primary', // Wrong role for bowling 2nd!
        impactPlayerCandidateIds: ['MI_imp_bat_primary', 'MI_imp_bowl_primary']
      },
      awaySelectionOverrides: {
        primaryImpactPlayerId: 'CSK_imp_bowl_primary', // Wrong role for batting 2nd!
        impactPlayerCandidateIds: ['CSK_imp_bowl_primary', 'CSK_imp_bat_primary']
      }
    });
    playUntilInningsBreak(s9.matchState, s9.season, s9.fixture);
    assert.strictEqual(
      s9.matchState.impactSubUsed.home?.subInPlayerId,
      'MI_imp_bowl_primary',
      'Bowling 2nd must skip Primary Batter and pick eligible fallback bowler'
    );
    assert.strictEqual(
      s9.matchState.impactSubUsed.away?.subInPlayerId,
      'CSK_imp_bat_primary',
      'Batting 2nd must skip Primary Bowler and pick eligible fallback batter'
    );
  }

  // ---------------------------------------------------------------------------
  // SCENARIO 10:
  // No eligible replacement -> no invalid substitution occurs
  // (e.g. only overseas bowler on bench when XI has 4/4 overseas and NO overseas batter is replaceable,
  //  AND only pure bowlers on bench when batting 2nd)
  // ---------------------------------------------------------------------------
  {
    const homeSquadBlocked: TournamentPlayerRecord[] = [
      // 4 overseas in XI are C, VC, WK, and a Specialist Bowler -> NO overseas non-bowler batter is replaceable!
      makePlayer('MI_cap', 'OS Cap Bat', 'Batter', 88, 25, { isOverseas: true, tacticalTags: ['Captaincy'] }),
      makePlayer('MI_vc', 'OS VC Bat', 'Batter', 86, 26, { isOverseas: true }),
      makePlayer('MI_wk', 'OS WK Bat', 'Wicketkeeper Batter', 84, 24, { isOverseas: true }),
      makePlayer('MI_os_bowl', 'OS Specialist Bowler', 'Fast Bowler', 35, 88, { isOverseas: true }),
      makePlayer('MI_ind_bat', 'Indian Batter', 'Batter', 82, 25, { isOverseas: false }),
      makePlayer('MI_ar1', 'BatAR', 'Batting All-rounder', 78, 65),
      makePlayer('MI_ar2', 'BowlAR', 'Bowling All-rounder', 65, 80),
      makePlayer('MI_p1', 'Pace1', 'Fast Bowler', 35, 85),
      makePlayer('MI_p2', 'Pace2', 'Fast Bowler', 32, 83),
      makePlayer('MI_sp1', 'Spin1', 'Spin Bowler', 34, 82),
      makePlayer('MI_p3', 'Pace3', 'Fast Bowler', 25, 80),
      // Only Impact sub is OVERSEAS Fast Bowler -> cannot replace Indian Batter without breaking 4-overseas limit, and cannot replace protected C/VC/WK or specialist bowler!
      makePlayer('MI_os_imp', 'Overseas Impact Bowler', 'Fast Bowler', 30, 90, { isOverseas: true })
    ];

    const awaySquadWrongOnly: TournamentPlayerRecord[] = [
      makePlayer('CSK_shaw', 'CSK Bat1', 'Batter', 84, 24),
      makePlayer('CSK_wk', 'CSK WK', 'Wicketkeeper Batter', 82, 26),
      makePlayer('CSK_cap', 'CSK Cap', 'Batter', 86, 30, { tacticalTags: ['Captaincy'] }),
      makePlayer('CSK_vc', 'CSK VC', 'Batter', 83, 32),
      makePlayer('CSK_b5', 'CSK Bat5', 'Batter', 80, 35),
      makePlayer('CSK_ar1', 'CSK BatAR', 'Batting All-rounder', 79, 68),
      makePlayer('CSK_ar2', 'CSK BowlAR', 'Bowling All-rounder', 65, 81),
      makePlayer('CSK_p1', 'CSK Pace1', 'Fast Bowler', 40, 86),
      makePlayer('CSK_p2', 'CSK Pace2', 'Fast Bowler', 35, 84),
      makePlayer('CSK_sp1', 'CSK Spin1', 'Spin Bowler', 38, 85),
      makePlayer('CSK_p3', 'CSK Pace3', 'Fast Bowler', 28, 82),
      // Bench has ONLY a Fast Bowler, while CSK is BATTING 2nd -> should NOT substitute a bowler for a bowler/batter when chasing!
      makePlayer('CSK_only_bowl', 'Bench Fast Bowler', 'Fast Bowler', 25, 89)
    ];

    const s10 = buildControlledScenarioFixture({
      battingFirst: 'MI',
      bowlingFirst: 'CSK',
      homeSquad: homeSquadBlocked,
      awaySquad: awaySquadWrongOnly,
      homeSelectionOverrides: {
        captainId: 'MI_cap',
        viceCaptainId: 'MI_vc',
        wicketkeeperId: 'MI_wk',
        primaryImpactPlayerId: 'MI_os_imp',
        impactPlayerCandidateIds: ['MI_os_imp']
      },
      awaySelectionOverrides: {
        primaryImpactPlayerId: 'CSK_only_bowl',
        impactPlayerCandidateIds: ['CSK_only_bowl']
      }
    });

    playUntilInningsBreak(s10.matchState, s10.season, s10.fixture);
    assert.strictEqual(
      s10.matchState.impactSubUsed.home,
      null,
      'When no valid overseas-compliant non-C/VC/WK replacement exists, no substitution may occur'
    );
    assert.strictEqual(
      s10.matchState.impactSubUsed.away,
      null,
      'When batting 2nd with no batting substitute available, no substitution may occur'
    );
    assert.strictEqual(getActiveTeamXIIds(s10.matchState, s10.fixture, 'MI').length, 11);
    assert.strictEqual(getActiveTeamXIIds(s10.matchState, s10.fixture, 'CSK').length, 11);
  }

  // ---------------------------------------------------------------------------
  // SCENARIOS 11 & 12 (HTTP End-to-End Persistence + Refresh + Manual Mode):
  // 11. Manual-control mode displays recommendation without forcing the substitution
  // 12. Match refresh (reload from disk via GET /api/seasons/:id) preserves Impact Player & explanation
  // Also verifies C/VC/WK cannot be replaced via HTTP decision API (returns HTTP 400).
  // ---------------------------------------------------------------------------
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-impact-strategy-'));
  let srv: SubprocessServer | null = null;
  try {
    srv = await startSubprocessServer(tmpDir);

    const createAuc = await reqJson<{ state: any }>(srv.baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({
        auctionType: 'MEGA_AUCTION',
        userFranchise: 'MI',
        seed: 6042,
        allAI: true
      })
    });
    assert.ok(createAuc.ok);
    const aucId = createAuc.json.state.id;

    await reqJson(srv.baseUrl, `/api/auctions/${aucId}/accelerate`, {
      method: 'POST',
      body: '{}'
    });
    const seasonRes = await reqJson<{ season: SeasonSnapshot }>(
      srv.baseUrl,
      `/api/seasons/from-auction/${aucId}`,
      { method: 'POST', body: '{}' }
    );
    assert.ok(seasonRes.ok);
    const seasonId = seasonRes.json.season.id;

    await reqJson(srv.baseUrl, `/api/seasons/${seasonId}/resolve-compliance`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
    });
    const genRes = await reqJson<{ season: SeasonSnapshot }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/generate-fixtures`,
      { method: 'POST', body: JSON.stringify({ forceReset: true }) }
    );
    assert.ok(genRes.ok);

    const miFixture = genRes.json.season.fixtures.find(
      (f) => f.homeFranchise === 'MI' || f.awayFranchise === 'MI'
    )!;
    const oppCode = miFixture.homeFranchise === 'MI' ? miFixture.awayFranchise : miFixture.homeFranchise;

    // Setup manual control for MI with autoImpactPlayer: false, autoBattingOrder/BowlingChanges: true (smooth test stepping)
    const ctrlRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/setup-control`,
      {
        method: 'POST',
        body: JSON.stringify({
          controlMode: 'MANUAL_SINGLE_TEAM',
          controlledFranchise: 'MI',
          controlSettingsOverride: {
            manualControl: true,
            autoPlayingXI: true,
            autoBattingOrder: true,
            autoBowlingChanges: true,
            autoImpactPlayer: false,
            fullAutoMatch: false
          }
        })
      }
    );
    assert.strictEqual(ctrlRes.status, 200);

    // Ensure MI designates a Batter as primaryImpactPlayerId (since MI will bat 2nd after bowling 1st)
    const miAutoRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      { method: 'PUT', body: JSON.stringify({ franchiseCode: 'MI', autoSuggest: true }) }
    );
    assert.strictEqual(miAutoRes.status, 200);
    const prepNow = miAutoRes.json.fixture.preparation!;
    const miSel = miFixture.homeFranchise === 'MI' ? prepNow.homeSelection : prepNow.awaySelection;
    const miSquad = miAutoRes.json.season.franchises.MI.squad;
    const benchBatId = miSel.impactPlayerCandidateIds.find((id) => {
      const p = miSquad.find((sp) => sp.playerId === id);
      return p && (p.role === 'Batter' || p.role === 'Batting All-rounder' || p.role === 'Wicketkeeper Batter');
    });
    if (benchBatId) {
      miSel.primaryImpactPlayerId = benchBatId;
    }

    const miConfirm = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({ franchiseCode: 'MI', selection: miSel, confirm: true })
      }
    );
    assert.strictEqual(miConfirm.status, 200);

    // Force MI to win toss and BOWL first (so MI bats 2nd, AI oppCode bowls 2nd)
    const miBit = miFixture.homeFranchise === 'MI' ? 0 : 1;
    await reqJson(srv.baseUrl, `/api/seasons/${seasonId}/matches/${miFixture.id}/toss`, {
      method: 'POST',
      body: JSON.stringify({ forcedBit: miBit })
    });
    await reqJson(srv.baseUrl, `/api/seasons/${seasonId}/matches/${miFixture.id}/toss-decision`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'BOWL' })
    });

    const startRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
    );
    assert.strictEqual(startRes.status, 200);

    // Step FAST through Innings 1 -> stops at INNINGS_BREAK
    let curFix: TournamentFixture = startRes.json.fixture;
    for (let i = 0; i < 40 && curFix.matchState?.phase !== 'INNINGS_BREAK'; i++) {
      const st: HttpJsonResult<{ fixture: TournamentFixture }> = await reqJson<{
        fixture: TournamentFixture;
      }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}/matches/${miFixture.id}/step`,
        { method: 'POST', body: JSON.stringify({ mode: 'FAST' }) }
      );
      assert.strictEqual(st.status, 200);
      curFix = st.json.fixture;
    }
    assert.strictEqual(curFix.matchState?.phase, 'INNINGS_BREAK');

    // Scenario 11: Manual team MI has NOT been forced into an Impact swap yet!
    const miSide = miFixture.homeFranchise === 'MI' ? 'home' : 'away';
    const oppSide = miSide === 'home' ? 'away' : 'home';
    assert.strictEqual(
      curFix.matchState?.impactSubUsed[miSide],
      null,
      'Manual human team must NOT be auto-substituted at Innings Break'
    );

    // AI opponent (bowling 2nd) already made its decision at Innings Break if eligible!
    const refreshedMid = await reqJson<{ season: SeasonSnapshot }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}`
    );
    const reloadedAtBreak = refreshedMid.json.season.fixtures.find((f) => f.id === miFixture.id)!;
    assert.deepStrictEqual(
      reloadedAtBreak.matchState?.impactSubUsed[oppSide],
      curFix.matchState?.impactSubUsed[oppSide],
      'Match refresh must preserve AI opponent Impact substitution state at Innings Break'
    );

    // Verify recommendation function produces valid non-null recommendation for manual MI if eligible
    const miRec = recommendImpactSubstitution(
      reloadedAtBreak.matchState!,
      refreshedMid.json.season,
      reloadedAtBreak,
      'MI'
    );
    if (miRec) {
      assert.strictEqual(miRec.nextInningsRole, 'BAT');
      assert.notStrictEqual(miRec.replace.playerId, miSel.captainId);
      assert.notStrictEqual(miRec.replace.playerId, miSel.viceCaptainId);
      assert.notStrictEqual(miRec.replace.playerId, miSel.wicketkeeperId);

      // Open manual impact window
      const openWin = await reqJson<{ fixture: TournamentFixture }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}/matches/${miFixture.id}/impact-window`,
        { method: 'POST', body: '{}' }
      );
      assert.strictEqual(openWin.status, 200);
      assert.strictEqual(openWin.json.fixture.matchState?.phase, 'WAITING_IMPACT_PLAYER');

      // Scenario 5/6/7 via HTTP: attempting to replace Captain, Vice-Captain, or WK MUST be rejected (400)
      for (const protectedId of [miSel.captainId, miSel.viceCaptainId, miSel.wicketkeeperId]) {
        const badRes: HttpJsonResult = await reqJson(
          srv.baseUrl,
          `/api/seasons/${seasonId}/matches/${miFixture.id}/decision`,
          {
            method: 'POST',
            body: JSON.stringify({
              type: 'IMPACT_PLAYER_DECISION',
              playerId: miRec.subIn.playerId,
              replacePlayerId: protectedId
            })
          }
        );
        assert.strictEqual(
          badRes.status,
          400,
          `Replacing protected role (${protectedId}) must fail with HTTP 400`
        );
      }

      // Now confirm the recommended swap cleanly
      const confirmSwap = await reqJson<{ fixture: TournamentFixture }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}/matches/${miFixture.id}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: 'IMPACT_PLAYER_DECISION',
            playerId: miRec.subIn.playerId,
            replacePlayerId: miRec.replace.playerId
          })
        }
      );
      assert.strictEqual(confirmSwap.status, 200);
      assert.strictEqual(confirmSwap.json.fixture.matchState?.phase, 'INNINGS_BREAK');

      // Scenario 12: Refresh season from disk & start 2nd innings -> verify Impact swap persists completely
      const refreshedAfterSwap = await reqJson<{ season: SeasonSnapshot }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}`
      );
      const fixAfterRefresh = refreshedAfterSwap.json.season.fixtures.find(
        (f) => f.id === miFixture.id
      )!;
      const persistedMiSub = fixAfterRefresh.matchState?.impactSubUsed[miSide]!;
      assert.ok(persistedMiSub, 'Confirmed manual Impact swap must persist across match refresh');
      assert.strictEqual(persistedMiSub.subInPlayerId, miRec.subIn.playerId);
      assert.strictEqual(persistedMiSub.replacedPlayerId, miRec.replace.playerId);
      assert.strictEqual(persistedMiSub.inningsNumber, 2);

      // Start 2nd innings and verify innings2 scorecard uses persisted Impact swap
      const start2nd = await reqJson<{ fixture: TournamentFixture }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}/matches/${miFixture.id}/decision`,
        { method: 'POST', body: JSON.stringify({ type: 'START_SECOND_INNINGS' }) }
      );
      assert.strictEqual(start2nd.status, 200);
      const inn2 = start2nd.json.fixture.matchState?.innings[1]!;
      assert.ok(inn2.activeXIIds.includes(miRec.subIn.playerId));
      assert.ok(!inn2.activeXIIds.includes(miRec.replace.playerId));
    }
  } finally {
    if (srv) await srv.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  console.log('All 13 Impact Player Smart Substitution tests PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
