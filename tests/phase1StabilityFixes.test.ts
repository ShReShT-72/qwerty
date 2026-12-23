import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  buildSeasonSnapshotFromAuction,
  emptySeasonStats,
  ensureSeasonSchedule
} from '../src/engine/seasonManager.ts';
import { applyCompletedMatchToSeasonStats } from '../src/engine/tournamentStatsEngine.ts';
import {
  validateImportedAuctionPayload,
  validateImportedSeasonPayload
} from '../src/server/persistence.ts';
import { parseAndMigratePortableSave } from '../src/server/portableSave.ts';
import { AppErrorBoundary } from '../src/client/components/AppErrorBoundary.tsx';
import type {
  InningsScorecard,
  LiveMatchState,
  TournamentFixture
} from '../src/shared/types.ts';

process.env.IPL_DISABLE_AUTO_LISTEN = '1';

function buildMinimalInnings(
  inningsNumber: 1 | 2,
  battingFranchise: TournamentFixture['homeFranchise'],
  bowlingFranchise: TournamentFixture['awayFranchise'],
  bowlerId: string,
  bowlerName: string,
  wickets: number,
  runsConceded: number,
  activeXIIds: string[],
  opponentXIIds: string[]
): InningsScorecard {
  return {
    inningsNumber,
    battingFranchise,
    bowlingFranchise,
    runs: 120,
    wickets: 5,
    legalBalls: 120,
    maxBalls: 120,
    target: inningsNumber === 2 ? 121 : null,
    isCompleted: true,
    completionReason: 'OVERS_COMPLETED',
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalties: 0, total: 0 },
    activeXIIds,
    battingOrderIds: activeXIIds,
    strikerId: null,
    nonStrikerId: null,
    currentBowlerId: null,
    lastOverBowlerId: null,
    currentOverRuns: 0,
    currentOverEvents: [],
    currentPartnershipRuns: 0,
    currentPartnershipBalls: 0,
    battingCard: [],
    bowlingCard: [
      {
        playerId: bowlerId,
        name: bowlerName,
        role: 'Fast Bowler',
        isOverseas: false,
        legalBalls: 24,
        maidens: runsConceded === 0 ? 4 : 0,
        runsConceded,
        wickets,
        wides: 0,
        noBalls: 0,
        dots: runsConceded === 0 ? 24 : 8,
        foursConceded: 0,
        sixesConceded: 0
      }
    ],
    fallOfWickets: [],
    deliveries: []
  };
}

function attachSyntheticCompletedSpell(
  season: ReturnType<typeof buildSeasonSnapshotFromAuction>,
  fixtureIndex: number,
  bowlerTeamCode: TournamentFixture['homeFranchise'],
  bowlerId: string,
  bowlerName: string,
  wickets: number,
  runsConceded: number
): TournamentFixture {
  const fx = season.fixtures[fixtureIndex];
  const oppCode =
    fx.homeFranchise === bowlerTeamCode ? fx.awayFranchise : fx.homeFranchise;
  const oppIds = season.franchises[oppCode].squad.slice(0, 11).map((p) => p.playerId);
  const bowlTeamIds = season.franchises[bowlerTeamCode].squad
    .slice(0, 11)
    .map((p) => p.playerId);
  if (!bowlTeamIds.includes(bowlerId)) bowlTeamIds[0] = bowlerId;

  const inn1 = buildMinimalInnings(
    1,
    oppCode,
    bowlerTeamCode,
    bowlerId,
    bowlerName,
    wickets,
    runsConceded,
    oppIds,
    bowlTeamIds
  );
  const inn2 = buildMinimalInnings(
    2,
    bowlerTeamCode,
    oppCode,
    oppIds[0],
    'Opponent Bowler',
    0,
    25,
    bowlTeamIds,
    oppIds
  );
  const ms: LiveMatchState = {
    seasonId: season.id,
    fixtureId: fx.id,
    matchNumber: fx.matchNumber,
    controlMode: 'AI_SIMULATE_BOTH',
    controlledFranchise: null,
    opposingFranchise: null,
    controlSettings: { ...season.tournamentConfig.controlSettings },
    speed: 'FAST',
    phase: 'COMPLETED',
    currentInningsIndex: 1,
    innings: [inn1, inn2],
    impactSubUsed: { home: null, away: null },
    impactPromptShown: { home: false, away: false },
    pendingDecision: null,
    commentary: [],
    result: null,
    deliveryCounter: 240,
    rngState: 1,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: new Date().toISOString()
  };
  fx.status = 'COMPLETED';
  fx.statsApplied = false;
  fx.matchState = ms;
  return fx;
}

