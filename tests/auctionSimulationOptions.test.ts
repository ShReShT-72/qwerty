import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AuctionConfig, AuctionState, FranchiseCode } from '../src/shared/types.ts';
import {
  accelerateAuctionWithAI,
  accelerateCurrentSetWithAI,
  advanceToNextLot,
  applyFranchiseBid,
  confirmSetTransition,
  createInitialAuctionState,
  finalizeCurrentLot,
  pauseAuction,
  resolveLotInstantAI,
  startBiddingForCurrentLot
} from '../src/engine/auctionEngine.ts';
import { getCatalogPlayersForMode, SET_ORDER } from '../src/data/players.ts';
import { FRANCHISES } from '../src/data/franchises.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import { loadAuctionFromDisk } from '../src/server/persistence.ts';
import { AuctionRoomView } from '../src/client/components/AuctionRoomView.tsx';

async function reqJson<T>(
  baseUrl: string,
  route: string,
  options?: RequestInit
): Promise<{ status: number; json: T }> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {})
    }
  });
  const json = (await res.json()) as T;
  return { status: res.status, json };
}

function makeFullConfig(userFranchise: FranchiseCode = 'CSK'): AuctionConfig {
  return {
    ...getDefaultAuctionConfig('MEGA_AUCTION', userFranchise),
    auctionName: 'Simulation Options Test Auction',
    speed: 'FAST',
    poolPreset: 'FULL'
  };
}

function assertAuctionIntegrity(state: AuctionState, contextLabel: string): void {
  const soldIds = new Set<string>();
  for (const sold of state.soldPlayers) {
    assert.ok(
      !soldIds.has(sold.player.id),
      `${contextLabel}: Duplicate player ${sold.player.id} in soldPlayers`
    );
    soldIds.add(sold.player.id);
  }

  const unsoldIds = new Set<string>();
  for (const uid of state.unsoldPlayerIds) {
    assert.ok(
      !unsoldIds.has(uid),
      `${contextLabel}: Duplicate player ${uid} in unsoldPlayerIds`
    );
    assert.ok(
      !soldIds.has(uid),
      `${contextLabel}: Player ${uid} appears in both soldPlayers and unsoldPlayerIds`
    );
    unsoldIds.add(uid);
  }

  const squadPlayerIds = new Set<string>();
  for (const fInfo of FRANCHISES) {
    const franchise = state.franchises[fInfo.code];
    assert.ok(franchise, `${contextLabel}: Missing franchise ${fInfo.code}`);
    assert.ok(
      franchise.squad.length <= state.config.maxSquadSize,
      `${contextLabel}: ${fInfo.code} exceeded maxSquadSize (${franchise.squad.length}/${state.config.maxSquadSize})`
    );
    const osCount = franchise.squad.filter((p) => p.isOverseas).length;
    assert.ok(
      osCount <= state.config.maxOverseas,
      `${contextLabel}: ${fInfo.code} exceeded maxOverseas (${osCount}/${state.config.maxOverseas})`
    );
    const spentLakhs = franchise.squad.reduce((sum, p) => sum + p.purchasePriceLakhs, 0);
    assert.strictEqual(
      franchise.purseRemainingLakhs,
      state.config.startingPurseLakhs - spentLakhs,
      `${contextLabel}: ${fInfo.code} purse mismatch (remaining=${franchise.purseRemainingLakhs}, expected=${state.config.startingPurseLakhs - spentLakhs})`
    );
    assert.ok(
      franchise.purseRemainingLakhs >= 0,
      `${contextLabel}: ${fInfo.code} has negative purse`
    );

    for (const p of franchise.squad) {
      assert.ok(
        !squadPlayerIds.has(p.playerId),
        `${contextLabel}: Player ${p.playerId} owned by multiple squads`
      );
      squadPlayerIds.add(p.playerId);
    }
  }

  assert.strictEqual(
    squadPlayerIds.size,
    soldIds.size,
    `${contextLabel}: Squad ownership total (${squadPlayerIds.size}) must equal soldPlayers (${soldIds.size})`
  );
}

/**
 * Helper to advance an engine state cleanly right up to the start (or SET_TRANSITION before)
 * a specific target set index (1-based). Keeps squads light so all 47 sets stay reachable.
 */
