import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { SeasonSnapshot, TournamentFixture } from '../src/shared/types.ts';
import {
  computeStandingsTable,
  computeTournamentLeaders,
  recalculateAllSeasonStatsFromCompletedFixtures
} from '../src/engine/tournamentStatsEngine.ts';
import {
  listSavedSeasons,
  loadSeasonFromDisk,
  saveSeasonToDisk
} from '../src/server/persistence.ts';

async function reqJson<T = any>(
  baseUrl: string,
  route: string,
  init?: RequestInit
): Promise<{ status: number; ok: boolean; json: T; bytes: number }> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {})
    }
  });
  const text = await res.text();
  return {
    status: res.status,
    ok: res.ok,
    json: text ? (JSON.parse(text) as T) : ({} as T),
    bytes: Buffer.byteLength(text, 'utf8')
  };
}

async function runManualInteractiveMatch(
  baseUrl: string,
  seasonId: string,
  fixture: TournamentFixture,
  stopMidGameAndReload = false
): Promise<SeasonSnapshot> {
  const sc = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${seasonId}/matches/${fixture.id}/setup-control`,
    {
      method: 'POST',
      body: JSON.stringify({
        controlMode: 'MANUAL_SINGLE_TEAM',
        controlledFranchise: fixture.homeFranchise,
        controlSettingsOverride: {
          manualControl: true,
          autoPlayingXI: false,
          autoBattingOrder: true,
          autoBowlingChanges: true,
          autoImpactPlayer: true,
          fullAutoMatch: false
        }
      })
    }
  );
  assert.strictEqual(sc.status, 200, `setup-control failed on #${fixture.matchNumber}`);

  const sel = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${seasonId}/matches/${fixture.id}/selection`,
    {
      method: 'PUT',
      body: JSON.stringify({ autoSuggest: true, confirm: true })
    }
  );
  assert.strictEqual(sel.status, 200, `selection failed on #${fixture.matchNumber}`);

  const toss = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${seasonId}/matches/${fixture.id}/toss`,
    {
      method: 'POST',
      body: JSON.stringify({ forcedBit: 0 })
    }
  );
  assert.strictEqual(toss.status, 200, `toss failed on #${fixture.matchNumber}`);

  if (toss.json.fixture.preparation?.stage === 'TOSS') {
    const td = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${fixture.id}/toss-decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision: 'BAT' })
      }
    );
    assert.strictEqual(td.status, 200, `toss-decision failed on #${fixture.matchNumber}`);
  }

  const start = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${seasonId}/matches/${fixture.id}/start-match`,
    {
      method: 'POST',
      body: JSON.stringify({ simulateImmediately: false })
    }
  );
  assert.strictEqual(start.status, 200, `start-match failed on #${fixture.matchNumber}`);

  let curFix = start.json.fixture;
  let season = start.json.season;
  let steps = 0;

  // Step 1 ball + 2 overs, verify IN_PROGRESS persistence on disk if requested
  while (curFix.status !== 'COMPLETED' && steps < 120) {
    steps++;
    if (curFix.matchState?.phase === 'INNINGS_BREAK') {
      const dec = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
        baseUrl,
        `/api/seasons/${seasonId}/matches/${fixture.id}/decision`,
        { method: 'POST', body: JSON.stringify({ type: 'START_SECOND_INNINGS' }) }
      );
      assert.strictEqual(dec.status, 200);
      curFix = dec.json.fixture;
      season = dec.json.season;
      continue;
    }

    const pd = curFix.matchState?.pendingDecision;
    if (pd) {
      if (pd.type === 'IMPACT_PLAYER_DECISION') {
        const dec = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
          baseUrl,
          `/api/seasons/${seasonId}/matches/${fixture.id}/decision`,
          { method: 'POST', body: JSON.stringify({ type: 'IMPACT_PLAYER_DECISION', skipImpact: true }) }
        );
        assert.strictEqual(dec.status, 200);
        curFix = dec.json.fixture;
        season = dec.json.season;
        continue;
      }
      if (pd.eligiblePlayerIds.length > 0) {
        const dec = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
          baseUrl,
          `/api/seasons/${seasonId}/matches/${fixture.id}/decision`,
          {
            method: 'POST',
            body: JSON.stringify({
              type: pd.type,
              playerId: pd.eligiblePlayerIds[0]
            })
          }
        );
        assert.strictEqual(dec.status, 200);
        curFix = dec.json.fixture;
        season = dec.json.season;
        continue;
      }
    }

    const mode = steps <= 3 ? 'BALL' : steps <= 6 ? 'OVER' : 'FAST';
    const st = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${fixture.id}/step`,
      {
        method: 'POST',
        body: JSON.stringify({ mode, autoContinueInningsBreak: true })
      }
    );
    assert.strictEqual(st.status, 200, `step failed on #${fixture.matchNumber}`);
    curFix = st.json.fixture;
    season = st.json.season;

    if (stopMidGameAndReload && steps === 4 && curFix.status === 'IN_PROGRESS') {
      const diskMid = await loadSeasonFromDisk(seasonId);
      assert.ok(diskMid, 'In-progress season must exist on disk mid-match');
      const diskFix = diskMid.fixtures.find((f) => f.id === fixture.id);
      assert.strictEqual(diskFix?.status, 'IN_PROGRESS', 'Mid-match status must persist as IN_PROGRESS');
      assert.ok(diskFix?.matchState, 'Mid-match matchState must persist');
      assert.ok(
        diskFix.matchState.innings[0].deliveries.length > 0,
        'Live in-progress deliveries must be preserved until match completion'
      );
    }
  }

  assert.strictEqual(curFix.status, 'COMPLETED', `Manual match #${fixture.matchNumber} did not complete`);
  return season;
}

