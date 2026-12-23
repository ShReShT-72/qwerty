import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FRANCHISES } from '../src/data/franchises.ts';
import {
  advanceLiveMatch,
  applyManualBowlerSelection,
  applyManualNextBatterSelection,
  createLiveMatchState,
  getActiveInnings,
  getActiveSuperOverRound,
  openManualImpactWindow,
  resolveSingleDelivery,
  simulateEntireMatchToCompletion,
  startSecondInnings
} from '../src/engine/cricketMatchEngine.ts';
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  configureMatchControlForSeason,
  ensureSeasonSchedule,
  prepareMatchForSeason,
  submitLiveMatchDecisionForSeason
} from '../src/engine/seasonManager.ts';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  computeStandingsTable,
  computeTournamentLeaders,
  recalculateAllSeasonStatsFromCompletedFixtures,
  reconcileSeasonProgress
} from '../src/engine/tournamentStatsEngine.ts';
import {
  buildPortableSavePreview,
  buildPortableSaveSnapshot,
  parseAndMigratePortableSave
} from '../src/server/portableSave.ts';
import {
  deleteAuctionFromDisk,
  deleteSeasonFromDisk,
  listSavedAuctions,
  listSavedSeasons,
  loadAuctionFromDisk,
  loadSeasonFromDisk,
  saveAuctionToDisk,
  saveSeasonToDisk
} from '../src/server/persistence.ts';
import { LiveMatchCentreView } from '../src/client/components/LiveMatchCentreView.tsx';
import { SavedGamesView } from '../src/client/components/SavedGamesView.tsx';
import type {
  FranchiseCode,
  InningsScorecard,
  LiveMatchState,
  SeasonSnapshot,
  TournamentFixture
} from '../src/shared/types.ts';

let cachedTemplateSeason: SeasonSnapshot | null = null;

function getTemplateSeason(): SeasonSnapshot {
  if (!cachedTemplateSeason) {
    const auction = createInitialAuctionState(
      {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
        auctionName: 'Phase 2F Base Auction',
        speed: 'FAST',
        poolPreset: 'FULL'
      },
      { seed: 20260226 }
    );
    accelerateAuctionWithAI(auction, true);
    const season = buildSeasonSnapshotFromAuction(auction);
    autoResolveSeasonCompliance(season);
    ensureSeasonSchedule(season, true);
    cachedTemplateSeason = season;
  }
  return structuredClone(cachedTemplateSeason);
}

function createBaseSeasonAndFixture(options?: {
  matchType?: TournamentFixture['matchType'];
  manualTeam?: FranchiseCode | 'HOME' | 'AWAY' | null;
  seed?: number;
  autoBatting?: boolean;
  autoBowling?: boolean;
}): {
  season: SeasonSnapshot;
  fixture: TournamentFixture;
} {
  const season = getTemplateSeason();
  if (options?.seed !== undefined) {
    season.auctionSeed = options.seed;
  }

  const fixture = season.fixtures[0];
  if (options?.matchType) {
    fixture.matchType = options.matchType;
  }

  prepareMatchForSeason(season, fixture.id);
  const initialHomeSel = structuredClone(fixture.preparation!.homeSelection);
  const initialAwaySel = structuredClone(fixture.preparation!.awaySelection);
  if (options?.manualTeam) {
    const team =
      options.manualTeam === 'AWAY'
        ? fixture.awayFranchise
        : options.manualTeam === 'HOME'
          ? fixture.homeFranchise
          : options.manualTeam === fixture.homeFranchise
            ? fixture.homeFranchise
            : fixture.awayFranchise;
    configureMatchControlForSeason(season, fixture.id, {
      controlMode: 'MANUAL_SINGLE_TEAM',
      controlledFranchise: team,
      controlSettingsOverride: {
        manualControl: true,
        autoPlayingXI: false,
        autoBattingOrder: Boolean(options.autoBatting),
        autoBowlingChanges: Boolean(options.autoBowling),
        autoImpactPlayer: false,
        fullAutoMatch: false
      }
    });
  } else {
    configureMatchControlForSeason(season, fixture.id, {
      controlMode: 'AI_SIMULATE_BOTH',
      controlledFranchise: null,
      controlSettingsOverride: {
        manualControl: false,
        autoPlayingXI: true,
        autoBattingOrder: true,
        autoBowlingChanges: true,
        autoImpactPlayer: true,
        fullAutoMatch: true
      }
    });
  }

  const prep = fixture.preparation!;
  if (prep.homeSelection.playingXIIds.length === 0) {
    prep.homeSelection = { ...initialHomeSel, isHuman: prep.homeSelection.isHuman };
  }
  if (prep.awaySelection.playingXIIds.length === 0) {
    prep.awaySelection = { ...initialAwaySel, isHuman: prep.awaySelection.isHuman };
  }
  prep.homeSelection.isConfirmed = true;
  prep.awaySelection.isConfirmed = true;
  prep.tossWinner = fixture.homeFranchise;
  prep.tossCaller = fixture.homeFranchise;
  prep.tossCoinFace = 'HEADS';
  prep.tossDecision = 'BAT';
  prep.tossReasoning = `${fixture.homeFranchise} won the toss and batted first.`;
  prep.tossCompletedAt = new Date().toISOString();
  prep.readyAt = new Date().toISOString();
  prep.stage = 'MATCH_READY';

  return { season, fixture };
}