function advanceEngineToTargetSet(
  targetSetNumber: number,
  stopAtTransitionBeforeTarget: boolean
): AuctionState {
  const state = createInitialAuctionState(makeFullConfig('RCB'), { seed: 445566 });
  state.franchises[state.config.userFranchise].isHuman = false;
  let currentSetNumber = 1;

  while (currentSetNumber < targetSetNumber && state.phase !== 'COMPLETED') {
    if (state.phase === 'SET_TRANSITION') {
      const nextNum = state.setTransition?.nextSetNumber;
      if (stopAtTransitionBeforeTarget && nextNum === targetSetNumber) {
        state.franchises[state.config.userFranchise].isHuman = true;
        return state;
      }
      confirmSetTransition(state);
      currentSetNumber = nextNum ?? currentSetNumber + 1;
      if (!stopAtTransitionBeforeTarget && currentSetNumber === targetSetNumber) {
        state.franchises[state.config.userFranchise].isHuman = true;
        return state;
      }
      continue;
    }

    startBiddingForCurrentLot(state);
    // Keep squads tiny except occasional buys so we reach Set 47 cleanly
    if (state.lotNumber <= 8 || state.lotNumber % 40 === 0) {
      resolveLotInstantAI(state);
    } else {
      state.countdownSeconds = 0;
      finalizeCurrentLot(state);
    }
    advanceToNextLot(state);
  }

  state.franchises[state.config.userFranchise].isHuman = true;
  return state;
}

