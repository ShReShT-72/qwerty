import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {
  AuctionConfig,
  AuctionPlayer,
  AuctionState,
  FranchiseCode,
  InningsScorecard,
  LiveMatchState,
  SeasonSnapshot,
  TeamMatchSelection,
  TournamentFixture
} from '../src/shared/types.ts';
import { FRANCHISES } from '../src/data/franchises.ts';
import { PLAYER_PROFILES, SET_ORDER } from '../src/data/players.ts';
import { createInitialAuctionState, applyFranchiseBid } from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig, getNextBidAmountLakhs } from '../src/engine/rules.ts';
import { validateTeamMatchSelection } from '../src/engine/matchPrepEngine.ts';
import {
  advanceLiveMatch,
  applyManualBowlerSelection,
  createLiveMatchState,
  openManualImpactWindow,
  resolveSingleDelivery
} from '../src/engine/cricketMatchEngine.ts';
import { computeStandingsTable, computeTournamentLeaders } from '../src/engine/tournamentStatsEngine.ts';
import { loadAuctionFromDisk, loadSeasonFromDisk } from '../src/server/persistence.ts';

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
        console.log('TEST_SERVER_READY:' + a.port);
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
      const match = /TEST_SERVER_READY:(\d+)/.exec(stdout);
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
      await new Promise<void>((resolve) => {
        const force = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(force);
          resolve();
        });
        child.kill('SIGTERM');
      });
    }
  };
}

function assertInningsScorecardConsistent(innings: InningsScorecard, label: string): void {
  const deliveries = innings.deliveries;
  const totalRunsFromEvents = deliveries.reduce((s, d) => s + d.totalRuns, 0);
  const legalFromEvents = deliveries.filter((d) => d.legalBall).length;
  const wicketsFromEvents = deliveries.filter((d) => d.isWicket).length;
  const widesFromEvents = deliveries
    .filter((d) => d.extraKind === 'WIDE')
    .reduce((s, d) => s + d.extraRuns, 0);
  const noBallsFromEvents = deliveries
    .filter((d) => d.extraKind === 'NO_BALL')
    .reduce((s, d) => s + d.extraRuns, 0);
  const byesFromEvents = deliveries
    .filter((d) => d.extraKind === 'BYE')
    .reduce((s, d) => s + d.extraRuns, 0);
  const legByesFromEvents = deliveries
    .filter((d) => d.extraKind === 'LEG_BYE')
    .reduce((s, d) => s + d.extraRuns, 0);

  assert.strictEqual(innings.runs, totalRunsFromEvents, `${label}: innings.runs mismatch`);
  assert.strictEqual(innings.legalBalls, legalFromEvents, `${label}: innings.legalBalls mismatch`);
  assert.strictEqual(innings.wickets, wicketsFromEvents, `${label}: innings.wickets mismatch`);
  assert.strictEqual(innings.extras.wides, widesFromEvents, `${label}: extras.wides mismatch`);
  assert.strictEqual(innings.extras.noBalls, noBallsFromEvents, `${label}: extras.noBalls mismatch`);
  assert.strictEqual(innings.extras.byes, byesFromEvents, `${label}: extras.byes mismatch`);
  assert.strictEqual(innings.extras.legByes, legByesFromEvents, `${label}: extras.legByes mismatch`);
  assert.strictEqual(
    innings.extras.total,
    widesFromEvents + noBallsFromEvents + byesFromEvents + legByesFromEvents,
    `${label}: extras.total mismatch`
  );
  assert.strictEqual(innings.fallOfWickets.length, wicketsFromEvents, `${label}: FoW count mismatch`);

  // Check every batter card matches delivery events
  for (const b of innings.battingCard) {
    const faced = deliveries.filter((d) => d.strikerId === b.playerId);
    const runs = faced.reduce((s, d) => s + d.batRuns, 0);
    const balls = faced.filter((d) => d.extraKind !== 'WIDE').length;
    const fours = faced.filter((d) => d.isBoundaryFour).length;
    const sixes = faced.filter((d) => d.isSix).length;
    const dismissed = deliveries.some((d) => d.isWicket && d.dismissedPlayerId === b.playerId);

    assert.strictEqual(b.runs, runs, `${label}: batter ${b.name} runs mismatch`);
    assert.strictEqual(b.balls, balls, `${label}: batter ${b.name} balls mismatch`);
    assert.strictEqual(b.fours, fours, `${label}: batter ${b.name} fours mismatch`);
    assert.strictEqual(b.sixes, sixes, `${label}: batter ${b.name} sixes mismatch`);
    assert.strictEqual(b.isOut, dismissed, `${label}: batter ${b.name} isOut mismatch`);
  }

  // Check every bowler card matches delivery events
  for (const bw of innings.bowlingCard) {
    const bowled = deliveries.filter((d) => d.bowlerId === bw.playerId);
    const legalBalls = bowled.filter((d) => d.legalBall).length;
    const wides = bowled.filter((d) => d.extraKind === 'WIDE').length;
    const noBalls = bowled.filter((d) => d.extraKind === 'NO_BALL').length;
    const runsConceded = bowled.reduce(
      (s, d) =>
        s +
        d.batRuns +
        (d.extraKind === 'WIDE' || d.extraKind === 'NO_BALL' ? d.extraRuns : 0),
      0
    );
    const wickets = bowled.filter(
      (d) => d.isWicket && d.dismissalKind !== 'RUN_OUT'
    ).length;

    assert.strictEqual(bw.legalBalls, legalBalls, `${label}: bowler ${bw.name} legalBalls mismatch`);
    assert.strictEqual(bw.wides, wides, `${label}: bowler ${bw.name} wides mismatch`);
    assert.strictEqual(bw.noBalls, noBalls, `${label}: bowler ${bw.name} noBalls mismatch`);
    assert.strictEqual(bw.runsConceded, runsConceded, `${label}: bowler ${bw.name} runsConceded mismatch`);
    assert.strictEqual(bw.wickets, wickets, `${label}: bowler ${bw.name} wickets mismatch`);
  }
}

async function createAndCompleteAuction(
  baseUrl: string,
  seed: number,
  name: string
): Promise<AuctionState> {
  const created = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
    method: 'POST',
    body: JSON.stringify({
      config: {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
        auctionName: name,
        speed: 'FAST',
        poolPreset: 'FULL'
      },
      seed
    })
  });
  assert.strictEqual(created.status, 201, `Create auction failed (${created.text})`);
  const accel = await reqJson<{ state: AuctionState }>(
    baseUrl,
    `/api/auctions/${created.json.state.id}/accelerate`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(accel.status, 200, `Accelerate failed (${accel.text})`);
  assert.strictEqual(accel.json.state.phase, 'COMPLETED');
  return accel.json.state;
}

