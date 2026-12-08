import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AuctionConfig, AuctionState } from '../src/shared/types.ts';
import {
  advanceToNextLot,
  applyFranchiseBid,
  confirmSetTransition,
  createInitialAuctionState,
  pauseAuction,
  resolveLotInstantAI,
  startBiddingForCurrentLot,
  tickAuctionState,
  togglePauseAuction
} from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  createNavigationPauseCoordinator,
  isAuctionPausablePhase
} from '../src/client/auctionNavigationPause.ts';
import { loadAuctionFromDisk } from '../src/server/persistence.ts';

async function reqJson<T>(
  baseUrl: string,
  route: string,
  options?: RequestInit
): Promise<{ status: number; json: T }> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Connection: 'close',
      ...(options?.headers ?? {})
    }
  });
  const json = (await res.json()) as T;
  return { status: res.status, json };
}

function makeAuctionConfig(name: string): AuctionConfig {
  return {
    ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
    auctionName: name,
    speed: 'FAST',
    poolPreset: 'COMPACT'
  };
}

async function testEnginePauseAndLifecycleInvariants(): Promise<void> {
  console.log('1) Verifying engine idempotent pauseAuction & lifecycle invariants...');

  // Active bidding phase -> PAUSED preserving player, bid, bidder, countdown, phaseBeforePause
  const state = createInitialAuctionState(makeAuctionConfig('Engine Pause Test'), { seed: 919191 });
  startBiddingForCurrentLot(state);
  tickAuctionState(state);
  const prePauseCountdown = state.countdownSeconds;
  const prePausePlayerId = state.currentPlayer?.id;
  const prePauseBid = state.currentBidLakhs;
  const prePauseBidder = state.highestBidder;
  const prePausePhase = state.phase;

  pauseAuction(state);
  assert.strictEqual(state.phase, 'PAUSED');
  assert.strictEqual(state.phaseBeforePause, prePausePhase);
  assert.strictEqual(state.countdownSeconds, prePauseCountdown);
  assert.strictEqual(state.currentPlayer?.id, prePausePlayerId);
  assert.strictEqual(state.currentBidLakhs, prePauseBid);
  assert.strictEqual(state.highestBidder, prePauseBidder);

  const pausedVersion = state.stateVersion;

  // Idempotent pauseAuction when already PAUSED must NOT resume or bump stateVersion
  pauseAuction(state);
  assert.strictEqual(state.phase, 'PAUSED');
  assert.strictEqual(state.stateVersion, pausedVersion);

  // Ticking, bidding, resolving, advancing while PAUSED must be completely blocked
  tickAuctionState(state);
  assert.strictEqual(state.phase, 'PAUSED');
  assert.strictEqual(state.countdownSeconds, prePauseCountdown);
  assert.strictEqual(state.currentPlayer?.id, prePausePlayerId);
  assert.strictEqual(state.currentBidLakhs, prePauseBid);
  assert.strictEqual(state.highestBidder, prePauseBidder);
  assert.strictEqual(state.stateVersion, pausedVersion);

  const bidRes = applyFranchiseBid(state, 'CSK', true);
  assert.strictEqual(bidRes.accepted, false);
  assert.strictEqual(state.phase, 'PAUSED');
  assert.strictEqual(state.highestBidder, prePauseBidder);

  resolveLotInstantAI(state);
  assert.strictEqual(state.phase, 'PAUSED');

  advanceToNextLot(state);
  assert.strictEqual(state.phase, 'PAUSED');

  // Explicit resume restores exact phaseBeforePause and resumes normal ticks
  togglePauseAuction(state);
  assert.strictEqual(state.phase, prePausePhase);
  assert.strictEqual(state.phaseBeforePause, null);
  assert.strictEqual(state.countdownSeconds, prePauseCountdown);

  // SET_TRANSITION must remain untouched by pauseAuction
  const stTransition = createInitialAuctionState(makeAuctionConfig('Set Transition Pause Test'), {
    seed: 919192
  });
  while (stTransition.phase !== 'SET_TRANSITION' && stTransition.phase !== 'COMPLETED') {
    resolveLotInstantAI(stTransition);
    advanceToNextLot(stTransition);
  }
  assert.strictEqual(stTransition.phase, 'SET_TRANSITION');
  const trVer = stTransition.stateVersion;
  assert.strictEqual(isAuctionPausablePhase(stTransition.phase), false);
  pauseAuction(stTransition);
  assert.strictEqual(stTransition.phase, 'SET_TRANSITION');
  assert.strictEqual(stTransition.stateVersion, trVer);

  // COMPLETED must remain untouched by pauseAuction
  confirmSetTransition(stTransition);
  stTransition.phase = 'COMPLETED';
  const compVer = stTransition.stateVersion;
  assert.strictEqual(isAuctionPausablePhase(stTransition.phase), false);
  pauseAuction(stTransition);
  assert.strictEqual(stTransition.phase, 'COMPLETED');
  assert.strictEqual(stTransition.stateVersion, compVer);

  // SOLD phase pauses cleanly and blocks advanceToNextLot until resumed
  const soldState = createInitialAuctionState(makeAuctionConfig('Sold Pause Test'), { seed: 919193 });
  startBiddingForCurrentLot(soldState);
  resolveLotInstantAI(soldState);
  assert.ok(soldState.phase === 'SOLD' || soldState.phase === 'UNSOLD');
  const settledPhase = soldState.phase;
  const settledLot = soldState.lotNumber;
  pauseAuction(soldState);
  assert.strictEqual(soldState.phase, 'PAUSED');
  assert.strictEqual(soldState.phaseBeforePause, settledPhase);
  advanceToNextLot(soldState);
  assert.strictEqual(soldState.phase, 'PAUSED');
  assert.strictEqual(soldState.lotNumber, settledLot);
  togglePauseAuction(soldState);
  assert.strictEqual(soldState.phase, settledPhase);

  console.log('   [OK] Engine idempotent pause & lifecycle invariants verified');
}

