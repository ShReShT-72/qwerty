import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AuctionConfig, AuctionSpeed, AuctionState } from '../src/shared/types.ts';
import {
  advanceToNextLot,
  applyFranchiseBid,
  applyHumanPassOrWithdraw,
  createInitialAuctionState,
  finalizeCurrentLot,
  startBiddingForCurrentLot,
  tickAuctionState
} from '../src/engine/auctionEngine.ts';
import {
  BID_EXTENSION_SECONDS,
  getCountdownSecondsForSpeed,
  getDefaultAuctionConfig,
  getNextBidAmountLakhs
} from '../src/engine/rules.ts';
import {
  deleteAuctionFromDisk,
  loadAuctionFromDisk,
  saveAuctionToDisk
} from '../src/server/persistence.ts';

function makeConfig(speed: AuctionSpeed, userFranchise: 'CSK' | 'MI' | 'RCB' = 'CSK'): AuctionConfig {
  const base = getDefaultAuctionConfig('MEGA_AUCTION', userFranchise);
  return {
    ...base,
    auctionName: `Timer Extension Test (${speed})`,
    speed,
    poolPreset: 'COMPACT'
  };
}

function makeActiveBiddingState(speed: AuctionSpeed, seed = 424242): AuctionState {
  const state = createInitialAuctionState(makeConfig(speed), {
    id: crypto.randomUUID(),
    seed
  });
  return startBiddingForCurrentLot(state);
}