async function createReadySeasonFromAuction(
  baseUrl: string,
  auctionId: string
): Promise<SeasonSnapshot> {
  const created = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/from-auction/${auctionId}`,
    { method: 'POST', body: '{}' }
  );
  assert.ok(created.status === 200 || created.status === 201, `Create season failed (${created.text})`);
  const resolved = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${created.json.season.id}/resolve-compliance`,
    { method: 'POST', body: JSON.stringify({ mode: 'AUTO_RESOLVE' }) }
  );
  assert.strictEqual(resolved.status, 200, `Compliance failed (${resolved.text})`);
  const generated = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${resolved.json.season.id}/generate-fixtures`,
    { method: 'POST', body: JSON.stringify({ forceReset: false }) }
  );
  assert.strictEqual(generated.status, 200, `Generate fixtures failed (${generated.text})`);
  return generated.json.season;
}

function getAllOwnedPlayerIds(state: AuctionState): Set<string> {
  const seen = new Set<string>();
  for (const f of FRANCHISES) {
    for (const p of state.franchises[f.code].squad) {
      assert.ok(!seen.has(p.playerId), `Duplicate ownership detected for ${p.name} (${p.playerId})`);
      seen.add(p.playerId);
    }
  }
  return seen;
}

async function runSuiteA_AuctionFunctional(baseUrl: string, tempDataDir: string): Promise<void> {
  console.log('\n[Suite A] Auction Functional Tests (API + Engine + Persistence)...');

  // 1. Create auction
  const created = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
    method: 'POST',
    body: JSON.stringify({
      config: {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
        auctionName: 'Phase 6 Auction Test',
        speed: 'FAST',
        poolPreset: 'FULL'
      },
      seed: 101010
    })
  });
  assert.strictEqual(created.status, 201);
  let state = created.json.state;
  assert.strictEqual(state.phase, 'INTRO');
  assert.strictEqual(state.lotNumber, 1);
  assert.ok(state.currentPlayer, 'Lot 1 must nominate currentPlayer');
  for (const f of FRANCHISES) {
    assert.strictEqual(state.franchises[f.code].purseRemainingLakhs, 12000);
    assert.strictEqual(state.franchises[f.code].squad.length, 0);
  }

  // 2. Start bidding
  const started = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/next`, {
    method: 'POST',
    body: '{}'
  });
  assert.strictEqual(started.status, 200);
  state = started.json.state;
  assert.strictEqual(state.phase, 'BIDDING');

  // 3. Submit valid human bid
  const expectedFirstBid = getNextBidAmountLakhs(
    state.currentBidLakhs,
    state.currentPlayer!.eligibility.basePriceLakhs,
    state.hasActiveBid
  );
  const validBid = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({
      franchiseCode: 'CSK',
      expectedLotNumber: state.lotNumber,
      expectedPlayerId: state.currentPlayer!.id,
      bidAmountLakhs: expectedFirstBid
    })
  });
  assert.strictEqual(validBid.status, 200);
  state = validBid.json.state;
  assert.strictEqual(state.highestBidder, 'CSK');
  assert.strictEqual(state.hasActiveBid, true);
  assert.strictEqual(state.currentBidLakhs, expectedFirstBid);

  // 4. Reject invalid bids (wrong amount, stale lot, stale player, AI manual bid, already highest bidder)
  const badAmt = await reqJson(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({
      franchiseCode: 'CSK',
      expectedLotNumber: state.lotNumber,
      expectedPlayerId: state.currentPlayer!.id,
      bidAmountLakhs: expectedFirstBid + 999
    })
  });
  assert.strictEqual(badAmt.status, 400, 'Wrong bid increment must be rejected with 400');

  const staleLot = await reqJson(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({
      franchiseCode: 'CSK',
      expectedLotNumber: state.lotNumber + 1,
      expectedPlayerId: state.currentPlayer!.id
    })
  });
  assert.strictEqual(staleLot.status, 400, 'Stale lot number must be rejected with 400');

  const stalePlayer = await reqJson(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({
      franchiseCode: 'CSK',
      expectedLotNumber: state.lotNumber,
      expectedPlayerId: 'non_existent_player_id'
    })
  });
  assert.strictEqual(stalePlayer.status, 400, 'Stale player ID must be rejected with 400');

  const aiManualBid = await reqJson(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({ franchiseCode: 'MI' })
  });
  assert.strictEqual(aiManualBid.status, 400, 'Manual bid for AI franchise must be rejected with 400');

  const doubleHighest = await reqJson(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({ franchiseCode: 'CSK' })
  });
  assert.strictEqual(doubleHighest.status, 400, 'Already highest bidder must be rejected with 400');

  // 5. Reject bids exceeding available purse (engine direct check + real HTTP purse exhaustion/reserve test)
  {
    const tinyPurse = createInitialAuctionState(
      {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'MI'),
        startingPurseLakhs: 100,
        minSquadSize: 1,
        speed: 'FAST'
      },
      { seed: 101010 }
    );
    const tinyAttempt = applyFranchiseBid(tinyPurse, 'MI', true);
    assert.strictEqual(tinyAttempt.accepted, false);
    assert.match(tinyAttempt.error ?? '', /Insufficient purse/i);
  }

  {
    const tightAuc = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({
        config: {
          ...getDefaultAuctionConfig('MEGA_AUCTION', 'MI'),
          startingPurseLakhs: 5000, // Minimum allowed ₹50 Cr; with minSquadSize=20 reserve is 570L
          minSquadSize: 20,
          speed: 'FAST'
        },
        seed: 101010
      })
    });
    assert.strictEqual(tightAuc.status, 201);
    let tightId = tightAuc.json.state.id;
    let tightState = tightAuc.json.state;
    let hitPurseReject = false;

    for (let step = 0; step < 120 && !hitPurseReject; step++) {
      if (tightState.phase === 'SET_TRANSITION') {
        const c = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${tightId}/continue-set`, {
          method: 'POST',
          body: '{}'
        });
        tightState = c.json.state;
        continue;
      }
      if (tightState.phase === 'SOLD' || tightState.phase === 'UNSOLD') {
        const n = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${tightId}/next`, {
          method: 'POST',
          body: '{}'
        });
        tightState = n.json.state;
        continue;
      }
      if (tightState.highestBidder !== 'MI') {
        const b = await reqJson<{ state?: AuctionState; error?: string }>(
          baseUrl,
          `/api/auctions/${tightId}/bid`,
          { method: 'POST', body: JSON.stringify({ franchiseCode: 'MI' }) }
        );
        if (b.status === 400 && /reserve funds|Insufficient purse/i.test(b.json.error ?? '')) {
          hitPurseReject = true;
          break;
        }
        assert.strictEqual(b.status, 200, `Unexpected bid failure: ${b.text}`);
        tightState = b.json.state!;
      }
      // Fast-forward current lot so MI spends purse quickly
      for (let t = 0; t < 4 && tightState.phase !== 'SOLD' && tightState.phase !== 'UNSOLD'; t++) {
        const tick = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${tightId}/tick`, {
          method: 'POST',
          body: JSON.stringify({ elapsedSeconds: 3 })
        });
        tightState = tick.json.state;
      }
    }
    assert.ok(hitPurseReject, 'Expected HTTP 400 rejection once MI purse hit mandatory reserve / purse limit');
  }

  // 6. Update highest bidder (let AI outbid CSK via tick, then CSK outbids AI)
  let aiOutbidObserved = false;
  for (let i = 0; i < 6; i++) {
    const t = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/tick`, {
      method: 'POST',
      body: JSON.stringify({ elapsedSeconds: 1 })
    });
    assert.strictEqual(t.status, 200);
    state = t.json.state;
    if (state.highestBidder && state.highestBidder !== 'CSK') {
      aiOutbidObserved = true;
      break;
    }
    if (state.phase === 'SOLD' || state.phase === 'UNSOLD') break;
  }
  assert.ok(aiOutbidObserved, 'AI franchise should place higher bid on Marquee Lot 1');
  const aiBidder = state.highestBidder!;
  const counterBidAmt = getNextBidAmountLakhs(
    state.currentBidLakhs,
    state.currentPlayer!.eligibility.basePriceLakhs,
    state.hasActiveBid
  );
  const counterRes = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/bid`, {
    method: 'POST',
    body: JSON.stringify({
      franchiseCode: 'CSK',
      bidAmountLakhs: counterBidAmt,
      expectedLotNumber: state.lotNumber,
      expectedPlayerId: state.currentPlayer!.id
    })
  });
  assert.strictEqual(counterRes.status, 200);
  state = counterRes.json.state;
  assert.strictEqual(state.highestBidder, 'CSK', `Expected CSK to overtake ${aiBidder}`);

  // 7. Sell current lot naturally via countdown ticks & verify purse deduction, squad assignment, zero duplicates
  while (state.phase !== 'SOLD' && state.phase !== 'UNSOLD') {
    const t = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/tick`, {
      method: 'POST',
      body: JSON.stringify({ elapsedSeconds: 2 })
    });
    assert.strictEqual(t.status, 200);
    state = t.json.state;
  }
  assert.strictEqual(state.phase, 'SOLD', 'Lot 1 with active bids must resolve to SOLD');
  const soldRecord = state.soldPlayers[state.soldPlayers.length - 1];
  const winnerTeam = state.franchises[soldRecord.franchiseCode];
  assert.strictEqual(
    winnerTeam.purseRemainingLakhs,
    winnerTeam.initialPurseLakhs - soldRecord.priceLakhs,
    'Winning franchise purse must deduct exact sale price'
  );
  assert.ok(
    winnerTeam.squad.some((p) => p.playerId === soldRecord.player.id && p.purchasePriceLakhs === soldRecord.priceLakhs),
    'Winning franchise squad must include sold player with exact purchase price'
  );
  getAllOwnedPlayerIds(state);

  // 8. Advance through next lot & trigger an UNSOLD lot (find a lot where no AI bids + human passes)
  let foundUnsold = false;
  state = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}`)).json.state;
  for (let hop = 0; hop < 140; hop++) {
    if (state.phase === 'SET_TRANSITION') {
      const cont = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${state.id}/continue-set`,
        { method: 'POST', body: '{}' }
      );
      assert.strictEqual(cont.status, 200);
      state = cont.json.state;
    } else if (state.phase === 'SOLD' || state.phase === 'UNSOLD') {
      const nxt = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/next`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(nxt.status, 200);
      state = nxt.json.state;
      if (state.phase === 'SET_TRANSITION') continue;
    }

    if (state.phase === 'INTRO') {
      const st = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/next`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(st.status, 200);
      state = st.json.state;
    }

    // Human withdraws/passes so we observe whether AI passes too -> UNSOLD
    await reqJson(baseUrl, `/api/auctions/${state.id}/pass`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'WITHDRAW' })
    });

    const soldBefore = state.soldPlayers.length;
    const pursesBefore = Object.fromEntries(
      FRANCHISES.map((f) => [f.code, state.franchises[f.code].purseRemainingLakhs])
    );

    const resLot = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${state.id}/resolve-lot`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(resLot.status, 200);
    state = resLot.json.state;

    if (state.phase === 'UNSOLD') {
      foundUnsold = true;
      assert.strictEqual(state.soldPlayers.length, soldBefore, 'UNSOLD must not add to soldPlayers');
      assert.ok(
        state.unsoldPlayerIds.includes(state.currentPlayer!.id),
        'UNSOLD player must be recorded in unsoldPlayerIds'
      );
      for (const f of FRANCHISES) {
        assert.strictEqual(
          state.franchises[f.code].purseRemainingLakhs,
          pursesBefore[f.code],
          `UNSOLD must not alter ${f.code} purse`
        );
      }
      break;
    }
  }
  assert.ok(foundUnsold, 'Expected at least one UNSOLD player during full pool traversal');
  getAllOwnedPlayerIds(state);

  // 9. Advance to next player after UNSOLD lot
  const lotBeforeNext = state.lotNumber;
  const playerBeforeNext = state.currentPlayer!.id;
  const afterNext = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/next`, {
    method: 'POST',
    body: '{}'
  });
  assert.strictEqual(afterNext.status, 200);
  state = afterNext.json.state;
  if (state.phase === 'SET_TRANSITION') {
    const cont = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${state.id}/continue-set`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(cont.status, 200);
    state = cont.json.state;
  }
  assert.strictEqual(state.lotNumber, lotBeforeNext + 1, 'Advancing lot must increment lotNumber');
  assert.notStrictEqual(state.currentPlayer?.id, playerBeforeNext, 'Advancing lot must nominate a new player');

  // 10. Save auction and verify persistence across subprocess restart
  const saved = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${state.id}/save`, {
    method: 'POST',
    body: '{}'
  });
  assert.strictEqual(saved.status, 200);
  const savedSnapshot = saved.json.state;

  const freshServer = await startSubprocessServer(tempDataDir);
  try {
    const fetched = await reqJson<{ state: AuctionState }>(
      freshServer.baseUrl,
      `/api/auctions/${savedSnapshot.id}`
    );
    assert.strictEqual(fetched.status, 200);
    assert.deepStrictEqual(fetched.json.state, savedSnapshot, 'Recovered auction must exactly match saved state');
    const listRes = await reqJson<{ auctions: Array<{ id: string }> }>(
      freshServer.baseUrl,
      '/api/auctions'
    );
    assert.strictEqual(listRes.status, 200);
    assert.ok(listRes.json.auctions.some((a) => a.id === savedSnapshot.id));
  } finally {
    await freshServer.stop();
  }

  console.log('   [PASS] Suite A complete: create/start/bid/reject/purse/outbid/sell/unsold/next/save/restart');
}