async function testClientNavigationPauseCoordinatorAndEndToEndHttp(tempDir: string): Promise<void> {
  console.log('2) Verifying live HTTP navigation pause, countdown freeze, refresh & dedup...');

  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Start two isolated auctions (Session A and Session B) so we verify Session B is untouched
    const createA = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({ config: makeAuctionConfig('Session A Live Auction'), seed: 202610 })
    });
    assert.strictEqual(createA.status, 201);
    const auctionAId = createA.json.state.id;

    const createB = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({ config: makeAuctionConfig('Session B Unrelated Auction'), seed: 202611 })
    });
    assert.strictEqual(createB.status, 201);
    const auctionBId = createB.json.state.id;

    // Start bidding on Session B so it stays active
    const startB = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionBId}/next`, {
      method: 'POST',
      body: '{}'
    });
    assert.strictEqual(startB.json.state.phase, 'BIDDING');

    // Start bidding on Session A and drive a few ticks + human bid so countdown < max & active bid exists
    await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}/next`, {
      method: 'POST',
      body: '{}'
    });
    let stateA = (
      await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}/bid`, {
        method: 'POST',
        body: '{}'
      })
    ).json.state;
    // Tick twice so AI may counter-bid or countdown drops
    for (let i = 0; i < 2; i++) {
      stateA = (
        await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}/tick`, {
          method: 'POST',
          body: '{}'
        })
      ).json.state;
    }

    assert.ok(
      stateA.phase === 'BIDDING' || stateA.phase === 'GOING_ONCE' || stateA.phase === 'GOING_TWICE',
      `Expected active bidding phase, got ${stateA.phase}`
    );

    const expectedPlayerId = stateA.currentPlayer?.id;
    const expectedBid = stateA.currentBidLakhs;
    const expectedBidder = stateA.highestBidder;
    const expectedCountdown = stateA.countdownSeconds;
    const expectedLot = stateA.lotNumber;

    // 2. Navigate from Live Auction to Home Page using NavigationPauseCoordinator (with rapid duplicate clicks!)
    const coordinator = createNavigationPauseCoordinator();
    let httpPauseCount = 0;
    const pauseApiCall = async (id: string) => {
      httpPauseCount++;
      const res = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${id}/pause`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'PAUSE' })
      });
      assert.strictEqual(res.status, 200);
      return res.json;
    };

    // Simulate rapid duplicate navigation triggers (e.g., double click Home / unmount + nav)
    const [nav1, nav2, nav3] = await Promise.all([
      coordinator.pauseIfActive(stateA, pauseApiCall),
      coordinator.pauseIfActive(stateA, pauseApiCall),
      coordinator.pauseIfActive(stateA, pauseApiCall)
    ]);

    assert.strictEqual(httpPauseCount, 1, 'Duplicate navigation calls must emit only 1 pause HTTP request');
    assert.strictEqual(nav1.attempted, true);
    assert.strictEqual(nav1.deduplicated, false);
    assert.strictEqual(nav2.deduplicated, true);
    assert.strictEqual(nav3.deduplicated, true);
    assert.strictEqual(nav1.pausedState?.phase, 'PAUSED');

    // 3. Confirm backend state is PAUSED and persisted on disk immediately
    const getAfterNav = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}`);
    assert.strictEqual(getAfterNav.json.state.phase, 'PAUSED');
    const diskPaused = await loadAuctionFromDisk(auctionAId);
    assert.ok(diskPaused);
    assert.strictEqual(diskPaused.phase, 'PAUSED');

    // Verify Session B (unrelated saved auction) was NOT paused
    const getB = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionBId}`);
    assert.strictEqual(getB.json.state.phase, 'BIDDING', 'Unrelated Session B must remain unaffected');

    // 4-7. Wait and send backend ticks/bids while on Home Page -> countdown frozen, zero AI bids, same player & highest bid
    await new Promise((r) => setTimeout(r, 250));
    for (let t = 0; t < 4; t++) {
      const tickWhileHome = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionAId}/tick`,
        { method: 'POST', body: '{}' }
      );
      assert.strictEqual(tickWhileHome.status, 200);
      assert.strictEqual(tickWhileHome.json.state.phase, 'PAUSED');
      assert.strictEqual(tickWhileHome.json.state.countdownSeconds, expectedCountdown);
      assert.strictEqual(tickWhileHome.json.state.currentPlayer?.id, expectedPlayerId);
      assert.strictEqual(tickWhileHome.json.state.currentBidLakhs, expectedBid);
      assert.strictEqual(tickWhileHome.json.state.highestBidder, expectedBidder);
      assert.strictEqual(tickWhileHome.json.state.lotNumber, expectedLot);
    }

    // Also verify saved auctions listing shows PAUSED status on Home / Saved Games
    const listRes = await reqJson<{ auctions: Array<{ id: string; phase: string }> }>(
      baseUrl,
      '/api/auctions'
    );
    const metaA = listRes.json.auctions.find((a) => a.id === auctionAId);
    assert.strictEqual(metaA?.phase, 'PAUSED');

    // 8. Return to Live Auction (GET /api/auctions/:id) -> still PAUSED until explicit user Resume
    const returnRes = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}`);
    assert.strictEqual(returnRes.json.state.phase, 'PAUSED');
    assert.strictEqual(returnRes.json.state.countdownSeconds, expectedCountdown);

    // 10. Navigating away again while ALREADY paused must emit 0 pause calls and keep PAUSED (no toggle!)
    const preAlreadyPausedVersion = returnRes.json.state.stateVersion;
    const alreadyPausedNav = await coordinator.pauseIfActive(returnRes.json.state, pauseApiCall);
    assert.strictEqual(alreadyPausedNav.attempted, false);
    assert.strictEqual(httpPauseCount, 1, 'Already paused auction must not trigger pause HTTP call');

    // Even direct backend idempotent PAUSE call keeps it PAUSED without toggling
    const directIdempotent = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${auctionAId}/pause`,
      { method: 'POST', body: JSON.stringify({ mode: 'PAUSE' }) }
    );
    assert.strictEqual(directIdempotent.json.state.phase, 'PAUSED');
    assert.strictEqual(directIdempotent.json.state.stateVersion, preAlreadyPausedVersion);

    // 9. Explicitly resume the auction and verify normal countdown + AI/lot progression resumes
    const resumeRes = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${auctionAId}/pause`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(resumeRes.status, 200);
    assert.notStrictEqual(resumeRes.json.state.phase, 'PAUSED');

    // Tick after resume -> countdown advances or AI bids normally
    const afterResumeTick = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${auctionAId}/tick`,
      { method: 'POST', body: '{}' }
    );
    assert.ok(
      afterResumeTick.json.state.countdownSeconds !== expectedCountdown ||
        afterResumeTick.json.state.currentBidLakhs > expectedBid ||
        afterResumeTick.json.state.phase !== resumeRes.json.state.phase,
      'Resumed auction must tick/bid normally again'
    );

    // 13. Browser refresh simulation during active auction:
    // Both pagehide keepalive PAUSE and hydrate() reload fallback ensure active auction becomes PAUSED
    const preRefreshGet = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}`);
    assert.ok(isAuctionPausablePhase(preRefreshGet.json.state.phase));

    // Simulate reload where pagehide pause finished or hydrate() sees active phase and invokes pauseIfActive
    const hydratePauseOutcome = await coordinator.pauseIfActive(preRefreshGet.json.state, pauseApiCall);
    assert.strictEqual(hydratePauseOutcome.attempted, true);
    assert.strictEqual(hydratePauseOutcome.pausedState?.phase, 'PAUSED');

    // Verify fresh backend subprocess restart while paused preserves PAUSED state on disk
    const childCode = `
      import http from 'node:http';
      import assert from 'node:assert';
      process.env.IPL_DISABLE_AUTO_LISTEN = '1';
      const { app } = await import('./server.ts');
      const srv = http.createServer(app);
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const { port } = srv.address();
      const base = 'http://127.0.0.1:' + port;
      const got = await (await fetch(base + '/api/auctions/${auctionAId}')).json();
      assert.strictEqual(got.state.phase, 'PAUSED');
      const ticked = await (await fetch(base + '/api/auctions/${auctionAId}/tick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
      assert.strictEqual(ticked.state.phase, 'PAUSED');
      await new Promise((r) => srv.close(r));
      process.exit(0);
    `;
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', childCode], {
        cwd: process.cwd(),
        env: { ...process.env, IPL_DATA_DIR: tempDir, IPL_DISABLE_AUTO_LISTEN: '1' },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d.toString()));
      child.on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Restart child exited ${code}: ${stderr}`));
      });
    });

    // API failure handling: coordinator must NOT return pausedState on error
    const failingOutcome = await coordinator.pauseIfActive(preRefreshGet.json.state, async () => {
      throw new Error('Simulated 503 network outage');
    });
    assert.strictEqual(failingOutcome.attempted, true);
    assert.strictEqual(failingOutcome.pausedState, null);
    assert.ok(failingOutcome.error?.includes('Simulated 503'));

    // Concurrent bid + navigation pause lock serialization test
    await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}/pause`, {
      method: 'POST',
      body: '{}'
    });
    const activeBeforeRace = (
      await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}`)
    ).json.state;
    assert.ok(isAuctionPausablePhase(activeBeforeRace.phase));

    // Fire a tick/bid concurrently with navigation PAUSE -> lock guarantees consistent serialized PAUSED outcome
    const [concurrentTick, concurrentPause] = await Promise.all([
      reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}/tick`, {
        method: 'POST',
        body: '{}'
      }),
      reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}/pause`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'PAUSE' })
      })
    ]);
    assert.strictEqual(concurrentTick.status, 200);
    assert.strictEqual(concurrentPause.status, 200);
    const afterRace = (
      await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionAId}`)
    ).json.state;
    assert.strictEqual(afterRace.phase, 'PAUSED', 'Concurrent tick + pause must settle in PAUSED');

    // 11 & 12. Navigate away during SET_TRANSITION and COMPLETED -> zero pause requests + HTTP POST /pause leaves SET_TRANSITION untouched
    let blockedCalls = 0;
    const setTransMock: AuctionState = { ...afterRace, phase: 'SET_TRANSITION' };
    const setTransOut = await coordinator.pauseIfActive(setTransMock, async (id) => {
      blockedCalls++;
      return pauseApiCall(id);
    });
    assert.strictEqual(setTransOut.attempted, false);

    const completedMock: AuctionState = { ...afterRace, phase: 'COMPLETED' };
    const completedOut = await coordinator.pauseIfActive(completedMock, async (id) => {
      blockedCalls++;
      return pauseApiCall(id);
    });
    assert.strictEqual(completedOut.attempted, false);
    assert.strictEqual(blockedCalls, 0);

    // Scenario 10-14 & 19: Explicit HTTP tests across INTRO, GOING_ONCE, GOING_TWICE, SOLD, UNSOLD, and SET_TRANSITION
    const phaseCreate = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({ config: makeAuctionConfig('All-Phase Pause Matrix'), seed: 202699 })
    });
    assert.strictEqual(phaseCreate.status, 201);
    const phaseId = phaseCreate.json.state.id;

    // (a) INTRO phase pause -> frozen lotNumber/player -> resume restores INTRO
    {
      const introState = phaseCreate.json.state;
      assert.strictEqual(introState.phase, 'INTRO');
      const lotBefore = introState.lotNumber;
      const pIdBefore = introState.currentPlayer?.id;
      const pRes = await coordinator.pauseIfActive(introState, pauseApiCall);
      assert.strictEqual(pRes.pausedState?.phase, 'PAUSED');
      assert.strictEqual(pRes.pausedState?.phaseBeforePause, 'INTRO');
      await new Promise((r) => setTimeout(r, 150));
      const tickDuringIntroPause = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/tick`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(tickDuringIntroPause.json.state.phase, 'PAUSED');
      assert.strictEqual(tickDuringIntroPause.json.state.lotNumber, lotBefore);
      assert.strictEqual(tickDuringIntroPause.json.state.currentPlayer?.id, pIdBefore);
      // Resume restores INTRO
      const resumed = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/pause`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(resumed.json.state.phase, 'INTRO');
    }

    // (b) GOING_ONCE and GOING_TWICE phase pause -> frozen countdown & phaseBeforePause -> resume restores exact phase
    {
      // Move to BIDDING and withdraw human so countdown drops cleanly into GOING_ONCE (<=4s) and GOING_TWICE (<=2s)
      await reqJson(baseUrl, `/api/auctions/${phaseId}/next`, { method: 'POST', body: '{}' });
      // Find a lot or tick down until GOING_ONCE
      let cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}`)).json.state;
      for (let guard = 0; guard < 200 && cur.phase !== 'GOING_ONCE'; guard++) {
        if (cur.phase === 'SOLD' || cur.phase === 'UNSOLD') {
          await reqJson(baseUrl, `/api/auctions/${phaseId}/next`, { method: 'POST', body: '{}' });
          cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/next`, { method: 'POST', body: '{}' })).json.state;
          continue;
        }
        if (cur.phase === 'SET_TRANSITION') {
          cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/continue-set`, { method: 'POST', body: '{}' })).json.state;
          await reqJson(baseUrl, `/api/auctions/${phaseId}/next`, { method: 'POST', body: '{}' });
        }
        cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/tick`, { method: 'POST', body: '{}' })).json.state;
      }
      assert.strictEqual(cur.phase, 'GOING_ONCE', 'Must reach GOING_ONCE to verify pause');
      const goingOnceCountdown = cur.countdownSeconds;
      const pGoingOnce = await coordinator.pauseIfActive(cur, pauseApiCall);
      assert.strictEqual(pGoingOnce.pausedState?.phase, 'PAUSED');
      assert.strictEqual(pGoingOnce.pausedState?.phaseBeforePause, 'GOING_ONCE');
      assert.strictEqual(pGoingOnce.pausedState?.countdownSeconds, goingOnceCountdown);
      const resumedGO = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/pause`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(resumedGO.json.state.phase, 'GOING_ONCE');

      // Advance to GOING_TWICE (<= 2s)
      cur = resumedGO.json.state;
      for (let guard = 0; guard < 30 && cur.phase !== 'GOING_TWICE'; guard++) {
        cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/tick`, { method: 'POST', body: '{}' })).json.state;
      }
      if (cur.phase === 'GOING_TWICE') {
        const gtCountdown = cur.countdownSeconds;
        const pGoingTwice = await coordinator.pauseIfActive(cur, pauseApiCall);
        assert.strictEqual(pGoingTwice.pausedState?.phase, 'PAUSED');
        assert.strictEqual(pGoingTwice.pausedState?.phaseBeforePause, 'GOING_TWICE');
        assert.strictEqual(pGoingTwice.pausedState?.countdownSeconds, gtCountdown);
        const resumedGT = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/pause`, {
          method: 'POST',
          body: '{}'
        });
        assert.strictEqual(resumedGT.json.state.phase, 'GOING_TWICE');
      }
    }

    // (c) SOLD / UNSOLD pause -> navigation never auto-advances lot via /next while PAUSED
    {
      const resolved = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/resolve-lot`, {
        method: 'POST',
        body: '{}'
      })).json.state;
      assert.ok(resolved.phase === 'SOLD' || resolved.phase === 'UNSOLD');
      const settledPhase = resolved.phase;
      const settledLot = resolved.lotNumber;
      const pausedSettled = await coordinator.pauseIfActive(resolved, pauseApiCall);
      assert.strictEqual(pausedSettled.pausedState?.phase, 'PAUSED');
      assert.strictEqual(pausedSettled.pausedState?.phaseBeforePause, settledPhase);

      // Even if a stale /next fires while paused, lotNumber must NOT advance!
      const staleNext = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/next`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(staleNext.json.state.phase, 'PAUSED');
      assert.strictEqual(staleNext.json.state.lotNumber, settledLot);

      // Resume returns to SOLD/UNSOLD cleanly
      const resumedSettled = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/pause`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(resumedSettled.json.state.phase, settledPhase);
    }

    // (d) Drive to SET_TRANSITION and verify HTTP POST /pause { mode: 'PAUSE' } does NOT corrupt SET_TRANSITION
    {
      let cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}`)).json.state;
      for (let g = 0; g < 200 && cur.phase !== 'SET_TRANSITION'; g++) {
        if (cur.phase === 'SOLD' || cur.phase === 'UNSOLD') {
          cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/next`, { method: 'POST', body: '{}' })).json.state;
        } else {
          cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${phaseId}/resolve-lot`, { method: 'POST', body: '{}' })).json.state;
        }
      }
      assert.strictEqual(cur.phase, 'SET_TRANSITION', 'Expected SET_TRANSITION at end of Marquee Set 1');
      const stVer = cur.stateVersion;
      const postPauseOnTransition = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${phaseId}/pause`,
        { method: 'POST', body: JSON.stringify({ mode: 'PAUSE' }) }
      );
      assert.strictEqual(postPauseOnTransition.json.state.phase, 'SET_TRANSITION');
      assert.strictEqual(postPauseOnTransition.json.state.stateVersion, stVer);
    }

    console.log('   [OK] Live HTTP navigation pause, all phases, countdown freeze, dedup, race lock, and restart verified');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-nav-pause-test-'));
  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  try {
    await testEnginePauseAndLifecycleInvariants();
    await testClientNavigationPauseCoordinatorAndEndToEndHttp(tempDir);
    console.log('PASS: All Live Auction Navigation Pause regression tests passed!');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

void main().catch((err) => {
  console.error('FAIL: auctionNavigationPause test failed:', err);
  process.exit(1);
});
