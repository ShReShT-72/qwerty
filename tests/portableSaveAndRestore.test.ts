import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {
  AuctionState,
  PortableGameSaveFile,
  PortableSavePreview,
  PortableSaveRestoreMode,
  SeasonSnapshot,
  TournamentFixture
} from '../src/shared/types.ts';
import {
  PLAYER_BY_ID,
  PLAYER_PROFILES,
  SET_ORDER,
  getHistoricalCatalogCandidates,
  normalizePlayerName
} from '../src/data/players.ts';
import { getDefaultAuctionConfig, getNextBidAmountLakhs } from '../src/engine/rules.ts';
import { computeStandingsTable, computeTournamentLeaders } from '../src/engine/tournamentStatsEngine.ts';
import {
  PORTABLE_CATALOG_VERSION,
  PORTABLE_SAVE_FORMAT,
  PORTABLE_SAVE_SCHEMA_VERSION,
  PRESERVED_HISTORICAL_PLAYER_PREFIX,
  computePortableSaveChecksum,
  generatePortableSaveFilename
} from '../src/server/portableSave.ts';
import {
  computeGameStateFingerprint,
  mapPortableRouteString,
  triggerPortableSaveFileDownload
} from '../src/client/portableSaveClient.ts';

interface HttpJsonResult<T = any> {
  status: number;
  ok: boolean;
  headers: Headers;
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
    headers: res.headers,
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
        console.log('PORTABLE_TEST_READY:' + a.port);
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
      const match = /PORTABLE_TEST_READY:(\d+)/.exec(stdout);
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

async function exportPortableSave(
  baseUrl: string,
  params: {
    auctionId?: string | null;
    seasonId?: string | null;
    activeFixtureId?: string | null;
    activeRouteHint?: string | null;
  }
): Promise<{ filename: string; save: PortableGameSaveFile }> {
  const res = await reqJson<{ filename: string; save: PortableGameSaveFile }>(
    baseUrl,
    '/api/portable-saves/export',
    {
      method: 'POST',
      body: JSON.stringify(params)
    }
  );
  assert.strictEqual(res.status, 200, `Export portable save failed: ${res.text}`);
  assert.ok(res.json.filename.endsWith('.iplgame.json'));
  assert.strictEqual(res.json.save.metadata.format, PORTABLE_SAVE_FORMAT);
  assert.strictEqual(res.json.save.metadata.schemaVersion, PORTABLE_SAVE_SCHEMA_VERSION);
  assert.strictEqual(res.json.save.metadata.catalogVersion, PORTABLE_CATALOG_VERSION);
  assert.ok(res.json.save.playerCatalog.totalPlayers >= 510);
  return res.json;
}

async function previewAndRestoreSave(
  baseUrl: string,
  savePayload: unknown,
  mode: PortableSaveRestoreMode = 'NEW_GAME',
  confirmReplace = false
): Promise<{
  preview: PortableSavePreview;
  restore: {
    restored: boolean;
    mode: PortableSaveRestoreMode;
    replacedExisting: boolean;
    migratedFromVersion: number | null;
    migrationNotes: string[];
    auction: AuctionState | null;
    season: SeasonSnapshot | null;
    activeFixtureId: string | null;
    stage: string;
    stageLabel: string;
    recommendedRoute: string;
  };
}> {
  const prevRes = await reqJson<{ preview: PortableSavePreview; normalizedSave: PortableGameSaveFile }>(
    baseUrl,
    '/api/portable-saves/preview',
    {
      method: 'POST',
      body: JSON.stringify({ save: savePayload })
    }
  );
  assert.strictEqual(prevRes.status, 200, `Preview failed: ${prevRes.text}`);
  assert.strictEqual(prevRes.json.preview.valid, true);

  const restRes = await reqJson(baseUrl, '/api/portable-saves/restore', {
    method: 'POST',
    body: JSON.stringify({ save: savePayload, mode, confirmReplace })
  });
  assert.strictEqual(restRes.status, 201, `Restore failed: ${restRes.text}`);
  assert.strictEqual(restRes.json.restored, true);
  return { preview: prevRes.json.preview, restore: restRes.json };
}

async function createCompletedAuction(
  baseUrl: string,
  seed: number,
  name: string,
  preset: 'FULL' | 'COMPACT' = 'FULL'
): Promise<AuctionState> {
  const created = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
    method: 'POST',
    body: JSON.stringify({
      config: {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
        auctionName: name,
        speed: 'FAST',
        poolPreset: preset
      },
      seed
    })
  });
  assert.strictEqual(created.status, 201);
  const accel = await reqJson<{ state: AuctionState }>(
    baseUrl,
    `/api/auctions/${created.json.state.id}/accelerate`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(accel.status, 200);
  assert.strictEqual(accel.json.state.phase, 'COMPLETED');
  return accel.json.state;
}

async function createScheduledSeasonFromAuction(
  baseUrl: string,
  auctionId: string,
  tournamentName: string
): Promise<SeasonSnapshot> {
  const created = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/from-auction/${auctionId}`,
    { method: 'POST', body: '{}' }
  );
  assert.ok(created.status === 200 || created.status === 201);
  const seasonId = created.json.season.id;
  const resolved = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${seasonId}/resolve-compliance`,
    { method: 'POST', body: JSON.stringify({ mode: 'AUTO_RESOLVE' }) }
  );
  assert.strictEqual(resolved.status, 200);
  const patched = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${seasonId}/config`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        tournamentConfig: { tournamentName, impactPlayerEnabled: true },
        finalizeSetup: true
      })
    }
  );
  assert.strictEqual(patched.status, 200);
  const gen = await reqJson<{ season: SeasonSnapshot }>(
    baseUrl,
    `/api/seasons/${seasonId}/generate-fixtures`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(gen.status, 200);
  assert.strictEqual(gen.json.season.fixtures.length, 90);
  return gen.json.season;
}

async function setupManualFixtureAndStart(
  baseUrl: string,
  seasonId: string,
  fixture: TournamentFixture,
  opts: {
    tossDecision: 'BAT' | 'BOWL';
    autoBattingOrder: boolean;
    autoBowlingChanges: boolean;
    autoImpactPlayer: boolean;
  }
): Promise<TournamentFixture> {
  const setupRes = await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${fixture.id}/setup-control`, {
    method: 'POST',
    body: JSON.stringify({
      controlMode: 'MANUAL_SINGLE_TEAM',
      controlledFranchise: fixture.homeFranchise,
      controlSettingsOverride: {
        manualControl: true,
        autoPlayingXI: true,
        autoBattingOrder: opts.autoBattingOrder,
        autoBowlingChanges: opts.autoBowlingChanges,
        autoImpactPlayer: opts.autoImpactPlayer,
        fullAutoMatch: false
      }
    })
  });
  assert.strictEqual(setupRes.status, 200, setupRes.text);

  const selRes = await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${fixture.id}/selection`, {
    method: 'PUT',
    body: JSON.stringify({ autoSuggest: true, confirm: true })
  });
  assert.strictEqual(selRes.status, 200, selRes.text);

  const tossRes = await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${fixture.id}/toss`, {
    method: 'POST',
    body: JSON.stringify({ forcedBit: 0 })
  });
  assert.strictEqual(tossRes.status, 200, tossRes.text);

  const decRes = await reqJson(baseUrl, `/api/seasons/${seasonId}/matches/${fixture.id}/toss-decision`, {
    method: 'POST',
    body: JSON.stringify({ decision: opts.tossDecision })
  });
  assert.strictEqual(decRes.status, 200, decRes.text);

  const startRes = await reqJson<{ fixture: TournamentFixture }>(
    baseUrl,
    `/api/seasons/${seasonId}/matches/${fixture.id}/start-match`,
    { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
  );
  assert.strictEqual(startRes.status, 200, startRes.text);
  return startRes.json.fixture;
}