async function runSuiteB_PlayerPoolVerification(baseUrl: string, tempDataDir: string): Promise<void> {
  console.log(`\n[Suite B] Player Pool Verification (Catalog, ${SET_ORDER.length} Sets, Filters, Read-Only Safety)...`);

  // Create active auction so we verify read-only safety against live auction state
  const created = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
    method: 'POST',
    body: JSON.stringify({
      config: { ...getDefaultAuctionConfig('MEGA_AUCTION', 'RCB'), speed: 'FAST' },
      seed: 202020
    })
  });
  assert.strictEqual(created.status, 201);
  const auctionId = created.json.state.id;
  await reqJson(baseUrl, `/api/auctions/${auctionId}/resolve-lot`, { method: 'POST', body: '{}' });
  const beforeRes = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}`);
  const beforeState = beforeRes.json.state;
  const beforeDisk = await fs.readFile(path.join(tempDataDir, 'auctions', `${auctionId}.json`), 'utf8');

  // Request catalog
  const catRes = await reqJson<{ mode: string; players: AuctionPlayer[] }>(
    baseUrl,
    '/api/catalog?mode=MEGA_AUCTION'
  );
  assert.strictEqual(catRes.status, 200);
  const expectedPlayerCount = PLAYER_PROFILES.length;
  const expectedSetCount = SET_ORDER.length;
  assert.strictEqual(expectedPlayerCount, 530, 'Authoritative catalog must have 530 players');
  assert.strictEqual(expectedSetCount, 47, 'Authoritative catalog must have 47 sets');
  assert.strictEqual(catRes.json.players.length, expectedPlayerCount, `Catalog must return ${expectedPlayerCount} players`);
  assert.ok(
    !catRes.json.players.some((p) => p.name.toLowerCase().includes('mitchell marsh')),
    'Mitchell Marsh must not appear in auction catalog'
  );
  assert.ok(
    !catRes.json.players.some((p) => p.name.toLowerCase().includes('liam livingstone')),
    'Liam Livingstone must not appear in auction catalog'
  );

  const distinctSets = Array.from(new Set(catRes.json.players.map((p) => p.eligibility.auctionSet)));
  assert.strictEqual(distinctSets.length, expectedSetCount, `Catalog must span all ${expectedSetCount} sets`);
  for (const s of SET_ORDER) {
    assert.ok(distinctSets.includes(s), `Missing expected set ${s} from catalog`);
  }

  // Verify AuctionPlayerPoolView filtering logic against real catalog + auction state
  const players = catRes.json.players;
  for (const setName of SET_ORDER) {
    const bySet = players.filter((p) => p.eligibility.auctionSet === setName);
    assert.ok(bySet.length > 0, `Set ${setName} filter must return >= 1 player`);
  }
  const indianCount = players.filter((p) => !p.isOverseas).length;
  const overseasCount = players.filter((p) => p.isOverseas).length;
  assert.strictEqual(indianCount, 367, 'Catalog must contain 367 Indian players');
  assert.strictEqual(overseasCount, 163, 'Catalog must contain 163 Overseas players');
  assert.strictEqual(indianCount + overseasCount, expectedPlayerCount);

  const wkPlayers = players.filter((p) => p.role === 'Wicketkeeper Batter');
  assert.ok(wkPlayers.length >= 20, 'Role filter Wicketkeeper Batter must return players');

  const searchKohli = players.filter((p) => p.name.toLowerCase().includes('kohli'));
  assert.ok(searchKohli.some((p) => p.name === 'Virat Kohli'), 'Search query must locate Virat Kohli');

  // Verify status mapping matches live auction state
  const soldIds = new Set(beforeState.soldPlayers.map((s) => s.player.id));
  const unsoldIds = new Set(beforeState.unsoldPlayerIds);
  const currentId = beforeState.currentPlayer?.id ?? null;
  const statusCounts = { YET_TO_AUCTION: 0, CURRENT: 0, SOLD: 0, UNSOLD: 0 };
  for (const p of players) {
    if (p.id === currentId && !soldIds.has(p.id) && !unsoldIds.has(p.id)) statusCounts.CURRENT++;
    else if (soldIds.has(p.id)) statusCounts.SOLD++;
    else if (unsoldIds.has(p.id)) statusCounts.UNSOLD++;
    else statusCounts.YET_TO_AUCTION++;
  }
  assert.strictEqual(
    statusCounts.SOLD + statusCounts.UNSOLD + statusCounts.CURRENT + statusCounts.YET_TO_AUCTION,
    expectedPlayerCount
  );

  // Assert zero state mutations after catalog & filtering
  const afterRes = await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}`);
  const afterDisk = await fs.readFile(path.join(tempDataDir, 'auctions', `${auctionId}.json`), 'utf8');
  assert.strictEqual(afterRes.json.state.stateVersion, beforeState.stateVersion);
  assert.strictEqual(afterRes.json.state.updatedAt, beforeState.updatedAt);
  assert.strictEqual(afterDisk, beforeDisk, 'Catalog access must not mutate auction state on disk');

  // Check UI source components for missing basePriceFilter gap
  const poolViewSrc = await fs.readFile(
    path.resolve(process.cwd(), 'src/client/components/AuctionPlayerPoolView.tsx'),
    'utf8'
  );
  const dbViewSrc = await fs.readFile(
    path.resolve(process.cwd(), 'src/client/components/PlayerDatabaseView.tsx'),
    'utf8'
  );
  const hasBasePriceFilter =
    /basePriceFilter|setBasePriceFilter/i.test(poolViewSrc) ||
    /basePriceFilter|setBasePriceFilter/i.test(dbViewSrc);
  console.log(
    `   [PASS] Suite B complete: ${expectedPlayerCount} players, ${expectedSetCount} sets, zero auction mutation; UI basePriceFilter present=${hasBasePriceFilter}`
  );
}