async function main() {
  const tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-94-test-'));
  process.env.IPL_DATA_DIR = tempDataDir;
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object', 'Ephemeral test server must bind');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    console.log(`[94-match test] Isolated server at ${baseUrl}, storage at ${tempDataDir}`);

    // Error status checks for ApiError differentiation (400 vs 404)
    const badIdRes = await reqJson(baseUrl, '/api/seasons/not-a-valid-uuid');
    assert.strictEqual(badIdRes.status, 400, 'Malformed season ID must return 400');
    const missingIdRes = await reqJson(baseUrl, `/api/seasons/${crypto.randomUUID()}`);
    assert.strictEqual(missingIdRes.status, 404, 'Missing valid UUID season must return 404');

    // 1. Create and complete isolated Mega Auction
    const createAuc = await reqJson(baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({
        config: {
          auctionName: 'Isolated 94-Match Endurance Test',
          mode: 'MEGA_AUCTION',
          userFranchise: 'CSK',
          startingPurseLakhs: 12000,
          maxSquadSize: 25,
          minSquadSize: 18,
          maxOverseas: 8,
          poolPreset: 'FULL',
          speed: 'FAST',
          activeVenueId: 'chepauk',
          venueImpactEnabled: true
        },
        seed: 778899
      })
    });
    assert.strictEqual(createAuc.status, 201, 'Create auction failed');
    const auctionId = createAuc.json.state.id as string;

    const accel = await reqJson(baseUrl, `/api/auctions/${auctionId}/accelerate`, {
      method: 'POST',
      body: '{}'
    });
    assert.strictEqual(accel.status, 200);
    assert.strictEqual(accel.json.state.phase, 'COMPLETED');

    // 2. Create SeasonSnapshot & verify all 10 auction squads retained verbatim
    const createSeason = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/from-auction/${auctionId}`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(createSeason.status, 201);
    const seasonId = createSeason.json.season.id;
    const expectedSquadSizes = Object.fromEntries(
      Object.entries(accel.json.state.franchises).map(([k, v]: [string, any]) => [k, v.squad.length])
    );

    const comp = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/resolve-compliance`,
      { method: 'POST', body: JSON.stringify({ mode: 'AUTO_RESOLVE' }) }
    );
    assert.strictEqual(comp.status, 200);
    for (const [code, team] of Object.entries(comp.json.season.franchises)) {
      assert.ok(team.squad.length >= expectedSquadSizes[code], `${code} lost auction players`);
    }

    // 3. Generate 90-match IPL double round-robin schedule
    const gen = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/generate-fixtures`,
      { method: 'POST', body: JSON.stringify({ forceReset: false }) }
    );
    assert.strictEqual(gen.status, 200);
    let season = gen.json.season;
    assert.strictEqual(season.fixtures.length, 90, 'Must generate 90 league fixtures');

    const checkpoints = new Set([10, 20, 30, 40, 45, 50, 60, 70, 80, 90, 91, 92, 93, 94]);
    let completed = 0;

    // 4. Play all 90 league + 4 playoff matches (94 total), mixing manual live matches & AI simulations
    while (true) {
      const nextFix = season.fixtures.find((f) => f.status !== 'COMPLETED');
      if (!nextFix) break;

      if (completed === 0 || completed === 44 || completed === 93) {
        season = await runManualInteractiveMatch(baseUrl, seasonId, nextFix, completed === 0);
      } else {
        const sim = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
          baseUrl,
          `/api/seasons/${seasonId}/matches/${nextFix.id}/start-match`,
          { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
        );
        assert.strictEqual(sim.status, 200, `Simulate failed at #${nextFix.matchNumber}`);
        season = sim.json.season;
      }

      completed++;

      if (checkpoints.has(completed)) {
        const getRes = await reqJson<{ season: SeasonSnapshot }>(baseUrl, `/api/seasons/${seasonId}`);
        assert.strictEqual(getRes.status, 200, `GET season failed at checkpoint ${completed}`);

        const listRes = await reqJson<{ seasons: any[] }>(baseUrl, '/api/seasons');
        assert.strictEqual(listRes.status, 200, `GET seasons list failed at checkpoint ${completed}`);
        const listed = listRes.json.seasons.find((s) => s.id === seasonId);
        assert.ok(listed, `Season missing from GET /api/seasons at checkpoint ${completed}`);
        assert.strictEqual(listed.completedFixtures, completed);

        const diskSeason = await loadSeasonFromDisk(seasonId);
        assert.ok(diskSeason, `Season missing on disk at checkpoint ${completed}`);
        assert.strictEqual(
          diskSeason.fixtures.filter((f) => f.status === 'COMPLETED').length,
          completed,
          `Disk fixture completed count mismatch at ${completed}`
        );

        const seasonsDirFiles = await fs.readdir(path.join(tempDataDir, 'seasons'));
        assert.strictEqual(
          seasonsDirFiles.filter((f) => f.endsWith('.tmp')).length,
          0,
          'Zero leftover .tmp files allowed after save'
        );

        const stat = await fs.stat(path.join(tempDataDir, 'seasons', `${seasonId}.json`));
        const sizeMB = stat.size / (1024 * 1024);
        assert.ok(sizeMB < 10, `Season file grew unexpectedly large at ${completed}: ${sizeMB.toFixed(2)} MB`);

        const standings = computeStandingsTable(diskSeason);
        const leaguePlayed = standings.reduce((acc, r) => acc + r.played, 0);
        const expectedLeaguePlayed = Math.min(completed, 90) * 2;
        assert.strictEqual(leaguePlayed, expectedLeaguePlayed, `Standings played sum mismatch at ${completed}`);

        const leaders = computeTournamentLeaders(diskSeason);
        assert.ok(leaders.topBatters[0]?.runs > 0, 'Orange Cap runs must be populated');
        assert.ok(leaders.topBowlers[0]?.wickets > 0, 'Purple Cap wickets must be populated');

        console.log(
          `[Checkpoint ${String(completed).padStart(2, '0')}] file=${sizeMB.toFixed(2)}MB, GET=${(
            getRes.bytes /
            1024 /
            1024
          ).toFixed(2)}MB, stage=${diskSeason.tournamentStage}, fixtures=${diskSeason.fixtures.length}, Orange=${leaders.topBatters[0].playerName} (${leaders.topBatters[0].runs}), Purple=${leaders.topBowlers[0].playerName} (${leaders.topBowlers[0].wickets})`
        );
      }

      // At Match 45 checkpoint: test delete-match + stats/NRR recalculation + replay + disk reload
      if (completed === 45) {
        const match20 = season.fixtures.find((f) => f.matchNumber === 20)!;
        const delRes = await reqJson<{ season: SeasonSnapshot }>(
          baseUrl,
          `/api/seasons/${seasonId}/matches/${match20.id}`,
          { method: 'DELETE' }
        );
        assert.strictEqual(delRes.status, 200, 'Delete match #20 at checkpoint 45 failed');
        assert.strictEqual(
          delRes.json.season.fixtures.filter((f) => f.status === 'COMPLETED').length,
          44
        );
        const standings44 = computeStandingsTable(delRes.json.season);
        assert.strictEqual(
          standings44.reduce((a, r) => a + r.played, 0),
          88,
          'Standings must recalculate cleanly after deleting match #20'
        );

        // Replay match #20 back to 45 completed
        const replay20 = await reqJson<{ season: SeasonSnapshot }>(
          baseUrl,
          `/api/seasons/${seasonId}/matches/${match20.id}/start-match`,
          { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
        );
        assert.strictEqual(replay20.status, 200);
        season = replay20.json.season;
        assert.strictEqual(
          season.fixtures.filter((f) => f.status === 'COMPLETED').length,
          45
        );
      }
    }

    // 5. Final 94-match completion assertions
    assert.strictEqual(completed, 94, 'Tournament must execute 90 league + 4 playoff = 94 matches');
    assert.strictEqual(season.fixtures.length, 94);
    assert.strictEqual(season.tournamentStage, 'COMPLETED');
    assert.ok(season.champion, 'Champion must be recorded');
    assert.ok(season.runnerUp, 'Runner-up must be recorded');

    const finalStandings = computeStandingsTable(season);
    for (const row of finalStandings) {
      assert.strictEqual(row.played, 18, `${row.franchiseCode} must have played 18 league matches`);
    }

    // 6. Verify deleting Final & Q2 invalidates downstream playoffs cleanly, then replays to completion
    const finalFix = season.fixtures.find((f) => f.matchType === 'FINAL')!;
    const delFinal = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${finalFix.id}`,
      { method: 'DELETE' }
    );
    assert.strictEqual(delFinal.status, 200);
    assert.strictEqual(delFinal.json.season.champion, null);
    assert.strictEqual(delFinal.json.season.tournamentStage, 'PLAYOFFS');

    const replayFinal = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${seasonId}/matches/${finalFix.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
    );
    assert.strictEqual(replayFinal.status, 200);
    assert.strictEqual(replayFinal.json.season.tournamentStage, 'COMPLETED');
    assert.ok(replayFinal.json.season.champion);

    // 7. True fresh-process restart verification (zero shared in-memory cache)
    const { spawnSync } = await import('node:child_process');
    const restartCheck = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '-e',
        `
        import assert from "node:assert";
        import http from "node:http";
        process.env.IPL_DATA_DIR = ${JSON.stringify(tempDataDir)};
        process.env.IPL_DISABLE_AUTO_LISTEN = "1";
        const { app } = await import("./server.ts");
        const srv = http.createServer(app);
        await new Promise((r) => srv.listen(0, "127.0.0.1", r));
        const port = srv.address().port;
        const listRes = await fetch(\`http://127.0.0.1:\${port}/api/seasons\`).then((r) => r.json());
        assert.strictEqual(listRes.seasons.length, 1);
        assert.strictEqual(listRes.seasons[0].completedFixtures, 94);
        const getRes = await fetch(\`http://127.0.0.1:\${port}/api/seasons/${seasonId}\`).then((r) => r.json());
        assert.strictEqual(getRes.season.fixtures.length, 94);
        assert.strictEqual(getRes.season.tournamentStage, "COMPLETED");
        assert.strictEqual(getRes.season.champion, ${JSON.stringify(replayFinal.json.season.champion)});
        srv.close();
        `
      ],
      { cwd: process.cwd(), encoding: 'utf8' }
    );
    assert.strictEqual(
      restartCheck.status,
      0,
      `Fresh subprocess server restart check failed: ${restartCheck.stderr}`
    );

    // 8. Verify sidecar missing/stale automatic heal + fresh load from disk
    await fs.unlink(path.join(tempDataDir, 'seasons', `${seasonId}.meta.json`));
    const listedHealed = await listSavedSeasons();
    assert.strictEqual(listedHealed.length, 1);
    assert.strictEqual(listedHealed[0].completedFixtures, 94);

    const freshSeason = await loadSeasonFromDisk(seasonId);
    assert.ok(freshSeason, 'Completed 94-match season must reload cleanly from disk');
    assert.strictEqual(freshSeason.fixtures.length, 94);
    assert.strictEqual(freshSeason.tournamentStage, 'COMPLETED');
    assert.strictEqual(freshSeason.champion, replayFinal.json.season.champion);

    // Verify recalculation from compacted fixtures produces identical batting/bowling/fielding totals
    const beforeRecalcLeaders = computeTournamentLeaders(freshSeason);
    recalculateAllSeasonStatsFromCompletedFixtures(freshSeason);
    const afterRecalcLeaders = computeTournamentLeaders(freshSeason);
    assert.strictEqual(
      beforeRecalcLeaders.topBatters[0].runs,
      afterRecalcLeaders.topBatters[0].runs,
      'Orange Cap runs must match after recalculation from compacted fixtures'
    );
    assert.strictEqual(
      beforeRecalcLeaders.mvpLeaders[0].mvpPoints,
      afterRecalcLeaders.mvpLeaders[0].mvpPoints,
      'MVP points (including fielding catches/runOuts/stumpings) must match after compaction'
    );

    // 9. Backward compatibility: legacy pretty-printed save loads and calculates cleanly
    const legacyId = crypto.randomUUID();
    const legacySeason: SeasonSnapshot = {
      ...freshSeason,
      id: legacyId
    };
    await fs.writeFile(
      path.join(tempDataDir, 'seasons', `${legacyId}.json`),
      JSON.stringify(legacySeason, null, 2),
      'utf8'
    );
    const loadedLegacy = await loadSeasonFromDisk(legacyId);
    assert.ok(loadedLegacy && loadedLegacy.fixtures.length === 94);
    const legacyList = await listSavedSeasons();
    assert.strictEqual(legacyList.length, 2, 'Legacy pretty-printed save without sidecar must appear in listSavedSeasons');

    console.log(
      `PASS: All 94 matches completed & verified across all checkpoints + subprocess restart (Champion: ${freshSeason.champion}, Runner-up: ${freshSeason.runnerUp})`
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDataDir, { recursive: true, force: true });
    delete process.env.IPL_DATA_DIR;
    delete process.env.IPL_DISABLE_AUTO_LISTEN;
  }
}

main().catch((err) => {
  console.error('94-MATCH TEST FAILED:', err);
  process.exit(1);
});