async function main(): Promise<void> {
  const mainDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-portable-save-main-'));
  const secondaryDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-portable-save-clean-'));
  const srvMain = await startSubprocessServer(mainDataDir);
  const srvClean = await startSubprocessServer(secondaryDataDir);

  try {
    console.log('=== PORTABLE GAME SAVE FILES & RESTORE: 25-SCENARIO END-TO-END SUITE ===');

    // -------------------------------------------------------------------------
    // SCENARIOS 1-5: AUCTION LIFECYCLE STAGES
    // -------------------------------------------------------------------------
    console.log('\n[1-5] Testing Auction stage saves (PAUSED, GOING_ONCE, SOLD, SET_TRANSITION, COMPLETED)...');

    // Create interactive auction & enter BIDDING -> place human bid -> pause (Scenario 1)
    const auc1Create = await reqJson<{ state: AuctionState }>(srvMain.baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({
        config: {
          ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
          auctionName: 'Portable Auction Stages',
          poolPreset: 'COMPACT',
          speed: 'FAST'
        },
        seed: 707001
      })
    });
    assert.strictEqual(auc1Create.status, 201);
    let aState = auc1Create.json.state;
    aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/next`, {
      method: 'POST',
      body: '{}'
    })).json.state;
    const bidAmt = getNextBidAmountLakhs(
      aState.currentBidLakhs,
      aState.currentPlayer!.eligibility.basePriceLakhs,
      aState.hasActiveBid
    );
    aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/bid`, {
      method: 'POST',
      body: JSON.stringify({ franchiseCode: 'CSK', bidAmountLakhs: bidAmt })
    })).json.state;

    // Scenario 1: Save mid-auction while PAUSED -> restore into clean server -> stays PAUSED, resume + tick works
    const pausedRes = await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/pause`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'PAUSE' })
    });
    assert.strictEqual(pausedRes.status, 200);
    assert.strictEqual(pausedRes.json.state.phase, 'PAUSED');
    const save1 = await exportPortableSave(srvMain.baseUrl, { auctionId: aState.id, activeRouteHint: 'AUCTION' });
    assert.strictEqual(save1.save.metadata.stage, 'AUCTION_PAUSED');
    const r1 = await previewAndRestoreSave(srvClean.baseUrl, save1.save, 'NEW_GAME');
    assert.strictEqual(r1.restore.recommendedRoute, 'AUCTION');
    assert.strictEqual(r1.restore.auction?.phase, 'PAUSED');
    assert.strictEqual(r1.restore.auction?.highestBidder, 'CSK');
    assert.strictEqual(r1.restore.auction?.currentBidLakhs, bidAmt);
    const resumed1 = await reqJson<{ state: AuctionState }>(
      srvClean.baseUrl,
      `/api/auctions/${r1.restore.auction!.id}/pause`,
      { method: 'POST', body: JSON.stringify({ mode: 'RESUME' }) }
    );
    assert.strictEqual(resumed1.status, 200);
    assert.strictEqual(resumed1.json.state.phase, pausedRes.json.state.phaseBeforePause);

    // Scenario 2: Save mid-bid during GOING_ONCE -> restore -> exact countdown/bid preserved -> ticks to SOLD
    aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/pause`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'RESUME' })
    })).json.state;
    for (let i = 0; i < 150 && aState.phase !== 'GOING_ONCE' && aState.phase !== 'SOLD'; i++) {
      aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/tick`, {
        method: 'POST',
        body: JSON.stringify({ elapsedSeconds: 1 })
      })).json.state;
    }
    assert.strictEqual(aState.phase, 'GOING_ONCE', 'Expected lot to reach GOING_ONCE');
    const save2 = await exportPortableSave(srvMain.baseUrl, { auctionId: aState.id, activeRouteHint: 'AUCTION' });
    const r2 = await previewAndRestoreSave(srvClean.baseUrl, save2.save, 'NEW_GAME');
    assert.strictEqual(r2.restore.auction?.phase, 'GOING_ONCE');
    assert.strictEqual(r2.restore.auction?.countdownSeconds, aState.countdownSeconds);
    assert.strictEqual(r2.restore.auction?.currentBidLakhs, aState.currentBidLakhs);
    assert.strictEqual(r2.restore.auction?.highestBidder, aState.highestBidder);
    let r2Cur = r2.restore.auction!;
    for (let i = 0; i < 20 && r2Cur.phase !== 'SOLD'; i++) {
      r2Cur = (await reqJson<{ state: AuctionState }>(srvClean.baseUrl, `/api/auctions/${r2Cur.id}/tick`, {
        method: 'POST',
        body: JSON.stringify({ elapsedSeconds: 1 })
      })).json.state;
    }
    assert.strictEqual(r2Cur.phase, 'SOLD', 'Restored GOING_ONCE lot must advance cleanly to SOLD');

    // Scenario 3: Save while lot is SOLD -> restore -> advance next lot works cleanly
    while (aState.phase !== 'SOLD' && aState.phase !== 'UNSOLD') {
      aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/tick`, {
        method: 'POST',
        body: JSON.stringify({ elapsedSeconds: 2 })
      })).json.state;
    }
    assert.strictEqual(aState.phase, 'SOLD');
    const lotWhenSold = aState.lotNumber;
    const save3 = await exportPortableSave(srvMain.baseUrl, { auctionId: aState.id, activeRouteHint: 'AUCTION' });
    const r3 = await previewAndRestoreSave(srvClean.baseUrl, save3.save, 'NEW_GAME');
    assert.strictEqual(r3.restore.auction?.phase, 'SOLD');
    assert.strictEqual(r3.restore.auction?.soldPlayers.length, aState.soldPlayers.length);
    const nextAfterSold = await reqJson<{ state: AuctionState }>(
      srvClean.baseUrl,
      `/api/auctions/${r3.restore.auction!.id}/next`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(nextAfterSold.status, 200);
    assert.strictEqual(nextAfterSold.json.state.lotNumber, lotWhenSold + 1);

    // Scenario 4: Save during SET_TRANSITION -> restore -> continue-set advances into next set
    for (let i = 0; i < 60 && aState.phase !== 'SET_TRANSITION'; i++) {
      aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/resolve-lot`, {
        method: 'POST',
        body: '{}'
      })).json.state;
      if (aState.phase === 'SET_TRANSITION') break;
      aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/next`, {
        method: 'POST',
        body: '{}'
      })).json.state;
    }
    assert.strictEqual(aState.phase, 'SET_TRANSITION');
    const save4 = await exportPortableSave(srvMain.baseUrl, { auctionId: aState.id, activeRouteHint: 'AUCTION' });
    assert.strictEqual(save4.save.metadata.stage, 'AUCTION_SET_TRANSITION');
    const r4 = await previewAndRestoreSave(srvClean.baseUrl, save4.save, 'NEW_GAME');
    assert.strictEqual(r4.restore.auction?.phase, 'SET_TRANSITION');
    assert.strictEqual(r4.restore.auction?.setTransition?.completedSetName, aState.setTransition?.completedSetName);
    const contSet = await reqJson<{ state: AuctionState }>(
      srvClean.baseUrl,
      `/api/auctions/${r4.restore.auction!.id}/continue-set`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(contSet.status, 200);
    assert.notStrictEqual(contSet.json.state.phase, 'SET_TRANSITION');

    // Scenario 5: Save immediately after auction completion -> restore -> create SeasonSnapshot works cleanly
    aState = (await reqJson<{ state: AuctionState }>(srvMain.baseUrl, `/api/auctions/${aState.id}/accelerate`, {
      method: 'POST',
      body: '{}'
    })).json.state;
    assert.strictEqual(aState.phase, 'COMPLETED');
    const save5 = await exportPortableSave(srvMain.baseUrl, { auctionId: aState.id, activeRouteHint: 'RESULTS' });
    assert.strictEqual(save5.save.metadata.stage, 'AUCTION_COMPLETED');
    const r5 = await previewAndRestoreSave(srvClean.baseUrl, save5.save, 'NEW_GAME');
    assert.strictEqual(r5.restore.auction?.phase, 'COMPLETED');
    const seasonFromRestored = await reqJson<{ season: SeasonSnapshot }>(
      srvClean.baseUrl,
      `/api/seasons/from-auction/${r5.restore.auction!.id}`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(seasonFromRestored.status, 201);
    assert.strictEqual(seasonFromRestored.json.season.sourceAuctionId, r5.restore.auction!.id);
    console.log('   [OK] Scenarios 1-5 passed.');

    // -------------------------------------------------------------------------
    // SCENARIOS 6-9: TOURNAMENT SETUP, MID-SEASON, 45 MATCHES & 94-MATCH PLAYOFFS
    // -------------------------------------------------------------------------
    console.log('\n[6-9] Testing Tournament lifecycle saves (Setup, 20 Matches, 45 Matches, 90->94 Playoffs)...');

    // Scenario 6: Save after tournament setup (no fixtures yet) -> restore -> generate 90 fixtures succeeds
    const auc6 = await createCompletedAuction(srvMain.baseUrl, 707006, 'Tournament Setup Save');
    const seasonCreated6 = (
      await reqJson<{ season: SeasonSnapshot }>(srvMain.baseUrl, `/api/seasons/from-auction/${auc6.id}`, {
        method: 'POST',
        body: '{}'
      })
    ).json.season;
    await reqJson(srvMain.baseUrl, `/api/seasons/${seasonCreated6.id}/resolve-compliance`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
    });
    const setupPatched6 = (
      await reqJson<{ season: SeasonSnapshot }>(srvMain.baseUrl, `/api/seasons/${seasonCreated6.id}/config`, {
        method: 'PATCH',
        body: JSON.stringify({
          tournamentConfig: { tournamentName: 'Portable IPL 2026', pointsPerWin: 2 },
          finalizeSetup: true
        })
      })
    ).json.season;
    assert.strictEqual(setupPatched6.status, 'TOURNAMENT_SETUP_READY');
    const save6 = await exportPortableSave(srvMain.baseUrl, {
      auctionId: auc6.id,
      seasonId: setupPatched6.id,
      activeRouteHint: 'TOURNAMENT_SETUP'
    });
    assert.strictEqual(save6.save.metadata.stage, 'TOURNAMENT_SETUP');
    const r6 = await previewAndRestoreSave(srvClean.baseUrl, save6.save, 'NEW_GAME');
    assert.strictEqual(r6.restore.recommendedRoute, 'TOURNAMENT_SETUP');
    assert.strictEqual(r6.restore.season?.tournamentConfig.tournamentName, 'Portable IPL 2026');
    const genAfter6 = await reqJson<{ season: SeasonSnapshot }>(
      srvClean.baseUrl,
      `/api/seasons/${r6.restore.season!.id}/generate-fixtures`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(genAfter6.status, 200, `generate-fixtures failed: ${genAfter6.text}`);
    assert.strictEqual(genAfter6.json.season.fixtures.length, 90);

    // Scenario 7: Simulate 20 matches -> save -> restore -> simulate match 21 updates standings/caps cleanly
    let s7 = genAfter6.json.season;
    for (let i = 0; i < 20; i++) {
      s7 = (
        await reqJson<{ season: SeasonSnapshot }>(
          srvClean.baseUrl,
          `/api/seasons/${s7.id}/matches/${s7.fixtures[i].id}/start-match`,
          { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
        )
      ).json.season;
    }
    const save7 = await exportPortableSave(srvClean.baseUrl, { seasonId: s7.id, activeRouteHint: 'TOURNAMENT' });
    assert.strictEqual(save7.save.derivedStats?.completedFixturesCount, 20);
    const r7 = await previewAndRestoreSave(srvMain.baseUrl, save7.save, 'NEW_GAME');
    assert.strictEqual(r7.restore.recommendedRoute, 'TOURNAMENT');
    assert.deepStrictEqual(
      computeStandingsTable(r7.restore.season!),
      computeStandingsTable(s7),
      'Standings after 20 matches must match exactly'
    );
    const sim21 = await reqJson<{ season: SeasonSnapshot }>(
      srvMain.baseUrl,
      `/api/seasons/${r7.restore.season!.id}/matches/${r7.restore.season!.fixtures[20].id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
    );
    assert.strictEqual(sim21.status, 200);
    assert.strictEqual(
      sim21.json.season.fixtures.filter((f) => f.status === 'COMPLETED').length,
      21
    );

    // Scenario 8: Continue to 45 matches -> save -> restore -> finish remaining league matches up to 90
    let s8 = sim21.json.season;
    for (let i = 21; i < 45; i++) {
      s8 = (
        await reqJson<{ season: SeasonSnapshot }>(
          srvMain.baseUrl,
          `/api/seasons/${s8.id}/matches/${s8.fixtures[i].id}/start-match`,
          { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
        )
      ).json.season;
    }
    const save8 = await exportPortableSave(srvMain.baseUrl, { seasonId: s8.id, activeRouteHint: 'TOURNAMENT' });
    const r8 = await previewAndRestoreSave(srvClean.baseUrl, save8.save, 'NEW_GAME');
    let s8Restored = r8.restore.season!;
    assert.strictEqual(s8Restored.fixtures.filter((f) => f.status === 'COMPLETED').length, 45);
    for (let i = 45; i < 90; i++) {
      s8Restored = (
        await reqJson<{ season: SeasonSnapshot }>(
          srvClean.baseUrl,
          `/api/seasons/${s8Restored.id}/matches/${s8Restored.fixtures[i].id}/start-match`,
          { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
        )
      ).json.season;
    }
    assert.strictEqual(s8Restored.fixtures.length, 92, '90 completed league matches must unlock Q1 and EL');

    // Scenario 9: Save right at Playoffs start (90 completed, Q1 + EL generated) -> restore -> complete Q1/EL/Q2/FINAL -> champion crowned
    const save9 = await exportPortableSave(srvClean.baseUrl, { seasonId: s8Restored.id, activeRouteHint: 'STANDINGS' });
    const r9 = await previewAndRestoreSave(srvMain.baseUrl, save9.save, 'NEW_GAME');
    let s9 = r9.restore.season!;
    assert.strictEqual(s9.tournamentStage, 'PLAYOFFS');
    while (true) {
      const nextF = s9.fixtures.find((f) => f.status !== 'COMPLETED');
      if (!nextF) break;
      s9 = (
        await reqJson<{ season: SeasonSnapshot }>(
          srvMain.baseUrl,
          `/api/seasons/${s9.id}/matches/${nextF.id}/start-match`,
          { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
        )
      ).json.season;
    }
    assert.strictEqual(s9.fixtures.length, 94);
    assert.strictEqual(s9.tournamentStage, 'COMPLETED');
    assert.ok(s9.champion, 'Completed restored playoff bracket must crown a champion');
    console.log('   [OK] Scenarios 6-9 passed.');

    // -------------------------------------------------------------------------
    // SCENARIOS 10-18: ALL LIVE MATCH STAGES & DECISIONS + SCORECARD + DELETE
    // -------------------------------------------------------------------------
    console.log('\n[10-18] Testing Match Prep, Toss, Ready, Innings 1/2, Break, Batter/Bowler/Impact & Scorecard...');

    const aucMatch = await createCompletedAuction(srvMain.baseUrl, 707010, 'Live Match Saves Auction');
    const seasonMatch = await createScheduledSeasonFromAuction(srvMain.baseUrl, aucMatch.id, 'Live Match Saves Season');

    // Scenario 10: Save after Playing XI confirmation / before Toss
    const fx10 = seasonMatch.fixtures[0];
    await reqJson(srvMain.baseUrl, `/api/seasons/${seasonMatch.id}/matches/${fx10.id}/setup-control`, {
      method: 'POST',
      body: JSON.stringify({
        controlMode: 'MANUAL_SINGLE_TEAM',
        controlledFranchise: fx10.homeFranchise,
        controlSettingsOverride: {
          manualControl: true,
          autoPlayingXI: true,
          autoBattingOrder: true,
          autoBowlingChanges: true,
          autoImpactPlayer: true,
          fullAutoMatch: false
        }
      })
    });
    await reqJson(srvMain.baseUrl, `/api/seasons/${seasonMatch.id}/matches/${fx10.id}/selection`, {
      method: 'PUT',
      body: JSON.stringify({ autoSuggest: true, confirm: true })
    });
    const save10 = await exportPortableSave(srvMain.baseUrl, {
      seasonId: seasonMatch.id,
      activeFixtureId: fx10.id,
      activeRouteHint: 'MATCH_TOSS'
    });
    assert.strictEqual(save10.save.metadata.stage, 'MATCH_TOSS');
    const r10 = await previewAndRestoreSave(srvClean.baseUrl, save10.save, 'NEW_GAME');
    assert.strictEqual(r10.restore.recommendedRoute, 'MATCH_TOSS');
    const tossAfter10 = await reqJson<{ fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r10.restore.season!.id}/matches/${fx10.id}/toss`,
      { method: 'POST', body: JSON.stringify({ forcedBit: 0 }) }
    );
    assert.strictEqual(tossAfter10.status, 200);

    // Scenario 11: Save after Toss / before Match Start -> restore -> start live match succeeds
    const decAfter10 = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r10.restore.season!.id}/matches/${fx10.id}/toss-decision`,
      { method: 'POST', body: JSON.stringify({ decision: 'BAT' }) }
    );
    assert.strictEqual(decAfter10.status, 200);
    assert.strictEqual(decAfter10.json.fixture.preparation?.stage, 'MATCH_READY');
    const save11 = await exportPortableSave(srvClean.baseUrl, {
      seasonId: decAfter10.json.season.id,
      activeFixtureId: fx10.id,
      activeRouteHint: 'MATCH_READY'
    });
    assert.strictEqual(save11.save.metadata.stage, 'MATCH_READY');
    const r11 = await previewAndRestoreSave(srvMain.baseUrl, save11.save, 'NEW_GAME');
    assert.strictEqual(r11.restore.recommendedRoute, 'MATCH_READY');
    const started11 = await reqJson<{ fixture: TournamentFixture }>(
      srvMain.baseUrl,
      `/api/seasons/${r11.restore.season!.id}/matches/${fx10.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
    );
    assert.strictEqual(started11.status, 200);
    assert.strictEqual(started11.json.fixture.matchState?.phase, 'LIVE');

    // Scenario 12: Save mid-Innings 1 -> step 8+ overs -> restore -> exact scoreline/balls/striker -> step next delivery works
    let sLiveId = r11.restore.season!.id;
    let liveFix = started11.json.fixture;
    for (let o = 0; o < 8; o++) {
      liveFix = (
        await reqJson<{ fixture: TournamentFixture }>(
          srvMain.baseUrl,
          `/api/seasons/${sLiveId}/matches/${fx10.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'OVER' }) }
        )
      ).json.fixture;
    }
    const inn1Mid = liveFix.matchState!.innings[0];
    assert.ok(inn1Mid.legalBalls >= 42);
    const save12 = await exportPortableSave(srvMain.baseUrl, {
      seasonId: sLiveId,
      activeFixtureId: fx10.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    assert.strictEqual(save12.save.metadata.stage, 'LIVE_MATCH');
    const r12 = await previewAndRestoreSave(srvClean.baseUrl, save12.save, 'NEW_GAME');
    assert.strictEqual(r12.restore.recommendedRoute, 'LIVE_MATCH');
    const restoredMs12 = r12.restore.season!.fixtures.find((f) => f.id === fx10.id)?.matchState!;
    assert.strictEqual(restoredMs12.innings[0].runs, inn1Mid.runs);
    assert.strictEqual(restoredMs12.innings[0].wickets, inn1Mid.wickets);
    assert.strictEqual(restoredMs12.innings[0].legalBalls, inn1Mid.legalBalls);
    assert.strictEqual(restoredMs12.innings[0].strikerId, inn1Mid.strikerId);
    const stepped12 = await reqJson<{ fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r12.restore.season!.id}/matches/${fx10.id}/step`,
      { method: 'POST', body: JSON.stringify({ mode: 'BALL' }) }
    );
    assert.strictEqual(stepped12.status, 200);
    assert.ok(stepped12.json.fixture.matchState!.deliveryCounter > restoredMs12.deliveryCounter);

    // Scenario 13: Save at INNINGS_BREAK -> restore -> START_SECOND_INNINGS decision starts chase cleanly
    let fx13 = stepped12.json.fixture;
    const s13Id = r12.restore.season!.id;
    while (fx13.matchState?.phase !== 'INNINGS_BREAK' && fx13.matchState?.phase !== 'COMPLETED') {
      fx13 = (
        await reqJson<{ fixture: TournamentFixture }>(
          srvClean.baseUrl,
          `/api/seasons/${s13Id}/matches/${fx10.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'FAST', autoContinueInningsBreak: false }) }
        )
      ).json.fixture;
    }
    assert.strictEqual(fx13.matchState?.phase, 'INNINGS_BREAK');
    const save13 = await exportPortableSave(srvClean.baseUrl, {
      seasonId: s13Id,
      activeFixtureId: fx10.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const r13 = await previewAndRestoreSave(srvMain.baseUrl, save13.save, 'NEW_GAME');
    const ms13 = r13.restore.season!.fixtures.find((f) => f.id === fx10.id)?.matchState!;
    assert.strictEqual(ms13.phase, 'INNINGS_BREAK');
    const start2nd = await reqJson<{ fixture: TournamentFixture }>(
      srvMain.baseUrl,
      `/api/seasons/${r13.restore.season!.id}/matches/${fx10.id}/decision`,
      { method: 'POST', body: JSON.stringify({ type: 'START_SECOND_INNINGS' }) }
    );
    assert.strictEqual(start2nd.status, 200);
    assert.strictEqual(start2nd.json.fixture.matchState?.currentInningsIndex, 1);

    // Scenario 14: Save mid-Innings 2 chase -> restore -> finish match cleanly
    let fx14 = start2nd.json.fixture;
    const s14Id = r13.restore.season!.id;
    for (let o = 0; o < 4 && fx14.matchState?.phase === 'LIVE'; o++) {
      fx14 = (
        await reqJson<{ fixture: TournamentFixture }>(
          srvMain.baseUrl,
          `/api/seasons/${s14Id}/matches/${fx10.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'OVER' }) }
        )
      ).json.fixture;
    }
    const inn2Target = fx14.matchState!.innings[1]!.target;
    const inn2Runs = fx14.matchState!.innings[1]!.runs;
    const save14 = await exportPortableSave(srvMain.baseUrl, {
      seasonId: s14Id,
      activeFixtureId: fx10.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const r14 = await previewAndRestoreSave(srvClean.baseUrl, save14.save, 'NEW_GAME');
    const restored14 = r14.restore.season!.fixtures.find((f) => f.id === fx10.id)?.matchState!;
    assert.strictEqual(restored14.currentInningsIndex, 1);
    assert.strictEqual(restored14.innings[1]?.target, inn2Target);
    assert.strictEqual(restored14.innings[1]?.runs, inn2Runs);
    const finish14 = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r14.restore.season!.id}/matches/${fx10.id}/step`,
      { method: 'POST', body: JSON.stringify({ mode: 'FAST', autoContinueInningsBreak: true }) }
    );
    assert.strictEqual(finish14.status, 200);
    assert.strictEqual(finish14.json.fixture.status, 'COMPLETED');

    // Scenario 18 (right here using finished live match!): Save after completing match & opening scorecard -> restore -> delete match recalculates cleanly
    const save18 = await exportPortableSave(srvClean.baseUrl, {
      seasonId: finish14.json.season.id,
      activeFixtureId: fx10.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const r18 = await previewAndRestoreSave(srvMain.baseUrl, save18.save, 'NEW_GAME');
    const s18 = r18.restore.season!;
    const completedFx18 = s18.fixtures.find((f) => f.id === fx10.id)!;
    assert.strictEqual(completedFx18.status, 'COMPLETED');
    assert.ok(completedFx18.result?.marginText);
    assert.ok(completedFx18.matchState?.innings[0].battingCard.length);
    assert.ok(completedFx18.matchState?.innings[0].bowlingCard.length);
    assert.ok(completedFx18.matchState?.innings[1]?.battingCard.length);
    assert.ok(completedFx18.matchState?.innings[1]?.bowlingCard.length);
    assert.strictEqual(computeStandingsTable(s18).find((r) => r.played > 0)?.played, 1);
    const del18 = await reqJson<{ deleted: boolean; season: SeasonSnapshot }>(
      srvMain.baseUrl,
      `/api/seasons/${s18.id}/matches/${fx10.id}`,
      { method: 'DELETE' }
    );
    assert.strictEqual(del18.status, 200);
    assert.strictEqual(
      computeStandingsTable(del18.json.season).every((r) => r.played === 0),
      true,
      'Deleting completed match after restore must reset standings cleanly'
    );

    // Scenario 15: Save while waiting for SELECT_NEXT_BATTER -> restore -> submit eligible batter resumes cleanly
    const fxBat = seasonMatch.fixtures[1];
    let batState = await setupManualFixtureAndStart(srvMain.baseUrl, seasonMatch.id, fxBat, {
      tossDecision: 'BAT',
      autoBattingOrder: false,
      autoBowlingChanges: false,
      autoImpactPlayer: false
    });
    for (let g = 0; g < 150 && batState.matchState?.phase !== 'WAITING_NEXT_BATTER'; g++) {
      batState = (
        await reqJson<{ fixture: TournamentFixture }>(
          srvMain.baseUrl,
          `/api/seasons/${seasonMatch.id}/matches/${fxBat.id}/step`,
          { method: 'POST', body: JSON.stringify({ mode: 'BALL' }) }
        )
      ).json.fixture;
      if (batState.matchState?.phase === 'INNINGS_BREAK') break;
    }
    assert.strictEqual(batState.matchState?.phase, 'WAITING_NEXT_BATTER');
    const save15 = await exportPortableSave(srvMain.baseUrl, {
      seasonId: seasonMatch.id,
      activeFixtureId: fxBat.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const r15 = await previewAndRestoreSave(srvClean.baseUrl, save15.save, 'NEW_GAME');
    const pd15 = r15.restore.season!.fixtures.find((f) => f.id === fxBat.id)!.matchState!.pendingDecision!;
    assert.strictEqual(pd15.type, 'SELECT_NEXT_BATTER');
    assert.ok(pd15.eligiblePlayerIds.length > 0);
    const submitBat15 = await reqJson<{ fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r15.restore.season!.id}/matches/${fxBat.id}/decision`,
      { method: 'POST', body: JSON.stringify({ type: 'SELECT_NEXT_BATTER', playerId: pd15.eligiblePlayerIds[0] }) }
    );
    assert.strictEqual(submitBat15.status, 200);
    assert.strictEqual(submitBat15.json.fixture.matchState?.phase, 'LIVE');

    // Scenario 16: Save while waiting for SELECT_BOWLER -> restore -> submit eligible bowler resumes cleanly
    const fxBowl = seasonMatch.fixtures[2];
    const bowlState = await setupManualFixtureAndStart(srvMain.baseUrl, seasonMatch.id, fxBowl, {
      tossDecision: 'BOWL',
      autoBattingOrder: false,
      autoBowlingChanges: false,
      autoImpactPlayer: false
    });
    assert.strictEqual(bowlState.matchState?.phase, 'WAITING_BOWLER');
    const save16 = await exportPortableSave(srvMain.baseUrl, {
      seasonId: seasonMatch.id,
      activeFixtureId: fxBowl.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const r16 = await previewAndRestoreSave(srvClean.baseUrl, save16.save, 'NEW_GAME');
    const pd16 = r16.restore.season!.fixtures.find((f) => f.id === fxBowl.id)!.matchState!.pendingDecision!;
    assert.strictEqual(pd16.type, 'SELECT_BOWLER');
    const submitBowl16 = await reqJson<{ fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r16.restore.season!.id}/matches/${fxBowl.id}/decision`,
      { method: 'POST', body: JSON.stringify({ type: 'SELECT_BOWLER', playerId: pd16.eligiblePlayerIds[0] }) }
    );
    assert.strictEqual(submitBowl16.status, 200);
    assert.strictEqual(submitBowl16.json.fixture.matchState?.phase, 'LIVE');

    // Scenario 17: Save while waiting for IMPACT_PLAYER_DECISION -> restore -> submit Impact swap succeeds
    const fxImp = seasonMatch.fixtures[3];
    await setupManualFixtureAndStart(srvMain.baseUrl, seasonMatch.id, fxImp, {
      tossDecision: 'BAT',
      autoBattingOrder: true,
      autoBowlingChanges: true,
      autoImpactPlayer: false
    });
    const impOpen = await reqJson<{ fixture: TournamentFixture }>(
      srvMain.baseUrl,
      `/api/seasons/${seasonMatch.id}/matches/${fxImp.id}/impact-window`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(impOpen.status, 200);
    assert.strictEqual(impOpen.json.fixture.matchState?.phase, 'WAITING_IMPACT_PLAYER');
    const save17 = await exportPortableSave(srvMain.baseUrl, {
      seasonId: seasonMatch.id,
      activeFixtureId: fxImp.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const r17 = await previewAndRestoreSave(srvClean.baseUrl, save17.save, 'NEW_GAME');
    const pd17 = r17.restore.season!.fixtures.find((f) => f.id === fxImp.id)!.matchState!.pendingDecision!;
    assert.strictEqual(pd17.type, 'IMPACT_PLAYER_DECISION');
    assert.ok(pd17.eligiblePlayerIds.length > 0 && pd17.replaceablePlayerIds?.length);
    const submitImp17 = await reqJson<{ fixture: TournamentFixture }>(
      srvClean.baseUrl,
      `/api/seasons/${r17.restore.season!.id}/matches/${fxImp.id}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({
          type: 'IMPACT_PLAYER_DECISION',
          playerId: pd17.eligiblePlayerIds[0],
          replacePlayerId: pd17.replaceablePlayerIds![0]
        })
      }
    );
    assert.strictEqual(submitImp17.status, 200);
    assert.ok(submitImp17.json.fixture.matchState?.impactSubUsed.home, 'Home Impact substitution must be recorded');
    console.log('   [OK] Scenarios 10-18 passed.');

    // -------------------------------------------------------------------------
    // SCENARIO 19: OLDER FORMAT MIGRATION (Schema v1 + Legacy Backup v1)
    // -------------------------------------------------------------------------
    console.log('\n[19] Testing older save format migration (Schema v1 & Legacy v1 backup)...');
    const v1Base = structuredClone(save2.save) as any;
    v1Base.metadata.schemaVersion = 1;
    delete v1Base.derivedStats;
    delete v1Base.playerCatalog;
    // parseAndMigratePortableSave falls back to buildPlayerCatalogSnapshot() when playerCatalog is absent in v1 saves
    v1Base.metadata.checksumSha256 = computePortableSaveChecksum({
      metadata: v1Base.metadata,
      playerCatalog: save2.save.playerCatalog,
      auction: v1Base.auction,
      season: v1Base.season,
      derivedStats: null
    });
    const v1SnapshotCopy = structuredClone(v1Base);
    const r19a = await previewAndRestoreSave(srvClean.baseUrl, v1Base, 'NEW_GAME');
    assert.strictEqual(r19a.preview.migratedFromVersion, 1);
    assert.ok(r19a.restore.migrationNotes.length > 0);
    assert.deepStrictEqual(v1Base, v1SnapshotCopy, 'Original Schema v1 payload must remain unmutated');

    const legacyV1Backup = (
      await reqJson(srvMain.baseUrl, `/api/seasons/${seasonCreated6.id}/export`)
    ).json;
    assert.strictEqual(legacyV1Backup.format, 'ipl-simulator-backup-v1');
    const legacySnapshotCopy = structuredClone(legacyV1Backup);
    const r19b = await previewAndRestoreSave(srvClean.baseUrl, legacyV1Backup, 'NEW_GAME');
    assert.strictEqual(r19b.preview.migratedFromVersion, 1);
    assert.ok(r19b.restore.season?.id);
    assert.deepStrictEqual(legacyV1Backup, legacySnapshotCopy, 'Original legacy v1 backup must remain unmutated');
    console.log('   [OK] Scenario 19 passed.');

    // -------------------------------------------------------------------------
    // SCENARIO 20: CORRUPTED / TAMPERED JSON REJECTION
    // -------------------------------------------------------------------------
    console.log('\n[20] Testing corrupted, tampered, and invalid save rejection...');
    const existingAuctionsBefore20 = (await reqJson<{ auctions: any[] }>(srvClean.baseUrl, '/api/auctions')).json.auctions.length;

    // 20a. Malformed raw JSON string -> clean 400 JSON error
    const badJsonRes = await fetch(`${srvClean.baseUrl}/api/portable-saves/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: '{"metadata":{"format":"ipl-franchise-portable-save"'
    });
    assert.strictEqual(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.match(String(badJsonBody.error), /corrupted JSON/i);

    // 20b. Tampered checksum (e.g. altered purse without updating checksum)
    const tamperedChecksumSave = structuredClone(save1.save);
    tamperedChecksumSave.auction!.franchises.CSK.purseRemainingLakhs += 500;
    const tamperedRes = await reqJson(srvClean.baseUrl, '/api/portable-saves/preview', {
      method: 'POST',
      body: JSON.stringify({ save: tamperedChecksumSave })
    });
    assert.strictEqual(tamperedRes.status, 400);
    assert.match(tamperedRes.json.error, /checksum mismatch/i);

    // 20c. Mismatched derivedStats.standings (even with valid checksum!)
    const badStatsSave = structuredClone(save9.save);
    badStatsSave.derivedStats!.standings[0].points += 99;
    badStatsSave.metadata.checksumSha256 = computePortableSaveChecksum(badStatsSave);
    const badStatsRes = await reqJson(srvClean.baseUrl, '/api/portable-saves/restore', {
      method: 'POST',
      body: JSON.stringify({ save: badStatsSave, mode: 'NEW_GAME' })
    });
    assert.strictEqual(badStatsRes.status, 400);
    assert.match(badStatsRes.json.error, /Inconsistent tournament statistics/i);

    // 20d. Unknown/incompatible player reference
    const badPlayerSave = structuredClone(save1.save);
    badPlayerSave.auction!.queuePlayerIds[0] = 'nonexistent_player_xyz';
    badPlayerSave.metadata.checksumSha256 = computePortableSaveChecksum(badPlayerSave);
    const badPlayerRes = await reqJson(srvClean.baseUrl, '/api/portable-saves/restore', {
      method: 'POST',
      body: JSON.stringify({ save: badPlayerSave, mode: 'NEW_GAME' })
    });
    assert.strictEqual(badPlayerRes.status, 400);
    assert.match(badPlayerRes.json.error, /missing\/incompatible player/i);

    const existingAuctionsAfter20 = (await reqJson<{ auctions: any[] }>(srvClean.baseUrl, '/api/auctions')).json.auctions.length;
    assert.strictEqual(existingAuctionsAfter20, existingAuctionsBefore20, 'Failed restores must not mutate stored games');
    console.log('   [OK] Scenario 20 passed.');

    // -------------------------------------------------------------------------
    // SCENARIO 21: RESTORE SAME SAVE TWICE AS NEW GAMES WITHOUT COLLISION
    // -------------------------------------------------------------------------
    console.log('\n[21] Testing restoring same save twice as independent New Games...');
    const cloneA = await previewAndRestoreSave(srvClean.baseUrl, save7.save, 'NEW_GAME');
    const cloneB = await previewAndRestoreSave(srvClean.baseUrl, save7.save, 'NEW_GAME');
    assert.notStrictEqual(cloneA.restore.season!.id, cloneB.restore.season!.id);
    assert.notStrictEqual(cloneA.restore.auction!.id, cloneB.restore.auction!.id);
    assert.strictEqual(cloneA.restore.season!.sourceAuctionId, cloneA.restore.auction!.id);
    assert.strictEqual(cloneB.restore.season!.sourceAuctionId, cloneB.restore.auction!.id);

    // Advance Clone B by 1 match and confirm Clone A stays at exact 20 matches
    await reqJson(
      srvClean.baseUrl,
      `/api/seasons/${cloneB.restore.season!.id}/matches/${cloneB.restore.season!.fixtures[20].id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
    );
    const fetchedCloneA = (await reqJson<{ season: SeasonSnapshot }>(srvClean.baseUrl, `/api/seasons/${cloneA.restore.season!.id}`)).json.season;
    const fetchedCloneB = (await reqJson<{ season: SeasonSnapshot }>(srvClean.baseUrl, `/api/seasons/${cloneB.restore.season!.id}`)).json.season;
    assert.strictEqual(fetchedCloneA.fixtures.filter((f) => f.status === 'COMPLETED').length, 20);
    assert.strictEqual(fetchedCloneB.fixtures.filter((f) => f.status === 'COMPLETED').length, 21);
    console.log('   [OK] Scenario 21 passed.');

    // -------------------------------------------------------------------------
    // SCENARIO 22: TOTAL CONTAINER RESTART & STORAGE WIPE RECOVERY FROM PORTABLE FILE ONLY
    // -------------------------------------------------------------------------
    console.log('\n[22] Testing total server storage wipe + cold container restart recovery...');
    const finalCompletedSave = await exportPortableSave(srvMain.baseUrl, { seasonId: s9.id, activeRouteHint: 'TOURNAMENT' });
    assert.strictEqual(finalCompletedSave.save.metadata.stage, 'TOURNAMENT_COMPLETED');

    const wipedDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-portable-wipe-'));
    const srvAfterWipe = await startSubprocessServer(wipedDataDir);
    try {
      const beforeRecoverAuctions = (await reqJson<{ auctions: any[] }>(srvAfterWipe.baseUrl, '/api/auctions')).json.auctions;
      const beforeRecoverSeasons = (await reqJson<{ seasons: any[] }>(srvAfterWipe.baseUrl, '/api/seasons')).json.seasons;
      assert.strictEqual(beforeRecoverAuctions.length, 0);
      assert.strictEqual(beforeRecoverSeasons.length, 0);

      const recovered = await previewAndRestoreSave(srvAfterWipe.baseUrl, finalCompletedSave.save, 'NEW_GAME');
      assert.strictEqual(recovered.restore.season?.fixtures.length, 94);
      assert.strictEqual(recovered.restore.season?.champion, s9.champion);
      assert.deepStrictEqual(
        computeTournamentLeaders(recovered.restore.season!).topBatters.slice(0, 5),
        computeTournamentLeaders(s9).topBatters.slice(0, 5)
      );
      console.log('   [OK] Scenario 22 passed.');

      // -----------------------------------------------------------------------
      // SCENARIO 23: CREATE NEW GAME WHILE OLD GAME EXISTS (ISOLATION)
      // -----------------------------------------------------------------------
      console.log('\n[23] Testing creating a fresh New Game while an existing restored game stays intact...');
      const freshAuc = await createCompletedAuction(srvAfterWipe.baseUrl, 707023, 'Brand New Game 23');
      const allAuctions23 = (await reqJson<{ auctions: any[] }>(srvAfterWipe.baseUrl, '/api/auctions')).json.auctions;
      assert.strictEqual(allAuctions23.length, 2);
      assert.ok(allAuctions23.some((a) => a.id === recovered.restore.auction!.id));
      assert.ok(allAuctions23.some((a) => a.id === freshAuc.id));
      console.log('   [OK] Scenario 23 passed.');

      // -----------------------------------------------------------------------
      // SCENARIO 24: DELETE EXISTING SAVED GAME WITHOUT AFFECTING OTHER GAMES OR PORTABLE FILES
      // -----------------------------------------------------------------------
      console.log('\n[24] Testing safe deletion of one saved game leaving other games & portable file intact...');
      const delFresh = await reqJson(srvAfterWipe.baseUrl, `/api/auctions/${freshAuc.id}`, { method: 'DELETE' });
      assert.strictEqual(delFresh.status, 200);
      const remainingSeason24 = await reqJson<{ season: SeasonSnapshot }>(
        srvAfterWipe.baseUrl,
        `/api/seasons/${recovered.restore.season!.id}`
      );
      assert.strictEqual(remainingSeason24.status, 200);
      assert.strictEqual(remainingSeason24.json.season.champion, s9.champion);
      // Confirm original portable file is still re-restorable
      const reRestore = await previewAndRestoreSave(srvAfterWipe.baseUrl, finalCompletedSave.save, 'NEW_GAME');
      assert.strictEqual(reRestore.restore.season?.champion, s9.champion);
      console.log('   [OK] Scenario 24 passed.');

      // -----------------------------------------------------------------------
      // SCENARIO 25: DOWNLOAD HEADERS, UNIQUE FILENAMES, REPLACE_EXISTING GUARD, & CLIENT UTILS
      // -----------------------------------------------------------------------
      console.log('\n[25] Testing HTTP download headers, filename uniqueness, Replace guard & client helpers...');
      const dlRes = await fetch(
        `${srvAfterWipe.baseUrl}/api/portable-saves/download?seasonId=${encodeURIComponent(
          recovered.restore.season!.id
        )}`,
        { headers: { Connection: 'close' } }
      );
      assert.strictEqual(dlRes.status, 200);
      const disp = dlRes.headers.get('content-disposition') ?? '';
      assert.match(disp, /attachment; filename="IPL_SAVE_.*\.iplgame\.json"/);
      const downloadedRawText = await dlRes.text();
      const downloadedObj = JSON.parse(downloadedRawText) as PortableGameSaveFile;
      assert.strictEqual(downloadedObj.season?.id, recovered.restore.season!.id);

      // Unique filename counter check when called in the same second
      const ts = '2026-12-07T19:00:00.000Z';
      const fnA = generatePortableSaveFilename('CSK Dynasty', ts);
      const fnB = generatePortableSaveFilename('CSK Dynasty', ts);
      assert.notStrictEqual(fnA, fnB);
      assert.match(fnA, /^IPL_SAVE_CSK_Dynasty_2026-12-07_190000/);
      assert.match(fnB, /^IPL_SAVE_CSK_Dynasty_2026-12-07_190000_v\d+\.iplgame\.json$/);

      // REPLACE_EXISTING without confirmReplace must fail with 400
      const unconfirmedReplace = await reqJson(srvAfterWipe.baseUrl, '/api/portable-saves/restore', {
        method: 'POST',
        body: JSON.stringify({
          save: downloadedObj,
          mode: 'REPLACE_EXISTING',
          confirmReplace: false
        })
      });
      assert.strictEqual(unconfirmedReplace.status, 400);

      // REPLACE_EXISTING with confirmReplace: true replaces existing cleanly
      const confirmedReplace = await reqJson(srvAfterWipe.baseUrl, '/api/portable-saves/restore', {
        method: 'POST',
        body: JSON.stringify({
          save: downloadedObj,
          mode: 'REPLACE_EXISTING',
          confirmReplace: true
        })
      });
      assert.strictEqual(confirmedReplace.status, 201);
      assert.strictEqual(confirmedReplace.json.replacedExisting, true);
      assert.strictEqual(confirmedReplace.json.season.id, recovered.restore.season!.id);

      // Client helper checks: triggerPortableSaveFileDownload + route mapper + dirty fingerprint
      let clickedHref = '';
      let clickedDownload = '';
      const prevURL = globalThis.URL;
      const prevDocument = (globalThis as any).document;
      let downloadOk = false;
      try {
        (globalThis as any).URL = {
          ...prevURL,
          createObjectURL: () => 'blob:mock-ipl-save',
          revokeObjectURL: () => {}
        };
        (globalThis as any).document = {
          createElement: () => ({
            href: '',
            download: '',
            style: {},
            click() {
              clickedHref = this.href;
              clickedDownload = this.download;
            },
            remove() {}
          }),
          body: { appendChild() {}, removeChild() {} }
        };
        downloadOk = triggerPortableSaveFileDownload('test_game.iplgame.json', downloadedObj);
      } finally {
        (globalThis as any).URL = prevURL;
        if (prevDocument === undefined) delete (globalThis as any).document;
        else (globalThis as any).document = prevDocument;
      }
      assert.strictEqual(downloadOk, true);
      assert.strictEqual(clickedHref, 'blob:mock-ipl-save');
      assert.strictEqual(clickedDownload, 'test_game.iplgame.json');
      assert.strictEqual(mapPortableRouteString('MATCH_TOSS'), 'MATCH_TOSS');
      assert.strictEqual(mapPortableRouteString('LIVE_MATCH'), 'LIVE_MATCH');
      const fp1 = computeGameStateFingerprint(recovered.restore.auction, recovered.restore.season, null);
      const realFixtureId = recovered.restore.season!.fixtures[0].id;
      const fp2 = computeGameStateFingerprint(recovered.restore.auction, recovered.restore.season, realFixtureId);
      assert.notStrictEqual(fp1, fp2);

      console.log('   [OK] Scenario 25 passed.');

      // -----------------------------------------------------------------------
      // SCENARIO 26: OLDER 519p-48s / SHIFTED cat_### CATALOGUE COMPATIBILITY
      // -----------------------------------------------------------------------
      console.log('\n[26] Testing 519p-48s shifted cat_### migration, removed player handling & ambiguity rejection...');

      const old519Cand = getHistoricalCatalogCandidates().find(
        (c) =>
          c.totalPlayers === 519 &&
          c.totalSets === 48 &&
          c.idByNormName.has('rishad hossain') &&
          c.idByNormName.has('kuldeep yadav') &&
          c.idByNormName.has('mitchell marsh') &&
          c.idByNormName.has('liam livingstone') &&
          c.setOrder.length === 48
      );
      assert.ok(old519Cand, 'Expected historical 519p-48s candidate with Rishad Hossain, Kuldeep Yadav, Mitchell Marsh, and Liam Livingstone');
      const rishadOldId = old519Cand.idByNormName.get('rishad hossain')!;
      assert.ok(rishadOldId.startsWith('cat_'));

      const HISTORICAL_OLD_NAME_BY_CURRENT_NORM = new Map<string, { oldName: string; currentName: string }>([
        ['auqib nabi', { oldName: 'Auqib Dar', currentName: 'Auqib Nabi' }],
        ["william o'rourke", { oldName: 'William Orourke', currentName: "William O'Rourke" }],
        ['mayank agarwal', { oldName: 'Mayank Agarawal', currentName: 'Mayank Agarwal' }]
      ]);
      const CURRENT_NORM_BY_HISTORICAL_NORM = new Map<string, string>(
        Array.from(HISTORICAL_OLD_NAME_BY_CURRENT_NORM.entries()).map(([curNorm, v]) => [
          normalizePlayerName(v.oldName),
          curNorm
        ])
      );
      const canonicalCurrentNorm = (name: string): string => {
        const n = normalizePlayerName(name);
        return CURRENT_NORM_BY_HISTORICAL_NORM.get(n) ?? n;
      };
      const lookupHistoricalId = (cand: typeof old519Cand, currentId: string): string => {
        if (currentId === 'cur_rishad_synth') return rishadOldId;
        const curProfile = PLAYER_BY_ID[currentId];
        if (!curProfile) return currentId;
        const curNorm = normalizePlayerName(curProfile.name);
        const direct = cand.idByNormName.get(curNorm);
        if (direct) return direct;
        const hist = HISTORICAL_OLD_NAME_BY_CURRENT_NORM.get(curNorm);
        if (hist) {
          const aliased = cand.idByNormName.get(normalizePlayerName(hist.oldName));
          if (aliased) return aliased;
        }
        return currentId;
      };
      const rewriteHistoricalPlayerNames = <T,>(saveObj: T): T => {
        let json = JSON.stringify(saveObj);
        for (const { currentName, oldName } of HISTORICAL_OLD_NAME_BY_CURRENT_NORM.values()) {
          json = json.replaceAll(JSON.stringify(currentName), JSON.stringify(oldName));
        }
        return JSON.parse(json) as T;
      };

      // Reverse map current ID -> old 519p-48s ID to construct an authentic historical 519p-48s save
      const toOld519Id = (currentId: string): string => lookupHistoricalId(old519Cand, currentId);

      const sanitizeSaveForPrePrasadCatalog = (source: PortableGameSaveFile): PortableGameSaveFile => {
        let current = structuredClone(source);
        const futureIds = [
          'p_sdnv_prasad',
          'p_blessing_muzarabani',
          'p_james_coles',
          'p_keshav_maharaj',
          'p_paul_walter',
          'p_jj_basson',
          'p_jakeem_pollard',
          'p_ottneil_baartman',
          'p_ben_stokes',
          'p_baba_indrajith',
          'p_dinesh_bana',
          'p_bas_de_leede',
          'p_lorcan_tucker',
          'p_gerhard_erasmus',
          'p_aaron_hardie',
          'p_mustafizur_rahman',
          'p_taskin_ahmed',
          'p_keemo_paul',
          'p_mahli_beardman',
          'p_jordan_hermann',
          'p_aaryavir_sehwag',
          'p_shaik_rasheed',
          'p_yash_rathod',
          'p_aryan_juyal',
          'p_jayden_seales',
          'p_arzan_nagwaswalla',
          'p_deepesh_devendran',
          'p_karthik_b_nair',
          'p_chris_green',
          'p_lance_morris',
          'p_balasubramaniam_sachin',
          'p_nikin_jose',
          'p_mohit_ulva'
        ];
        const futureIdSet = new Set(futureIds);
        for (const futureId of futureIds) {
          const isDrafted =
            Boolean(current.auction?.soldPlayers.some((s) => s.player.id === futureId)) ||
            current.auction?.currentPlayer?.id === futureId ||
            Object.values(current.auction?.franchises ?? {}).some((t) =>
              t.squad.some((p) => p.playerId === futureId)
            ) ||
            Object.values(current.season?.franchises ?? {}).some((t) =>
              t.squad.some((p) => p.playerId === futureId)
            );
          if (!isDrafted) {
            if (current.auction) {
              current.auction.unsoldPlayerIds = current.auction.unsoldPlayerIds.filter((id) => id !== futureId);
              current.auction.activityFeed = current.auction.activityFeed.filter((e) => e.playerId !== futureId);
            }
            if (current.season) {
              current.season.unsoldPoolIds = current.season.unsoldPoolIds.filter((id) => id !== futureId);
            }
            continue;
          }
          const futureProfile = PLAYER_BY_ID[futureId];
          const unsoldCandidates = current.season?.unsoldPoolIds ?? current.auction?.unsoldPlayerIds ?? [];
          const subId =
            unsoldCandidates.find(
              (id) =>
                !futureIdSet.has(id) &&
                PLAYER_BY_ID[id]?.role === futureProfile?.role &&
                PLAYER_BY_ID[id]?.isOverseas === futureProfile?.isOverseas
            ) ??
            unsoldCandidates.find(
              (id) => !futureIdSet.has(id) && PLAYER_BY_ID[id]?.isOverseas === futureProfile?.isOverseas
            ) ??
            unsoldCandidates.find((id) => !futureIdSet.has(id));
          assert.ok(subId && PLAYER_BY_ID[subId], `Expected fallback unsold player to substitute ${futureId}`);
          const subProfile = PLAYER_BY_ID[subId];
          let swapJson = JSON.stringify(current).replaceAll(`"${futureId}"`, `"${subId}"`);
          if (futureProfile) {
            swapJson = swapJson.replaceAll(JSON.stringify(futureProfile.name), JSON.stringify(subProfile.name));
          }
          current = JSON.parse(swapJson) as PortableGameSaveFile;
          if (current.auction) {
            current.auction.unsoldPlayerIds = current.auction.unsoldPlayerIds.filter((id) => id !== subId);
          }
          if (current.season) {
            current.season.unsoldPoolIds = current.season.unsoldPoolIds.filter((id) => id !== subId);
          }
        }
        return current;
      };

      // Pick a base completed-match save with live/completed innings, preparation, Impact Player & derivedStats
      const baseFor519 = sanitizeSaveForPrePrasadCatalog(save9.save);
      // Ensure at least one player in fixtures[0] is a shifted cat_### player (and place Rishad Hossain on CSK squad + XI + Impact sub + batting card)
      const cskSquad = baseFor519.season!.franchises.CSK.squad;
      const miSquad = baseFor519.season!.franchises.MI.squad;
      const fx0 = baseFor519.season!.fixtures[0];
      assert.ok(cskSquad.length >= 12 && miSquad.length >= 12);

      // Inject a synthetic Rishad Hossain into CSK squad/XI (simulating a saved 519p-48s game where Rishad was drafted)
      const replacedIdx = cskSquad.findIndex(
        (p) =>
          p.playerId !== fx0.preparation?.homeSelection.captainId &&
          p.playerId !== fx0.preparation?.homeSelection.viceCaptainId &&
          p.playerId !== fx0.preparation?.homeSelection.wicketkeeperId
      );
      const evictedId = cskSquad[replacedIdx].playerId;
      const evictedPrice = cskSquad[replacedIdx].purchasePriceLakhs;
      const rishadRecord = {
        ...structuredClone(cskSquad[replacedIdx]),
        playerId: rishadOldId,
        name: 'Rishad Hossain',
        nationality: 'Overseas',
        isOverseas: true,
        role: 'Spin Bowler' as const,
        purchasePriceLakhs: evictedPrice
      };

      // Build helper to transform an entire current save payload back into authentic 519p-48s IDs
      const mapSaveBackTo519 = (target: PortableGameSaveFile, includeRishadOwned: boolean) => {
        const remapBack = (id: string): string => {
          if (includeRishadOwned && id === evictedId) return rishadOldId;
          return toOld519Id(id);
        };

        target.metadata.catalogVersion = 'ipl-pool-v2-519p-48s';
        target.playerCatalog = {
          catalogVersion: 'ipl-pool-v2-519p-48s',
          totalPlayers: 519,
          totalSets: 48,
          setOrder: [...old519Cand.setOrder],
          playerIds: [...old519Cand.playerIds]
        };

        if (target.auction) {
          target.auction.queuePlayerIds = [...old519Cand.playerIds];
          for (const sold of target.auction.soldPlayers) {
            if (includeRishadOwned && sold.player.id === evictedId) {
              sold.player.id = rishadOldId;
              sold.player.name = 'Rishad Hossain';
            } else {
              sold.player.id = remapBack(sold.player.id);
            }
          }
          for (const team of Object.values(target.auction.franchises)) {
            for (const p of team.squad) {
              if (includeRishadOwned && p.playerId === evictedId) {
                p.playerId = rishadOldId;
                p.name = 'Rishad Hossain';
              } else {
                p.playerId = remapBack(p.playerId);
              }
            }
          }
          target.auction.unsoldPlayerIds = target.auction.unsoldPlayerIds
            .filter((id) => !includeRishadOwned || id !== rishadOldId)
            .map(remapBack);
          if (!includeRishadOwned && !target.auction.unsoldPlayerIds.includes(rishadOldId)) {
            target.auction.unsoldPlayerIds.push(rishadOldId);
          }
          for (const feed of target.auction.activityFeed) {
            if (feed.playerId !== 'system' && feed.playerId !== 'auction-system') {
              feed.playerId = remapBack(feed.playerId);
              if (includeRishadOwned && feed.playerId === rishadOldId) feed.playerName = 'Rishad Hossain';
            }
          }
        }

        if (target.season) {
          for (const [code, team] of Object.entries(target.season.franchises)) {
            if (includeRishadOwned && code === 'CSK') {
              team.squad[replacedIdx] = structuredClone(rishadRecord);
            }
            for (let idx = 0; idx < team.squad.length; idx++) {
              if (includeRishadOwned && code === 'CSK' && idx === replacedIdx) continue;
              team.squad[idx].playerId = remapBack(team.squad[idx].playerId);
            }
          }
          target.season.unsoldPoolIds = target.season.unsoldPoolIds.map(remapBack);
          if (!includeRishadOwned && !target.season.unsoldPoolIds.includes(rishadOldId)) {
            target.season.unsoldPoolIds.push(rishadOldId);
          }

          for (const fx of target.season.fixtures) {
            if (fx.result?.playerOfTheMatchId) {
              if (includeRishadOwned && fx.result.playerOfTheMatchId === evictedId) {
                fx.result.playerOfTheMatchId = rishadOldId;
                fx.result.playerOfTheMatchName = 'Rishad Hossain';
              } else {
                fx.result.playerOfTheMatchId = remapBack(fx.result.playerOfTheMatchId);
              }
            }
            if (fx.preparation) {
              for (const sel of [fx.preparation.homeSelection, fx.preparation.awaySelection]) {
                sel.playingXIIds = sel.playingXIIds.map(remapBack);
                sel.captainId = remapBack(sel.captainId);
                sel.viceCaptainId = remapBack(sel.viceCaptainId);
                sel.wicketkeeperId = remapBack(sel.wicketkeeperId);
                sel.battingOrderIds = sel.battingOrderIds.map(remapBack);
                sel.preferredBowlerIds = sel.preferredBowlerIds.map(remapBack);
                sel.substituteBenchIds = sel.substituteBenchIds.map(remapBack);
                sel.impactPlayerCandidateIds = sel.impactPlayerCandidateIds.map(remapBack);
                if (sel.primaryImpactPlayerId) {
                  sel.primaryImpactPlayerId = remapBack(sel.primaryImpactPlayerId);
                }
              }
            }
            if (fx.matchState) {
              const ms = fx.matchState;
              if (ms.result?.playerOfTheMatchId) {
                if (includeRishadOwned && ms.result.playerOfTheMatchId === evictedId) {
                  ms.result.playerOfTheMatchId = rishadOldId;
                  ms.result.playerOfTheMatchName = 'Rishad Hossain';
                } else {
                  ms.result.playerOfTheMatchId = remapBack(ms.result.playerOfTheMatchId);
                }
              }
              for (const sub of [ms.impactSubUsed.home, ms.impactSubUsed.away]) {
                if (!sub) continue;
                sub.subInPlayerId = remapBack(sub.subInPlayerId);
                if (includeRishadOwned && sub.subInPlayerId === rishadOldId) sub.subInPlayerName = 'Rishad Hossain';
                sub.replacedPlayerId = remapBack(sub.replacedPlayerId);
                if (includeRishadOwned && sub.replacedPlayerId === rishadOldId) sub.replacedPlayerName = 'Rishad Hossain';
              }
              for (const inn of ms.innings) {
                if (!inn) continue;
                inn.activeXIIds = inn.activeXIIds.map(remapBack);
                inn.battingOrderIds = inn.battingOrderIds.map(remapBack);
                if (inn.strikerId) inn.strikerId = remapBack(inn.strikerId);
                if (inn.nonStrikerId) inn.nonStrikerId = remapBack(inn.nonStrikerId);
                if (inn.currentBowlerId) inn.currentBowlerId = remapBack(inn.currentBowlerId);
                if (inn.lastOverBowlerId) inn.lastOverBowlerId = remapBack(inn.lastOverBowlerId);
                for (const b of inn.battingCard) {
                  b.playerId = remapBack(b.playerId);
                  if (includeRishadOwned && b.playerId === rishadOldId) b.name = 'Rishad Hossain';
                  if (b.bowlerId) b.bowlerId = remapBack(b.bowlerId);
                  if (b.fielderId) b.fielderId = remapBack(b.fielderId);
                }
                for (const bw of inn.bowlingCard) {
                  bw.playerId = remapBack(bw.playerId);
                  if (includeRishadOwned && bw.playerId === rishadOldId) bw.name = 'Rishad Hossain';
                }
                for (const f of inn.fallOfWickets) {
                  f.batterId = remapBack(f.batterId);
                  if (includeRishadOwned && f.batterId === rishadOldId) f.batterName = 'Rishad Hossain';
                }
                for (const ev of inn.deliveries) {
                  ev.strikerId = remapBack(ev.strikerId);
                  if (includeRishadOwned && ev.strikerId === rishadOldId) ev.strikerName = 'Rishad Hossain';
                  ev.nonStrikerId = remapBack(ev.nonStrikerId);
                  ev.bowlerId = remapBack(ev.bowlerId);
                  if (includeRishadOwned && ev.bowlerId === rishadOldId) ev.bowlerName = 'Rishad Hossain';
                  if (ev.dismissedPlayerId) ev.dismissedPlayerId = remapBack(ev.dismissedPlayerId);
                  if (ev.fielderId) ev.fielderId = remapBack(ev.fielderId);
                }
                for (const ev of inn.currentOverEvents) {
                  ev.strikerId = remapBack(ev.strikerId);
                  if (includeRishadOwned && ev.strikerId === rishadOldId) ev.strikerName = 'Rishad Hossain';
                  ev.nonStrikerId = remapBack(ev.nonStrikerId);
                  ev.bowlerId = remapBack(ev.bowlerId);
                  if (includeRishadOwned && ev.bowlerId === rishadOldId) ev.bowlerName = 'Rishad Hossain';
                  if (ev.dismissedPlayerId) ev.dismissedPlayerId = remapBack(ev.dismissedPlayerId);
                  if (ev.fielderId) ev.fielderId = remapBack(ev.fielderId);
                }
              }
            }
          }
        }
        if (target.derivedStats) {
          for (const bucket of [
            target.derivedStats.orangeCap,
            target.derivedStats.purpleCap,
            target.derivedStats.mostSixes,
            target.derivedStats.mvpLeaders
          ]) {
            for (const row of bucket) {
              row.playerId = remapBack(row.playerId);
              if (includeRishadOwned && row.playerId === rishadOldId) row.playerName = 'Rishad Hossain';
            }
          }
        }
        target.metadata.checksumSha256 = computePortableSaveChecksum(target);
      };

      // 26a: Historical 519p-48s save with Rishad Hossain unbought (pruned from unsoldPoolIds) & shifted cat_### remapped accurately
      let old519UnboughtSave = structuredClone(baseFor519);
      mapSaveBackTo519(old519UnboughtSave, false);
      old519UnboughtSave = rewriteHistoricalPlayerNames(old519UnboughtSave);
      old519UnboughtSave.metadata.checksumSha256 = computePortableSaveChecksum(old519UnboughtSave);
      const old519UnboughtOriginalCopy = structuredClone(old519UnboughtSave);
      const r26a = await previewAndRestoreSave(srvAfterWipe.baseUrl, old519UnboughtSave, 'NEW_GAME');
      assert.deepStrictEqual(old519UnboughtSave, old519UnboughtOriginalCopy, 'Original 519p-48s save must remain unmutated');
      assert.ok(r26a.preview.migrationNotes.length > 0, 'Migration notes must report shifted catalog ID migration');
      for (const team of Object.values(r26a.restore.season!.franchises)) {
        for (const p of team.squad) {
          assert.ok(p.playerId in PLAYER_BY_ID, `Expected ${p.name} (${p.playerId}) in current catalog`);
          assert.strictEqual(
            normalizePlayerName(PLAYER_BY_ID[p.playerId].name),
            canonicalCurrentNorm(p.name),
            `Shifted ID ${p.playerId} must point to true player ${p.name}, not ${PLAYER_BY_ID[p.playerId].name}`
          );
        }
      }
      assert.strictEqual(
        r26a.restore.season!.unsoldPoolIds.length,
        old519UnboughtSave.season!.unsoldPoolIds.length - 1,
        'Removed unbought player must be pruned from unsoldPoolIds (length - 1)'
      );
      assert.deepStrictEqual(
        r26a.restore.season!.unsoldPoolIds.map((id) => PLAYER_BY_ID[id]?.name),
        baseFor519.season!.unsoldPoolIds.map((id) => PLAYER_BY_ID[id]?.name),
        'Unsold pool must preserve every remaining player identity and prune removed Rishad Hossain without substitution'
      );
      assert.ok(
        !r26a.restore.season!.unsoldPoolIds.some(
          (id) => id.startsWith(PRESERVED_HISTORICAL_PLAYER_PREFIX) || PLAYER_BY_ID[id]?.name === 'Rishad Hossain'
        ),
        'Removed unbought player must not stay or be substituted in unsoldPoolIds'
      );

      // 26b: Historical 519p-48s save where Rishad Hossain IS owned in CSK squad -> preserved cleanly under hist_rishad_hossain without colliding with cat_294!
      let old519OwnedRishadSave = structuredClone(baseFor519);
      mapSaveBackTo519(old519OwnedRishadSave, true);
      old519OwnedRishadSave = rewriteHistoricalPlayerNames(old519OwnedRishadSave);
      old519OwnedRishadSave.metadata.checksumSha256 = computePortableSaveChecksum(old519OwnedRishadSave);
      const r26b = await previewAndRestoreSave(srvAfterWipe.baseUrl, old519OwnedRishadSave, 'NEW_GAME');
      const restoredRishad = r26b.restore.season!.franchises.CSK.squad.find(
        (p) => normalizePlayerName(p.name) === 'rishad hossain'
      );
      assert.ok(restoredRishad, 'Owned removed historical player Rishad Hossain must be preserved in CSK squad');
      assert.ok(
        restoredRishad.playerId.startsWith(PRESERVED_HISTORICAL_PLAYER_PREFIX),
        `Preserved removed player must use ${PRESERVED_HISTORICAL_PLAYER_PREFIX} ID to avoid colliding with cat_294 (${restoredRishad.playerId})`
      );
      assert.strictEqual(restoredRishad.purchasePriceLakhs, evictedPrice);
      // Confirm restored game containing hist_rishad_hossain can also be re-exported and restored cleanly again
      const reExportedWithHist = await exportPortableSave(srvAfterWipe.baseUrl, {
        seasonId: r26b.restore.season!.id,
        activeRouteHint: 'STANDINGS'
      });
      const r26bReRestored = await previewAndRestoreSave(srvAfterWipe.baseUrl, reExportedWithHist.save, 'NEW_GAME');
      assert.ok(
        r26bReRestored.restore.season!.franchises.CSK.squad.some(
          (p) => p.playerId === restoredRishad.playerId && p.name === 'Rishad Hossain'
        )
      );

      // 26c: Schema v1 shifted save (without playerCatalog) restores accurately to true player identities
      const v1ShiftedSave = structuredClone(old519UnboughtSave) as any;
      v1ShiftedSave.metadata.schemaVersion = 1;
      delete v1ShiftedSave.playerCatalog;
      delete v1ShiftedSave.derivedStats;
      v1ShiftedSave.metadata.checksumSha256 = computePortableSaveChecksum({
        metadata: v1ShiftedSave.metadata,
        playerCatalog: {
          catalogVersion: PORTABLE_CATALOG_VERSION,
          totalPlayers: PLAYER_PROFILES.length,
          totalSets: SET_ORDER.length,
          setOrder: save1.save.playerCatalog.setOrder,
          playerIds: save1.save.playerCatalog.playerIds
        },
        auction: v1ShiftedSave.auction,
        season: v1ShiftedSave.season,
        derivedStats: null
      });
      const r26c = await previewAndRestoreSave(srvAfterWipe.baseUrl, v1ShiftedSave, 'NEW_GAME');
      assert.strictEqual(r26c.preview.migratedFromVersion, 1);
      for (const team of Object.values(r26c.restore.season!.franchises)) {
        for (const p of team.squad) {
          assert.strictEqual(
            normalizePlayerName(PLAYER_BY_ID[p.playerId].name),
            canonicalCurrentNorm(p.name)
          );
        }
      }

      // 26d: Unverifiable / ambiguous shifted bare cat_### ID in unrecognized catalog MUST be rejected cleanly
      const ambiguousCatSave = structuredClone(save1.save);
      ambiguousCatSave.metadata.catalogVersion = 'ipl-pool-v2-synthetic-999p-49s';
      ambiguousCatSave.playerCatalog = {
        catalogVersion: 'ipl-pool-v2-synthetic-999p-49s',
        totalPlayers: ambiguousCatSave.playerCatalog.playerIds.length,
        totalSets: ambiguousCatSave.playerCatalog.setOrder.length + 1,
        setOrder: [...ambiguousCatSave.playerCatalog.setOrder, 'Custom Set X'],
        playerIds: [...ambiguousCatSave.playerCatalog.playerIds]
      };
      // Ensure queuePlayerIds contains a bare positional cat_### ID that has NO embedded name in the save
      const bareCatId = ambiguousCatSave.auction!.queuePlayerIds.find(
        (id) =>
          id.startsWith('cat_') &&
          id !== ambiguousCatSave.auction!.currentPlayer?.id &&
          !ambiguousCatSave.auction!.soldPlayers.some((s) => s.player.id === id)
      );
      assert.ok(bareCatId);
      ambiguousCatSave.metadata.checksumSha256 = computePortableSaveChecksum(ambiguousCatSave);
      const countBeforeAmbig = (await reqJson<{ seasons: any[] }>(srvAfterWipe.baseUrl, '/api/seasons')).json.seasons.length;
      const ambigRes = await reqJson(srvAfterWipe.baseUrl, '/api/portable-saves/restore', {
        method: 'POST',
        body: JSON.stringify({ save: ambiguousCatSave, mode: 'NEW_GAME' })
      });
      assert.strictEqual(ambigRes.status, 400);
      assert.match(String(ambigRes.json.error), /unrecognized|cannot safely restore|ambiguous|incompatible/i);
      const countAfterAmbig = (await reqJson<{ seasons: any[] }>(srvAfterWipe.baseUrl, '/api/seasons')).json.seasons.length;
      assert.strictEqual(countAfterAmbig, countBeforeAmbig, 'Rejected ambiguous restore must not modify existing games');

      // 26d-conflict: Conflicting identities for the same ID (cat_045: Anshul Kamboj vs Auqib Nabi) MUST still be rejected
      const conflictCat045Save = structuredClone(old519UnboughtSave);
      if (conflictCat045Save.season) {
        const sq = Object.values(conflictCat045Save.season.franchises).flatMap((t) => t.squad);
        const firstP = sq[0];
        const secondP = sq[1];
        assert.ok(firstP && secondP);
        firstP.playerId = 'cat_045';
        firstP.name = 'Anshul Kamboj';
        secondP.playerId = 'cat_045';
        secondP.name = 'Auqib Nabi';
      }
      conflictCat045Save.metadata.checksumSha256 = computePortableSaveChecksum(conflictCat045Save);
      const conflictRes = await reqJson(srvAfterWipe.baseUrl, '/api/portable-saves/restore', {
        method: 'POST',
        body: JSON.stringify({ save: conflictCat045Save, mode: 'NEW_GAME' })
      });
      assert.strictEqual(conflictRes.status, 400);
      assert.match(String(conflictRes.json.error), /conflicting player identities.*cat_045/i);
      const countAfterConflict = (await reqJson<{ seasons: any[] }>(srvAfterWipe.baseUrl, '/api/seasons')).json.seasons.length;
      assert.strictEqual(countAfterConflict, countBeforeAmbig, 'Rejected conflicting-ID restore must not modify existing games');

      // 26e: Current 516p-46s save restores cleanly alongside migrated older saves
      const current516Restore = await previewAndRestoreSave(srvAfterWipe.baseUrl, finalCompletedSave.save, 'NEW_GAME');
      assert.strictEqual(current516Restore.preview.migrationNotes.length, 0);
      assert.strictEqual(current516Restore.restore.season?.fixtures.length, 94);

      // 26f: Historical 518p-46s save (with Mitchell Marsh & Liam Livingstone unbought & shifted cat_###) restores cleanly
      const old518Cand = getHistoricalCatalogCandidates().find(
        (c) =>
          c.totalPlayers === 518 &&
          c.totalSets === 46 &&
          c.idByNormName.has('mitchell marsh') &&
          c.idByNormName.has('liam livingstone') &&
          c.idByNormName.has('kuldeep yadav')
      );
      assert.ok(old518Cand, 'Expected historical 518p-46s candidate containing Mitchell Marsh and Liam Livingstone');
      const marshOldId = old518Cand.idByNormName.get('mitchell marsh')!;
      const livingstone518Id = old518Cand.idByNormName.get('liam livingstone')!;
      let old518Save = sanitizeSaveForPrePrasadCatalog(save9.save);
      const toOld518Id = (currentId: string): string => lookupHistoricalId(old518Cand, currentId);
      old518Save.metadata.catalogVersion = 'ipl-pool-v2-518p-46s';
      old518Save.playerCatalog = {
        catalogVersion: 'ipl-pool-v2-518p-46s',
        totalPlayers: 518,
        totalSets: 46,
        setOrder: [...old518Cand.setOrder],
        playerIds: [...old518Cand.playerIds]
      };
      if (old518Save.auction) {
        old518Save.auction.queuePlayerIds = [...old518Cand.playerIds];
        if (old518Save.auction.currentPlayer) {
          old518Save.auction.currentPlayer.id = toOld518Id(old518Save.auction.currentPlayer.id);
        }
        for (const sold of old518Save.auction.soldPlayers) {
          sold.player.id = toOld518Id(sold.player.id);
        }
        for (const team of Object.values(old518Save.auction.franchises)) {
          for (const p of team.squad) {
            p.playerId = toOld518Id(p.playerId);
          }
        }
        old518Save.auction.unsoldPlayerIds = [
          ...old518Save.auction.unsoldPlayerIds.map(toOld518Id),
          marshOldId,
          livingstone518Id
        ];
        for (const feed of old518Save.auction.activityFeed) {
          if (feed.playerId !== 'system' && feed.playerId !== 'auction-system') {
            feed.playerId = toOld518Id(feed.playerId);
          }
        }
      }
      if (old518Save.season) {
        for (const team of Object.values(old518Save.season.franchises)) {
          for (const p of team.squad) {
            p.playerId = toOld518Id(p.playerId);
          }
        }
        old518Save.season.unsoldPoolIds = [
          ...old518Save.season.unsoldPoolIds.map(toOld518Id),
          marshOldId,
          livingstone518Id
        ];
        for (const fx of old518Save.season.fixtures) {
          if (fx.result?.playerOfTheMatchId) {
            fx.result.playerOfTheMatchId = toOld518Id(fx.result.playerOfTheMatchId);
          }
          if (fx.preparation) {
            for (const sel of [fx.preparation.homeSelection, fx.preparation.awaySelection]) {
              sel.playingXIIds = sel.playingXIIds.map(toOld518Id);
              sel.captainId = toOld518Id(sel.captainId);
              sel.viceCaptainId = toOld518Id(sel.viceCaptainId);
              sel.wicketkeeperId = toOld518Id(sel.wicketkeeperId);
              sel.battingOrderIds = sel.battingOrderIds.map(toOld518Id);
              sel.preferredBowlerIds = sel.preferredBowlerIds.map(toOld518Id);
              sel.substituteBenchIds = sel.substituteBenchIds.map(toOld518Id);
              sel.impactPlayerCandidateIds = sel.impactPlayerCandidateIds.map(toOld518Id);
              if (sel.primaryImpactPlayerId) {
                sel.primaryImpactPlayerId = toOld518Id(sel.primaryImpactPlayerId);
              }
            }
          }
          if (fx.matchState) {
            const ms = fx.matchState;
            if (ms.result?.playerOfTheMatchId) {
              ms.result.playerOfTheMatchId = toOld518Id(ms.result.playerOfTheMatchId);
            }
            for (const sub of [ms.impactSubUsed.home, ms.impactSubUsed.away]) {
              if (!sub) continue;
              sub.subInPlayerId = toOld518Id(sub.subInPlayerId);
              sub.replacedPlayerId = toOld518Id(sub.replacedPlayerId);
            }
            for (const inn of ms.innings) {
              if (!inn) continue;
              inn.activeXIIds = inn.activeXIIds.map(toOld518Id);
              inn.battingOrderIds = inn.battingOrderIds.map(toOld518Id);
              if (inn.strikerId) inn.strikerId = toOld518Id(inn.strikerId);
              if (inn.nonStrikerId) inn.nonStrikerId = toOld518Id(inn.nonStrikerId);
              if (inn.currentBowlerId) inn.currentBowlerId = toOld518Id(inn.currentBowlerId);
              if (inn.lastOverBowlerId) inn.lastOverBowlerId = toOld518Id(inn.lastOverBowlerId);
              for (const b of inn.battingCard) {
                b.playerId = toOld518Id(b.playerId);
                if (b.bowlerId) b.bowlerId = toOld518Id(b.bowlerId);
                if (b.fielderId) b.fielderId = toOld518Id(b.fielderId);
              }
              for (const bw of inn.bowlingCard) {
                bw.playerId = toOld518Id(bw.playerId);
              }
              for (const f of inn.fallOfWickets) {
                f.batterId = toOld518Id(f.batterId);
              }
              for (const ev of inn.deliveries) {
                ev.strikerId = toOld518Id(ev.strikerId);
                ev.nonStrikerId = toOld518Id(ev.nonStrikerId);
                ev.bowlerId = toOld518Id(ev.bowlerId);
                if (ev.dismissedPlayerId) ev.dismissedPlayerId = toOld518Id(ev.dismissedPlayerId);
                if (ev.fielderId) ev.fielderId = toOld518Id(ev.fielderId);
              }
              for (const ev of inn.currentOverEvents) {
                ev.strikerId = toOld518Id(ev.strikerId);
                ev.nonStrikerId = toOld518Id(ev.nonStrikerId);
                ev.bowlerId = toOld518Id(ev.bowlerId);
                if (ev.dismissedPlayerId) ev.dismissedPlayerId = toOld518Id(ev.dismissedPlayerId);
                if (ev.fielderId) ev.fielderId = toOld518Id(ev.fielderId);
              }
            }
          }
        }
      }
      if (old518Save.derivedStats) {
        for (const bucket of [
          old518Save.derivedStats.orangeCap,
          old518Save.derivedStats.purpleCap,
          old518Save.derivedStats.mostSixes,
          old518Save.derivedStats.mvpLeaders
        ]) {
          for (const row of bucket) {
            row.playerId = toOld518Id(row.playerId);
          }
        }
      }
      old518Save = rewriteHistoricalPlayerNames(old518Save);
      old518Save.metadata.checksumSha256 = computePortableSaveChecksum(old518Save);
      const r26f = await previewAndRestoreSave(srvAfterWipe.baseUrl, old518Save, 'NEW_GAME');
      assert.ok(r26f.preview.migrationNotes.length > 0, '518p-46s restore must report migration notes');
      assert.ok(
        !r26f.restore.season!.unsoldPoolIds.includes(marshOldId) &&
          !r26f.restore.season!.unsoldPoolIds.includes(livingstone518Id),
        'Removed unbought Mitchell Marsh and Liam Livingstone must be pruned from 518p-46s unsold pool'
      );
      for (const team of Object.values(r26f.restore.season!.franchises)) {
        for (const p of team.squad) {
          assert.strictEqual(
            normalizePlayerName(PLAYER_BY_ID[p.playerId].name),
            canonicalCurrentNorm(p.name)
          );
        }
      }

      // 26g: Immediately previous 517p-46s save (post-Mitchell Marsh, with Liam Livingstone unbought & shifted cat_###) restores cleanly
      const old517Cand = getHistoricalCatalogCandidates().find(
        (c) =>
          c.totalPlayers === 517 &&
          c.totalSets === 46 &&
          !c.idByNormName.has('mitchell marsh') &&
          c.idByNormName.has('liam livingstone') &&
          c.idByNormName.has('kuldeep yadav')
      );
      assert.ok(old517Cand, 'Expected historical 517p-46s candidate containing Liam Livingstone');
      const livingstoneOldId = old517Cand.idByNormName.get('liam livingstone')!;
      let old517Save = sanitizeSaveForPrePrasadCatalog(save9.save);
      const toOld517Id = (currentId: string): string => lookupHistoricalId(old517Cand, currentId);
      old517Save.metadata.catalogVersion = 'ipl-pool-v2-517p-46s';
      old517Save.playerCatalog = {
        catalogVersion: 'ipl-pool-v2-517p-46s',
        totalPlayers: 517,
        totalSets: 46,
        setOrder: [...old517Cand.setOrder],
        playerIds: [...old517Cand.playerIds]
      };
      if (old517Save.auction) {
        old517Save.auction.queuePlayerIds = [...old517Cand.playerIds];
        if (old517Save.auction.currentPlayer) {
          old517Save.auction.currentPlayer.id = toOld517Id(old517Save.auction.currentPlayer.id);
        }
        for (const sold of old517Save.auction.soldPlayers) {
          sold.player.id = toOld517Id(sold.player.id);
        }
        for (const team of Object.values(old517Save.auction.franchises)) {
          for (const p of team.squad) {
            p.playerId = toOld517Id(p.playerId);
          }
        }
        old517Save.auction.unsoldPlayerIds = [
          ...old517Save.auction.unsoldPlayerIds.map(toOld517Id),
          livingstoneOldId
        ];
        for (const feed of old517Save.auction.activityFeed) {
          if (feed.playerId !== 'system' && feed.playerId !== 'auction-system') {
            feed.playerId = toOld517Id(feed.playerId);
          }
        }
      }
      if (old517Save.season) {
        for (const team of Object.values(old517Save.season.franchises)) {
          for (const p of team.squad) {
            p.playerId = toOld517Id(p.playerId);
          }
        }
        old517Save.season.unsoldPoolIds = [
          ...old517Save.season.unsoldPoolIds.map(toOld517Id),
          livingstoneOldId
        ];
        for (const fx of old517Save.season.fixtures) {
          if (fx.result?.playerOfTheMatchId) {
            fx.result.playerOfTheMatchId = toOld517Id(fx.result.playerOfTheMatchId);
          }
          if (fx.preparation) {
            for (const sel of [fx.preparation.homeSelection, fx.preparation.awaySelection]) {
              sel.playingXIIds = sel.playingXIIds.map(toOld517Id);
              sel.captainId = toOld517Id(sel.captainId);
              sel.viceCaptainId = toOld517Id(sel.viceCaptainId);
              sel.wicketkeeperId = toOld517Id(sel.wicketkeeperId);
              sel.battingOrderIds = sel.battingOrderIds.map(toOld517Id);
              sel.preferredBowlerIds = sel.preferredBowlerIds.map(toOld517Id);
              sel.substituteBenchIds = sel.substituteBenchIds.map(toOld517Id);
              sel.impactPlayerCandidateIds = sel.impactPlayerCandidateIds.map(toOld517Id);
              if (sel.primaryImpactPlayerId) {
                sel.primaryImpactPlayerId = toOld517Id(sel.primaryImpactPlayerId);
              }
            }
          }
          if (fx.matchState) {
            const ms = fx.matchState;
            if (ms.result?.playerOfTheMatchId) {
              ms.result.playerOfTheMatchId = toOld517Id(ms.result.playerOfTheMatchId);
            }
            for (const sub of [ms.impactSubUsed.home, ms.impactSubUsed.away]) {
              if (!sub) continue;
              sub.subInPlayerId = toOld517Id(sub.subInPlayerId);
              sub.replacedPlayerId = toOld517Id(sub.replacedPlayerId);
            }
            for (const inn of ms.innings) {
              if (!inn) continue;
              inn.activeXIIds = inn.activeXIIds.map(toOld517Id);
              inn.battingOrderIds = inn.battingOrderIds.map(toOld517Id);
              if (inn.strikerId) inn.strikerId = toOld517Id(inn.strikerId);
              if (inn.nonStrikerId) inn.nonStrikerId = toOld517Id(inn.nonStrikerId);
              if (inn.currentBowlerId) inn.currentBowlerId = toOld517Id(inn.currentBowlerId);
              if (inn.lastOverBowlerId) inn.lastOverBowlerId = toOld517Id(inn.lastOverBowlerId);
              for (const b of inn.battingCard) {
                b.playerId = toOld517Id(b.playerId);
                if (b.bowlerId) b.bowlerId = toOld517Id(b.bowlerId);
                if (b.fielderId) b.fielderId = toOld517Id(b.fielderId);
              }
              for (const bw of inn.bowlingCard) {
                bw.playerId = toOld517Id(bw.playerId);
              }
              for (const f of inn.fallOfWickets) {
                f.batterId = toOld517Id(f.batterId);
              }
              for (const ev of inn.deliveries) {
                ev.strikerId = toOld517Id(ev.strikerId);
                ev.nonStrikerId = toOld517Id(ev.nonStrikerId);
                ev.bowlerId = toOld517Id(ev.bowlerId);
                if (ev.dismissedPlayerId) ev.dismissedPlayerId = toOld517Id(ev.dismissedPlayerId);
                if (ev.fielderId) ev.fielderId = toOld517Id(ev.fielderId);
              }
              for (const ev of inn.currentOverEvents) {
                ev.strikerId = toOld517Id(ev.strikerId);
                ev.nonStrikerId = toOld517Id(ev.nonStrikerId);
                ev.bowlerId = toOld517Id(ev.bowlerId);
                if (ev.dismissedPlayerId) ev.dismissedPlayerId = toOld517Id(ev.dismissedPlayerId);
                if (ev.fielderId) ev.fielderId = toOld517Id(ev.fielderId);
              }
            }
          }
        }
      }
      if (old517Save.derivedStats) {
        for (const bucket of [
          old517Save.derivedStats.orangeCap,
          old517Save.derivedStats.purpleCap,
          old517Save.derivedStats.mostSixes,
          old517Save.derivedStats.mvpLeaders
        ]) {
          for (const row of bucket) {
            row.playerId = toOld517Id(row.playerId);
          }
        }
      }
      old517Save = rewriteHistoricalPlayerNames(old517Save);
      old517Save.metadata.checksumSha256 = computePortableSaveChecksum(old517Save);
      const r26g = await previewAndRestoreSave(srvAfterWipe.baseUrl, old517Save, 'NEW_GAME');
      assert.ok(r26g.preview.migrationNotes.length > 0, '517p-46s restore must report migration notes');
      assert.ok(
        !r26g.restore.season!.unsoldPoolIds.includes(livingstoneOldId),
        'Removed unbought Liam Livingstone must be pruned from 517p-46s unsold pool'
      );
      for (const team of Object.values(r26g.restore.season!.franchises)) {
        for (const p of team.squad) {
          assert.strictEqual(
            normalizePlayerName(PLAYER_BY_ID[p.playerId].name),
            canonicalCurrentNorm(p.name)
          );
        }
      }

      console.log('   [OK] Scenario 26 passed.');
    } finally {
      await srvAfterWipe.stop();
      await fs.rm(wipedDataDir, { recursive: true, force: true }).catch(() => {});
    }

    console.log('\nPASS: All 26 Portable Game Save, Restore & Historical Compatibility scenarios passed!');
  } finally {
    await srvMain.stop();
    await srvClean.stop();
    await fs.rm(mainDataDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(secondaryDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

void main().catch((err) => {
  console.error('\n[PORTABLE SAVE & RESTORE TEST FAILURE]', err);
  process.exit(1);
});