async function runSuiteC_SchedulingAndContinuity(baseUrl: string): Promise<void> {
  console.log('\n[Suite C] Tournament Scheduling, Squad Continuity & Playoff Bracket Tests...');

  const auctionState = await createAndCompleteAuction(baseUrl, 303030, 'Continuity & Schedule Test');
  const season = await createReadySeasonFromAuction(baseUrl, auctionState.id);

  // 1. Verify exact squad continuity from auction -> season
  for (const f of FRANCHISES) {
    const aTeam = auctionState.franchises[f.code];
    const sTeam = season.franchises[f.code];
    assert.strictEqual(
      sTeam.purseRemainingLakhs,
      aTeam.purseRemainingLakhs,
      `${f.code} purseRemainingLakhs drifted during season creation`
    );
    const sIds = new Set(sTeam.squad.map((p) => p.playerId));
    for (const ap of aTeam.squad) {
      assert.ok(sIds.has(ap.playerId), `${f.code} missing auction player ${ap.name} in season`);
      const sp = sTeam.squad.find((x) => x.playerId === ap.playerId)!;
      assert.strictEqual(sp.purchasePriceLakhs, ap.purchasePriceLakhs);
    }
  }

  // 2. Verify 90 league fixtures, 18 per team, 9H/9A, all 45 pairs played twice
  assert.strictEqual(season.fixtures.length, 90, 'League schedule must have 90 matches');
  const totalCount: Record<string, number> = {};
  const homeCount: Record<string, number> = {};
  const awayCount: Record<string, number> = {};
  const pairDirected = new Map<string, number>();
  const pairUndirected = new Map<string, number>();

  for (const fix of season.fixtures) {
    assert.strictEqual(fix.matchType ?? 'LEAGUE', 'LEAGUE');
    totalCount[fix.homeFranchise] = (totalCount[fix.homeFranchise] ?? 0) + 1;
    totalCount[fix.awayFranchise] = (totalCount[fix.awayFranchise] ?? 0) + 1;
    homeCount[fix.homeFranchise] = (homeCount[fix.homeFranchise] ?? 0) + 1;
    awayCount[fix.awayFranchise] = (awayCount[fix.awayFranchise] ?? 0) + 1;
    const dKey = `${fix.homeFranchise}->${fix.awayFranchise}`;
    pairDirected.set(dKey, (pairDirected.get(dKey) ?? 0) + 1);
    const uKey = [fix.homeFranchise, fix.awayFranchise].sort().join('-');
    pairUndirected.set(uKey, (pairUndirected.get(uKey) ?? 0) + 1);
  }

  for (const f of FRANCHISES) {
    assert.strictEqual(totalCount[f.code], 18, `${f.code} must play 18 league matches`);
    assert.strictEqual(homeCount[f.code], 9, `${f.code} must play 9 home matches`);
    assert.strictEqual(awayCount[f.code], 9, `${f.code} must play 9 away matches`);
  }
  assert.strictEqual(pairUndirected.size, 45, 'Must cover all 45 unique franchise pairs');
  for (const [pair, count] of pairUndirected.entries()) {
    assert.strictEqual(count, 2, `Pair ${pair} must play exactly twice`);
  }
  for (const [dPair, count] of pairDirected.entries()) {
    assert.strictEqual(count, 1, `Directed H/A pair ${dPair} must appear once`);
  }

  // 3. Simulate all 90 league fixtures and confirm Q1 + Eliminator + Q2 + Final generate cleanly
  let latestSeason = season;
  for (const fix of season.fixtures) {
    const sim = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${season.id}/matches/${fix.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
    );
    assert.strictEqual(sim.status, 200);
    latestSeason = sim.json.season;
  }

  assert.strictEqual(latestSeason.fixtures.length, 92, '90 league completion must auto-create Q1 & Eliminator');
  const q1 = latestSeason.fixtures.find((f) => f.matchType === 'QUALIFIER_1')!;
  const elim = latestSeason.fixtures.find((f) => f.matchType === 'ELIMINATOR')!;
  assert.ok(q1 && elim);

  const standings = computeStandingsTable(latestSeason);
  assert.deepStrictEqual(
    [q1.homeFranchise, q1.awayFranchise].sort(),
    [standings[0].franchiseCode, standings[1].franchiseCode].sort(),
    'Qualifier 1 must pair #1 vs #2'
  );
  assert.deepStrictEqual(
    [elim.homeFranchise, elim.awayFranchise].sort(),
    [standings[2].franchiseCode, standings[3].franchiseCode].sort(),
    'Eliminator must pair #3 vs #4'
  );

  // Play Q1 and Eliminator -> verify Q2 generates -> play Q2 -> verify Final generates
  const q1Sim = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${q1.id}/start-match`,
    { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
  );
  assert.strictEqual(q1Sim.status, 200);
  const elimSim = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${elim.id}/start-match`,
    { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
  );
  assert.strictEqual(elimSim.status, 200);
  latestSeason = elimSim.json.season;
  const q2 = latestSeason.fixtures.find((f) => f.matchType === 'QUALIFIER_2')!;
  assert.ok(q2, 'Qualifier 2 must generate after Q1 & Eliminator');

  const q2Sim = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${q2.id}/start-match`,
    { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
  );
  assert.strictEqual(q2Sim.status, 200);
  latestSeason = q2Sim.json.season;
  const fin = latestSeason.fixtures.find((f) => f.matchType === 'FINAL')!;
  assert.ok(fin, 'Final must generate after Qualifier 2');
  assert.strictEqual(latestSeason.fixtures.length, 94);

  const finSim = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fin.id}/start-match`,
    { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
  );
  assert.strictEqual(finSim.status, 200);
  assert.strictEqual(finSim.json.season.tournamentStage, 'COMPLETED');
  assert.ok(finSim.json.season.champion, 'Completed season must declare champion');

  console.log('   [PASS] Suite C complete: squad continuity + 90 double-round-robin + 4 playoff bracket');
}