export async function runAuctionTimerExtensionTests(options?: {
  serverBaseUrl?: string;
}): Promise<{ name: string; passed: boolean; error?: string }> {
  const suiteName = 'Auction Bid Timer Extension (Anti-Sniping) Tests';
  const createdIds: string[] = [];
  const prevDataDir = process.env.IPL_DATA_DIR;
  const prevDisableAutoListen = process.env.IPL_DISABLE_AUTO_LISTEN;
  let isolatedTempDir: string | null = null;
  let ephemeralServer: http.Server | null = null;

  try {
    let resolvedServerBaseUrl = options?.serverBaseUrl;
    if (!resolvedServerBaseUrl) {
      isolatedTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-timer-ext-test-'));
      process.env.IPL_DATA_DIR = isolatedTempDir;
      process.env.IPL_DISABLE_AUTO_LISTEN = '1';
      const { app } = await import('../server.ts');
      ephemeralServer = http.createServer(app);
      await new Promise<void>((resolve) => ephemeralServer!.listen(0, '127.0.0.1', resolve));
      const addr = ephemeralServer.address();
      if (addr && typeof addr === 'object') {
        resolvedServerBaseUrl = `http://127.0.0.1:${addr.port}`;
      }
    }
    // ------------------------------------------------------------------
    // Scenarios 1-6: Fast mode (max 5s, extension +3s) exact table checks
    // ------------------------------------------------------------------
    const fastTableCases: Array<{ start: number; expected: number; label: string }> = [
      { start: 5, expected: 5, label: 'Scenario 1: Fast mode 5s -> 5s' },
      { start: 4, expected: 5, label: 'Scenario 2: Fast mode 4s -> 5s' },
      { start: 3, expected: 5, label: 'Scenario 3: Fast mode 3s -> 5s' },
      { start: 2, expected: 5, label: 'Scenario 4: Fast mode 2s -> 5s' },
      { start: 1, expected: 4, label: 'Scenario 5: Fast mode 1s -> 4s' },
      { start: 0.5, expected: 3.5, label: 'Scenario 6: Fast mode 0.5s -> 3.5s' }
    ];

    assert.strictEqual(BID_EXTENSION_SECONDS, 3, 'Bid extension constant must be 3 seconds');
    assert.strictEqual(getCountdownSecondsForSpeed('FAST'), 5, 'Fast max timer must be 5s');
    assert.strictEqual(getCountdownSecondsForSpeed('STANDARD'), 8, 'Standard max timer must be 8s');
    assert.strictEqual(getCountdownSecondsForSpeed('RELAXED'), 12, 'Relaxed max timer must be 12s');

    for (const tc of fastTableCases) {
      const state = makeActiveBiddingState('FAST');
      state.countdownSeconds = tc.start;
      const prevVersion = state.stateVersion ?? 1;
      const res = applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(res.accepted, true, `${tc.label}: bid should be accepted (${res.error})`);
      assert.strictEqual(
        res.state.countdownSeconds,
        tc.expected,
        `${tc.label}: expected ${tc.expected}s, got ${res.state.countdownSeconds}s`
      );
      assert.strictEqual(
        res.state.stateVersion,
        prevVersion + 1,
        `${tc.label}: stateVersion must increment`
      );
      console.log(`  [OK] ${tc.label}`);
    }

    // ------------------------------------------------------------------
    // Scenario 7: Invalid bids MUST NOT extend the timer
    // ------------------------------------------------------------------
    {
      const state = makeActiveBiddingState('FAST');
      state.countdownSeconds = 1;
      const prevVersion = state.stateVersion ?? 1;

      // 7a. Invalid bid increment
      const wrongInc = applyFranchiseBid(state, 'CSK', true, undefined, {
        bidAmountLakhs: state.currentBidLakhs + 999
      });
      assert.strictEqual(wrongInc.accepted, false, 'Wrong increment bid must be rejected');
      assert.strictEqual(state.countdownSeconds, 1, 'Wrong increment must not extend timer');
      assert.strictEqual(state.stateVersion, prevVersion, 'Rejected bid must not bump stateVersion');

      // 7b. Stale lot number
      const staleLot = applyFranchiseBid(state, 'CSK', true, undefined, {
        expectedLotNumber: state.lotNumber + 1
      });
      assert.strictEqual(staleLot.accepted, false, 'Stale lot bid must be rejected');
      assert.strictEqual(state.countdownSeconds, 1, 'Stale lot bid must not extend timer');

      // 7c. Stale player ID
      const stalePlayer = applyFranchiseBid(state, 'CSK', true, undefined, {
        expectedPlayerId: 'non-existent-player'
      });
      assert.strictEqual(stalePlayer.accepted, false, 'Stale player bid must be rejected');
      assert.strictEqual(state.countdownSeconds, 1, 'Stale player bid must not extend timer');

      // 7d. Human trying to bid for an AI franchise
      const wrongFranchise = applyFranchiseBid(state, 'MI', true);
      assert.strictEqual(wrongFranchise.accepted, false, 'Manual bid for AI franchise must fail');
      assert.strictEqual(state.countdownSeconds, 1, 'Invalid franchise bid must not extend timer');
      console.log('  [OK] Scenario 7: Invalid bids do not extend the timer');
    }

    // ------------------------------------------------------------------
    // Scenario 8: Rejected bids MUST NOT extend the timer
    // ------------------------------------------------------------------
    {
      const state = makeActiveBiddingState('FAST');
      state.countdownSeconds = 2;
      const first = applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(first.accepted, true);
      assert.strictEqual(state.countdownSeconds, 5);

      // Simulate time counting down to 1s
      state.countdownSeconds = 1;

      // 8a. Duplicate bid from current highest bidder
      const dup = applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(dup.accepted, false, 'Highest bidder cannot bid against self');
      assert.strictEqual(state.countdownSeconds, 1, 'Duplicate bid must not extend timer');

      // 8b. Insufficient purse rejection
      state.franchises.MI.purseRemainingLakhs = 10;
      const broke = applyFranchiseBid(state, 'MI', false);
      assert.strictEqual(broke.accepted, false, 'Insufficient purse bid must be rejected');
      assert.strictEqual(state.countdownSeconds, 1, 'Insufficient purse bid must not extend timer');

      // 8c. Withdrawn franchise rejection
      state.franchises.RCB.withdrawnCurrentLot = true;
      const withdrawn = applyFranchiseBid(state, 'RCB', false);
      assert.strictEqual(withdrawn.accepted, false, 'Withdrawn franchise bid must be rejected');
      assert.strictEqual(state.countdownSeconds, 1, 'Withdrawn bid must not extend timer');

      // 8d. Already sold rejection
      finalizeCurrentLot(state);
      assert.strictEqual(state.phase, 'SOLD');
      state.countdownSeconds = 0;
      const postSold = applyFranchiseBid(state, 'KKR', false);
      assert.strictEqual(postSold.accepted, false, 'Bid after SOLD must be rejected');
      assert.strictEqual(state.countdownSeconds, 0, 'Post-SOLD bid must not extend timer');
      console.log('  [OK] Scenario 8: Rejected bids do not extend the timer');
    }

    // ------------------------------------------------------------------
    // Scenario 9: AI bid extends the timer (direct & via tickAuctionState)
    // ------------------------------------------------------------------
    {
      const state = makeActiveBiddingState('FAST');
      state.countdownSeconds = 1;
      const aiBid = applyFranchiseBid(state, 'MI', false, 'AI strategic bid');
      assert.strictEqual(aiBid.accepted, true);
      assert.strictEqual(aiBid.state.highestBidder, 'MI');
      assert.strictEqual(aiBid.state.countdownSeconds, 4, 'AI bid at 1s must extend timer to 4s');

      // Also verify tickAuctionState triggers AI bid extension from low timer
      const tickState = makeActiveBiddingState('FAST', 10101);
      // Force CSK pass so human doesn't block, wait — test while an AI wants to bid at 1s
      tickState.countdownSeconds = 1;
      const beforeBid = tickState.currentBidLakhs;
      tickAuctionState(tickState);
      if (tickState.hasActiveBid && tickState.highestBidder !== null) {
        // AI placed opening bid when countdown was 1s -> must become 4s (1 + 3)
        assert.strictEqual(
          tickState.countdownSeconds,
          4,
          `AI bid during tick at 1s must extend timer to 4s, got ${tickState.countdownSeconds}`
        );
        assert.ok(tickState.currentBidLakhs >= beforeBid);
      }
      console.log('  [OK] Scenario 9: AI bid extends the timer');
    }

    // ------------------------------------------------------------------
    // Scenario 10 & 11: Human bid + multiple competing bids across ALL speeds
    // ------------------------------------------------------------------
    {
      // FAST (max 5s)
      const fast = makeActiveBiddingState('FAST');
      fast.countdownSeconds = 0.5;
      assert.strictEqual(applyFranchiseBid(fast, 'CSK', true).state.countdownSeconds, 3.5);
      assert.strictEqual(applyFranchiseBid(fast, 'MI', false).state.countdownSeconds, 5); // min(3.5+3, 5)
      assert.strictEqual(applyFranchiseBid(fast, 'CSK', true).state.countdownSeconds, 5); // min(5+3, 5)

      // STANDARD (max 8s)
      const std = makeActiveBiddingState('STANDARD');
      assert.strictEqual(std.maxCountdownSeconds, 8);
      std.countdownSeconds = 1;
      assert.strictEqual(applyFranchiseBid(std, 'CSK', true).state.countdownSeconds, 4); // 1+3
      assert.strictEqual(applyFranchiseBid(std, 'MI', false).state.countdownSeconds, 7); // 4+3
      assert.strictEqual(applyFranchiseBid(std, 'RCB', false).state.countdownSeconds, 8); // min(7+3, 8)
      std.countdownSeconds = 0.5;
      assert.strictEqual(applyFranchiseBid(std, 'CSK', true).state.countdownSeconds, 3.5);

      // RELAXED (max 12s)
      const rel = makeActiveBiddingState('RELAXED');
      assert.strictEqual(rel.maxCountdownSeconds, 12);
      rel.countdownSeconds = 1;
      assert.strictEqual(applyFranchiseBid(rel, 'CSK', true).state.countdownSeconds, 4); // 1+3
      assert.strictEqual(applyFranchiseBid(rel, 'MI', false).state.countdownSeconds, 7); // 4+3
      assert.strictEqual(applyFranchiseBid(rel, 'RCB', false).state.countdownSeconds, 10); // 7+3
      assert.strictEqual(applyFranchiseBid(rel, 'KKR', false).state.countdownSeconds, 12); // min(10+3, 12)
      rel.countdownSeconds = 0.5;
      assert.strictEqual(applyFranchiseBid(rel, 'CSK', true).state.countdownSeconds, 3.5);
      console.log('  [OK] Scenario 10 & 11: Human bid & multi-bid caps across FAST (5s), STANDARD (8s), RELAXED (12s)');
    }

    // ------------------------------------------------------------------
    // Scenario 12: Timer continues counting down normally after extension
    // ------------------------------------------------------------------
    {
      const state = makeActiveBiddingState('FAST');
      // Withdraw all AIs so no AI interferes with pure countdown after human bid
      for (const code of Object.keys(state.franchises) as Array<keyof typeof state.franchises>) {
        if (!state.franchises[code].isHuman) {
          state.franchises[code].withdrawnCurrentLot = true;
        }
      }
      state.countdownSeconds = 1;
      const bid = applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(bid.accepted, true);
      assert.strictEqual(state.countdownSeconds, 4);

      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 3, 'Countdown must decrement 4 -> 3');
      assert.strictEqual(state.phase, 'GOING_ONCE');

      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 2, 'Countdown must decrement 3 -> 2');
      assert.strictEqual(state.phase, 'GOING_TWICE');

      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 1, 'Countdown must decrement 2 -> 1');
      assert.strictEqual(state.phase, 'GOING_TWICE');

      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 0, 'Countdown must reach 0');
      assert.strictEqual(state.phase, 'SOLD', 'Lot must finalize as SOLD when timer reaches 0');

      // Also verify fractional countdown (0.5 -> 3.5 -> 2.5 -> 1.5 -> 0.5 -> 0 -> SOLD)
      advanceToNextLot(state);
      startBiddingForCurrentLot(state);
      for (const code of Object.keys(state.franchises) as Array<keyof typeof state.franchises>) {
        if (!state.franchises[code].isHuman) {
          state.franchises[code].withdrawnCurrentLot = true;
        }
      }
      state.countdownSeconds = 0.5;
      assert.strictEqual(applyFranchiseBid(state, 'CSK', true).state.countdownSeconds, 3.5);
      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 2.5);
      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 1.5);
      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 0.5);
      tickAuctionState(state);
      assert.strictEqual(state.countdownSeconds, 0);
      assert.strictEqual(state.phase, 'SOLD');
      console.log('  [OK] Scenario 12: Countdown continues normally after extension (4->3->2->1->0 & 3.5->2.5->1.5->0.5->0)');
    }

    // ------------------------------------------------------------------
    // Scenario 14 (Disk): Saved auction recovery preserves exact timer
    // ------------------------------------------------------------------
    {
      const state = makeActiveBiddingState('FAST');
      createdIds.push(state.id);
      state.countdownSeconds = 0.5;
      applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(state.countdownSeconds, 3.5);

      await saveAuctionToDisk(state);
      const recovered = await loadAuctionFromDisk(state.id);
      assert.ok(recovered !== null);
      assert.strictEqual(recovered!.countdownSeconds, 3.5, 'Recovered timer must preserve 3.5s');
      assert.strictEqual(recovered!.maxCountdownSeconds, 5);
      assert.strictEqual(recovered!.highestBidder, 'CSK');
      assert.strictEqual(recovered!.stateVersion, state.stateVersion);

      await deleteAuctionFromDisk(state.id);
      console.log('  [OK] Scenario 14 (Disk): Saved auction recovery preserves extended timer');
    }

    // ------------------------------------------------------------------
    // Scenario 15 (Engine): Timer expiry prevents genuinely late bids
    // ------------------------------------------------------------------
    {
      const state = makeActiveBiddingState('FAST');
      state.countdownSeconds = 0;
      const lateBeforeFinalize = applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(lateBeforeFinalize.accepted, false, 'Bid at 0s must be rejected');
      assert.strictEqual(state.countdownSeconds, 0, 'Expired timer must remain 0s');

      // Calling tick at 0s must finalize immediately without letting AI place a late bid
      tickAuctionState(state);
      assert.strictEqual(state.phase, 'UNSOLD');

      const lateAfterUnsold = applyFranchiseBid(state, 'CSK', true);
      assert.strictEqual(lateAfterUnsold.accepted, false, 'Bid after UNSOLD must be rejected');
      console.log('  [OK] Scenario 15 (Engine): Timer expiry prevents late bids');
    }

    // ------------------------------------------------------------------
    // Scenarios 10, 11, 13, 14, 15 + Race conditions via live HTTP Server
    // ------------------------------------------------------------------
    const baseUrl = resolvedServerBaseUrl ?? 'http://localhost:3000';
    let serverReachable = false;
    try {
      const health = await fetch(`${baseUrl}/api/health`);
      serverReachable = health.ok;
    } catch {
      serverReachable = false;
    }
    assert.strictEqual(serverReachable, true, 'Isolated test server must be reachable');

    if (serverReachable) {
      // Create isolated FAST auction via API
      const createResp = await fetch(`${baseUrl}/api/auctions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: makeConfig('FAST', 'CSK'), seed: 98765 })
      });
      assert.strictEqual(createResp.status, 201, 'Server should create isolated auction');
      const created = (await createResp.json()) as { state: AuctionState };
      const auctionId = created.state.id;
      createdIds.push(auctionId);
      assert.strictEqual(created.state.countdownSeconds, 5);
      assert.strictEqual(created.state.maxCountdownSeconds, 5);

      // Start bidding (INTRO -> BIDDING)
      const nextResp = await fetch(`${baseUrl}/api/auctions/${auctionId}/next`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      assert.strictEqual(nextResp.status, 200);
      let liveState = ((await nextResp.json()) as { state: AuctionState }).state;
      assert.strictEqual(liveState.phase, 'BIDDING');
      assert.strictEqual(liveState.countdownSeconds, 5);

      // Advance server ticks until countdown is < 5 (or AI bids and we track version)
      // Wait for countdown <= 2 (or advance up to 6 ticks) so we observe <5 -> min(t+3, 5)
      for (let i = 0; i < 4; i++) {
        const tickResp = await fetch(`${baseUrl}/api/auctions/${auctionId}/tick`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        assert.strictEqual(tickResp.status, 200);
        liveState = ((await tickResp.json()) as { state: AuctionState }).state;
        if (liveState.countdownSeconds <= 2 && liveState.highestBidder !== 'CSK') {
          break;
        }
      }

      // If CSK isn't highest bidder and timer > 0, test concurrent bid race + extension
      if (liveState.phase !== 'SOLD' && liveState.phase !== 'UNSOLD' && liveState.highestBidder !== 'CSK') {
        const timerBeforeBid = liveState.countdownSeconds;
        const expectedNextBid = getNextBidAmountLakhs(
          liveState.currentBidLakhs,
          liveState.currentPlayer!.eligibility.basePriceLakhs,
          liveState.hasActiveBid
        );

        // Fire two identical concurrent bid requests to test lock & duplicate rejection
        const [r1, r2] = await Promise.all([
          fetch(`${baseUrl}/api/auctions/${auctionId}/bid`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expectedLotNumber: liveState.lotNumber,
              expectedPlayerId: liveState.currentPlayer!.id,
              bidAmountLakhs: expectedNextBid
            })
          }),
          fetch(`${baseUrl}/api/auctions/${auctionId}/bid`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expectedLotNumber: liveState.lotNumber,
              expectedPlayerId: liveState.currentPlayer!.id,
              bidAmountLakhs: expectedNextBid
            })
          })
        ]);

        const statuses = [r1.status, r2.status].sort();
        assert.deepStrictEqual(
          statuses,
          [200, 400],
          `Concurrent identical bids must accept exactly one and reject duplicate, got ${statuses.join(', ')}`
        );

        const okJson = (r1.status === 200 ? await r1.json() : await r2.json()) as { state: AuctionState };
        const expectedTimer = Math.min(timerBeforeBid + 3, 5);
        assert.strictEqual(
          okJson.state.countdownSeconds,
          expectedTimer,
          `HTTP bid at ${timerBeforeBid}s must extend to ${expectedTimer}s, got ${okJson.state.countdownSeconds}s`
        );
        assert.strictEqual(okJson.state.highestBidder, 'CSK');

        // Scenario 13: Refreshing via GET /api/auctions/:id must return exact server timer (not outdated)
        const getResp = await fetch(`${baseUrl}/api/auctions/${auctionId}`);
        assert.strictEqual(getResp.status, 200);
        const refreshed = ((await getResp.json()) as { state: AuctionState }).state;
        assert.strictEqual(refreshed.countdownSeconds, expectedTimer);
        assert.strictEqual(refreshed.stateVersion, okJson.state.stateVersion);

        // Scenario 14: Disk state after tick/bid matches refreshed server state
        const diskState = await loadAuctionFromDisk(auctionId);
        assert.ok(diskState !== null);
        assert.strictEqual(diskState!.countdownSeconds, expectedTimer);
      }

      // Advance ticks until current lot ends (SOLD or UNSOLD), then test Scenario 15 late HTTP bid
      const lotPlayerId = liveState.currentPlayer!.id;
      const MAX_LOT_TICKS = 180;
      let safety = 0;
      while (liveState.phase !== 'SOLD' && liveState.phase !== 'UNSOLD' && safety < MAX_LOT_TICKS) {
        const prevBid = liveState.currentBidLakhs;
        const prevCountdown = liveState.countdownSeconds;
        const tResp = await fetch(`${baseUrl}/api/auctions/${auctionId}/tick`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        assert.strictEqual(tResp.status, 200);
        liveState = ((await tResp.json()) as { state: AuctionState }).state;
        safety++;

        if (liveState.phase !== 'SOLD' && liveState.phase !== 'UNSOLD') {
          const bidRaised = liveState.currentBidLakhs > prevBid;
          const timerDecreased = liveState.countdownSeconds < prevCountdown;
          assert.ok(
            bidRaised || timerDecreased,
            `Lot must make monotonic progress on every tick (tick=${safety}, bid=${prevBid}->${liveState.currentBidLakhs}, timer=${prevCountdown}->${liveState.countdownSeconds})`
          );
          if (bidRaised) {
            assert.strictEqual(
              liveState.countdownSeconds,
              Math.min(prevCountdown + BID_EXTENSION_SECONDS, liveState.maxCountdownSeconds),
              'AI bid during lot resolution must extend timer by +3s capped at maxCountdownSeconds'
            );
          }
        }
      }
      assert.ok(
        liveState.phase === 'SOLD' || liveState.phase === 'UNSOLD',
        `Lot should conclude cleanly within ${MAX_LOT_TICKS} ticks (stopped after ${safety} ticks in phase=${liveState.phase})`
      );
      assert.strictEqual(liveState.countdownSeconds, 0, 'Concluded lot countdown must reach 0');

      const matchingSoldRecords = liveState.soldPlayers.filter((s) => s.player.id === lotPlayerId);
      const owningFranchises = Object.values(liveState.franchises).filter((f) =>
        f.squad.some((p) => p.playerId === lotPlayerId)
      );
      if (liveState.phase === 'SOLD') {
        assert.strictEqual(matchingSoldRecords.length, 1, 'Sold player must appear once in soldPlayers');
        assert.strictEqual(owningFranchises.length, 1, 'Sold player must belong to exactly one franchise');
      } else {
        assert.strictEqual(matchingSoldRecords.length, 0, 'Unsold player must not appear in soldPlayers');
        assert.strictEqual(owningFranchises.length, 0, 'Unsold player must not belong to any franchise');
      }

      const lateHttpBid = await fetch(`${baseUrl}/api/auctions/${auctionId}/bid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      assert.strictEqual(lateHttpBid.status, 400, 'Late HTTP bid after lot expiry must return 400');

      // Also verify Scenario 13 after ticks: pass on Lot 2, tick down twice, verify disk & GET match
      await fetch(`${baseUrl}/api/auctions/${auctionId}/next`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      await fetch(`${baseUrl}/api/auctions/${auctionId}/next`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      await fetch(`${baseUrl}/api/auctions/${auctionId}/pass`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'PASS' })
      });
      const tickAfterPass = await fetch(`${baseUrl}/api/auctions/${auctionId}/tick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const afterTickState = ((await tickAfterPass.json()) as { state: AuctionState }).state;
      const refreshedAfterTick = (
        (await (await fetch(`${baseUrl}/api/auctions/${auctionId}`)).json()) as {
          state: AuctionState;
        }
      ).state;
      assert.strictEqual(
        refreshedAfterTick.countdownSeconds,
        afterTickState.countdownSeconds,
        'Refresh after tick must return latest server timer'
      );

      // Clean up server auction
      await fetch(`${baseUrl}/api/auctions/${auctionId}`, { method: 'DELETE' });

      // Malformed HTTP bid payload check + STANDARD (8s) & RELAXED (12s) live HTTP speed checks
      for (const speed of ['STANDARD', 'RELAXED'] as const) {
        const expectedMax = speed === 'STANDARD' ? 8 : 12;
        const cResp = await fetch(`${baseUrl}/api/auctions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ config: makeConfig(speed, 'CSK'), seed: 54321 })
        });
        assert.strictEqual(cResp.status, 201);
        const cState = ((await cResp.json()) as { state: AuctionState }).state;
        createdIds.push(cState.id);
        assert.strictEqual(cState.maxCountdownSeconds, expectedMax);
        assert.strictEqual(cState.countdownSeconds, expectedMax);

        await fetch(`${baseUrl}/api/auctions/${cState.id}/next`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });

        // Malformed bidAmountLakhs must return 400 and never extend timer
        const badPayload = await fetch(`${baseUrl}/api/auctions/${cState.id}/bid`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bidAmountLakhs: 'not-a-number' })
        });
        assert.strictEqual(badPayload.status, 400);

        await fetch(`${baseUrl}/api/auctions/${cState.id}`, { method: 'DELETE' });
      }

      console.log('  [OK] Scenario 13 & Live HTTP Server Sync / Lock / Refresh / Expiry / Speeds verified');
    }

    // Also make sure human pass/withdraw still works cleanly
    {
      const s = makeActiveBiddingState('FAST');
      applyHumanPassOrWithdraw(s, 'PASS');
      assert.strictEqual(s.franchises.CSK.passedCurrentLot, true);
    }

    return { name: suiteName, passed: true };
  } catch (err: unknown) {
    return {
      name: suiteName,
      passed: false,
      error: err instanceof Error ? err.stack || err.message : String(err)
    };
  } finally {
    for (const id of createdIds) {
      try {
        await deleteAuctionFromDisk(id);
      } catch {
        // ignore cleanup error
      }
    }
    if (ephemeralServer) {
      await new Promise<void>((resolve) => ephemeralServer!.close(() => resolve()));
    }
    if (isolatedTempDir) {
      await fs.rm(isolatedTempDir, { recursive: true, force: true }).catch(() => {});
    }
    if (prevDataDir === undefined) delete process.env.IPL_DATA_DIR;
    else process.env.IPL_DATA_DIR = prevDataDir;
    if (prevDisableAutoListen === undefined) delete process.env.IPL_DISABLE_AUTO_LISTEN;
    else process.env.IPL_DISABLE_AUTO_LISTEN = prevDisableAutoListen;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runAuctionTimerExtensionTests().then((res) => {
    if (res.passed) {
      console.log(`[PASS] ${res.name}`);
      process.exit(0);
    } else {
      console.error(`[FAIL] ${res.name}\n${res.error}`);
      process.exit(1);
    }
  });
}
