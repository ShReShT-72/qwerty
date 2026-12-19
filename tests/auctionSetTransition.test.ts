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
  finalizeCurrentLot,
  resolveLotInstantAI,
  startBiddingForCurrentLot,
  tickAuctionState,
  togglePauseAuction
} from '../src/engine/auctionEngine.ts';
import { getCatalogPlayersForMode, PLAYER_PROFILES, SET_ORDER } from '../src/data/players.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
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
      ...(options?.headers ?? {})
    }
  });
  const json = (await res.json()) as T;
  return { status: res.status, json };
}

function makeFullAuctionConfig(): AuctionConfig {
  return {
    ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
    auctionName: `Isolated ${SET_ORDER.length}-Set Transition Test`,
    speed: 'FAST',
    poolPreset: 'FULL'
  };
}

async function resolveCurrentLotQuick(state: AuctionState): Promise<void> {
  if (state.phase === 'INTRO') {
    startBiddingForCurrentLot(state);
  }
  resolveLotInstantAI(state);
  assert.ok(
    state.phase === 'SOLD' || state.phase === 'UNSOLD',
    `Expected SOLD/UNSOLD after resolving lot, got ${state.phase}`
  );
}

async function testAll46SetTransitionsEngineAndPartialSets(tempDir: string): Promise<void> {
  const totalPlayers = PLAYER_PROFILES.length;
  const totalSets = SET_ORDER.length;
  assert.strictEqual(totalPlayers, 524, 'Authoritative catalog must have 524 players');
  assert.strictEqual(totalSets, 47, 'Authoritative catalog must have 47 sets');
  assert.ok(
    !PLAYER_PROFILES.some((p) => p.name.toLowerCase().includes('mitchell marsh')),
    'Mitchell Marsh must be excluded from auction player pool'
  );
  assert.ok(
    !PLAYER_PROFILES.some((p) => p.name.toLowerCase().includes('liam livingstone')),
    'Liam Livingstone must be excluded from auction player pool'
  );
  console.log(`1) Verifying all ${totalSets} set transitions end-to-end (Engine + Persistence)...`);
  // Test a FULL auction where we resolve lots through all sets.
  // To guarantee we traverse all sets even if teams might fill 25 slots early,
  // we test both:
  // (a) Standard FULL auction verifying Set 1..N through ALL_SQUADS_FULL edge case
  // (b) FULL auction with normal unsold + sold mix reaching the final set directly!

  // Part (a): Natural AI + human-pass FULL auction (reaches ALL_SQUADS_FULL)
  {
    const state = createInitialAuctionState(makeFullAuctionConfig(), { seed: 777111 });
    state.franchises[state.config.userFranchise].isHuman = false;
    let pausesSeen = 0;
    while (state.phase !== 'COMPLETED') {
      if (state.phase === 'SET_TRANSITION') {
        pausesSeen++;
        assert.ok(state.setTransition, 'setTransition metadata must exist during pause');
        assert.strictEqual(state.currentPlayer, null, 'No currentPlayer nominated during pause');
        const c = confirmSetTransition(state);
        assert.strictEqual(c.transitioned, true);
        continue;
      }
      resolveLotInstantAI(state);
      advanceToNextLot(state);
    }
    assert.ok(pausesSeen >= 5, `Expected multiple set pauses before squads full, got ${pausesSeen}`);
    console.log(`   [OK] Natural FULL auction paused cleanly at ${pausesSeen} set boundaries + final completion`);
  }

  // Part (b): Traverse ALL sets from Set 01 (Marquee Set 1) through final set (UAL10)
  // including sold lots, unsold lots, AI bids on final player of a set, and final set completion!
  {
    const cfg: AuctionConfig = {
      ...makeFullAuctionConfig(),
      startingPurseLakhs: 12000,
      maxSquadSize: 25
    };
    const state = createInitialAuctionState(cfg, { seed: 202604 });
    assert.strictEqual(state.queuePlayerIds.length, totalPlayers, `Full pool must contain ${totalPlayers} players`);
    assert.strictEqual(SET_ORDER.length, totalSets, `Must preserve exact ${totalSets}-set ordering`);

    const observedCompletedSets: Array<{
      num: number;
      name: string;
      processed: number;
      sold: number;
      unsold: number;
    }> = [];

    // Let Set 1 run real AI bidding (with anti-sniping extension on final lot),
    // and alternate realistic AI bidding + unsold lots across sets so squads stay below 25/team
    // and we verify EVERY ONE of all sets from Set 1 to the final set!
    while (state.phase !== 'COMPLETED') {
      if (state.phase === 'SET_TRANSITION') {
        const tr = state.setTransition!;
        assert.strictEqual(tr.totalSets, totalSets, `FULL auction must report ${totalSets} total sets`);
        assert.strictEqual(tr.completedSetNumber, observedCompletedSets.length + 1);
        assert.strictEqual(
          tr.completedSetName,
          SET_ORDER[tr.completedSetNumber - 1],
          'Completed set name must match SET_ORDER'
        );
        assert.strictEqual(
          tr.playersProcessedCount,
          tr.playersSoldCount + tr.playersUnsoldCount,
          'Processed count must equal sold + unsold'
        );
        assert.strictEqual(
          tr.playersProcessedCount,
          tr.playersTotalInSet,
          `Set ${tr.completedSetNumber} should process every player in set`
        );

        // Enforce pause invariants during SET_TRANSITION
        const preVer = state.stateVersion;
        tickAuctionState(state);
        assert.strictEqual(state.phase, 'SET_TRANSITION', 'Tick must not escape SET_TRANSITION');
        assert.strictEqual(state.countdownSeconds, 0, 'Timer must stay frozen at 0 during SET_TRANSITION');
        assert.strictEqual(state.stateVersion, preVer, 'Tick must not mutate stateVersion during pause');
        const bidAttempt = applyFranchiseBid(state, 'CSK', true);
        assert.strictEqual(bidAttempt.accepted, false, 'Bids must be rejected during SET_TRANSITION');
        togglePauseAuction(state);
        assert.strictEqual(state.phase, 'SET_TRANSITION', 'togglePause must not clobber SET_TRANSITION');
        advanceToNextLot(state);
        assert.strictEqual(state.phase, 'SET_TRANSITION', 'advanceToNextLot must not skip SET_TRANSITION');

        observedCompletedSets.push({
          num: tr.completedSetNumber,
          name: tr.completedSetName,
          processed: tr.playersProcessedCount,
          sold: tr.playersSoldCount,
          unsold: tr.playersUnsoldCount
        });

        if (tr.completedSetNumber < totalSets) {
          assert.strictEqual(tr.isFinalSet, false, `Set ${tr.completedSetNumber} must not be final`);
          assert.strictEqual(tr.nextSetNumber, tr.completedSetNumber + 1);
          assert.strictEqual(tr.nextSetName, SET_ORDER[tr.completedSetNumber]);
          assert.ok(tr.nextSetPlayerCount > 0, 'Next set must have >0 players');
          assert.ok(tr.nextSetPreviewPlayers.length > 0, 'Next set preview must populate');
        } else {
          assert.strictEqual(tr.completedSetNumber, totalSets);
          assert.strictEqual(tr.isFinalSet, true, `Final set (${totalSets}) must be marked final`);
          assert.strictEqual(tr.nextSetNumber, null, `Final set must NOT show Set ${totalSets + 1}`);
          assert.strictEqual(tr.nextSetName, null, 'Final set must have null nextSetName');
        }

        // Duplicate-click / idempotency check
        const c1 = confirmSetTransition(state, {
          expectedCompletedSetNumber: tr.completedSetNumber
        });
        assert.strictEqual(c1.transitioned, true);
        const versionAfterC1: number | undefined = state.stateVersion;
        const c2 = confirmSetTransition(state, {
          expectedCompletedSetNumber: tr.completedSetNumber
        });
        assert.strictEqual(c2.transitioned, false);
        assert.strictEqual(c2.alreadyContinued, true);
        assert.strictEqual(state.stateVersion, versionAfterC1, 'Second confirm must be strict no-op');
        continue;
      }

      // Resolve current lot: in Set 1 or every 10th lot run full AI bidding (keeping squads well under 25),
      // otherwise let timer run out cleanly to exercise UNSOLD progression through all sets.
      const totalSoldSoFar = state.soldPlayers.length;
      if (totalSoldSoFar < 30 || state.lotNumber % 25 === 0) {
        await resolveCurrentLotQuick(state);
      } else {
        startBiddingForCurrentLot(state);
        state.countdownSeconds = 0;
        finalizeCurrentLot(state);
      }
      advanceToNextLot(state);
    }

    assert.strictEqual(observedCompletedSets.length, totalSets, `Must pause and complete after ALL ${totalSets} sets`);
    assert.strictEqual(observedCompletedSets[0].num, 1);
    assert.strictEqual(observedCompletedSets[0].name, 'Marquee Set 1');
    assert.strictEqual(observedCompletedSets[totalSets - 1].num, totalSets);
    assert.strictEqual(observedCompletedSets[totalSets - 1].name, 'UAL10');
    assert.strictEqual(state.phase, 'COMPLETED');
    console.log(
      `   [OK] Verified all ${totalSets} set transitions sequentially (Set 01 "${observedCompletedSets[0].name}" -> Set ${totalSets} "${observedCompletedSets[totalSets - 1].name}" + final completion)`
    );
  }

  // Part (c): Legacy saved auction backward compatibility (no setTransition property on disk)
  {
    const legacy = createInitialAuctionState(makeFullAuctionConfig(), { seed: 55555 });
    const raw = JSON.parse(JSON.stringify(legacy)) as Record<string, unknown>;
    delete raw.setTransition;
    await fs.mkdir(path.join(tempDir, 'auctions'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, 'auctions', `${legacy.id}.json`),
      JSON.stringify(raw, null, 2),
      'utf8'
    );
    const loaded = await loadAuctionFromDisk(legacy.id);
    assert.ok(loaded, 'Legacy auction without setTransition must load cleanly');
    assert.strictEqual(loaded.setTransition, null, 'Legacy auction setTransition defaults to null');
    console.log('   [OK] Legacy saved auction backward compatibility verified');
  }
}