async function runSuiteD_MatchPrepValidation(baseUrl: string): Promise<void> {
  console.log('\n[Suite D] Match Preparation Validation Tests...');

  const auction = await createAndCompleteAuction(baseUrl, 404040, 'Match Prep Validation');
  const season = await createReadySeasonFromAuction(baseUrl, auction.id);
  const fix = season.fixtures[0];
  const homeCode = fix.homeFranchise;
  const team = season.franchises[homeCode];
  const cfg = season.tournamentConfig;

  await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/setup-control`, {
    method: 'POST',
    body: JSON.stringify({
      controlMode: 'MANUAL_SINGLE_TEAM',
      controlledFranchise: homeCode
    })
  });

  const init = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/init-prep`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(init.status, 200);

  // Build valid manual baseline selection via autoSuggest first
  const autoRes = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/selection`,
    { method: 'PUT', body: JSON.stringify({ autoSuggest: true, confirm: false }) }
  );
  assert.strictEqual(autoRes.status, 200);
  const baseSel: TeamMatchSelection =
    autoRes.json.fixture.homeFranchise === homeCode
      ? autoRes.json.fixture.preparation!.homeSelection
      : autoRes.json.fixture.preparation!.awaySelection;

  // Reject 10 players in XI
  const res10 = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({
      selection: { ...baseSel, playingXIIds: baseSel.playingXIIds.slice(0, 10) },
      confirm: true
    })
  });
  assert.strictEqual(res10.status, 400, 'XI with 10 players must fail validation');

  // Reject duplicate player in XI
  const dupXI = [...baseSel.playingXIIds.slice(0, 10), baseSel.playingXIIds[0]];
  const resDup = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({ selection: { ...baseSel, playingXIIds: dupXI }, confirm: true })
  });
  assert.strictEqual(resDup.status, 400, 'Duplicate XI player must fail validation');

  // Reject non-squad player ID
  const foreignXI = [...baseSel.playingXIIds.slice(0, 10), 'foreign_non_squad_id'];
  const resForeign = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({ selection: { ...baseSel, playingXIIds: foreignXI }, confirm: true })
  });
  assert.strictEqual(resForeign.status, 400, 'Non-squad player must fail validation');

  // Reject > 4 overseas players (verify at engine validation level with synthetic 5+ overseas squad)
  const syntheticSquad = [
    ...Array.from({ length: 6 }, (_, i) => ({
      ...team.squad[0],
      playerId: `ovs_${i}`,
      name: `Overseas ${i}`,
      isOverseas: true,
      isAvailable: true,
      role: (i === 0 ? 'Wicketkeeper Batter' : i <= 3 ? 'Batter' : 'Fast Bowler') as any
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
      ...team.squad[0],
      playerId: `ind_${i}`,
      name: `Indian ${i}`,
      isOverseas: false,
      isAvailable: true,
      role: (i <= 2 ? 'Batter' : 'Fast Bowler') as any
    }))
  ];
  const fiveOvsXI = [
    ...syntheticSquad.slice(0, 5).map((p) => p.playerId),
    ...syntheticSquad.slice(6, 12).map((p) => p.playerId)
  ];
  const ovsCheck = validateTeamMatchSelection(
    {
      franchiseCode: homeCode,
      isHuman: true,
      playingXIIds: fiveOvsXI,
      captainId: fiveOvsXI[0],
      viceCaptainId: fiveOvsXI[1],
      wicketkeeperId: fiveOvsXI[0],
      battingOrderIds: fiveOvsXI,
      preferredBowlerIds: [fiveOvsXI[4], fiveOvsXI[9], fiveOvsXI[10]],
      substituteBenchIds: [syntheticSquad[5].playerId, syntheticSquad[12].playerId],
      impactPlayerCandidateIds: [syntheticSquad[5].playerId],
      primaryImpactPlayerId: null,
      isConfirmed: true
    },
    { ...team, squad: syntheticSquad },
    cfg
  );
  assert.strictEqual(ovsCheck.valid, false, '5 overseas in XI must fail validation');
  assert.ok(ovsCheck.errors.some((e) => /Overseas limit exceeded/i.test(e)));

  // Reject ineligible wicketkeeper (All-rounders & Bowlers) while allowing Pure Batters
  const ineligibleWkPlayer = team.squad.find(
    (p) =>
      baseSel.playingXIIds.includes(p.playerId) &&
      p.role !== 'Wicketkeeper Batter' &&
      p.role !== 'Batter'
  );
  if (ineligibleWkPlayer) {
    const badWk = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
      method: 'PUT',
      body: JSON.stringify({
        selection: { ...baseSel, wicketkeeperId: ineligibleWkPlayer.playerId },
        confirm: true
      })
    });
    assert.strictEqual(
      badWk.status,
      400,
      `Ineligible wicketkeeper (${ineligibleWkPlayer.role}) must fail validation`
    );
  }
  const pureBatterInXI = team.squad.find(
    (p) => baseSel.playingXIIds.includes(p.playerId) && p.role === 'Batter'
  );
  if (pureBatterInXI) {
    const batWk = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
      method: 'PUT',
      body: JSON.stringify({
        selection: { ...baseSel, wicketkeeperId: pureBatterInXI.playerId },
        confirm: true
      })
    });
    assert.strictEqual(
      batWk.status,
      200,
      'Pure Batter must be eligible to fill Wicketkeeper role'
    );
  }

  // Reject captain === viceCaptain
  const sameCap = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({
      selection: { ...baseSel, viceCaptainId: baseSel.captainId },
      confirm: true
    })
  });
  assert.strictEqual(sameCap.status, 400, 'Same Captain and Vice-Captain must fail validation');

  // Reject incomplete batting order & empty preferred bowlers
  const badOrder = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({
      selection: { ...baseSel, battingOrderIds: baseSel.battingOrderIds.slice(0, 9) },
      confirm: true
    })
  });
  assert.strictEqual(badOrder.status, 400, 'Incomplete batting order must fail');

  const noBowlers = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({
      selection: { ...baseSel, preferredBowlerIds: [] },
      confirm: true
    })
  });
  assert.strictEqual(noBowlers.status, 400, 'Empty preferred bowlers list must fail');

  // Reject >5 impact nominees or XI player as Impact nominee
  if (baseSel.substituteBenchIds.length >= 6) {
    const tooManyImpact = await reqJson(
      baseUrl,
      `/api/seasons/${season.id}/matches/${fix.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({
          selection: {
            ...baseSel,
            impactPlayerCandidateIds: baseSel.substituteBenchIds.slice(0, 6)
          },
          confirm: true
        })
      }
    );
    assert.strictEqual(tooManyImpact.status, 400, '>5 Impact candidates must fail');
  }

  const xiAsImpact = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({
      selection: {
        ...baseSel,
        impactPlayerCandidateIds: [baseSel.playingXIIds[0]]
      },
      confirm: true
    })
  });
  assert.strictEqual(xiAsImpact.status, 400, 'XI player in Impact nominees must fail');

  // Confirm valid manual custom selection (rotated openers)
  const customOrder = [baseSel.battingOrderIds[1], baseSel.battingOrderIds[0], ...baseSel.battingOrderIds.slice(2)];
  const validManual = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/selection`,
    {
      method: 'PUT',
      body: JSON.stringify({
        selection: { ...baseSel, battingOrderIds: customOrder },
        confirm: true
      })
    }
  );
  assert.strictEqual(validManual.status, 200, 'Valid manual XI must confirm cleanly');
  const savedHome = validManual.json.fixture.preparation!.homeSelection;
  assert.strictEqual(savedHome.isConfirmed, true);
  assert.strictEqual(savedHome.battingOrderIds[0], customOrder[0]);

  console.log('   [PASS] Suite D complete: all XI/overseas/WK/C-VC/batting/bowling/impact validations + auto/manual');
}

async function runSuiteE_FullCricketMatchEngine(): Promise<void> {
  console.log('\n[Suite E] Full Cricket Match Engine Verification...');

  // Build synthetic season directly in memory (via server auction -> season once, or local fixture clone)
  // Using HTTP server created fixture via temp state or direct seasonManager helpers on existing data:
  const { buildSeasonSnapshotFromAuction, autoResolveSeasonCompliance, ensureSeasonSchedule, configureMatchControlForSeason } =
    await import('../src/engine/seasonManager.ts');
  const { createInitialAuctionState, accelerateAuctionWithAI } = await import('../src/engine/auctionEngine.ts');

  const auc = createInitialAuctionState(
    { ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), speed: 'FAST', poolPreset: 'FULL' },
    { seed: 505050 }
  );
  accelerateAuctionWithAI(auc);
  const season = buildSeasonSnapshotFromAuction(auc, 'Engine Match Verification');
  autoResolveSeasonCompliance(season);
  ensureSeasonSchedule(season, false);

  let sawOversCompleted120 = false;
  let sawTargetChased = false;
  let sawFailedChase = false;
  let sawAllOut = false;
  let sawWide = false;
  let sawNoBall = false;
  const dismissalKinds = new Set<string>();
  let sawInningsBreak = false;
  let sawStrikeRotation = false;

  // Run 24 full AI matches across different fixtures/seeds to collect natural edge cases
  for (let idx = 0; idx < 24; idx++) {
    const fixture = season.fixtures[idx];
    configureMatchControlForSeason(season, fixture.id, {
      controlMode: 'AI_SIMULATE_BOTH',
      controlledFranchise: null
    });
    const ms = createLiveMatchState(season, fixture);
    ms.rngState = 900000 + idx * 173;

    // Explicitly step first few deliveries ball-by-ball on Match #0 to verify strike rotation & INNINGS_BREAK
    if (idx === 0) {
      let guard = 0;
      while (ms.phase !== 'COMPLETED' && guard < 350) {
        guard++;
        if (ms.phase === 'INNINGS_BREAK') {
          sawInningsBreak = true;
          advanceLiveMatch(ms, season, fixture, 'BALL', { autoContinueInningsBreak: true });
          continue;
        }
        const inn = ms.innings[ms.currentInningsIndex]!;
        const preStriker = inn.strikerId;
        const preNonStriker = inn.nonStrikerId;
        const preLegal = inn.legalBalls;
        const prevLen = inn.deliveries.length;
        resolveSingleDelivery(ms, season, fixture);
        if (inn.deliveries.length > prevLen && inn.legalBalls > preLegal && inn.legalBalls % 6 !== 0) {
          const ev = inn.deliveries[inn.deliveries.length - 1];
          if (!ev.isWicket) {
            const swapRuns =
              ev.extraKind === 'NONE' ? ev.batRuns : ev.extraKind === 'BYE' || ev.extraKind === 'LEG_BYE' ? ev.extraRuns : 0;
            if (swapRuns % 2 === 1 && preStriker && preNonStriker) {
              assert.strictEqual(inn.strikerId, preNonStriker, 'Odd runs must rotate strike');
              assert.strictEqual(inn.nonStrikerId, preStriker);
              sawStrikeRotation = true;
            }
          }
        }
      }
    } else {
      advanceLiveMatch(ms, season, fixture, 'FAST', { autoContinueInningsBreak: true });
    }

    assert.strictEqual(ms.phase, 'COMPLETED', `Match ${idx} must finish`);
    assert.strictEqual(ms.innings.length, 2);

    const inn1 = ms.innings[0];
    const inn2 = ms.innings[1];
    assert.ok(inn2, `Match ${idx} must have 2nd innings`);
    assertInningsScorecardConsistent(inn1, `M${idx}-Inn1`);
    assertInningsScorecardConsistent(inn2, `M${idx}-Inn2`);

    if (inn1.completionReason === 'OVERS_COMPLETED' && inn1.legalBalls === 120) {
      sawOversCompleted120 = true;
    }
    if (inn2.completionReason === 'TARGET_CHASED') {
      assert.ok(inn2.runs >= (inn2.target ?? 0));
      assert.strictEqual(ms.result?.winner, inn2.battingFranchise);
      sawTargetChased = true;
    }
    if (inn2.runs < (inn2.target ?? 0) - 1 && !ms.result?.isTie) {
      assert.strictEqual(ms.result?.winner, inn1.battingFranchise);
      sawFailedChase = true;
    }
    if (inn1.completionReason === 'ALL_OUT' || inn2.completionReason === 'ALL_OUT') {
      sawAllOut = true;
    }

    for (const inn of [inn1, inn2]) {
      // Check bowling quota (<= 24 legal balls) and no consecutive overs by same bowler
      for (const bw of inn.bowlingCard) {
        assert.ok(bw.legalBalls <= 24, `${bw.name} exceeded 4-over quota (${bw.legalBalls} balls)`);
      }
      const overBowlers = new Map<number, string>();
      for (const d of inn.deliveries) {
        if (d.extraKind === 'WIDE') {
          assert.strictEqual(d.legalBall, false, 'Wide must not be counted as legalBall');
          sawWide = true;
        }
        if (d.extraKind === 'NO_BALL') {
          assert.strictEqual(d.legalBall, false, 'No-Ball must not be counted as legalBall');
          sawNoBall = true;
        }
        if (d.isWicket && d.dismissalKind) {
          dismissalKinds.add(d.dismissalKind);
        }
        if (d.legalBall) {
          overBowlers.set(d.overNumber, d.bowlerId);
        }
      }
      for (let o = 2; o <= 20; o++) {
        if (overBowlers.has(o) && overBowlers.has(o - 1)) {
          assert.notStrictEqual(
            overBowlers.get(o),
            overBowlers.get(o - 1),
            `Consecutive overs bowled by ${overBowlers.get(o)} in overs ${o - 1}-${o}`
          );
        }
      }
    }
  }

  // Also test deliberate ALL_OUT with weak batters vs elite bowling so ALL_OUT is always proven
  if (!sawAllOut) {
    const weakenedSeason: SeasonSnapshot = structuredClone(season);
    const lowFixture = weakenedSeason.fixtures[0];
    lowFixture.status = 'UPCOMING';
    lowFixture.result = null;
    lowFixture.preparation = null;
    lowFixture.matchState = null;
    const batCode = lowFixture.homeFranchise;
    for (const p of weakenedSeason.franchises[batCode].squad) {
      p.attributes = { ...p.attributes, powerHitting: 25, anchoring: 25, finishing: 25, consistency: 25, recentForm: 25 };
    }
    configureMatchControlForSeason(weakenedSeason, lowFixture.id, {
      controlMode: 'AI_SIMULATE_BOTH',
      controlledFranchise: null
    });
    const msLow = createLiveMatchState(weakenedSeason, lowFixture);
    msLow.rngState = 777;
    advanceLiveMatch(msLow, weakenedSeason, lowFixture, 'FAST', { autoContinueInningsBreak: true });
    if (
      msLow.innings[0].completionReason === 'ALL_OUT' ||
      msLow.innings[1]?.completionReason === 'ALL_OUT'
    ) {
      sawAllOut = true;
    }
  }

  // Test Super Over behavior on a tied Playoff match
  const playoffFix: TournamentFixture = {
    ...structuredClone(season.fixtures[0]),
    id: 'QF1_SO_TEST',
    matchNumber: 91,
    matchType: 'QUALIFIER_1',
    playoffLabel: 'Qualifier 1',
    status: 'UPCOMING',
    result: null,
    preparation: null,
    matchState: null
  };
  season.fixtures.push(playoffFix);
  configureMatchControlForSeason(season, playoffFix.id, {
    controlMode: 'AI_SIMULATE_BOTH',
    controlledFranchise: null
  });
  const soMatch = createLiveMatchState(season, playoffFix);
  soMatch.rngState = 999;
  // Advance until 2nd innings, set exact tie at 119 legal balls with 9 wickets down and 2nd innings batting team needing 1 ball dot or last wicket to tie
  while (soMatch.currentInningsIndex === 0 && soMatch.phase !== 'COMPLETED') {
    if (soMatch.phase === 'INNINGS_BREAK') {
      advanceLiveMatch(soMatch, season, playoffFix, 'BALL', { autoContinueInningsBreak: true });
      break;
    }
    advanceLiveMatch(soMatch, season, playoffFix, 'OVER', { autoContinueInningsBreak: false });
  }
  const inn1Final = soMatch.innings[0];
  assert.ok(soMatch.innings[1] && !soMatch.innings[1].isCompleted, '2nd innings must be live before tie ball');
  // Force scores tied with 1 legal ball left (119 legal balls) and 9 wickets, or loop seeds until last ball dot finishes tied
  let superOverVerified = false;
  for (let trySeed = 1; trySeed <= 60; trySeed++) {
    const clonedMatch: LiveMatchState = structuredClone(soMatch);
    const clonedFix: TournamentFixture = structuredClone(playoffFix);
    clonedMatch.rngState = trySeed * 9187;
    const cInn2 = clonedMatch.innings[1]!;
    cInn2.runs = inn1Final.runs;
    cInn2.target = inn1Final.runs + 1;
    cInn2.legalBalls = 119;
    cInn2.wickets = 9;
    cInn2.deliveries = [];
    resolveSingleDelivery(clonedMatch, season, clonedFix);
    if (clonedMatch.phase === 'COMPLETED' && clonedMatch.result?.superOverPlayed) {
      assert.ok(clonedMatch.result.winner, 'Playoff Super Over must pick decisive winner');
      assert.strictEqual(clonedMatch.result.isTie, false);
      assert.match(clonedMatch.result.marginText, /Super Over/i);
      superOverVerified = true;
      break;
    }
  }

  assert.ok(sawOversCompleted120, 'Must verify full 20-over (120-ball) innings completion');
  assert.ok(sawTargetChased, 'Must verify successful chase');
  assert.ok(sawFailedChase, 'Must verify failed chase');
  assert.ok(sawAllOut, 'Must verify ALL_OUT (10-wicket) innings completion');
  assert.ok(sawWide, 'Must verify wide ball handling');
  assert.ok(sawNoBall, 'Must verify no-ball handling');
  assert.ok(dismissalKinds.size >= 3, `Expected >= 3 dismissal types, got ${[...dismissalKinds].join(', ')}`);
  assert.ok(sawInningsBreak, 'Must verify INNINGS_BREAK transition');
  assert.ok(sawStrikeRotation, 'Must verify odd-run strike rotation');
  assert.ok(superOverVerified, 'Must verify Playoff Super Over resolution on tied score');

  console.log(
    `   [PASS] Suite E complete: 120b/chase/defend/all-out/extras/dismissals(${[...dismissalKinds].join(',')})/quota/strike-rotation/break/super-over`
  );
}

async function runSuiteF_ManualGameplay(baseUrl: string): Promise<void> {
  console.log('\n[Suite F] Manual Single-Team Gameplay & Impact Window Cancel/Restore Tests...');

  const auc = await createAndCompleteAuction(baseUrl, 606060, 'Manual Gameplay Test');
  const season = await createReadySeasonFromAuction(baseUrl, auc.id);
  const fix = season.fixtures[0];
  const humanCode = fix.homeFranchise;

  // Configure full manual single-team control
  const sc = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/setup-control`,
    {
      method: 'POST',
      body: JSON.stringify({
        controlMode: 'MANUAL_SINGLE_TEAM',
        controlledFranchise: humanCode,
        controlSettingsOverride: {
          manualControl: true,
          autoPlayingXI: false,
          autoBattingOrder: false,
          autoBowlingChanges: false,
          autoImpactPlayer: false,
          fullAutoMatch: false
        }
      })
    }
  );
  assert.strictEqual(sc.status, 200);

  // Ensure human has >=1 Impact candidate in selection
  const sel = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/selection`,
    { method: 'PUT', body: JSON.stringify({ autoSuggest: true, confirm: true }) }
  );
  assert.strictEqual(sel.status, 200);

  // Conduct toss -> force human winner so we test human toss decision
  const humanForcedBit = fix.homeFranchise === humanCode ? 0 : 1;
  const tossRes = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/toss`,
    { method: 'POST', body: JSON.stringify({ forcedBit: humanForcedBit }) }
  );
  assert.strictEqual(tossRes.status, 200);
  assert.strictEqual(tossRes.json.fixture.preparation?.stage, 'TOSS');

  const tdRes = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/toss-decision`,
    { method: 'POST', body: JSON.stringify({ decision: 'BOWL' }) }
  );
  assert.strictEqual(tdRes.status, 200);
  assert.strictEqual(tdRes.json.fixture.preparation?.stage, 'MATCH_READY');

  // Start match -> human is bowling first, so must enter WAITING_BOWLER before Over 1!
  const startRes = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/start-match`,
    { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
  );
  assert.strictEqual(startRes.status, 200);
  let curFix = startRes.json.fixture;
  assert.strictEqual(curFix.matchState?.phase, 'WAITING_BOWLER');
  assert.strictEqual(curFix.matchState?.pendingDecision?.type, 'SELECT_BOWLER');

  // Test Impact Player window OPEN -> CANCEL/SKIP -> restores WAITING_BOWLER + pendingDecision verbatim!
  const beforeImpactSnapshot = structuredClone(curFix.matchState);
  const openImp = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/impact-window`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(openImp.status, 200);
  assert.strictEqual(openImp.json.fixture.matchState?.phase, 'WAITING_IMPACT_PLAYER');
  assert.strictEqual(openImp.json.fixture.matchState?.impactPreviousState?.phase, 'WAITING_BOWLER');

  const skipImp = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/decision`,
    { method: 'POST', body: JSON.stringify({ type: 'IMPACT_PLAYER_DECISION', skipImpact: true }) }
  );
  assert.strictEqual(skipImp.status, 200);
  curFix = skipImp.json.fixture;
  assert.strictEqual(curFix.matchState?.phase, beforeImpactSnapshot.phase);
  assert.deepStrictEqual(
    curFix.matchState?.pendingDecision,
    beforeImpactSnapshot.pendingDecision,
    'Cancelling Impact window must restore exact pendingDecision'
  );

  // Select bowler #1 for Over 1, bowl BALL once, then finish Over 1 with OVER
  const bowler1Id = curFix.matchState!.pendingDecision!.eligiblePlayerIds[0];
  const pickB1 = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/decision`,
    { method: 'POST', body: JSON.stringify({ type: 'SELECT_BOWLER', playerId: bowler1Id }) }
  );
  assert.strictEqual(pickB1.status, 200);
  assert.strictEqual(pickB1.json.fixture.matchState?.phase, 'LIVE');

  const stepBall = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/step`,
    { method: 'POST', body: JSON.stringify({ mode: 'BALL' }) }
  );
  assert.strictEqual(stepBall.status, 200);
  assert.ok(stepBall.json.fixture.matchState!.innings[0].deliveries.length >= 1);

  const stepOver = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/step`,
    { method: 'POST', body: JSON.stringify({ mode: 'OVER' }) }
  );
  assert.strictEqual(stepOver.status, 200);
  curFix = stepOver.json.fixture;
  assert.strictEqual(curFix.matchState?.phase, 'WAITING_BOWLER', 'Must prompt bowler for Over 2');
  assert.ok(
    !curFix.matchState?.pendingDecision?.eligiblePlayerIds.includes(bowler1Id),
    'Bowler 1 must be excluded from Over 2 (no consecutive overs)'
  );

  // Reject selecting consecutive bowler via HTTP 400
  const invalidConsec = await reqJson(baseUrl, `/api/seasons/${season.id}/matches/${fix.id}/decision`, {
    method: 'POST',
    body: JSON.stringify({ type: 'SELECT_BOWLER', playerId: bowler1Id })
  });
  assert.strictEqual(invalidConsec.status, 400, 'Selecting consecutive bowler must fail with 400');

  // Activate real Impact Player swap while human is bowling
  const openImp2 = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/impact-window`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(openImp2.status, 200);
  const subInId = openImp2.json.fixture.matchState!.pendingDecision!.eligiblePlayerIds[0];
  const replaceId = openImp2.json.fixture.matchState!.pendingDecision!.replaceablePlayerIds![0];
  const activateImp = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${fix.id}/decision`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'IMPACT_PLAYER_DECISION',
        skipImpact: false,
        playerId: subInId,
        replacePlayerId: replaceId
      })
    }
  );
  assert.strictEqual(activateImp.status, 200);
  curFix = activateImp.json.fixture;
  assert.ok(
    curFix.matchState?.impactSubUsed.home || curFix.matchState?.impactSubUsed.away,
    'Impact substitution record must be stored'
  );

  // Play through manual match (including WAITING_NEXT_BATTER during 2nd innings) using BALL/OVER/FAST until completed
  let sawNextBatterPrompt = false;
  let guard = 0;
  while (curFix.status !== 'COMPLETED' && guard < 180) {
    guard++;
    const ms = curFix.matchState!;
    if (ms.phase === 'INNINGS_BREAK') {
      const cont = await reqJson<{ fixture: TournamentFixture }>(
        baseUrl,
        `/api/seasons/${season.id}/matches/${fix.id}/decision`,
        { method: 'POST', body: JSON.stringify({ type: 'START_SECOND_INNINGS' }) }
      );
      assert.strictEqual(cont.status, 200);
      curFix = cont.json.fixture;
      continue;
    }
    if (ms.pendingDecision) {
      if (ms.pendingDecision.type === 'SELECT_NEXT_BATTER') {
        sawNextBatterPrompt = true;
      }
      const nextRes = await reqJson<{ fixture: TournamentFixture }>(
        baseUrl,
        `/api/seasons/${season.id}/matches/${fix.id}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: ms.pendingDecision.type,
            playerId: ms.pendingDecision.eligiblePlayerIds[0]
          })
        }
      );
      assert.strictEqual(nextRes.status, 200);
      curFix = nextRes.json.fixture;
      continue;
    }
    const mode = guard <= 6 ? 'OVER' : 'FAST';
    const st = await reqJson<{ fixture: TournamentFixture }>(
      baseUrl,
      `/api/seasons/${season.id}/matches/${fix.id}/step`,
      { method: 'POST', body: JSON.stringify({ mode, autoContinueInningsBreak: false }) }
    );
    assert.strictEqual(st.status, 200);
    curFix = st.json.fixture;
  }

  assert.strictEqual(curFix.status, 'COMPLETED', 'Manual match must complete cleanly');
  console.log(
    `   [PASS] Suite F complete: toss, BOWLER prompt/quota/no-consec, Impact open/cancel/activate, BALL/OVER/FAST, nextBatterPrompt=${sawNextBatterPrompt}`
  );
}