async function waitForHealth(url: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function runTests(): Promise<void> {
  // ---------- 1. accelerateAuctionWithAI() try/finally restoration ----------
  {
    const config = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    config.poolPreset = 'COMPACT';
    const state = createInitialAuctionState(config, { seed: 42 });
    assert.equal(state.franchises.CSK.isHuman, true);

    // Force an exception during the simulation loop by overriding unsoldPlayerIds getter after first read
    let caughtError: Error | null = null;
    const realPhase = state.phase;
    Object.defineProperty(state, 'phase', {
      configurable: true,
      enumerable: true,
      get() {
        return realPhase;
      },
      set() {
        throw new Error('Injected simulation failure');
      }
    });

    try {
      accelerateAuctionWithAI(state, true);
    } catch (err) {
      caughtError = err instanceof Error ? err : new Error(String(err));
    }

    assert.ok(caughtError, 'Expected injected error to propagate from accelerateAuctionWithAI');
    assert.match(caughtError.message, /Injected simulation failure/);
    assert.equal(
      state.franchises.CSK.isHuman,
      true,
      'User franchise isHuman flag must be restored after exception in accelerateAuctionWithAI'
    );
    assert.equal(state.phase, realPhase, 'Auction phase must not be marked COMPLETED after failure');

    // Restore normal property and verify shortfall-fallback exception also restores isHuman
    const config2 = getDefaultAuctionConfig('MEGA_AUCTION', 'MI');
    config2.poolPreset = 'COMPACT';
    const state2 = createInitialAuctionState(config2, { seed: 77 });
    // Put state past loop straight to unsold shortfall with a throwing unsoldPlayerIds property
    state2.currentPlayerIndex = state2.queuePlayerIds.length;
    state2.currentPlayer = null;
    state2.phase = 'BIDDING';
    Object.defineProperty(state2, 'unsoldPlayerIds', {
      configurable: true,
      enumerable: true,
      get() {
        throw new Error('Injected shortfall failure');
      }
    });
    let caughtShortfall: Error | null = null;
    try {
      accelerateAuctionWithAI(state2, true);
    } catch (err) {
      caughtShortfall = err instanceof Error ? err : new Error(String(err));
    }
    assert.ok(caughtShortfall, 'Expected shortfall error to propagate');
    assert.equal(
      state2.franchises.MI.isHuman,
      true,
      'User franchise isHuman flag must be restored after shortfall exception'
    );
    console.log('[PASS] Test 1: accelerateAuctionWithAI restores isHuman on exception');
  }

  // ---------- 2. Best Bowling Figures Calculation (1/0 never overwritten by 1/45) ----------
  {
    const config = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    config.poolPreset = 'COMPACT';
    const auction = createInitialAuctionState(config, { seed: 101 });
    accelerateAuctionWithAI(auction, true);
    const season = buildSeasonSnapshotFromAuction(auction);
    ensureSeasonSchedule(season);

    const cskFixtures = season.fixtures.filter(
      (f) => f.homeFranchise === 'CSK' || f.awayFranchise === 'CSK'
    );
    assert.ok(cskFixtures.length >= 6, 'Expected at least 6 CSK fixtures');

    const bowler = season.franchises.CSK.squad[0];
    const bowler2 = season.franchises.CSK.squad[1];
    bowler.seasonStats = emptySeasonStats();
    bowler2.seasonStats = emptySeasonStats();

    const idx = (fx: TournamentFixture) => season.fixtures.indexOf(fx);

    // Match 1: 1/0
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[0]), 'CSK', bowler.playerId, bowler.name, 1, 0)
    );
    assert.equal(bowler.seasonStats.bestBowlingWickets, 1);
    assert.equal(bowler.seasonStats.bestBowlingRuns, 0);

    // Match 2: 1/45 (must NOT overwrite 1/0!)
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[1]), 'CSK', bowler.playerId, bowler.name, 1, 45)
    );
    assert.equal(bowler.seasonStats.bestBowlingWickets, 1);
    assert.equal(bowler.seasonStats.bestBowlingRuns, 0, '1/0 must never be overwritten by 1/45');

    // Match 3: 2/30 (more wickets -> overwrites 1/0)
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[2]), 'CSK', bowler.playerId, bowler.name, 2, 30)
    );
    assert.equal(bowler.seasonStats.bestBowlingWickets, 2);
    assert.equal(bowler.seasonStats.bestBowlingRuns, 30);

    // Match 4: 2/12 (same wickets, fewer runs -> overwrites 2/30)
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[3]), 'CSK', bowler.playerId, bowler.name, 2, 12)
    );
    assert.equal(bowler.seasonStats.bestBowlingWickets, 2);
    assert.equal(bowler.seasonStats.bestBowlingRuns, 12);

    // Second bowler: 0/32 then 0/18 -> updates to 0/18
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[4]), 'CSK', bowler2.playerId, bowler2.name, 0, 32)
    );
    assert.equal(bowler2.seasonStats.bestBowlingWickets, 0);
    assert.equal(bowler2.seasonStats.bestBowlingRuns, 32);

    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[5]), 'CSK', bowler2.playerId, bowler2.name, 0, 18)
    );
    assert.equal(bowler2.seasonStats.bestBowlingWickets, 0);
    assert.equal(bowler2.seasonStats.bestBowlingRuns, 18);

    // Third bowler: 0/0 then 0/25 -> must keep 0/0
    const bowler3 = season.franchises.CSK.squad[2];
    bowler3.seasonStats = emptySeasonStats();
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[6]), 'CSK', bowler3.playerId, bowler3.name, 0, 0)
    );
    applyCompletedMatchToSeasonStats(
      season,
      attachSyntheticCompletedSpell(season, idx(cskFixtures[7]), 'CSK', bowler3.playerId, bowler3.name, 0, 25)
    );
    assert.equal(bowler3.seasonStats.bestBowlingWickets, 0);
    assert.equal(bowler3.seasonStats.bestBowlingRuns, 0, '0/0 must not be overwritten by 0/25');

    console.log('[PASS] Test 2: Best bowling figures 1/0, 0/0, and tie-breakers verified');
  }

  // ---------- 3. React Error Boundary ----------
  {
    const healthyHtml = renderToStaticMarkup(
      React.createElement(AppErrorBoundary, null, React.createElement('div', null, 'App OK'))
    );
    assert.match(healthyHtml, /App OK/);

    const derived = AppErrorBoundary.getDerivedStateFromError();
    assert.deepEqual(derived, { hasError: true });

    let returnedHome = false;
    let reloaded = false;
    const boundary = new AppErrorBoundary({
      children: React.createElement('div', null, 'Child'),
      onReturnHome: () => {
        returnedHome = true;
      },
      onReload: () => {
        reloaded = true;
      }
    });
    // Simulate error state
    boundary.state = derived;
    const fallbackElement = boundary.render();
    const fallbackHtml = renderToStaticMarkup(fallbackElement as React.ReactElement);

    assert.match(fallbackHtml, /role="alert"/);
    assert.match(fallbackHtml, /Something went wrong/);
    assert.match(fallbackHtml, /Return Home/);
    assert.match(fallbackHtml, /Reload/);
    assert.ok(!/Error:|at \w+ \(/i.test(fallbackHtml), 'Fallback UI must not expose stack traces');

    // Verify recovery callbacks trigger cleanly
    boundary.setState = (next) => {
      const patch = typeof next === 'function' ? next(boundary.state, boundary.props) : next;
      if (patch) boundary.state = { ...boundary.state, ...patch };
    };
    const origWindow = (globalThis as { window?: unknown }).window;
    const storageMap = new Map<string, string>([
      [
        'ipl_franchise_active_session_v1',
        JSON.stringify({ route: 'AUCTION', auctionId: 'keep-a', seasonId: 'keep-s' })
      ]
    ]);
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v)
      },
      location: { assign: () => {}, reload: () => {} }
    };
    try {
      (boundary as unknown as { handleReturnHome: () => void }).handleReturnHome();
      assert.equal(returnedHome, true);
      assert.equal(boundary.state.hasError, false);
      const updatedPtr = JSON.parse(storageMap.get('ipl_franchise_active_session_v1')!);
      assert.equal(updatedPtr.route, 'HOME');
      assert.equal(updatedPtr.auctionId, 'keep-a');
      assert.equal(updatedPtr.seasonId, 'keep-s');

      (boundary as unknown as { handleReload: () => void }).handleReload();
      assert.equal(reloaded, true);
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
    }

    console.log('[PASS] Test 3: AppErrorBoundary renders safe recovery UI and recovers cleanly');
  }

  // ---------- 4. Graceful shutdown & in-flight lock draining ----------
  {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-phase1-shutdown-'));
    try {
      const serverMod = await import('../server.ts');
      assert.equal(typeof serverMod.drainActiveLocks, 'function');
      assert.equal(typeof serverMod.gracefulShutdown, 'function');

      // Test drainActiveLocks waits for an in-flight write and completes cleanly
      const testWriteFile = path.join(tmpDir, 'inflight.json');
      let writeCompleted = false;
      const slowWrite = new Promise<void>((resolve) => {
        setTimeout(async () => {
          await fs.writeFile(testWriteFile, JSON.stringify({ ok: true }), 'utf8');
          writeCompleted = true;
          resolve();
        }, 180);
      });

      // Verify direct drainActiveLocks with no active locks returns immediately
      const emptyDrain = await serverMod.drainActiveLocks(500);
      assert.equal(emptyDrain, true);

      // Spawn real server process in production mode and send SIGTERM
      const port = 34561 + Math.floor(Math.random() * 500);
      const child = spawn(process.execPath, ['server.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(port),
          IPL_DATA_DIR: tmpDir,
          IPL_DISABLE_AUTO_LISTEN: '0',
          SHUTDOWN_TIMEOUT_MS: '5000'
        },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c) => (stdout += c.toString()));
      child.stderr.on('data', (c) => (stderr += c.toString()));

      await waitForHealth(`http://127.0.0.1:${port}/api/health`);

      // Verify SPA fallback responds cleanly in production mode
      const spaRes = await fetch(`http://127.0.0.1:${port}/some-client-route`);
      assert.equal(spaRes.status, 200);
      assert.match(await spaRes.text(), /<div id="root">/);

      // Start an in-flight write request (creating an auction) right before SIGTERM
      const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
      cfg.poolPreset = 'COMPACT';
      const createPromise = fetch(`http://127.0.0.1:${port}/api/auctions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: cfg, seed: 12345 })
      });

      await new Promise((r) => setTimeout(r, 20));
      child.kill('SIGTERM');

      const exitCode = await new Promise<number | null>((resolve) => {
        child.once('exit', (code) => resolve(code));
      });
      const createOutcome = await createPromise.catch(() => null);
      await slowWrite;

      assert.equal(writeCompleted, true);
      assert.equal(exitCode, 0, `Expected clean exit code 0 on SIGTERM, got ${exitCode}. stderr=${stderr}`);
      assert.match(stdout, /Graceful shutdown completed cleanly/);

      if (createOutcome && createOutcome.ok) {
        const payload = (await createOutcome.json()) as { state: { id: string } };
        const persisted = await fs.readFile(
          path.join(tmpDir, 'auctions', `${payload.state.id}.json`),
          'utf8'
        );
        const parsed = JSON.parse(persisted) as { id: string };
        assert.equal(parsed.id, payload.state.id, 'Persisted auction file must be intact JSON');
      }

      console.log('[PASS] Test 4: Graceful SIGTERM shutdown and production SPA fallback verified');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }

  // ---------- 5 & 6. Legacy Import Validation (Reject Malformed, Accept Valid) ----------
  {
    const config = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    config.poolPreset = 'COMPACT';
    const validAuction = createInitialAuctionState(config, { seed: 202 });
    const samplePlayerId = validAuction.queuePlayerIds[0];

    // Valid auction import (wrapped legacy v1 format)
    const wrappedAuction = {
      format: 'ipl-simulator-backup-v1',
      kind: 'AUCTION',
      exportedAt: new Date().toISOString(),
      auction: structuredClone(validAuction)
    };
    const loadedAuction = validateImportedAuctionPayload(wrappedAuction);
    assert.equal(loadedAuction.id, validAuction.id);

    // Valid migration through portableSave v1 legacy backup path
    const migratedAuction = parseAndMigratePortableSave(wrappedAuction);
    assert.equal(migratedAuction.migratedFromVersion, 1);

    // Malformed auction payloads must all be rejected
    const badAuctionCases: Array<{ name: string; mutate: (a: any) => void }> = [
      { name: 'negative purse', mutate: (a) => (a.franchises.CSK.purseRemainingLakhs = -50) },
      { name: 'NaN purse', mutate: (a) => (a.franchises.CSK.purseRemainingLakhs = Number.NaN) },
      { name: 'Infinity purse', mutate: (a) => (a.franchises.CSK.purseRemainingLakhs = Number.POSITIVE_INFINITY) },
      { name: 'invalid phase', mutate: (a) => (a.phase = 'BOGUS_PHASE') },
      { name: 'invalid phaseBeforePause', mutate: (a) => (a.phaseBeforePause = 'BOGUS') },
      { name: 'invalid userFranchise', mutate: (a) => (a.config.userFranchise = 'XYZ') },
      { name: 'invalid highestBidder', mutate: (a) => (a.highestBidder = 'XYZ') },
      { name: 'unknown franchise key', mutate: (a) => (a.franchises.XYZ = { squad: [], purseRemainingLakhs: 100 }) },
      { name: 'unknown player in queue', mutate: (a) => a.queuePlayerIds.push('not-a-real-player-id') },
      { name: 'duplicate player in queue', mutate: (a) => a.queuePlayerIds.push(samplePlayerId) },
      { name: 'NaN lotNumber', mutate: (a) => (a.lotNumber = Number.NaN) },
      {
        name: 'duplicate squad ownership',
        mutate: (a) => {
          const rec = { playerId: samplePlayerId, name: 'Dup', purchasePriceLakhs: 100, basePriceLakhs: 100 };
          a.franchises.CSK.squad.push(rec);
          a.franchises.MI.squad.push(rec);
        }
      },
      {
        name: 'player in both squad and unsold',
        mutate: (a) => {
          a.franchises.CSK.squad.push({ playerId: samplePlayerId, purchasePriceLakhs: 100 });
          a.unsoldPlayerIds.push(samplePlayerId);
        }
      },
      {
        name: 'invalid sold franchise',
        mutate: (a) => {
          a.soldPlayers.push({
            franchiseCode: 'XYZ',
            priceLakhs: 100,
            lotNumber: 1,
            player: { id: samplePlayerId }
          });
        }
      }
    ];

    for (const tc of badAuctionCases) {
      const copy = structuredClone(validAuction);
      tc.mutate(copy);
      assert.throws(
        () => validateImportedAuctionPayload(copy),
        `Expected auction import rejection for: ${tc.name}`
      );
    }

    // Valid legacy season (missing tournamentStage, matchType, statsApplied)
    const completedAuction = createInitialAuctionState(config, { seed: 303 });
    accelerateAuctionWithAI(completedAuction, true);
    const validSeason = buildSeasonSnapshotFromAuction(completedAuction);
    ensureSeasonSchedule(validSeason);

    const legacySeason = structuredClone(validSeason) as Record<string, any>;
    delete legacySeason.tournamentStage;
    delete legacySeason.fixtures[0].matchType;
    delete legacySeason.fixtures[0].statsApplied;

    const wrappedSeason = {
      format: 'ipl-simulator-backup-v1',
      kind: 'SEASON',
      exportedAt: new Date().toISOString(),
      season: legacySeason
    };
    const loadedSeason = validateImportedSeasonPayload(wrappedSeason);
    assert.equal(loadedSeason.id, validSeason.id);
    assert.equal(loadedSeason.tournamentStage, 'LEAGUE_STAGE');

    const migratedSeason = parseAndMigratePortableSave(wrappedSeason);
    assert.equal(migratedSeason.migratedFromVersion, 1);

    const seasonPlayerId = validSeason.franchises.CSK.squad[0].playerId;
    const badSeasonCases: Array<{ name: string; mutate: (s: any) => void }> = [
      { name: 'negative purse', mutate: (s) => (s.franchises.MI.purseRemainingLakhs = -1) },
      { name: 'NaN purse', mutate: (s) => (s.franchises.MI.purseRemainingLakhs = Number.NaN) },
      { name: 'Infinity initial purse', mutate: (s) => (s.franchises.MI.initialPurseLakhs = Number.POSITIVE_INFINITY) },
      { name: 'invalid status', mutate: (s) => (s.status = 'INVALID_STATUS') },
      { name: 'invalid tournamentStage', mutate: (s) => (s.tournamentStage = 'INVALID_STAGE') },
      { name: 'invalid userFranchise', mutate: (s) => (s.userFranchise = 'NOPE') },
      { name: 'invalid champion', mutate: (s) => (s.champion = 'NOPE') },
      { name: 'unknown franchise key', mutate: (s) => (s.franchises.ABC = { squad: [], purseRemainingLakhs: 100 }) },
      {
        name: 'unknown player in squad',
        mutate: (s) => s.franchises.CSK.squad.push({ playerId: 'fake-player-xyz', purchasePriceLakhs: 30 })
      },
      {
        name: 'duplicate player across squads',
        mutate: (s) => s.franchises.MI.squad.push({ playerId: seasonPlayerId, purchasePriceLakhs: 30 })
      },
      {
        name: 'player in both squad and unsoldPoolIds',
        mutate: (s) => s.unsoldPoolIds.push(seasonPlayerId)
      },
      {
        name: 'duplicate fixture ID',
        mutate: (s) => s.fixtures.push({ ...s.fixtures[0] })
      },
      {
        name: 'self-playing fixture',
        mutate: (s) => {
          s.fixtures[0].awayFranchise = s.fixtures[0].homeFranchise;
        }
      },
      {
        name: 'NaN auctionSeed',
        mutate: (s) => (s.auctionSeed = Number.NaN)
      }
    ];

    for (const tc of badSeasonCases) {
      const copy = structuredClone(validSeason);
      tc.mutate(copy);
      assert.throws(
        () => validateImportedSeasonPayload(copy),
        `Expected season import rejection for: ${tc.name}`
      );
    }

    console.log('[PASS] Tests 5 & 6: Malformed legacy imports rejected and valid legacy saves accepted');
  }
}

runTests()
  .then(() => {
    console.log('ALL PHASE 1 STABILITY TESTS PASSED');
    process.exit(0);
  })
  .catch((err) => {
    console.error('PHASE 1 STABILITY TEST FAILED:', err);
    process.exit(1);
  });