/**
 * Brings a live match cleanly to 2nd innings with 1 legal ball remaining and scores level
 * (so the next delivery is deterministic to inspect or finalize a regulation tie).
 */
function setupTiedRegulationEnding(
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  tiedScore = 150
): LiveMatchState {
  const ms = createLiveMatchState(season, fixture);
  fixture.matchState = ms;

  // Complete 1st innings at tiedScore
  const inn1 = ms.innings[0];
  inn1.runs = tiedScore;
  inn1.wickets = 6;
  inn1.legalBalls = inn1.maxBalls;
  inn1.isCompleted = true;
  inn1.completionReason = 'OVERS_COMPLETED';
  inn1.battingCard[0].runs = 65;
  inn1.battingCard[0].balls = 42;
  inn1.battingCard[1].runs = tiedScore - 65;
  inn1.battingCard[1].balls = 78;
  if (inn1.bowlingCard[0]) {
    inn1.bowlingCard[0].wickets = 3;
    inn1.bowlingCard[0].runsConceded = 28;
    inn1.bowlingCard[0].legalBalls = 24;
  }

  ms.phase = 'INNINGS_BREAK';
  startSecondInnings(ms, season, fixture);

  // Set 2nd innings to tiedScore after full overs except leave last ball ready or force completion
  const inn2 = ms.innings[1]!;
  inn2.runs = tiedScore;
  inn2.wickets = 7;
  inn2.legalBalls = inn2.maxBalls;
  inn2.target = tiedScore + 1;
  inn2.battingCard[0].runs = 54;
  inn2.battingCard[0].balls = 38;
  inn2.battingCard[1].runs = tiedScore - 54;
  inn2.battingCard[1].balls = 82;
  if (inn2.bowlingCard[0]) {
    inn2.bowlingCard[0].wickets = 2;
    inn2.bowlingCard[0].runsConceded = 30;
    inn2.bowlingCard[0].legalBalls = 24;
  }
  inn2.isCompleted = false;
  inn2.completionReason = null;

  return ms;
}

function forceSingleBallTieTrigger(
  ms: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  tiedScore = 150
): void {
  const inn2 = ms.innings[1]!;
  // Step one dot/run ball cleanly OR set to last legal ball with rng that yields a dot/wicket
  inn2.legalBalls = inn2.maxBalls - 1;
  inn2.runs = tiedScore;
  ms.phase = 'LIVE';
  // Ensure striker/non-striker/bowler exist
  if (!inn2.strikerId) inn2.strikerId = inn2.battingCard[0].playerId;
  if (!inn2.nonStrikerId) inn2.nonStrikerId = inn2.battingCard[1].playerId;
  if (!inn2.currentBowlerId) inn2.currentBowlerId = inn2.bowlingCard[0].playerId;

  // Search for a seed that yields a 0-run legal ball (DOT or WICKET) so regulation ties at tiedScore
  let found = false;
  for (let s = 1; s < 500; s++) {
    const clone = structuredClone(ms);
    const cloneFixture = structuredClone(fixture);
    cloneFixture.matchState = clone;
    clone.rngState = s * 7919;
    resolveSingleDelivery(clone, season, cloneFixture);
    if (
      clone.innings[1]!.isCompleted &&
      clone.innings[1]!.runs === inn2.runs &&
      clone.superOver &&
      clone.superOver.rounds.length === 1
    ) {
      ms.rngState = s * 7919;
      resolveSingleDelivery(ms, season, fixture);
      found = true;
      break;
    }
  }
  assert.ok(found, 'Could not find deterministic 0-run legal delivery seed to trigger regulation tie.');
}

function findRngForSuperOverOutcome(
  ms: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  predicate: (candidate: LiveMatchState) => boolean
): number {
  for (let s = 1; s < 2000; s++) {
    const clone = structuredClone(ms);
    const cloneFixture = structuredClone(fixture);
    cloneFixture.matchState = clone;
    clone.rngState = s * 104729;
    advanceLiveMatch(clone, season, cloneFixture, 'FAST', { autoContinueInningsBreak: true });
    if (predicate(clone)) {
      return s * 104729;
    }
  }
  throw new Error('Failed to locate deterministic RNG seed for requested Super Over outcome.');
}