async function runSuiteG_RestartPersistence(tempDataDir: string): Promise<void> {
  console.log('\n[Suite G] Subprocess Restart Persistence Across All 8 Checkpoints...');

  const srv1 = await startSubprocessServer(tempDataDir);
  let auctionActiveId = '';
  let auctionExpected!: AuctionState;
  let sharedSeasonId = '';

  try {
    // Checkpoint 1: Active Auction (BIDDING)
    const aucCreate = await reqJson<{ state: AuctionState }>(srv1.baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({
        config: { ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), speed: 'FAST' },
        seed: 707070
      })
    });
    auctionActiveId = aucCreate.json.state.id;
    await reqJson(srv1.baseUrl, `/api/auctions/${auctionActiveId}/next`, { method: 'POST', body: '{}' });
    const aucBid = await reqJson<{ state: AuctionState }>(
      srv1.baseUrl,
      `/api/auctions/${auctionActiveId}/bid`,
      { method: 'POST', body: JSON.stringify({ franchiseCode: 'CSK' }) }
    );
    auctionExpected = aucBid.json.state;

    // Shared completed auction + single season holding fixtures[0..6] at distinct lifecycle stages
    const completedAuc = await createAndCompleteAuction(srv1.baseUrl, 717171, 'Checkpoint Seasons');
    const sharedSeason = await createReadySeasonFromAuction(srv1.baseUrl, completedAuc.id);
    sharedSeasonId = sharedSeason.id;

    // Checkpoint 2 (fixtures[0]): Match Preparation (TOSS)
    {
      const fPrep = sharedSeason.fixtures[0];
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${fPrep.id}/setup-control`, {
        method: 'POST',
        body: JSON.stringify({ controlMode: 'MANUAL_SINGLE_TEAM', controlledFranchise: fPrep.homeFranchise })
      });
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${fPrep.id}/selection`, {
        method: 'PUT',
        body: JSON.stringify({ autoSuggest: true, confirm: true })
      });
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${fPrep.id}/toss`, {
        method: 'POST',
        body: JSON.stringify({ forcedBit: 0 })
      });
    }

    // Helper to prepare a manual match on a specific fixture index
    const prepManualFixture = async (
      fixIdx: number,
      decision: 'BAT' | 'BOWL',
      autoBowler: boolean,
      autoBatter: boolean
    ) => {
      const f = sharedSeason.fixtures[fixIdx];
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${f.id}/setup-control`, {
        method: 'POST',
        body: JSON.stringify({
          controlMode: 'MANUAL_SINGLE_TEAM',
          controlledFranchise: f.homeFranchise,
          controlSettingsOverride: {
            manualControl: true,
            autoPlayingXI: false,
            autoBattingOrder: autoBatter,
            autoBowlingChanges: autoBowler,
            autoImpactPlayer: false,
            fullAutoMatch: false
          }
        })
      });
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${f.id}/selection`, {
        method: 'PUT',
        body: JSON.stringify({ autoSuggest: true, confirm: true })
      });
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${f.id}/toss`, {
        method: 'POST',
        body: JSON.stringify({ forcedBit: 0 })
      });
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${f.id}/toss-decision`, {
        method: 'POST',
        body: JSON.stringify({ decision })
      });
      const st = await reqJson<{ fixture: TournamentFixture }>(
        srv1.baseUrl,
        `/api/seasons/${sharedSeasonId}/matches/${f.id}/start-match`,
        { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
      );
      return st.json.fixture;
    };

    // Checkpoint 3 (fixtures[1]): First Innings LIVE
    {
      const f = await prepManualFixture(1, 'BAT', true, true);
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${f.id}/step`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'OVER' })
      });
    }

    // Checkpoint 4 (fixtures[2]): Innings Break
    {
      let fix = await prepManualFixture(2, 'BAT', true, true);
      while (fix.matchState?.phase !== 'INNINGS_BREAK') {
        const res = await reqJson<{ fixture: TournamentFixture }>(
          srv1.baseUrl,
          `/api/seasons/${sharedSeasonId}/matches/${fix.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'FAST', autoContinueInningsBreak: false }) }
        );
        fix = res.json.fixture;
      }
    }

    // Checkpoint 5 (fixtures[3]): Second Innings LIVE
    {
      let fix = await prepManualFixture(3, 'BAT', true, true);
      while (fix.matchState?.phase !== 'INNINGS_BREAK') {
        const res = await reqJson<{ fixture: TournamentFixture }>(
          srv1.baseUrl,
          `/api/seasons/${sharedSeasonId}/matches/${fix.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'FAST', autoContinueInningsBreak: false }) }
        );
        fix = res.json.fixture;
      }
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${fix.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ type: 'START_SECOND_INNINGS' })
      });
      await reqJson(srv1.baseUrl, `/api/seasons/${sharedSeasonId}/matches/${fix.id}/step`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'BALL' })
      });
    }

    // Checkpoint 6 (fixtures[4]): Pending Bowler (WAITING_BOWLER)
    {
      const f = await prepManualFixture(4, 'BOWL', false, false);
      assert.strictEqual(f.matchState?.phase, 'WAITING_BOWLER');
    }

    // Checkpoint 7 (fixtures[5]): Pending Next Batter (WAITING_NEXT_BATTER)
    {
      let fix = await prepManualFixture(5, 'BAT', false, false);
      for (let g = 0; g < 150 && fix.matchState?.phase !== 'WAITING_NEXT_BATTER'; g++) {
        const res = await reqJson<{ fixture: TournamentFixture }>(
          srv1.baseUrl,
          `/api/seasons/${sharedSeasonId}/matches/${fix.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'BALL' }) }
        );
        fix = res.json.fixture;
        if (fix.matchState?.phase === 'INNINGS_BREAK') break;
      }
      assert.strictEqual(fix.matchState?.phase, 'WAITING_NEXT_BATTER');
    }

    // Checkpoint 8 (fixtures[6]): Pending Impact Player (WAITING_IMPACT_PLAYER)
    {
      const fix = await prepManualFixture(6, 'BAT', true, true);
      const imp = await reqJson<{ fixture: TournamentFixture }>(
        srv1.baseUrl,
        `/api/seasons/${sharedSeasonId}/matches/${fix.id}/impact-window`,
        { method: 'POST', body: '{}' }
      );
      assert.strictEqual(imp.json.fixture.matchState?.phase, 'WAITING_IMPACT_PLAYER');
    }
  } finally {
    await srv1.stop();
  }

  // Boot fresh server process #2 with empty in-memory caches and verify all 8 checkpoints
  const srv2 = await startSubprocessServer(tempDataDir);
  try {
    const aGet = await reqJson<{ state: AuctionState }>(srv2.baseUrl, `/api/auctions/${auctionActiveId}`);
    assert.strictEqual(aGet.status, 200);
    assert.deepStrictEqual(aGet.json.state, auctionExpected, 'Checkpoint 1: Active auction mismatch after restart');

    const sGet = await reqJson<{ season: SeasonSnapshot }>(srv2.baseUrl, `/api/seasons/${sharedSeasonId}`);
    assert.strictEqual(sGet.status, 200);
    const fx = sGet.json.season.fixtures;

    assert.strictEqual(fx[0].preparation?.stage, 'TOSS', 'Checkpoint 2: Match Prep stage mismatch');

    assert.strictEqual(fx[1].matchState?.phase, 'LIVE', 'Checkpoint 3: First innings LIVE mismatch');
    assert.strictEqual(fx[1].matchState?.currentInningsIndex, 0);

    assert.strictEqual(fx[2].matchState?.phase, 'INNINGS_BREAK', 'Checkpoint 4: INNINGS_BREAK mismatch');

    assert.strictEqual(fx[3].matchState?.phase, 'LIVE', 'Checkpoint 5: Second innings LIVE mismatch');
    assert.strictEqual(fx[3].matchState?.currentInningsIndex, 1);

    assert.strictEqual(fx[4].matchState?.phase, 'WAITING_BOWLER', 'Checkpoint 6: WAITING_BOWLER mismatch');
    assert.strictEqual(fx[4].matchState?.pendingDecision?.type, 'SELECT_BOWLER');

    assert.strictEqual(fx[5].matchState?.phase, 'WAITING_NEXT_BATTER', 'Checkpoint 7: WAITING_NEXT_BATTER mismatch');
    assert.strictEqual(fx[5].matchState?.pendingDecision?.type, 'SELECT_NEXT_BATTER');

    assert.strictEqual(fx[6].matchState?.phase, 'WAITING_IMPACT_PLAYER', 'Checkpoint 8: WAITING_IMPACT_PLAYER mismatch');
    assert.strictEqual(fx[6].matchState?.pendingDecision?.type, 'IMPACT_PLAYER_DECISION');
  } finally {
    await srv2.stop();
  }

  console.log('   [PASS] Suite G complete: all 8 checkpoints recovered identically across server restart');
}

async function runSuiteH_DeletionAndRecalculation(baseUrl: string): Promise<void> {
  console.log('\n[Suite H] Match Deletion & Standings/Stats/Playoff Recalculation Tests...');

  const auc = await createAndCompleteAuction(baseUrl, 808080, 'Deletion & Recalc Test');
  let season = await createReadySeasonFromAuction(baseUrl, auc.id);

  // Play all 90 league + 4 playoff matches
  while (true) {
    const nextFix = season.fixtures.find((f) => f.status !== 'COMPLETED');
    if (!nextFix) break;
    const sim = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${season.id}/matches/${nextFix.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
    );
    assert.strictEqual(sim.status, 200);
    season = sim.json.season;
  }

  assert.strictEqual(season.fixtures.length, 94);
  assert.strictEqual(season.tournamentStage, 'COMPLETED');

  const leagueMatch1 = season.fixtures.find((f) => f.matchNumber === 1)!;
  const winnerBefore = leagueMatch1.result?.winner;
  const loserBefore = leagueMatch1.result?.loser;
  const standingsBefore = computeStandingsTable(season);
  const leadersBefore = computeTournamentLeaders(season);

  // Delete completed League Match #1
  const delRes = await reqJson<{ deleted: boolean; season: SeasonSnapshot; fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${season.id}/matches/${leagueMatch1.id}`,
    { method: 'DELETE' }
  );
  assert.strictEqual(delRes.status, 200);
  assert.strictEqual(delRes.json.deleted, true);

  const afterDel = delRes.json.season;
  const resetFix = afterDel.fixtures.find((f) => f.id === leagueMatch1.id)!;
  assert.strictEqual(resetFix.status, 'UPCOMING', 'Deleted fixture must revert to UPCOMING');
  assert.strictEqual(resetFix.result, null);
  assert.strictEqual(resetFix.matchState, null);
  assert.notStrictEqual(afterDel.tournamentStage, 'COMPLETED', 'Season must leave COMPLETED after league deletion');
  assert.strictEqual(afterDel.champion ?? null, null, 'Champion must clear when playoffs invalidated');

  const standingsAfter = computeStandingsTable(afterDel);
  if (winnerBefore && loserBefore) {
    const wBefore = standingsBefore.find((r) => r.franchiseCode === winnerBefore)!;
    const wAfter = standingsAfter.find((r) => r.franchiseCode === winnerBefore)!;
    const lBefore = standingsBefore.find((r) => r.franchiseCode === loserBefore)!;
    const lAfter = standingsAfter.find((r) => r.franchiseCode === loserBefore)!;
    assert.strictEqual(wAfter.played, wBefore.played - 1);
    assert.strictEqual(wAfter.won, wBefore.won - 1);
    assert.strictEqual(wAfter.points, wBefore.points - afterDel.tournamentConfig.pointsPerWin);
    assert.strictEqual(lAfter.played, lBefore.played - 1);
    assert.strictEqual(lAfter.lost, lBefore.lost - 1);
  }

  // Verify player stats decreased consistently after removing Match #1 + playoffs
  const leadersAfter = computeTournamentLeaders(afterDel);
  const totalRunsBefore = leadersBefore.topBatters.reduce((s, r) => s + r.runs, 0);
  const totalRunsAfter = leadersAfter.topBatters.reduce((s, r) => s + r.runs, 0);
  const totalWktsBefore = leadersBefore.topBowlers.reduce((s, r) => s + r.wickets, 0);
  const totalWktsAfter = leadersAfter.topBowlers.reduce((s, r) => s + r.wickets, 0);
  assert.ok(totalRunsAfter < totalRunsBefore, 'Tournament player batting stats must recalculate downward after deletion');
  assert.ok(totalWktsAfter < totalWktsBefore, 'Tournament player bowling stats must recalculate downward after deletion');

  // Verify playoff fixtures are no longer left as stale completed season artifacts
  const remainingPlayoffs = afterDel.fixtures.filter((f) => f.matchType && f.matchType !== 'LEAGUE');
  assert.strictEqual(
    remainingPlayoffs.length,
    0,
    'Playoff fixtures must reset/clear when league stage becomes incomplete'
  );

  // Replay Match #1 and finish regenerated playoffs to verify full recovery
  let recovered = afterDel;
  while (true) {
    const nextFix = recovered.fixtures.find((f) => f.status !== 'COMPLETED');
    if (!nextFix) break;
    const sim = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${season.id}/matches/${nextFix.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
    );
    assert.strictEqual(sim.status, 200);
    recovered = sim.json.season;
  }
  assert.strictEqual(recovered.fixtures.length, 94);
  assert.strictEqual(recovered.tournamentStage, 'COMPLETED');
  assert.ok(recovered.champion);

  console.log('   [PASS] Suite H complete: match deletion, NRR/points/stats recalc, playoff invalidation & replay');
}

async function main(): Promise<void> {
  const tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-phase6-'));
  process.env.IPL_DATA_DIR = tempDataDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  server.keepAliveTimeout = 65000;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    console.log(`=== PHASE 6 AUTOMATED FUNCTIONAL TEST SUITE ===`);
    console.log(`Isolated HTTP: ${baseUrl} | Storage: ${tempDataDir}`);

    await runSuiteA_AuctionFunctional(baseUrl, tempDataDir);
    await runSuiteB_PlayerPoolVerification(baseUrl, tempDataDir);
    await runSuiteC_SchedulingAndContinuity(baseUrl);
    await runSuiteD_MatchPrepValidation(baseUrl);
    await runSuiteE_FullCricketMatchEngine();
    await runSuiteF_ManualGameplay(baseUrl);
    await runSuiteG_RestartPersistence(tempDataDir);
    await runSuiteH_DeletionAndRecalculation(baseUrl);

    console.log('\n=== ALL PHASE 6 AUTOMATED BACKEND & ENGINE SUITES PASSED ===');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n[PHASE 6 TEST FAILURE]', err);
  process.exit(1);
});