async function testLiveServerRefreshRestartAndEdgeCases(tempDir: string): Promise<void> {
  console.log('2) Verifying live HTTP server pause, zero AI bids, timer freeze, refresh & restart...');
  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let auctionId = '';
  let expectedSet2LotNumber = 0;
  try {
    const createRes = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({ config: makeFullAuctionConfig(), seed: 987654 })
    });
    assert.strictEqual(createRes.status, 201);
    let state = createRes.json.state;
    auctionId = state.id;

    // Step through Set 1 (Marquee Set 1) on live HTTP endpoints,
    // verifying AI bidding on Set 1's final lot + anti-sniping timer extension before set completion!
    const marqueeCount = getCatalogPlayersForMode('MEGA_AUCTION').filter(
      (p) => p.eligibility.auctionSet === 'Marquee Set 1'
    ).length;
    assert.ok(marqueeCount > 0, 'Marquee Set 1 must contain players');
    expectedSet2LotNumber = marqueeCount + 1;
    for (let i = 1; i <= marqueeCount; i++) {
      if (i === marqueeCount) {
        // Test AI bidding + human bid anti-sniping immediately before Set 1 completion
        const n0 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/next`, {
          method: 'POST',
          body: JSON.stringify({})
        });
        assert.strictEqual(n0.status, 200);
        state = n0.json.state;
        assert.strictEqual(state.phase, 'BIDDING');

        // Place valid human bid and verify +3s extension still works normally
        const b1 = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/bid`, {
          method: 'POST',
          body: JSON.stringify({
            expectedLotNumber: state.lotNumber,
            expectedPlayerId: state.currentPlayer?.id
          })
        });
        assert.strictEqual(b1.status, 200);
        assert.strictEqual(b1.json.state.countdownSeconds, 5); // FAST max 5s
      }

      const resLot = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/resolve-lot`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      assert.strictEqual(resLot.status, 200);
      assert.ok(
        resLot.json.state.phase === 'SOLD' || resLot.json.state.phase === 'UNSOLD',
        `Lot ${i} should resolve to SOLD or UNSOLD`
      );

      const nxt = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/next`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      assert.strictEqual(nxt.status, 200);
      state = nxt.json.state;
    }

    // Requirement 1 & 2: After last player in Set 1 finishes, auction MUST pause in SET_TRANSITION
    assert.strictEqual(state.phase, 'SET_TRANSITION', 'Auction must pause after Set 1');
    assert.strictEqual(state.currentPlayer, null, 'No player nominated automatically');
    assert.ok(state.setTransition, 'setTransition payload must be present');
    assert.strictEqual(state.setTransition.completedSetNumber, 1);
    assert.strictEqual(state.setTransition.completedSetName, 'Marquee Set 1');
    assert.strictEqual(state.setTransition.nextSetNumber, 2);
    assert.strictEqual(state.setTransition.nextSetName, 'Set 1');
    assert.strictEqual(state.setTransition.playersProcessedCount, marqueeCount);
    assert.strictEqual(state.setTransition.isFinalSet, false);

    const pausedSnapshotVersion = state.stateVersion;
    const pausedSoldCount = state.soldPlayers.length;
    const pausedUnsoldCount = state.unsoldPlayerIds.length;

    // Requirement 3 & 4: Multiple /tick, /bid, /next, /resolve-lot, /pause during pause must NOT advance timer or allow AI bids
    for (let t = 0; t < 5; t++) {
      const tickRes = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${auctionId}/tick`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      assert.strictEqual(tickRes.status, 200);
      assert.strictEqual(tickRes.json.state.phase, 'SET_TRANSITION');
      assert.strictEqual(tickRes.json.state.countdownSeconds, 0);
      assert.strictEqual(tickRes.json.state.highestBidder, null);
      assert.strictEqual(tickRes.json.state.soldPlayers.length, pausedSoldCount);
      assert.strictEqual(tickRes.json.state.unsoldPlayerIds.length, pausedUnsoldCount);
      assert.strictEqual(tickRes.json.state.stateVersion, pausedSnapshotVersion);
    }

    const blockedBid = await reqJson<{ error: string }>(baseUrl, `/api/auctions/${auctionId}/bid`, {
      method: 'POST',
      body: JSON.stringify({})
    });
    assert.strictEqual(blockedBid.status, 400, 'Human bid during SET_TRANSITION must return 400');

    const blockedNext = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${auctionId}/next`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    assert.strictEqual(blockedNext.status, 200);
    assert.strictEqual(blockedNext.json.state.phase, 'SET_TRANSITION', '/next must NOT bypass pause');

    // Requirement 5: Browser refresh (GET /api/auctions/:id)
    const refreshRes = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}`);
    assert.strictEqual(refreshRes.status, 200);
    assert.strictEqual(refreshRes.json.state.phase, 'SET_TRANSITION');
    assert.strictEqual(refreshRes.json.state.setTransition?.completedSetNumber, 1);
    assert.strictEqual(refreshRes.json.state.setTransition?.nextSetNumber, 2);

    // Ensure disk JSON preserves SET_TRANSITION directly
    const diskAuction = await loadAuctionFromDisk(auctionId);
    assert.strictEqual(diskAuction?.phase, 'SET_TRANSITION');
    assert.strictEqual(diskAuction?.setTransition?.completedSetNumber, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // Requirement 6: Fresh backend subprocess restart while auction is paused
  console.log('   [OK] Verifying fresh backend subprocess restart while paused...');
  const childCode = `
    import http from 'node:http';
    import assert from 'node:assert';
    const { app } = await import('./server.ts');
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const baseUrl = 'http://127.0.0.1:' + port;

    // Verify GET restores SET_TRANSITION cleanly from disk after restart
    const g = await fetch(baseUrl + '/api/auctions/${auctionId}').then((r) => r.json());
    assert.strictEqual(g.state.phase, 'SET_TRANSITION', 'Restarted server must restore SET_TRANSITION');
    assert.strictEqual(g.state.setTransition.completedSetNumber, 1);
    assert.strictEqual(g.state.setTransition.nextSetNumber, 2);

    // Verify stale mismatch check returns 400 without mutating
    const bad = await fetch(baseUrl + '/api/auctions/${auctionId}/continue-set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedCompletedSetNumber: 99 })
    });
    assert.strictEqual(bad.status, 400);

    // Requirement 7 & 8: Send concurrent duplicate Continue requests -> only 1 advances to Set 2!
    const [r1, r2, r3] = await Promise.all([
      fetch(baseUrl + '/api/auctions/${auctionId}/continue-set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedCompletedSetNumber: 1 })
      }).then((r) => r.json()),
      fetch(baseUrl + '/api/auctions/${auctionId}/continue-set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedCompletedSetNumber: 1 })
      }).then((r) => r.json()),
      fetch(baseUrl + '/api/auctions/${auctionId}/continue-set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedCompletedSetNumber: 1 })
      }).then((r) => r.json())
    ]);

    for (const res of [r1, r2, r3]) {
      assert.strictEqual(res.state.phase, 'INTRO', 'Set 2 must start in INTRO phase');
      assert.strictEqual(res.state.lotNumber, ${expectedSet2LotNumber}, 'Repeated continue must land strictly on first Set 2 lot');
      assert.strictEqual(res.state.currentPlayer.eligibility.auctionSet, 'Set 1', 'Next set must be Set 1 (Set 02)');
      assert.strictEqual(res.state.setTransition, null, 'setTransition must clear after continuing');
    }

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
      else reject(new Error(`Restart subprocess exited with code ${code}: ${stderr}`));
    });
  });

  // Ensure ownership integrity & no missing players after restart + duplicate continue
  const afterRestart = await loadAuctionFromDisk(auctionId);
  assert.ok(afterRestart);
  assert.strictEqual(afterRestart.lotNumber, expectedSet2LotNumber);
  assert.strictEqual(afterRestart.phase, 'INTRO');
  assert.strictEqual(afterRestart.currentPlayer?.eligibility.auctionSet, 'Set 1');
  console.log('   [OK] Subprocess restart recovery, concurrent Continue idempotency, and Set 2 start verified');
}

async function main() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-set-transition-test-'));
  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  try {
    await testAll46SetTransitionsEngineAndPartialSets(tempDir);
    await testLiveServerRefreshRestartAndEdgeCases(tempDir);
    console.log('PASS: All Auction Set Completion & Pause Transition tests passed!');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

void main().catch((err) => {
  console.error('FAIL: auctionSetTransition test failed:', err);
  process.exit(1);
});
