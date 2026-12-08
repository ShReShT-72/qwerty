import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AuctionConfig, AuctionState, SeasonSnapshot } from '../src/shared/types.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import { computeStandingsTable } from '../src/engine/tournamentStatsEngine.ts';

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

function runSubprocess<T = void>(
  code: string,
  envOverrides: Record<string, string>
): Promise<{ code: number; stdout: string; stderr: string; data?: T }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
      cwd: process.cwd(),
      env: { ...process.env, IPL_DISABLE_AUTO_LISTEN: '1', ...envOverrides },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('exit', (exitCode) => {
      resolve({ code: exitCode ?? 1, stdout, stderr });
    });
  });
}

async function main() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-persist-backup-'));
  process.env.IPL_DATA_DIR = tempDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    console.log('1) Checking /api/health & fail-loud PERSISTENCE_BACKEND=firestore guard...');
    const health = await reqJson<{ ok: boolean; persistenceBackend: string }>(baseUrl, '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json.persistenceBackend, 'disk');

    // Verify PERSISTENCE_BACKEND=firestore NEVER silently falls back to .data/
    const fsGuardResult = await runSubprocess(
      `
      import http from 'node:http';
      import assert from 'node:assert';
      const { app } = await import('./server.ts');
      const srv = http.createServer(app);
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const { port } = srv.address();
      const base = 'http://127.0.0.1:' + port;
      const listRes = await fetch(base + '/api/auctions');
      assert.strictEqual(listRes.status, 500, 'Firestore backend without IAM/config must fail loudly with 500');
      const body = await listRes.json();
      assert.ok(String(body.error).includes('PERSISTENCE_BACKEND=firestore'));
      const createRes = await fetch(base + '/api/auctions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: { userFranchise: 'CSK' } })
      });
      assert.strictEqual(createRes.status, 400);
      await new Promise((r) => srv.close(r));
      process.exit(0);
    `,
      { IPL_DATA_DIR: tempDir, PERSISTENCE_BACKEND: 'firestore' }
    );
    assert.strictEqual(
      fsGuardResult.code,
      0,
      `Firestore fail-loud check failed: ${fsGuardResult.stderr}`
    );
    console.log('   [OK] PERSISTENCE_BACKEND=firestore fails loudly without silent disk fallback');

    console.log('2) Creating full auction, advancing set, accelerating to completion, and creating 94-fixture season...');
    const cfg: AuctionConfig = {
      ...getDefaultAuctionConfig('MEGA_AUCTION', 'MI'),
      auctionName: 'Persistence & Backup Suite',
      poolPreset: 'COMPACT',
      speed: 'FAST'
    };
    const created = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({ config: cfg, seed: 551199 })
    });
    assert.strictEqual(created.status, 201);
    const auctionId = created.json.state.id;

    // Resolve first set until SET_TRANSITION, verify restart recovery mid-auction
    let cur = created.json.state;
    for (let i = 0; i < 100 && cur.phase !== 'SET_TRANSITION'; i++) {
      cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/resolve-lot`, {
        method: 'POST',
        body: '{}'
      })).json.state;
      cur = (await reqJson<{ state: AuctionState }>(baseUrl, `/api/auctions/${auctionId}/next`, {
        method: 'POST',
        body: '{}'
      })).json.state;
    }
    assert.strictEqual(cur.phase, 'SET_TRANSITION');
    const preRestartTransitionId = cur.setTransition?.id;

    // Fresh backend subprocess verifies SET_TRANSITION recovery
    const midRestart = await runSubprocess(
      `
      import http from 'node:http';
      import assert from 'node:assert';
      const { app } = await import('./server.ts');
      const srv = http.createServer(app);
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const { port } = srv.address();
      const got = await (await fetch('http://127.0.0.1:' + port + '/api/auctions/${auctionId}')).json();
      assert.strictEqual(got.state.phase, 'SET_TRANSITION');
      assert.strictEqual(got.state.setTransition?.id, '${preRestartTransitionId}');
      await new Promise((r) => srv.close(r));
      process.exit(0);
    `,
      { IPL_DATA_DIR: tempDir }
    );
    assert.strictEqual(midRestart.code, 0, `Mid-auction restart failed: ${midRestart.stderr}`);

    // Accelerate auction and create season + 90 league fixtures
    await reqJson(baseUrl, `/api/auctions/${auctionId}/accelerate`, { method: 'POST', body: '{}' });
    const seasonRes = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/from-auction/${auctionId}`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(seasonRes.status, 201);
    const seasonId = seasonRes.json.season.id;
    await reqJson(baseUrl, `/api/seasons/${seasonId}/resolve-compliance`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
    });
    const genRes = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/generate-fixtures`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(genRes.json.season.fixtures.length, 90, 'Must generate 90 league fixtures');

    // Simulate first 3 matches and start Match 4 in manual mode with pending decision
    for (let i = 0; i < 3; i++) {
      const fId = genRes.json.season.fixtures[i].id;
      const sim = await reqJson<{ season: SeasonSnapshot }>(
        baseUrl,
        `/api/seasons/${seasonId}/matches/${fId}/start-match`,
        { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
      );
      assert.strictEqual(sim.status, 200);
    }

    const liveFixtureId = genRes.json.season.fixtures[3].id;
    const liveFixture = genRes.json.season.fixtures[3];
    await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${liveFixtureId}/setup-control`, {
      method: 'POST',
      body: JSON.stringify({
        controlMode: 'MANUAL_SINGLE_TEAM',
        controlledFranchise: liveFixture.homeFranchise
      })
    });
    await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${liveFixtureId}/selection`, {
      method: 'PUT',
      body: JSON.stringify({ autoSuggest: true, confirm: true })
    });
    await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${liveFixtureId}/toss`, {
      method: 'POST',
      body: JSON.stringify({ forcedBit: 0 })
    });
    let liveAfterPrep = (await reqJson<{ season: SeasonSnapshot }>(baseUrl, `/api/seasons/${seasonId}`)).json.season;
    const prepObj = liveAfterPrep.fixtures.find((f) => f.id === liveFixtureId)?.preparation;
    if (prepObj?.stage === 'TOSS') {
      await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${liveFixtureId}/toss-decision`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'BAT' })
      });
    }
    const startedLive = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${liveFixtureId}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
    );
    assert.strictEqual(startedLive.status, 200);

    // Step 1 over so live match state + deliveries exist mid-innings
    const stepped = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${liveFixtureId}/step`,
      { method: 'POST', body: JSON.stringify({ mode: 'OVER' }) }
    );
    assert.strictEqual(stepped.status, 200);
    const liveMatchBeforeRestart = stepped.json.season.fixtures.find(
      (f) => f.id === liveFixtureId
    )?.matchState;
    assert.ok(liveMatchBeforeRestart && liveMatchBeforeRestart.deliveryCounter > 0);

    // Restart backend subprocess and verify exact live match state
    const liveRestart = await runSubprocess(
      `
      import http from 'node:http';
      import assert from 'node:assert';
      const { app } = await import('./server.ts');
      const srv = http.createServer(app);
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const { port } = srv.address();
      const got = await (await fetch('http://127.0.0.1:' + port + '/api/seasons/${seasonId}')).json();
      const f = got.season.fixtures.find((x) => x.id === '${liveFixtureId}');
      assert.ok(f.matchState);
      assert.strictEqual(f.matchState.deliveryCounter, ${liveMatchBeforeRestart.deliveryCounter});
      assert.strictEqual(f.matchState.phase, '${liveMatchBeforeRestart.phase}');
      await new Promise((r) => srv.close(r));
      process.exit(0);
    `,
      { IPL_DATA_DIR: tempDir }
    );
    assert.strictEqual(liveRestart.code, 0, `Live match restart check failed: ${liveRestart.stderr}`);
    console.log('   [OK] Auction set transition & live match state recovered cleanly across backend restarts');

    console.log('3) Completing all 94 fixtures (90 league + 4 playoffs), testing export/import & match deletion...');
    // Finish remaining league + 4 playoff matches
    let loopSeason = stepped.json.season;
    while (true) {
      const nextF = loopSeason.fixtures.find((f) => f.status !== 'COMPLETED');
      if (!nextF) break;
      const s = await reqJson<{ season: SeasonSnapshot }>(
        baseUrl,
        `/api/seasons/${seasonId}/matches/${nextF.id}/start-match`,
        { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
      );
      assert.strictEqual(s.status, 200);
      loopSeason = s.json.season;
    }
    assert.strictEqual(loopSeason.fixtures.length, 94, 'Completed tournament must have 94 fixtures (90 + 4)');
    assert.strictEqual(loopSeason.tournamentStage, 'COMPLETED');
    assert.ok(loopSeason.champion, 'Champion must be crowned');

    // Export full Auction + full 94-match Season (~6+ MB!)
    const expAuction = await reqJson<{ format: string; kind: string; auction: AuctionState }>(
      baseUrl,
      `/api/auctions/${auctionId}/export`
    );
    assert.strictEqual(expAuction.status, 200);
    assert.strictEqual(expAuction.json.kind, 'AUCTION');

    const expSeason = await reqJson<{ format: string; kind: string; season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/export`
    );
    assert.strictEqual(expSeason.status, 200);
    assert.strictEqual(expSeason.json.kind, 'SEASON');
    assert.strictEqual(expSeason.json.season.fixtures.length, 94);

    // Reject invalid backup payloads with 400
    const badAucImport = await reqJson<{ error: string }>(baseUrl, '/api/auctions/import', {
      method: 'POST',
      body: JSON.stringify({ backup: { id: 'not-a-uuid' } })
    });
    assert.strictEqual(badAucImport.status, 400);

    const badSeasonImport = await reqJson<{ error: string }>(baseUrl, '/api/seasons/import', {
      method: 'POST',
      body: JSON.stringify({ backup: { id: seasonId, fixtures: 'corrupt' } })
    });
    assert.strictEqual(badSeasonImport.status, 400);

    // Reject overwrite when overwrite !== true (409)
    const conflictImport = await reqJson<{ conflictId: string }>(baseUrl, '/api/seasons/import', {
      method: 'POST',
      body: JSON.stringify({ backup: expSeason.json, overwrite: false })
    });
    assert.strictEqual(conflictImport.status, 409);

    // Delete from disk, then restore cleanly via import into an empty storage dir!
    await reqJson(baseUrl, `/api/auctions/${auctionId}`, { method: 'DELETE' });
    await reqJson(baseUrl, `/api/seasons/${seasonId}`, { method: 'DELETE' });

    const missingAfterDel = await reqJson(baseUrl, `/api/seasons/${seasonId}`);
    assert.strictEqual(missingAfterDel.status, 404);

    const impAuction = await reqJson<{ imported: boolean; state: AuctionState }>(
      baseUrl,
      '/api/auctions/import',
      { method: 'POST', body: JSON.stringify({ backup: expAuction.json }) }
    );
    assert.strictEqual(impAuction.status, 201);
    assert.strictEqual(impAuction.json.imported, true);
    assert.strictEqual(impAuction.json.state.soldPlayers.length, expAuction.json.auction.soldPlayers.length);

    const impSeason = await reqJson<{ imported: boolean; season: SeasonSnapshot }>(
      baseUrl,
      '/api/seasons/import',
      { method: 'POST', body: JSON.stringify({ backup: expSeason.json }) }
    );
    assert.strictEqual(impSeason.status, 201);
    assert.strictEqual(impSeason.json.imported, true);
    assert.strictEqual(impSeason.json.season.fixtures.length, 94);
    assert.strictEqual(impSeason.json.season.champion, loopSeason.champion);

    // Verify match deletion & recalculation still works cleanly on the restored 94-match season
    const delMatchRes = await reqJson<{ deleted: boolean; season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${genRes.json.season.fixtures[0].id}`,
      { method: 'DELETE' }
    );
    assert.strictEqual(delMatchRes.status, 200);
    assert.strictEqual(delMatchRes.json.deleted, true);
    const standingsAfterDel = computeStandingsTable(delMatchRes.json.season);
    assert.strictEqual(standingsAfterDel.length, 10);
    assert.strictEqual(
      delMatchRes.json.season.fixtures.filter((f) => f.matchType === 'LEAGUE' && f.status === 'COMPLETED').length,
      89
    );

    console.log('   [OK] Full 94-fixture export/import round-trip, validation, and post-restore match recalculation passed');
    console.log('PASS: All Persistence Backup & Recovery tests passed!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

void main().catch((err) => {
  console.error('FAIL: persistenceBackupAndRecovery test failed:', err);
  process.exit(1);
});