function findRngForDelivery(
  ms: LiveMatchState,
  season: SeasonSnapshot,
  fixture: TournamentFixture,
  predicate: (inn: InningsScorecard, ev: NonNullable<InningsScorecard['deliveries'][number]>) => boolean
): number {
  for (let s = 1; s < 3000; s++) {
    const clone = structuredClone(ms);
    const cloneFixture = structuredClone(fixture);
    cloneFixture.matchState = clone;
    clone.rngState = s * 31337;
    const targetInnBefore = getActiveInnings(clone);
    if (!targetInnBefore) continue;
    const prevLen = targetInnBefore.deliveries.length;
    resolveSingleDelivery(clone, season, cloneFixture);
    // Inspect the exact innings on which the delivery was bowled (even if it triggered a round/phase transition!)
    if (targetInnBefore.deliveries.length > prevLen) {
      const lastEv = targetInnBefore.deliveries[targetInnBefore.deliveries.length - 1];
      if (lastEv && predicate(targetInnBefore, lastEv)) {
        return s * 31337;
      }
    }
  }
  throw new Error('Failed to locate deterministic RNG seed for requested delivery.');
}

async function runTests() {
  const results: string[] = [];
  const pass = (name: string) => {
    results.push(`PASS: ${name}`);
    console.log(`PASS: ${name}`);
  };

  // ==================== FEATURE 1: SUPER OVER TESTS ====================

  // 1. Tied regulation league match enters Super Over (not finalized as tie); 2nd-batting team bats 1st
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 101 });
    const ms = setupTiedRegulationEnding(season, fixture, 160);
    const regBatFirst = ms.innings[0].battingFranchise;
    const regBatSecond = ms.innings[1]!.battingFranchise;

    forceSingleBallTieTrigger(ms, season, fixture, 160);

    assert.notEqual(ms.phase, 'COMPLETED', 'Tied regulation league match must not finalize immediately.');
    assert.equal(ms.result, null);
    assert.ok(ms.superOver, 'superOver state must be initialized.');
    assert.equal(ms.superOver.currentRoundNumber, 1);
    assert.equal(ms.superOver.rounds.length, 1);
    assert.equal(
      ms.superOver.rounds[0].firstBattingFranchise,
      regBatSecond,
      'Team batting 2nd in regulation must bat 1st in Super Over #1.'
    );
    assert.equal(
      ms.superOver.rounds[0].secondBattingFranchise,
      regBatFirst,
      'Team batting 1st in regulation must bowl 1st in Super Over #1.'
    );
    assert.equal(ms.superOver.rounds[0].innings[0].maxBalls, 6);
    pass('1. Tied regulation league match transitions to Super Over #1 with correct batting order');
  }

  // 2. Tied regulation playoff match enters real ball-by-ball Super Over (no random shortcut)
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'FINAL', seed: 102 });
    const ms = setupTiedRegulationEnding(season, fixture, 175);
    forceSingleBallTieTrigger(ms, season, fixture, 175);

    assert.equal(ms.phase, 'LIVE', 'AI playoff tie should enter LIVE Super Over #1, not instant random finish.');
    assert.equal(ms.result, null);
    assert.ok(ms.superOver);
    assert.equal(ms.superOver.rounds[0].innings[0].maxBalls, 6);
    assert.equal(ms.superOver.rounds[0].innings[0].deliveries.length, 0);
    pass('2. Tied regulation playoff match uses real ball-by-ball Super Over (no synthetic shortcut)');
  }

  // 3. Super Over #1 winner resolves match decisively & keeps regulation scores distinct
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 103 });
    const ms = setupTiedRegulationEnding(season, fixture, 155);
    forceSingleBallTieTrigger(ms, season, fixture, 155);

    const seed = findRngForSuperOverOutcome(
      ms,
      season,
      fixture,
      (c) => c.phase === 'COMPLETED' && c.superOver?.rounds.length === 1 && c.result?.superOverPlayed === true
    );
    ms.rngState = seed;
    advanceLiveMatch(ms, season, fixture, 'FAST', { autoContinueInningsBreak: true });

    assert.equal(ms.phase, 'COMPLETED');
    assert.equal(fixture.status, 'COMPLETED');
    assert.ok(ms.result);
    assert.equal(ms.result.isTie, false);
    assert.equal(ms.result.superOverPlayed, true);
    assert.equal(ms.result.superOverCount, 1);
    assert.ok(ms.result.winner && ms.result.loser && ms.result.winner !== ms.result.loser);
    assert.ok(ms.result.superOverSummaryText?.includes('SO #1:'));
    assert.ok(ms.result.regulationScoreText?.includes('155/'));
    assert.ok(ms.result.homeScoreText.includes('155/'));
    assert.ok(ms.result.awayScoreText.includes('155/'));
    assert.equal(ms.superOver!.rounds[0].innings[0].legalBalls <= 6, true);
    assert.equal(ms.superOver!.rounds[0].innings[1]!.legalBalls <= 6, true);
    pass('3. Super Over #1 winner finalizes match cleanly with separate regulation & SO summary');
  }

  // 4 & 5. Super Over #1 tied -> SO #2; multiple tied Super Overs -> SO #3 winner
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 104 });
    const ms = setupTiedRegulationEnding(season, fixture, 165);
    forceSingleBallTieTrigger(ms, season, fixture, 165);

    // Manually complete SO #1 tied (10 vs 10) and verify SO #2 starts with swapped batting order
    const r1 = ms.superOver!.rounds[0];
    r1.innings[0].runs = 10;
    r1.innings[0].legalBalls = 6;
    r1.innings[0].isCompleted = true;
    r1.innings[0].completionReason = 'OVERS_COMPLETED';
    ms.phase = 'SUPER_OVER_BREAK';
    startSecondInnings(ms, season, fixture);
    const r1i2 = r1.innings[1]!;
    r1i2.runs = 10;
    r1i2.legalBalls = 5;
    r1i2.target = 11;
    r1i2.strikerId = r1i2.battingCard[0].playerId;
    r1i2.nonStrikerId = r1i2.battingCard[1].playerId;
    r1i2.currentBowlerId = r1i2.bowlingCard[0].playerId;
    r1.designatedBowlers.second = r1i2.currentBowlerId;

    // Trigger 0-run legal delivery to tie SO #1 and automatically start SO #2
    const tieSO1Seed = findRngForDelivery(
      ms,
      season,
      fixture,
      (_inn, ev) => ev.legalBall && ev.totalRuns === 0
    );
    ms.rngState = tieSO1Seed;
    resolveSingleDelivery(ms, season, fixture);

    assert.equal(r1.isTied, true, 'SO #1 must be marked tied.');
    assert.equal(ms.superOver!.rounds.length, 2, 'SO #2 must be created when SO #1 ends tied.');
    const r2 = ms.superOver!.rounds[1];
    assert.equal(r2.roundNumber, 2);
    assert.equal(
      r2.firstBattingFranchise,
      r1.secondBattingFranchise,
      'Batting order must alternate in SO #2.'
    );
    assert.notEqual(
      r2.designatedBowlers.first,
      r1.designatedBowlers.second,
      'Previous Super Over bowler must not bowl consecutive Super Overs when alternatives exist.'
    );

    // Now force SO #2 tied too -> verify SO #3 resolves to a final winner
    r2.innings[0].runs = 12;
    r2.innings[0].legalBalls = 6;
    r2.innings[0].isCompleted = true;
    r2.innings[0].completionReason = 'OVERS_COMPLETED';
    ms.phase = 'SUPER_OVER_BREAK';
    startSecondInnings(ms, season, fixture);
    const r2i2 = r2.innings[1]!;
    r2i2.runs = 12;
    r2i2.legalBalls = 5;
    r2i2.target = 13;
    r2i2.strikerId = r2i2.battingCard[0].playerId;
    r2i2.nonStrikerId = r2i2.battingCard[1].playerId;
    r2i2.currentBowlerId = r2i2.bowlingCard[0].playerId;

    const tieSO2Seed = findRngForDelivery(
      ms,
      season,
      fixture,
      (_inn, ev) => ev.legalBall && ev.totalRuns === 0
    );
    ms.rngState = tieSO2Seed;
    resolveSingleDelivery(ms, season, fixture);

    assert.equal(r2.isTied, true, 'SO #2 must be marked tied.');
    assert.equal(ms.superOver!.rounds.length, 3, 'SO #3 must be created after two tied SOs.');
    advanceLiveMatch(ms, season, fixture, 'FAST', { autoContinueInningsBreak: true });
    assert.equal(ms.phase, 'COMPLETED');
    assert.ok((ms.result?.superOverCount ?? 0) >= 3);
    assert.equal(ms.result?.isTie, false);
    assert.ok(ms.result?.superOverSummaryText?.includes('SO #1:'));
    assert.ok(ms.result?.superOverSummaryText?.includes('SO #2:'));
    assert.ok(ms.result?.superOverSummaryText?.includes('SO #3:'));
    pass('4-5. Tied Super Over #1 -> SO #2 -> tied SO #2 -> SO #3 repeated until decided');
  }

  // 6. Super Over innings ends at 2 wickets (all out at 2, not 10)
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 106 });
    const ms = setupTiedRegulationEnding(season, fixture, 140);
    forceSingleBallTieTrigger(ms, season, fixture, 140);
    const round = getActiveSuperOverRound(ms)!;
    const soInn1 = round.innings[0];

    // Take wicket #1 -> SO continues (3rd batter comes in)
    const w1Seed = findRngForDelivery(ms, season, fixture, (_inn, ev) => ev.isWicket);
    ms.rngState = w1Seed;
    resolveSingleDelivery(ms, season, fixture);
    assert.equal(soInn1.wickets, 1);
    assert.equal(soInn1.isCompleted, false, 'Super Over must continue after 1st wicket.');
    assert.equal(round.nominatedBatters.first.length, 3, '3rd batter must be nominated after 1st wicket.');

    // Take wicket #2 -> SO innings ends immediately as ALL_OUT
    const w2Seed = findRngForDelivery(ms, season, fixture, (_inn, ev) => ev.isWicket);
    ms.rngState = w2Seed;
    resolveSingleDelivery(ms, season, fixture);
    assert.equal(soInn1.wickets, 2);
    assert.equal(soInn1.isCompleted, true, 'Super Over innings must end at 2 wickets.');
    assert.equal(soInn1.completionReason, 'ALL_OUT');
    assert.equal(ms.phase, 'SUPER_OVER_BREAK');
    pass('6. Super Over innings allows 3 batters and ends all-out on 2nd wicket');
  }

  // 7. Wides & no-balls do not consume legal deliveries in Super Over
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 107 });
    const ms = setupTiedRegulationEnding(season, fixture, 145);
    forceSingleBallTieTrigger(ms, season, fixture, 145);
    const soInn1 = getActiveInnings(ms)!;

    const wideSeed = findRngForDelivery(
      ms,
      season,
      fixture,
      (_inn, ev) => ev.extraKind === 'WIDE' && !ev.legalBall
    );
    ms.rngState = wideSeed;
    resolveSingleDelivery(ms, season, fixture);
    assert.equal(soInn1.legalBalls, 0, 'Wide must not consume a legal ball.');
    assert.equal(soInn1.deliveries.length, 1);
    assert.ok(soInn1.runs >= 1);

    const nbSeed = findRngForDelivery(
      ms,
      season,
      fixture,
      (_inn, ev) => ev.extraKind === 'NO_BALL' && !ev.legalBall
    );
    ms.rngState = nbSeed;
    resolveSingleDelivery(ms, season, fixture);
    assert.equal(soInn1.legalBalls, 0, 'No-ball must not consume a legal ball.');
    assert.equal(soInn1.deliveries.length, 2);

    // Finish the over with 6 legal deliveries (total deliveries >= 8)
    advanceLiveMatch(ms, season, fixture, 'OVER');
    assert.equal(soInn1.isCompleted, true);
    if (soInn1.completionReason === 'OVERS_COMPLETED') {
      assert.equal(soInn1.legalBalls, 6);
      assert.ok(soInn1.deliveries.length >= 8, 'Deliveries count must include extra illegal balls.');
    }
    pass('7. Wides and no-balls do not consume legal balls during Super Over');
  }

  // 8. Manual control pauses for Super Over break & batter/bowler selections (and blocks Impact Sub)
  {
    const { season, fixture } = createBaseSeasonAndFixture({
      matchType: 'LEAGUE',
      seed: 108,
      manualTeam: 'AWAY'
    });
    const manualTeam = fixture.matchState?.controlledFranchise ?? fixture.preparation!.controlledFranchise!;
    const ms = setupTiedRegulationEnding(season, fixture, 150);
    // Ensure CSK bats first in Super Over (i.e. CSK batted 2nd in regulation)
    assert.equal(ms.innings[1]!.battingFranchise, manualTeam);
    forceSingleBallTieTrigger(ms, season, fixture, 150);

    assert.equal(ms.phase, 'SUPER_OVER_BREAK', 'Manual mode must pause at SUPER_OVER_BREAK.');
    assert.throws(
      () => openManualImpactWindow(ms, season, fixture),
      /Super Over/i,
      'Manual Impact Player must be rejected during Super Over.'
    );

    // Clicking Start Super Over #1 pauses for manual Batter #1 selection
    submitLiveMatchDecisionForSeason(season, fixture.id, { type: 'START_SECOND_INNINGS' });
    assert.equal(ms.phase, 'WAITING_NEXT_BATTER');
    assert.equal(ms.pendingDecision?.isSuperOver, true);
    assert.equal(ms.pendingDecision?.teamCode, manualTeam);

    const b1 = ms.pendingDecision!.eligiblePlayerIds[0];
    applyManualNextBatterSelection(ms, season, fixture, b1);
    assert.equal(ms.phase, 'WAITING_NEXT_BATTER', 'Must pause for Batter #2 selection.');
    const b2 = ms.pendingDecision!.eligiblePlayerIds[0];
    assert.notEqual(b1, b2);
    applyManualNextBatterSelection(ms, season, fixture, b2);

    // Now AI bowls -> phase becomes LIVE
    assert.equal(ms.phase, 'LIVE');
    const round = getActiveSuperOverRound(ms)!;
    assert.deepEqual(round.nominatedBatters.first, [b1, b2]);

    // Finish SO 1st innings manually (also handles 3rd batter prompt if a wicket falls!)
    for (let guard = 0; guard < 10 && ms.phase !== 'SUPER_OVER_BREAK'; guard++) {
      if (ms.phase === 'WAITING_NEXT_BATTER') {
        assert.equal(ms.pendingDecision?.isSuperOver, true);
        const b3 = ms.pendingDecision!.eligiblePlayerIds[0];
        applyManualNextBatterSelection(ms, season, fixture, b3);
      } else {
        advanceLiveMatch(ms, season, fixture, 'OVER');
      }
    }
    assert.equal(ms.phase, 'SUPER_OVER_BREAK');
    submitLiveMatchDecisionForSeason(season, fixture.id, { type: 'START_SECOND_INNINGS' });

    // Human team bowls in SO 2nd innings -> must pause for designated bowler selection
    assert.equal(ms.phase, 'WAITING_BOWLER');
    assert.equal(ms.pendingDecision?.isSuperOver, true);
    assert.equal(ms.pendingDecision?.teamCode, manualTeam);
    const bowlId = ms.pendingDecision!.eligiblePlayerIds[0];
    applyManualBowlerSelection(ms, season, fixture, bowlId);
    assert.equal(ms.phase, 'LIVE');
    assert.equal(round.designatedBowlers.second, bowlId);
    pass('8. Manual control pauses for SO break, batters (#1 & #2), and bowler selection');
  }

  // 9 & 10. AI vs AI and Full Auto Match resolve Super Over cleanly
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 109 });
    const ms = setupTiedRegulationEnding(season, fixture, 162);
    forceSingleBallTieTrigger(ms, season, fixture, 162);
    simulateEntireMatchToCompletion(ms, season, fixture);
    assert.equal(ms.phase, 'COMPLETED');
    assert.equal(ms.result?.superOverPlayed, true);
    assert.equal(ms.result?.isTie, false);
    assert.ok(ms.result?.winner);
    pass('9-10. AI vs AI and Full Auto Match complete Super Over cleanly');
  }

  // 11 & 12. Persistence across disk save/load & Portable Save export/preview/restore mid-Super Over
  {
    const { season, fixture } = createBaseSeasonAndFixture({
      matchType: 'LEAGUE',
      seed: 111,
      manualTeam: 'AWAY'
    });
    const ms = setupTiedRegulationEnding(season, fixture, 152);
    forceSingleBallTieTrigger(ms, season, fixture, 152);
    submitLiveMatchDecisionForSeason(season, fixture.id, { type: 'START_SECOND_INNINGS' });
    const b1 = ms.pendingDecision!.eligiblePlayerIds[0];
    applyManualNextBatterSelection(ms, season, fixture, b1);

    // Save season to disk & reload
    await saveSeasonToDisk(season);
    try {
      const reloaded = await loadSeasonFromDisk(season.id);
      assert.ok(reloaded, 'Reloaded season must exist on disk.');
      const rFix = reloaded.fixtures.find((f: TournamentFixture) => f.id === fixture.id)!;
      assert.equal(rFix.matchState?.phase, 'WAITING_NEXT_BATTER');
      assert.equal(rFix.matchState?.pendingDecision?.isSuperOver, true);
      assert.equal(rFix.matchState?.superOver?.rounds[0].nominatedBatters.first[0], b1);
      assert.equal(rFix.matchState?.superOver?.regulationRuns, 152);

      // Portable save export -> preview -> parse round-trip
      const portable = buildPortableSaveSnapshot({
        auction: null,
        season: reloaded,
        activeFixtureId: fixture.id,
        activeRouteHint: 'LIVE_MATCH'
      });
      const parsed = parseAndMigratePortableSave(portable);
      const preview = buildPortableSavePreview(parsed, {
        existingAuction: null,
        existingSeason: null
      });
      assert.equal(preview.checksumVerified, true);
      assert.ok(
        preview.liveMatchSummary?.scoreLine.startsWith('SO #1'),
        `Expected SO #1 in preview scoreLine, got: ${preview.liveMatchSummary?.scoreLine}`
      );
      assert.equal(preview.liveMatchSummary?.pendingDecisionType, 'SELECT_NEXT_BATTER');
      const restoredFix = parsed.save.season!.fixtures.find((f: TournamentFixture) => f.id === fixture.id)!;
      assert.equal(restoredFix.matchState?.superOver?.rounds[0].nominatedBatters.first[0], b1);
    } finally {
      await deleteSeasonFromDisk(season.id).catch(() => {});
    }
    pass('11-12. Disk persistence and portable save v2 export/preview/restore preserve mid-SO state');
  }

  // 13 & 14. Standings points, NRR, Orange Cap & Purple Cap remain strictly regulation-based
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 113 });
    const ms = setupTiedRegulationEnding(season, fixture, 180);
    forceSingleBallTieTrigger(ms, season, fixture, 180);
    simulateEntireMatchToCompletion(ms, season, fixture);
    reconcileSeasonProgress(season);
    recalculateAllSeasonStatsFromCompletedFixtures(season);

    const standings = computeStandingsTable(season);
    const winRow = standings.find((r) => r.franchiseCode === ms.result!.winner!)!;
    const loseRow = standings.find((r) => r.franchiseCode === ms.result!.loser!)!;
    assert.equal(winRow.won, 1);
    assert.equal(winRow.tied, 0);
    assert.equal(winRow.points, 2);
    assert.equal(loseRow.lost, 1);
    assert.equal(loseRow.tied, 0);
    assert.equal(loseRow.points, 0);

    // NRR must strictly use regulation runs (180 vs 180 -> NRR 0.000!)
    assert.equal(winRow.runsFor, 180);
    assert.equal(winRow.runsAgainst, 180);
    assert.equal(winRow.netRunRate, 0);
    assert.equal(loseRow.netRunRate, 0);

    // Orange & Purple Cap totals must strictly equal regulation innings totals
    const leaders = computeTournamentLeaders(season);
    const totalRegBatRuns =
      ms.innings[0].battingCard.reduce((s, b) => s + b.runs, 0) +
      ms.innings[1]!.battingCard.reduce((s, b) => s + b.runs, 0);
    const totalLeaderRuns = leaders.topBatters.reduce((s, b) => s + b.runs, 0);
    assert.equal(totalLeaderRuns, totalRegBatRuns, 'Super Over runs must NOT inflate Orange Cap.');

    const totalRegWickets =
      ms.innings[0].bowlingCard.reduce((s, b) => s + b.wickets, 0) +
      ms.innings[1]!.bowlingCard.reduce((s, b) => s + b.wickets, 0);
    const totalLeaderWickets = leaders.topBowlers.reduce((s, b) => s + b.wickets, 0);
    assert.equal(totalLeaderWickets, totalRegWickets, 'Super Over wickets must NOT inflate Purple Cap.');
    pass('13-14. Standings award winner 2 pts while NRR, Orange Cap & Purple Cap stay regulation-only');
  }

  // 15. Ordinary non-tied match remains unchanged
  {
    const { season, fixture } = createBaseSeasonAndFixture({ matchType: 'LEAGUE', seed: 115 });
    const ms = createLiveMatchState(season, fixture);
    fixture.matchState = ms;
    ms.innings[0].runs = 190;
    ms.innings[0].wickets = 4;
    ms.innings[0].legalBalls = ms.innings[0].maxBalls;
    ms.innings[0].isCompleted = true;
    ms.phase = 'INNINGS_BREAK';
    startSecondInnings(ms, season, fixture);
    ms.innings[1]!.runs = 160;
    ms.innings[1]!.wickets = 8;
    ms.innings[1]!.legalBalls = ms.innings[1]!.maxBalls - 1;
    ms.innings[1]!.strikerId = ms.innings[1]!.battingCard[0].playerId;
    ms.innings[1]!.nonStrikerId = ms.innings[1]!.battingCard[1].playerId;
    ms.innings[1]!.currentBowlerId = ms.innings[1]!.bowlingCard[0].playerId;
    const dotSeed = findRngForDelivery(ms, season, fixture, (_inn, ev) => ev.legalBall && ev.totalRuns === 0);
    ms.rngState = dotSeed;
    resolveSingleDelivery(ms, season, fixture);
    assert.equal(ms.phase, 'COMPLETED');
    assert.equal(ms.result?.superOverPlayed, false);
    assert.equal(ms.superOver ?? null, null);
    assert.ok(ms.result?.marginText.includes('won by 30 runs'));
    pass('15. Ordinary non-tied match completes unchanged without Super Over');
  }

  // SSR check for LiveMatchCentreView during active Super Over & completed Super Over
  {
    const { season, fixture } = createBaseSeasonAndFixture({
      matchType: 'LEAGUE',
      seed: 116,
      manualTeam: 'AWAY'
    });
    const ms = setupTiedRegulationEnding(season, fixture, 158);
    forceSingleBallTieTrigger(ms, season, fixture, 158);
    const htmlBreak = renderToStaticMarkup(
      React.createElement(LiveMatchCentreView, {
        season,
        fixture,
        busy: false,
        onStepMatch: async () => {},
        onOpenImpactWindow: async () => {},
        onSubmitDecision: async () => {},
        onFinishWithAI: async () => {},
        onBackToFixtures: () => {},
        onOpenStandings: () => {}
      })
    );
    assert.ok(htmlBreak.includes('SUPER OVER'));
    assert.ok(htmlBreak.includes('Start Super Over #1'));
    assert.ok(!htmlBreak.includes('USE IMPACT PLAYER'), 'Impact Player button must be hidden in SO.');

    simulateEntireMatchToCompletion(ms, season, fixture);
    const htmlDone = renderToStaticMarkup(
      React.createElement(LiveMatchCentreView, {
        season,
        fixture,
        busy: false,
        onStepMatch: async () => {},
        onOpenImpactWindow: async () => {},
        onSubmitDecision: async () => {},
        onFinishWithAI: async () => {},
        onBackToFixtures: () => {},
        onOpenStandings: () => {}
      })
    );
    assert.ok(htmlDone.includes('Super Over Result:'));
    assert.ok(htmlDone.includes('Regulation:'));
    pass('16. LiveMatchCentreView SSR renders active and completed Super Over cleanly');
  }

  // ==================== FEATURE 2: UNRESTRICTED GAME DELETION TESTS ====================

  // 17-20. Delete saved games without backup, while others stay intact, and downloaded .iplgame.json remains usable
  {
    const auc1 = createInitialAuctionState(
      {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
        auctionName: 'Delete Me Auction',
        speed: 'FAST',
        poolPreset: 'FULL'
      },
      { seed: 201 }
    );
    const s1 = getTemplateSeason();
    const s2 = getTemplateSeason();
    s1.id = '11111111-1111-4111-8111-111111111111';
    s1.sourceAuctionId = auc1.id;
    s1.tournamentConfig.tournamentName = 'Delete Me Season';
    s2.id = '22222222-2222-4222-8222-222222222222';
    s2.tournamentConfig.tournamentName = 'Keep Me Season';

    const auc2 = structuredClone(auc1);
    auc2.id = '33333333-3333-4333-8333-333333333333';
    auc2.config.auctionName = 'Keep Me Auction';
    s2.sourceAuctionId = auc2.id;

    await saveAuctionToDisk(auc1);
    await saveAuctionToDisk(auc2);
    await saveSeasonToDisk(s1);
    await saveSeasonToDisk(s2);

    // Export a portable backup before deleting s1
    const downloadedBackup = buildPortableSaveSnapshot({ auction: auc1, season: s1 });

    // Delete auc1 and s1 directly without any backup requirement
    await deleteAuctionFromDisk(auc1.id);
    await deleteSeasonFromDisk(s1.id);

    assert.equal(await loadAuctionFromDisk(auc1.id), null);
    assert.equal(await loadSeasonFromDisk(s1.id), null);

    // Confirm unrelated games remain completely intact
    const keptAuc = await loadAuctionFromDisk(auc2.id);
    const keptSeason = await loadSeasonFromDisk(s2.id);
    assert.equal(keptAuc?.id, auc2.id);
    assert.equal(keptSeason?.id, s2.id);

    const auctionIds = (await listSavedAuctions()).map((a) => a.id);
    const seasonIds = (await listSavedSeasons()).map((s) => s.id);
    assert.ok(!auctionIds.includes(auc1.id) && auctionIds.includes(auc2.id));
    assert.ok(!seasonIds.includes(s1.id) && seasonIds.includes(s2.id));

    // Confirm exported portable .iplgame.json remains valid and restorable
    const parsed = parseAndMigratePortableSave(downloadedBackup);
    assert.equal(parsed.checksumVerified, true);
    assert.equal(parsed.save.season?.id, s1.id);

    // Cleanup
    await deleteAuctionFromDisk(auc2.id);
    await deleteSeasonFromDisk(s2.id);
    pass('17-20. Unrestricted deletion removes target game, keeps others intact, leaves backups valid');
  }

  // 21-24. Verify SavedGamesView removed backup lock, App.tsx clears local pointers, reset guards stay intact
  {
    const savedGamesSrc = fs.readFileSync(
      path.resolve('src/client/components/SavedGamesView.tsx'),
      'utf8'
    );
    assert.ok(
      !savedGamesSrc.includes('Download Backup First'),
      'SavedGamesView must not contain Download Backup First lock.'
    );
    assert.ok(
      !savedGamesSrc.includes('executeBackupDownloadGuard'),
      'SavedGamesView must not gate deletions with executeBackupDownloadGuard.'
    );
    assert.ok(
      savedGamesSrc.includes('Are you sure you want to delete this game?'),
      'SavedGamesView must retain lightweight delete confirmation.'
    );

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('stored.auctionId === id'), 'App.tsx must clear stale auctionId pointer on delete.');
    assert.ok(appSrc.includes('stored.seasonId === id'), 'App.tsx must clear stale seasonId pointer on delete.');
    assert.ok(appSrc.includes('setSimNotice(null)'), 'App.tsx must clear stale simNotice on season delete.');

    // Schedule reset & Match reset backup-first protections must stay intact!
    const setupSrc = fs.readFileSync(
      path.resolve('src/client/components/TournamentSetupView.tsx'),
      'utf8'
    );
    const liveSrc = fs.readFileSync(
      path.resolve('src/client/components/LiveMatchCentreView.tsx'),
      'utf8'
    );
    assert.ok(setupSrc.includes('Download Backup First'), 'TournamentSetupView backup guard must stay intact.');
    assert.ok(liveSrc.includes('Download Backup First'), 'LiveMatchCentreView reset-match backup guard must stay intact.');

    // SSR smoke render of SavedGamesView with failing export callback
    const html = renderToStaticMarkup(
      React.createElement(SavedGamesView, {
        savedAuctions: [],
        savedSeasons: [],
        loading: false,
        onStartNewAuction: () => {},
        onResumeAuction: () => {},
        onDeleteAuction: () => {},
        onOpenSeason: () => {},
        onDeleteSeason: () => {},
        onCreateSeasonFromAuction: () => {},
        onExportAuction: async () => {
          throw new Error('Export unavailable');
        },
        onExportSeason: async () => {
          throw new Error('Export unavailable');
        },
        onImportBackup: async () => ({ ok: false, message: '' })
      })
    );
    assert.ok(html.includes('Saved Auctions &amp; Seasons'));
    assert.ok(FRANCHISES.length === 10);
    pass('21-24. SavedGamesView unlocked, App.tsx pointer cleanup present, reset backup guards preserved');
  }

  console.log(`\nALL ${results.length} PHASE 2F TEST GROUPS PASSED!`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