async function testEngineScenarios(): Promise<void> {
  console.log('1) Verifying engine scenarios: final set, paused mid-set, and full auction integrity...');
  const totalSets = SET_ORDER.length;
  assert.strictEqual(totalSets, 47);

  // Scenario 6a: Only final set (Set 47: UAL10) remains — starting at Set 47 Lot 1
  {
    const state = advanceEngineToTargetSet(totalSets, false);
    assert.strictEqual(state.phase, 'INTRO');
    assert.strictEqual(state.currentPlayer?.eligibility.auctionSet, SET_ORDER[totalSets - 1]);
    const originalId = state.id;

    accelerateCurrentSetWithAI(state);
    assert.strictEqual(state.id, originalId);
    assert.strictEqual(state.phase, 'SET_TRANSITION', 'Final set simulation must stop at final SET_TRANSITION');
    assert.strictEqual(state.setTransition?.completedSetNumber, totalSets);
    assert.strictEqual(state.setTransition?.completedSetName, 'UAL10');
    assert.strictEqual(state.setTransition?.isFinalSet, true);
    assert.strictEqual(state.setTransition?.nextSetNumber, null);
    assert.strictEqual(state.setTransition?.nextSetName, null);
    assert.strictEqual(state.franchises[state.config.userFranchise].isHuman, true);
    assertAuctionIntegrity(state, 'FinalSet-CURRENT_SET');

    // Calling CURRENT_SET again when already at final SET_TRANSITION must be a safe no-op
    const verBefore = state.stateVersion;
    accelerateCurrentSetWithAI(state);
    assert.strictEqual(state.phase, 'SET_TRANSITION');
    assert.strictEqual(state.stateVersion, verBefore);

    // Calling REST_OF_AUCTION from final SET_TRANSITION completes cleanly
    accelerateAuctionWithAI(state, true);
    assert.strictEqual(state.phase, 'COMPLETED');
    assert.strictEqual(state.setTransition, null);
    assertAuctionIntegrity(state, 'FinalSet-REST_OF_AUCTION');
    console.log('   [OK] Scenario 6a: Final set CURRENT_SET stops at final transition; REST_OF_AUCTION completes cleanly');
  }

  // Scenario 6b: Starting at SET_TRANSITION right before final set (Set 46 -> Set 47), run CURRENT_SET & REST_OF_AUCTION
  {
    const baseTransitionState = advanceEngineToTargetSet(totalSets, true);
    assert.strictEqual(baseTransitionState.phase, 'SET_TRANSITION');
    assert.strictEqual(baseTransitionState.setTransition?.completedSetNumber, totalSets - 1);
    assert.strictEqual(baseTransitionState.setTransition?.nextSetNumber, totalSets);
    assert.strictEqual(baseTransitionState.setTransition?.nextSetName, 'UAL10');

    const cloneForCurrent: AuctionState = JSON.parse(JSON.stringify(baseTransitionState));
    const humanBefore = cloneForCurrent.franchises[cloneForCurrent.config.userFranchise];
    const purseBefore = humanBefore.purseRemainingLakhs;
    const squadBefore = JSON.stringify(humanBefore.squad);

    accelerateCurrentSetWithAI(cloneForCurrent);
    assert.strictEqual(cloneForCurrent.phase, 'SET_TRANSITION');
    assert.strictEqual(cloneForCurrent.setTransition?.completedSetNumber, totalSets);
    assert.strictEqual(cloneForCurrent.setTransition?.isFinalSet, true);
    assert.strictEqual(cloneForCurrent.franchises[cloneForCurrent.config.userFranchise].purseRemainingLakhs, purseBefore);
    assert.strictEqual(JSON.stringify(cloneForCurrent.franchises[cloneForCurrent.config.userFranchise].squad), squadBefore);
    assertAuctionIntegrity(cloneForCurrent, 'PreFinalTransition-CURRENT_SET');

    const cloneForRest: AuctionState = JSON.parse(JSON.stringify(baseTransitionState));
    accelerateAuctionWithAI(cloneForRest, true);
    assert.strictEqual(cloneForRest.phase, 'COMPLETED');
    assertAuctionIntegrity(cloneForRest, 'PreFinalTransition-REST_OF_AUCTION');
    console.log('   [OK] Scenario 6b: Pre-final SET_TRANSITION handles both CURRENT_SET and REST_OF_AUCTION accurately');
  }

  // Scenario 2b & 9: Starting CURRENT_SET while auction is PAUSED mid-set with an unfinalized human bid
  // preserves finalized Lot 1 purchase, excludes human from Lot 2..end, keeps human purse/squad untouched, & unpauses cleanly
  {
    const state = createInitialAuctionState(makeFullConfig('MI'), { seed: 313131 });
    // Sell Lot 1 manually to MI
    startBiddingForCurrentLot(state);
    const manualRes = applyFranchiseBid(state, 'MI', true);
    assert.strictEqual(manualRes.accepted, true);
    const lot1PlayerId = state.currentPlayer!.id;
    const lot1Price = state.currentBidLakhs;
    finalizeCurrentLot(state);
    advanceToNextLot(state);

    // Place an UNFINALIZED manual bid for MI on Lot 2, then PAUSE
    startBiddingForCurrentLot(state);
    const lot2Bid = applyFranchiseBid(state, 'MI', true);
    assert.strictEqual(lot2Bid.accepted, true);
    assert.strictEqual(state.highestBidder, 'MI');
    const miPurseBefore = state.franchises.MI.purseRemainingLakhs;
    const miSquadBefore = JSON.stringify(state.franchises.MI.squad);
    const feedBeforeLen = state.activityFeed.length;
    pauseAuction(state);
    assert.strictEqual(state.phase, 'PAUSED');

    accelerateCurrentSetWithAI(state);
    assert.strictEqual(state.phase, 'SET_TRANSITION');
    assert.strictEqual(state.phaseBeforePause, null);
    assert.strictEqual(state.setTransition?.completedSetNumber, 1);
    assert.strictEqual(state.setTransition?.completedSetName, 'Marquee Set 1');
    assert.ok(
      state.franchises.MI.squad.some((p) => p.playerId === lot1PlayerId && p.purchasePriceLakhs === lot1Price),
      'Manually bought Lot 1 player must remain in MI squad'
    );
    assert.strictEqual(
      state.franchises.MI.purseRemainingLakhs,
      miPurseBefore,
      'MI purse must remain strictly unchanged during CURRENT_SET simulation'
    );
    assert.strictEqual(
      JSON.stringify(state.franchises.MI.squad),
      miSquadBefore,
      'MI squad must remain strictly unchanged during CURRENT_SET simulation'
    );
    const newFeedEntries = state.activityFeed.slice(0, state.activityFeed.length - feedBeforeLen);
    assert.ok(
      !newFeedEntries.some((e) => e.franchiseCode === 'MI' && (e.type === 'BID' || e.type === 'SOLD')),
      'MI must not place any automatic bid or win any player during CURRENT_SET simulation'
    );
    assert.strictEqual(state.franchises.MI.isHuman, true);
    assert.strictEqual(state.franchises.MI.withdrawnCurrentLot, false);
    assert.strictEqual(state.franchises.MI.passedCurrentLot, false);
    assertAuctionIntegrity(state, 'PausedMidSet-CURRENT_SET');
    console.log('   [OK] Scenario 2b/9: PAUSED mid-set CURRENT_SET excludes human (even with unfinalized bid) and preserves prior sales');
  }

  // Scenario 2c: Human franchise already full (0 squad slots left) does not block the other 9 AI franchises
  {
    const state = createInitialAuctionState(makeFullConfig('CSK'), { seed: 551199 });
    for (let i = 0; i < state.config.maxSquadSize; i++) {
      state.franchises.CSK.squad.push({
        playerId: `synthetic_owned_csk_${i}`,
        name: `Owned Player ${i}`,
        nationality: 'India',
        isOverseas: false,
        role: 'Batter',
        tacticalTags: [],
        cappedStatus: 'Capped',
        dataOrigin: 'CATALOG_ENTRY',
        basePriceLakhs: 30,
        purchasePriceLakhs: 30,
        fairMarketValueLakhs: 30,
        acquiredAtLot: 0,
        auctionSet: 'Retained'
      });
    }
    state.franchises.CSK.purseRemainingLakhs -= 30 * state.config.maxSquadSize;
    const cskPurseBefore = state.franchises.CSK.purseRemainingLakhs;
    const cskSquadBefore = JSON.stringify(state.franchises.CSK.squad);

    accelerateCurrentSetWithAI(state, false);
    assert.strictEqual(state.phase, 'SET_TRANSITION');
    assert.strictEqual(state.franchises.CSK.purseRemainingLakhs, cskPurseBefore);
    assert.strictEqual(JSON.stringify(state.franchises.CSK.squad), cskSquadBefore);
    const otherAiSoldCount = state.soldPlayers.filter((s) => s.franchiseCode !== 'CSK').length;
    assert.ok(otherAiSoldCount > 0, 'Other 9 AI teams must still bid and buy even when human franchise is full');
    console.log(`   [OK] Human full-squad check: ${otherAiSoldCount} Marquee Set 1 players bought by other 9 AI teams while CSK was full`);
  }
}

async function testHttpServerScenarios(tempDir: string): Promise<void> {
  console.log('2) Verifying live HTTP server scenarios (1-8): Start-of-set, Mid-set, Set-transition, Full auction, Idempotency & Refresh/Restart...');
  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const marqueeSet1Players = getCatalogPlayersForMode('MEGA_AUCTION').filter(
    (p) => p.eligibility.auctionSet === 'Marquee Set 1'
  );
  const set2Players = getCatalogPlayersForMode('MEGA_AUCTION').filter(
    (p) => p.eligibility.auctionSet === 'Set 1'
  );
  assert.ok(marqueeSet1Players.length >= 6, 'Marquee Set 1 must have at least 6 players');
  assert.ok(set2Players.length >= 4, 'Set 1 (Set 02) must have players');

  let persistTestAuctionId = '';

  try {
    // --- Scenarios 1, 3, 5, 7 (concurrent clicks + idempotency + invalid mode) ---
    {
      const createRes = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
        method: 'POST',
        body: JSON.stringify({ config: makeFullConfig('CSK'), seed: 882211 })
      });
      assert.strictEqual(createRes.status, 201);
      const auctionId = createRes.json.state.id;
      persistTestAuctionId = auctionId;
      assert.strictEqual(createRes.json.state.phase, 'INTRO');
      assert.strictEqual(createRes.json.state.lotNumber, 1);

      // Invalid mode rejected cleanly with 400
      const invalidRes = await reqJson<{ error: string }>(
        baseUrl,
        `/api/auctions/${auctionId}/accelerate`,
        {
          method: 'POST',
          body: JSON.stringify({ mode: 'INVALID_MODE' })
        }
      );
      assert.strictEqual(invalidRes.status, 400);

      // Scenario 1 + 3 + 7 + Human Exclusion (CSK): Concurrent CURRENT_SET calls from start of Set 1
      const cskPurseInitial = createRes.json.state.franchises.CSK.purseRemainingLakhs;
      const cskSquadInitial = JSON.stringify(createRes.json.state.franchises.CSK.squad);
      const idemKey1 = `set1-start-${Date.now()}`;
      const [rA, rB] = await Promise.all([
        reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/accelerate`, {
          method: 'POST',
          body: JSON.stringify({ mode: 'CURRENT_SET', idempotencyKey: idemKey1 })
        }),
        reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/accelerate`, {
          method: 'POST',
          body: JSON.stringify({ mode: 'CURRENT_SET', idempotencyKey: idemKey1 })
        })
      ]);
      assert.strictEqual(rA.status, 200);
      assert.strictEqual(rB.status, 200);

      const afterSet1 = rB.json.state;
      assert.strictEqual(afterSet1.id, auctionId, 'Auction ID must never change');
      assert.strictEqual(afterSet1.phase, 'SET_TRANSITION', 'CURRENT_SET must stop at SET_TRANSITION');
      assert.strictEqual(afterSet1.setTransition?.completedSetNumber, 1);
      assert.strictEqual(afterSet1.setTransition?.completedSetName, 'Marquee Set 1');
      assert.strictEqual(afterSet1.setTransition?.nextSetNumber, 2);
      assert.strictEqual(afterSet1.setTransition?.nextSetName, 'Set 1');
      assert.strictEqual(afterSet1.setTransition?.playersProcessedCount, marqueeSet1Players.length);
      assert.strictEqual(afterSet1.franchises.CSK.isHuman, true, 'Human flag must be restored');
      assert.strictEqual(afterSet1.franchises.CSK.purseRemainingLakhs, cskPurseInitial, 'CSK purse must not change during CURRENT_SET');
      assert.strictEqual(JSON.stringify(afterSet1.franchises.CSK.squad), cskSquadInitial, 'CSK squad must remain empty/unchanged');
      assert.strictEqual(afterSet1.soldPlayers.filter((s) => s.franchiseCode === 'CSK').length, 0, 'CSK must buy 0 players during CURRENT_SET');
      assert.ok(afterSet1.soldPlayers.filter((s) => s.franchiseCode !== 'CSK').length > 0, 'Other 9 AI franchises must purchase players normally');
      assert.ok(
        !afterSet1.activityFeed.some((e) => e.franchiseCode === 'CSK' && (e.type === 'BID' || e.type === 'SOLD')),
        'CSK must not place automatic bids during CURRENT_SET'
      );
      assert.strictEqual(
        afterSet1.soldPlayers.length + afterSet1.unsoldPlayerIds.length,
        marqueeSet1Players.length,
        'Only Set 1 lots should be processed; must not bleed into Set 2'
      );
      assertAuctionIntegrity(afterSet1, 'HTTP-Scenario1-Concurrent-CURRENT_SET');

      // Scenario 8a: Refresh check via GET /api/auctions/:id preserves SET_TRANSITION
      const getAfterSet1 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}`);
      assert.strictEqual(getAfterSet1.status, 200);
      assert.strictEqual(getAfterSet1.json.state.phase, 'SET_TRANSITION');
      assert.strictEqual(getAfterSet1.json.state.setTransition?.completedSetNumber, 1);

      // Scenario 5: Trigger CURRENT_SET while ALREADY on SET_TRANSITION (before Set 2)
      const set2FromTransition = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/accelerate`,
        {
          method: 'POST',
          body: JSON.stringify({ mode: 'CURRENT_SET', idempotencyKey: 'set2-from-transition' })
        }
      );
      assert.strictEqual(set2FromTransition.status, 200);
      const afterSet2 = set2FromTransition.json.state;
      assert.strictEqual(afterSet2.id, auctionId);
      assert.strictEqual(afterSet2.phase, 'SET_TRANSITION');
      assert.strictEqual(afterSet2.setTransition?.completedSetNumber, 2, 'Must advance to Set 2 and stop after Set 2');
      assert.strictEqual(afterSet2.setTransition?.completedSetName, 'Set 1');
      assert.strictEqual(afterSet2.setTransition?.nextSetNumber, 3);
      assert.strictEqual(afterSet2.setTransition?.nextSetName, SET_ORDER[2]);
      assert.strictEqual(afterSet2.franchises.CSK.purseRemainingLakhs, cskPurseInitial, 'CSK purse must stay unchanged across Set 2 CURRENT_SET');
      assert.strictEqual(afterSet2.franchises.CSK.squad.length, 0, 'CSK must buy 0 players across Set 2 CURRENT_SET');
      assert.ok(
        afterSet2.soldPlayers.filter((s) => s.franchiseCode !== 'CSK').length >
          afterSet1.soldPlayers.filter((s) => s.franchiseCode !== 'CSK').length,
        'Other 9 AI teams must buy players in Set 2'
      );
      assert.strictEqual(
        afterSet2.soldPlayers.length + afterSet2.unsoldPlayerIds.length,
        marqueeSet1Players.length + set2Players.length,
        'Must have processed every player from Sets 1 & 2 without skipping or duplicating'
      );
      assertAuctionIntegrity(afterSet2, 'HTTP-Scenario5-FromTransition-CURRENT_SET');

      // Scenario 10: User clicks Continue to Next Set manually -> lands on Set 3 Lot 1 and can bid normally!
      const contRes = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/continue-set`,
        {
          method: 'POST',
          body: JSON.stringify({ expectedCompletedSetNumber: 2 })
        }
      );
      assert.strictEqual(contRes.status, 200);
      assert.strictEqual(contRes.json.state.phase, 'INTRO');
      assert.strictEqual(contRes.json.state.currentPlayer?.eligibility.auctionSet, SET_ORDER[2]);
      assert.strictEqual(
        contRes.json.state.lotNumber,
        marqueeSet1Players.length + set2Players.length + 1
      );

      // Start bidding on Set 3 Lot 1 and verify CSK can manually bid again
      const startSet3 = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/next`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      assert.strictEqual(startSet3.status, 200);
      assert.strictEqual(startSet3.json.state.phase, 'BIDDING');
      const manualBidAfterSim = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/bid`,
        {
          method: 'POST',
          body: JSON.stringify({
            expectedLotNumber: startSet3.json.state.lotNumber,
            expectedPlayerId: startSet3.json.state.currentPlayer?.id
          })
        }
      );
      assert.strictEqual(manualBidAfterSim.status, 200, 'CSK must be able to place manual bids after CURRENT_SET simulation');
      assert.strictEqual(manualBidAfterSim.json.state.highestBidder, 'CSK');
      console.log('   [OK] Scenarios 1, 3, 5, 7, 10: CSK excluded + concurrent calls + from-SET_TRANSITION + post-sim manual bid verified');
    }

    // --- Scenario 2: Mid-set simulation after manual bids/sales preserves prior auction state ---
    {
      const createRes = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
        method: 'POST',
        body: JSON.stringify({ config: makeFullConfig('KKR'), seed: 991122 })
      });
      assert.strictEqual(createRes.status, 201);
      const auctionId = createRes.json.state.id;

      // Lot 1: Enter BIDDING and place a manual human bid for KKR, then resolve
      const n1 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/next`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      assert.strictEqual(n1.status, 200);
      const lot1Player = n1.json.state.currentPlayer!;

      const b1 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/bid`, {
        method: 'POST',
        body: JSON.stringify({
          expectedLotNumber: n1.json.state.lotNumber,
          expectedPlayerId: lot1Player.id
        })
      });
      assert.strictEqual(b1.status, 200);

      const r1 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/resolve-lot`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      assert.strictEqual(r1.status, 200);

      const nxt2 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/next`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      assert.strictEqual(nxt2.status, 200);

      // Lot 2: Let AI resolve Lot 2, then move to Lot 3 (still mid-Set 1)
      const r2 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/resolve-lot`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      assert.strictEqual(r2.status, 200);

      const nxt3 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/next`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      assert.strictEqual(nxt3.status, 200);
      assert.strictEqual(nxt3.json.state.lotNumber, 3);
      assert.strictEqual(nxt3.json.state.currentPlayer?.eligibility.auctionSet, 'Marquee Set 1');

      const soldBeforeSim = JSON.parse(JSON.stringify(nxt3.json.state.soldPlayers)) as AuctionState['soldPlayers'];
      const unsoldBeforeSim = [...nxt3.json.state.unsoldPlayerIds];
      const kkrPurseBeforeSim = nxt3.json.state.franchises.KKR.purseRemainingLakhs;
      const kkrSquadBeforeSim = JSON.stringify(nxt3.json.state.franchises.KKR.squad);
      const feedCountBeforeSim = nxt3.json.state.activityFeed.length;

      // Simulate remaining lots of Set 1 alone (dynamic human exclusion for KKR, not hardcoded CSK)
      const simSet1 = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/accelerate`,
        {
          method: 'POST',
          body: JSON.stringify({ mode: 'CURRENT_SET', idempotencyKey: 'mid-set1' })
        }
      );
      assert.strictEqual(simSet1.status, 200);
      const midResult = simSet1.json.state;
      assert.strictEqual(midResult.id, auctionId);
      assert.strictEqual(midResult.phase, 'SET_TRANSITION');
      assert.strictEqual(midResult.setTransition?.completedSetNumber, 1);
      assert.strictEqual(
        midResult.franchises.KKR.purseRemainingLakhs,
        kkrPurseBeforeSim,
        'KKR purse must remain unchanged during CURRENT_SET simulation'
      );
      assert.strictEqual(
        JSON.stringify(midResult.franchises.KKR.squad),
        kkrSquadBeforeSim,
        'KKR squad must remain unchanged during CURRENT_SET simulation'
      );
      const kkrNewFeed = midResult.activityFeed.slice(0, midResult.activityFeed.length - feedCountBeforeSim);
      assert.ok(
        !kkrNewFeed.some((e) => e.franchiseCode === 'KKR' && (e.type === 'BID' || e.type === 'SOLD')),
        'KKR must not place automatic bids or win players during CURRENT_SET simulation'
      );
      assert.strictEqual(
        midResult.soldPlayers.length + midResult.unsoldPlayerIds.length,
        marqueeSet1Players.length,
        'Only remaining lots in Set 1 should have been processed'
      );

      // Prior sold/unsold entries from Lots 1-2 must remain intact with identical prices and franchises
      for (const prevSold of soldBeforeSim) {
        const match = midResult.soldPlayers.find((s) => s.player.id === prevSold.player.id);
        assert.ok(match, `Prior sold player ${prevSold.player.name} was lost`);
        assert.strictEqual(match.franchiseCode, prevSold.franchiseCode);
        assert.strictEqual(match.priceLakhs, prevSold.priceLakhs);
        assert.strictEqual(match.lotNumber, prevSold.lotNumber);
      }
      for (const prevUnsold of unsoldBeforeSim) {
        assert.ok(midResult.unsoldPlayerIds.includes(prevUnsold));
      }
      assertAuctionIntegrity(midResult, 'HTTP-Scenario2-MidSet');

      // Scenario 4 & 11: Now from SET_TRANSITION (after Set 1), run REST_OF_AUCTION -> retains existing behavior
      // (AI takes over KKR too, completes full auction without stopping at set transitions!)
      const simRest = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/accelerate`,
        {
          method: 'POST',
          body: JSON.stringify({ mode: 'REST_OF_AUCTION', idempotencyKey: 'rest-from-set1-transition' })
        }
      );
      assert.strictEqual(simRest.status, 200);
      const completed = simRest.json.state;
      assert.strictEqual(completed.id, auctionId, 'Auction ID preserved through full simulation');
      assert.strictEqual(completed.phase, 'COMPLETED', 'REST_OF_AUCTION must reach COMPLETED');
      assert.strictEqual(completed.setTransition, null);
      assert.strictEqual(completed.franchises.KKR.isHuman, true);
      assert.ok(
        completed.franchises.KKR.squad.length >= completed.config.minSquadSize,
        'REST_OF_AUCTION must still include the user franchise under AI control and fill its squad'
      );
      assertAuctionIntegrity(completed, 'HTTP-Scenario4-FullAuction');

      // Scenario 7b: Repeat REST_OF_AUCTION call on already COMPLETED auction must be an idempotent no-op
      const verCompleted = completed.stateVersion;
      const repeatRest = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/accelerate`,
        {
          method: 'POST',
          body: JSON.stringify({ mode: 'REST_OF_AUCTION', idempotencyKey: 'repeat-after-completed' })
        }
      );
      assert.strictEqual(repeatRest.status, 200);
      assert.strictEqual(repeatRest.json.state.phase, 'COMPLETED');
      assert.strictEqual(repeatRest.json.state.stateVersion, verCompleted);
      assertAuctionIntegrity(repeatRest.json.state, 'HTTP-Scenario7-CompletedIdempotent');

      persistTestAuctionId = auctionId;
      console.log('   [OK] Scenarios 2, 4, 7: Mid-set preservation + REST_OF_AUCTION completion + repeated completion idempotency verified');
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // --- Scenario 8b: Subprocess restart & disk reload verification ---
  const childCode = `
    import http from 'node:http';
    import assert from 'node:assert';
    const { app } = await import('./server.ts');
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const baseUrl = 'http://127.0.0.1:' + port;

    const res = await fetch(baseUrl + '/api/auctions/${persistTestAuctionId}');
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.state.id, '${persistTestAuctionId}');
    assert.strictEqual(data.state.phase, 'COMPLETED');

    // Verify accelerate on loaded COMPLETED auction remains idempotent after process restart
    const acc = await fetch(baseUrl + '/api/auctions/${persistTestAuctionId}/accelerate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'CURRENT_SET' })
    }).then((r) => r.json());
    assert.strictEqual(acc.state.phase, 'COMPLETED');
    assert.strictEqual(acc.state.soldPlayers.length, data.state.soldPlayers.length);

    await new Promise((r) => srv.close(r));
    process.exit(0);
  `;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', childCode], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        IPL_DATA_DIR: tempDir,
        IPL_DISABLE_AUTO_LISTEN: '1'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Restart verification subprocess exited with code ${code}: ${stderr}`));
    });
  });

  const diskLoaded = await loadAuctionFromDisk(persistTestAuctionId);
  assert.ok(diskLoaded);
  assert.strictEqual(diskLoaded.phase, 'COMPLETED');
  console.log('   [OK] Scenario 8: Persistence across server restart & reload verified');
}

function testComponentMarkupSSR(): void {
  console.log('3) Verifying AuctionRoomView SSR markup & Sim Rest controls...');
  const liveState = createInitialAuctionState(makeFullConfig('CSK'), { seed: 101010 });
  const liveHtml = renderToStaticMarkup(
    React.createElement(AuctionRoomView, {
      auctionState: liveState,
      onStateChange: () => {},
      onViewResults: () => {},
      onDeleteAuction: () => {}
    })
  );
  assert.ok(liveHtml.includes('data-testid="sim-rest-btn"'), 'Live view must render Sim Rest button');
  assert.ok(liveHtml.includes('Sim Rest'), 'Live view button must be labeled Sim Rest');

  const transState = createInitialAuctionState(makeFullConfig('CSK'), { seed: 202020 });
  accelerateCurrentSetWithAI(transState);
  assert.strictEqual(transState.phase, 'SET_TRANSITION');
  const transHtml = renderToStaticMarkup(
    React.createElement(AuctionRoomView, {
      auctionState: transState,
      onStateChange: () => {},
      onViewResults: () => {},
      onDeleteAuction: () => {}
    })
  );
  assert.ok(
    transHtml.includes('data-testid="sim-rest-btn"'),
    'SET_TRANSITION view (non-final) must also render Sim Rest button'
  );
  assert.ok(
    transHtml.includes('data-testid="continue-to-next-set-btn"'),
    'SET_TRANSITION view must render CONTINUE TO NEXT SET button'
  );
  console.log('   [OK] AuctionRoomView SSR checks passed for live & SET_TRANSITION views');
}

async function main() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-sim-options-test-'));
  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  try {
    await testEngineScenarios();
    await testHttpServerScenarios(tempDir);
    testComponentMarkupSSR();
    console.log('PASS: All Two Simulation Options tests passed!');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

void main().catch((err) => {
  console.error('FAIL: auctionSimulationOptions test failed:', err);
  process.exit(1);
});
