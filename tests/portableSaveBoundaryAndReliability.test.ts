import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {
  AuctionState,
  PortableGameSaveFile,
  PortableSavePreview,
  PortableSaveRestoreMode,
  SeasonSnapshot
} from '../src/shared/types.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import { computeStandingsTable, computeTournamentLeaders } from '../src/engine/tournamentStatsEngine.ts';
import {
  PORTABLE_SAVE_MAX_BYTES,
  computePortableSaveChecksum
} from '../src/server/portableSave.ts';

interface SubprocessServer {
  baseUrl: string;
  stop: () => Promise<void>;
  getMemory: () => Promise<{
    baseRss: number;
    baseHeapUsed: number;
    peakRss: number;
    peakHeapUsed: number;
    peakHeapTotal: number;
    peakExternal: number;
  }>;
}

async function startInstrumentedServer(dataDir: string): Promise<SubprocessServer> {
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const script = `
    const http = require('node:http');
    process.env.IPL_DISABLE_AUTO_LISTEN = '1';
    (async () => {
      const mod = await import('./server.ts');
      const baseMem = process.memoryUsage();
      let peakRss = baseMem.rss;
      let peakHeapUsed = baseMem.heapUsed;
      let peakHeapTotal = baseMem.heapTotal;
      let peakExternal = baseMem.external;
      const sample = () => {
        const m = process.memoryUsage();
        if (m.rss > peakRss) peakRss = m.rss;
        if (m.heapUsed > peakHeapUsed) peakHeapUsed = m.heapUsed;
        if (m.heapTotal > peakHeapTotal) peakHeapTotal = m.heapTotal;
        if (m.external > peakExternal) peakExternal = m.external;
      };
      const timer = setInterval(sample, 10);
      mod.app.get('/__test_mem', (_req, res) => {
        sample();
        res.json({
          baseRss: baseMem.rss,
          baseHeapUsed: baseMem.heapUsed,
          peakRss,
          peakHeapUsed,
          peakHeapTotal,
          peakExternal
        });
      });
      const srv = http.createServer(mod.app);
      srv.keepAliveTimeout = 65000;
      srv.listen(0, '127.0.0.1', () => {
        const a = srv.address();
        console.log('PORTABLE_RELIABILITY_READY:' + a.port);
      });
      process.on('SIGTERM', () => {
        clearInterval(timer);
        srv.close(() => process.exit(0));
      });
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
      reject(new Error(`Timed out starting instrumented server. stdout=${stdout} stderr=${stderr}`));
    }, 15000);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
      const match = /PORTABLE_RELIABILITY_READY:(\d+)/.exec(stdout);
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
      reject(new Error(`Instrumented server exited early with code ${code}. stderr=${stderr}`));
    });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    getMemory: async () => {
      const res = await fetch(`${baseUrl}/__test_mem`, { headers: { Connection: 'close' } });
      return (await res.json()) as {
        baseRss: number;
        baseHeapUsed: number;
        peakRss: number;
        peakHeapUsed: number;
        peakHeapTotal: number;
        peakExternal: number;
      };
    },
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

async function reqJson<T = any>(
  baseUrl: string,
  route: string,
  init?: RequestInit
): Promise<{ status: number; json: T; text: string }> {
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
    json: text ? (JSON.parse(text) as T) : ({} as T),
    text
  };
}

async function createCompleted94MatchSave(baseUrl: string): Promise<PortableGameSaveFile> {
  const created = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
    method: 'POST',
    body: JSON.stringify({
      config: {
        ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
        auctionName: 'Boundary Audit Dynasty',
        poolPreset: 'FULL',
        speed: 'FAST'
      },
      seed: 888421
    })
  });
  assert.strictEqual(created.status, 201);
  const auctionId = created.json.state.id;

  const accel = await reqJson<{ state: AuctionState }>(
    baseUrl,
    `/api/auctions/${auctionId}/accelerate`,
    { method: 'POST', body: '{}' }
  );
  assert.strictEqual(accel.status, 200);

  let season = (
    await reqJson<{ season: SeasonSnapshot }>(baseUrl, `/api/seasons/from-auction/${auctionId}`, {
      method: 'POST',
      body: '{}'
    })
  ).json.season;

  await reqJson(baseUrl, `/api/seasons/${season.id}/resolve-compliance`, {
    method: 'POST',
    body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
  });
  await reqJson(baseUrl, `/api/seasons/${season.id}/config`, {
    method: 'PATCH',
    body: JSON.stringify({
      tournamentConfig: { tournamentName: 'Boundary Audit IPL', impactPlayerEnabled: true },
      finalizeSetup: true
    })
  });
  season = (
    await reqJson<{ season: SeasonSnapshot }>(baseUrl, `/api/seasons/${season.id}/generate-fixtures`, {
      method: 'POST',
      body: '{}'
    })
  ).json.season;

  while (true) {
    const nextFx = season.fixtures.find((f) => f.status !== 'COMPLETED');
    if (!nextFx) break;
    season = (
      await reqJson<{ season: SeasonSnapshot }>(
        baseUrl,
        `/api/seasons/${season.id}/matches/${nextFx.id}/start-match`,
        { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
      )
    ).json.season;
  }
  assert.strictEqual(season.fixtures.length, 94);
  assert.strictEqual(season.tournamentStage, 'COMPLETED');

  const exp = await reqJson<{ filename: string; save: PortableGameSaveFile }>(
    baseUrl,
    '/api/portable-saves/export',
    {
      method: 'POST',
      body: JSON.stringify({ seasonId: season.id, activeRouteHint: 'TOURNAMENT' })
    }
  );
  assert.strictEqual(exp.status, 200);
  return exp.json.save;
}

function buildSaveToExactCompactBytes(
  baseSave: PortableGameSaveFile,
  exactTargetBytes: number
): { save: PortableGameSaveFile; rawJson: string; byteLength: number } {
  const save = structuredClone(baseSave);
  const season = save.season!;
  let curBytes = Buffer.byteLength(JSON.stringify(save), 'utf8');

  if (curBytes > exactTargetBytes) {
    for (let i = season.fixtures.length - 1; i >= 0 && curBytes > exactTargetBytes; i--) {
      const fx = season.fixtures[i];
      if (fx.matchState && Array.isArray(fx.matchState.commentary) && fx.matchState.commentary.length > 5) {
        fx.matchState.commentary = fx.matchState.commentary.slice(0, 5);
        curBytes = Buffer.byteLength(JSON.stringify(save), 'utf8');
      }
    }
  }

  // Leave ~64 KiB headroom for fine-grained exact string padding
  if (curBytes < exactTargetBytes - 65536) {
    const firstComment = season.fixtures[0].matchState!.commentary[0];
    const unitBytes = Buffer.byteLength(JSON.stringify({ ...firstComment, id: 'pad_00000' }), 'utf8') + 1;
    const needed = exactTargetBytes - 32768 - curBytes;
    const totalEntries = Math.max(0, Math.floor(needed / unitBytes));
    const perFx = Math.floor(totalEntries / season.fixtures.length);
    for (let fIdx = 0; fIdx < season.fixtures.length && perFx > 0; fIdx++) {
      const arr = season.fixtures[fIdx].matchState?.commentary;
      if (!arr) continue;
      for (let k = 0; k < perFx; k++) {
        arr.push({ ...firstComment, id: `pad_${String(k).padStart(5, '0')}` });
      }
    }
  }

  save.metadata.checksumSha256 = computePortableSaveChecksum(save);
  curBytes = Buffer.byteLength(JSON.stringify(save), 'utf8');
  const diff = exactTargetBytes - curBytes;
  assert.ok(
    diff >= 0,
    `Target ${exactTargetBytes} smaller than generated base ${curBytes}`
  );
  if (diff > 0) {
    const targetEntry = season.fixtures[0].matchState!.commentary[0];
    targetEntry.text += 'P'.repeat(diff);
    save.metadata.checksumSha256 = computePortableSaveChecksum(save);
  }

  const rawJson = JSON.stringify(save);
  const byteLength = Buffer.byteLength(rawJson, 'utf8');
  assert.strictEqual(
    byteLength,
    exactTargetBytes,
    `Expected exact ${exactTargetBytes} bytes, got ${byteLength}`
  );
  return { save, rawJson, byteLength };
}

function formatMiB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

async function runSizeBenchmarkAndVerify(
  baseSave: PortableGameSaveFile,
  label: string,
  targetBytes: number,
  options: { sendWrapped?: boolean } = {}
): Promise<{
  label: string;
  bytes: number;
  previewMs: number;
  restoreMs: number;
  peakRssMiB: string;
  peakHeapMiB: string;
  restoredSeason: SeasonSnapshot;
}> {
  const { save, rawJson, byteLength } = buildSaveToExactCompactBytes(baseSave, targetBytes);
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-rel-size-'));
  const srv = await startInstrumentedServer(dataDir);
  try {
    const t0 = performance.now();
    const previewRes = await fetch(
      `${srv.baseUrl}/api/portable-saves/preview?includeSave=false`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: options.sendWrapped ? JSON.stringify({ save }) : rawJson
      }
    );
    const previewBody = (await previewRes.json()) as { preview: PortableSavePreview };
    const t1 = performance.now();
    assert.strictEqual(previewRes.status, 200, `${label} preview failed: ${JSON.stringify(previewBody)}`);
    assert.strictEqual(previewBody.preview.valid, true);
    assert.strictEqual(previewBody.preview.checksumVerified, true);

    const t2 = performance.now();
    const restoreRes = await fetch(
      `${srv.baseUrl}/api/portable-saves/restore?mode=NEW_GAME&confirmReplace=false`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: options.sendWrapped
          ? JSON.stringify({ save, mode: 'NEW_GAME', confirmReplace: false })
          : rawJson
      }
    );
    const restoreBody = (await restoreRes.json()) as {
      restored: boolean;
      auction: AuctionState | null;
      season: SeasonSnapshot | null;
    };
    const t3 = performance.now();
    assert.strictEqual(
      restoreRes.status,
      201,
      `${label} restore failed: ${JSON.stringify(restoreBody)}`
    );
    assert.strictEqual(restoreBody.restored, true);
    assert.strictEqual(restoreBody.season!.fixtures.length, 94);
    assert.strictEqual(restoreBody.season!.champion, baseSave.season!.champion);
    assert.notStrictEqual(restoreBody.season!.id, baseSave.season!.id);
    assert.strictEqual(restoreBody.season!.sourceAuctionId, restoreBody.auction!.id);

    const mem = await srv.getMemory();
    return {
      label,
      bytes: byteLength,
      previewMs: Math.round(t1 - t0),
      restoreMs: Math.round(t3 - t2),
      peakRssMiB: formatMiB(mem.peakRss),
      peakHeapMiB: formatMiB(mem.peakHeapUsed),
      restoredSeason: restoreBody.season!
    };
  } finally {
    await srv.stop();
    await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main(): Promise<void> {
  console.log('=== PORTABLE SAVE BOUNDARY, MEMORY & RELIABILITY TEST SUITE ===');
  const seedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-rel-seed-'));
  const srvSeed = await startInstrumentedServer(seedDir);
  let base94Save: PortableGameSaveFile;

  try {
    // -------------------------------------------------------------------------
    // TEST 10: Complete 94-match tournament save size & integrity verification
    // -------------------------------------------------------------------------
    console.log('\n[10] Creating & verifying authentic 94-match completed tournament save...');
    base94Save = await createCompleted94MatchSave(srvSeed.baseUrl);
    const compact94Bytes = Buffer.byteLength(JSON.stringify(base94Save), 'utf8');
    console.log(
      `   [OK] 94-match save generated: ${(compact94Bytes / (1024 * 1024)).toFixed(2)} MiB (${compact94Bytes.toLocaleString()} bytes), champion=${base94Save.season!.champion}`
    );

    // Download endpoint serves compact valid JSON with attachment header
    const dlRes = await fetch(
      `${srvSeed.baseUrl}/api/portable-saves/download?seasonId=${encodeURIComponent(base94Save.season!.id)}`,
      { headers: { Connection: 'close' } }
    );
    assert.strictEqual(dlRes.status, 200);
    const dlText = await dlRes.text();
    assert.ok(Buffer.byteLength(dlText, 'utf8') < 10 * 1024 * 1024, 'Compact 94-match download must be < 10 MiB');
    const dlParsed = JSON.parse(dlText) as PortableGameSaveFile;
    assert.strictEqual(dlParsed.season!.fixtures.length, 94);
    assert.deepStrictEqual(
      computeStandingsTable(dlParsed.season!),
      computeStandingsTable(base94Save.season!)
    );
    assert.deepStrictEqual(
      computeTournamentLeaders(dlParsed.season!).topBatters.slice(0, 5),
      computeTournamentLeaders(base94Save.season!).topBatters.slice(0, 5)
    );
  } finally {
    await srvSeed.stop();
    await fs.rm(seedDir, { recursive: true, force: true }).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // TESTS 1-6: 5 MiB, 10 MiB, 20 MiB, 25 MiB, 29.8 MiB (near max), EXACT 30 MiB
  // ---------------------------------------------------------------------------
  console.log('\n[1-6] Benchmarking & verifying 5, 10, 20, 25, 29.8, and exact 30 MiB restores...');
  const sizeCases: Array<{ label: string; bytes: number; wrapped?: boolean }> = [
    { label: '5 MiB', bytes: 5 * 1024 * 1024 },
    { label: '10 MiB', bytes: 10 * 1024 * 1024 },
    { label: '20 MiB', bytes: 20 * 1024 * 1024 },
    { label: '25 MiB', bytes: 25 * 1024 * 1024 },
    { label: '29.8 MiB (near max)', bytes: Math.floor(29.8 * 1024 * 1024) },
    { label: 'Exact 30 MiB (unwrapped)', bytes: PORTABLE_SAVE_MAX_BYTES, wrapped: false },
    { label: 'Exact 30 MiB (wrapped)', bytes: PORTABLE_SAVE_MAX_BYTES, wrapped: true }
  ];

  for (const sc of sizeCases) {
    const res = await runSizeBenchmarkAndVerify(base94Save, sc.label, sc.bytes, {
      sendWrapped: Boolean(sc.wrapped)
    });
    console.log(
      `   [OK] ${res.label}: bytes=${res.bytes.toLocaleString()} | preview=${res.previewMs}ms | restore=${res.restoreMs}ms | peakRSS=${res.peakRssMiB} MiB | peakHeap=${res.peakHeapMiB} MiB`
    );
  }

  // ---------------------------------------------------------------------------
  // TESTS 7, 8, 9, 11, 13, 14, 15 in dedicated isolated server
  // ---------------------------------------------------------------------------
  const mainDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-rel-main-'));
  const srvMain = await startInstrumentedServer(mainDir);
  try {
    // Seed an existing game first so we can verify non-destruction on failed uploads
    const initialRestore = await fetch(
      `${srvMain.baseUrl}/api/portable-saves/restore?mode=NEW_GAME&confirmReplace=false`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: JSON.stringify(base94Save)
      }
    );
    assert.strictEqual(initialRestore.status, 201);
    const initialBody = (await initialRestore.json()) as {
      auction: AuctionState;
      season: SeasonSnapshot;
    };

    // TEST 7: Slightly above configured maximum -> HTTP 413 JSON error
    console.log('\n[7] Testing slightly above 30 MiB limit (+1 KiB unwrapped & +1 KiB wrapped)...');
    const overRaw = buildSaveToExactCompactBytes(base94Save, PORTABLE_SAVE_MAX_BYTES + 1024);
    const overUnwrappedPreview = await fetch(
      `${srvMain.baseUrl}/api/portable-saves/preview?includeSave=false`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: overRaw.rawJson
      }
    );
    assert.strictEqual(overUnwrappedPreview.status, 413);
    const overPreviewJson = (await overUnwrappedPreview.json()) as { error: string };
    assert.match(overPreviewJson.error, /30 MiB|maximum/i);

    const overWrappedRestore = await fetch(`${srvMain.baseUrl}/api/portable-saves/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ save: overRaw.save, mode: 'NEW_GAME', confirmReplace: false })
    });
    assert.strictEqual(overWrappedRestore.status, 413);
    const overRestoreJson = (await overWrappedRestore.json()) as { error: string };
    assert.match(overRestoreJson.error, /30 MiB|maximum/i);
    console.log('   [OK] Slightly oversized saves cleanly rejected with HTTP 413 JSON.');

    // TEST 8: Corrupted large JSON (~5 MiB truncated) -> HTTP 400 clean JSON error
    console.log('\n[8] Testing corrupted ~5 MiB JSON rejection...');
    const valid5M = buildSaveToExactCompactBytes(base94Save, 5 * 1024 * 1024);
    const truncated5M = valid5M.rawJson.slice(0, 4 * 1024 * 1024) + ',"corrupt":';
    const corruptRes = await fetch(`${srvMain.baseUrl}/api/portable-saves/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: truncated5M
    });
    assert.strictEqual(corruptRes.status, 400);
    const corruptJson = (await corruptRes.json()) as { error: string };
    assert.match(corruptJson.error, /corrupted JSON/i);
    console.log('   [OK] Large corrupted JSON rejected with HTTP 400.');

    // TEST 9: Large invalid checksum (~20 MiB with tampered checksum) -> HTTP 400 checksum error
    console.log('\n[9] Testing large ~20 MiB save with invalid checksum...');
    const badCheckSave = buildSaveToExactCompactBytes(base94Save, 20 * 1024 * 1024).save;
    const origHex = badCheckSave.metadata.checksumSha256;
    badCheckSave.metadata.checksumSha256 = (origHex[0] === 'a' ? 'b' : 'a') + origHex.slice(1);
    const badCheckRes = await fetch(
      `${srvMain.baseUrl}/api/portable-saves/restore?mode=NEW_GAME&confirmReplace=false`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: JSON.stringify(badCheckSave)
      }
    );
    assert.strictEqual(badCheckRes.status, 400);
    const badCheckJson = (await badCheckRes.json()) as { error: string };
    assert.match(badCheckJson.error, /checksum mismatch/i);
    console.log('   [OK] Large tampered checksum rejected with HTTP 400.');

    // TEST 13: Verify invalid uploads left existing games untouched
    console.log('\n[13] Verifying invalid/oversized uploads left existing games untouched...');
    const auctionsList = await reqJson<{ auctions: any[] }>(srvMain.baseUrl, '/api/auctions');
    const seasonsList = await reqJson<{ seasons: any[] }>(srvMain.baseUrl, '/api/seasons');
    assert.strictEqual(auctionsList.json.auctions.length, 1);
    assert.strictEqual(seasonsList.json.seasons.length, 1);
    assert.strictEqual(seasonsList.json.seasons[0].id, initialBody.season.id);
    const fetchedExisting = await reqJson<{ season: SeasonSnapshot }>(
      srvMain.baseUrl,
      `/api/seasons/${initialBody.season.id}`
    );
    assert.strictEqual(fetchedExisting.json.season.champion, base94Save.season!.champion);
    console.log('   [OK] Existing game data completely untouched after failed uploads.');

    // TEST 11 & 14 & 15: Restore as New Game twice from disk file without modifying original file & independent games
    console.log('\n[11, 14, 15] Testing original file immutability + two independent New Game restores...');
    const portableFilePath = path.join(mainDir, 'backup_copy.iplgame.json');
    const filePayload = JSON.stringify(base94Save);
    await fs.writeFile(portableFilePath, filePayload, 'utf8');
    const fileHashBefore = crypto.createHash('sha256').update(await fs.readFile(portableFilePath)).digest('hex');

    const fileContents1 = await fs.readFile(portableFilePath, 'utf8');
    const restoreA = await reqJson<{ auction: AuctionState; season: SeasonSnapshot }>(
      srvMain.baseUrl,
      '/api/portable-saves/restore?mode=NEW_GAME&confirmReplace=false',
      { method: 'POST', body: fileContents1 }
    );
    assert.strictEqual(restoreA.status, 201);

    const fileContents2 = await fs.readFile(portableFilePath, 'utf8');
    const restoreB = await reqJson<{ auction: AuctionState; season: SeasonSnapshot }>(
      srvMain.baseUrl,
      '/api/portable-saves/restore?mode=NEW_GAME&confirmReplace=false',
      { method: 'POST', body: fileContents2 }
    );
    assert.strictEqual(restoreB.status, 201);

    const fileHashAfter = crypto.createHash('sha256').update(await fs.readFile(portableFilePath)).digest('hex');
    assert.strictEqual(fileHashAfter, fileHashBefore, 'Original portable backup file must remain unchanged');

    assert.notStrictEqual(restoreA.json.auction.id, restoreB.json.auction.id);
    assert.notStrictEqual(restoreA.json.season.id, restoreB.json.season.id);
    assert.notStrictEqual(restoreA.json.season.id, base94Save.season!.id);
    assert.strictEqual(restoreA.json.season.sourceAuctionId, restoreA.json.auction.id);
    assert.strictEqual(restoreB.json.season.sourceAuctionId, restoreB.json.auction.id);
    for (const fx of restoreA.json.season.fixtures) {
      if (fx.matchState) assert.strictEqual(fx.matchState.seasonId, restoreA.json.season.id);
    }

    // Mutate restoreB (delete match #1) and verify restoreA remains untouched (94 completed matches)
    const delMatchB = await reqJson<{ season: SeasonSnapshot }>(
      srvMain.baseUrl,
      `/api/seasons/${restoreB.json.season.id}/matches/${restoreB.json.season.fixtures[0].id}`,
      { method: 'DELETE' }
    );
    assert.strictEqual(delMatchB.status, 200);
    assert.strictEqual(
      delMatchB.json.season.fixtures.filter((f) => f.status === 'COMPLETED').length,
      89
    );
    const checkA = await reqJson<{ season: SeasonSnapshot }>(
      srvMain.baseUrl,
      `/api/seasons/${restoreA.json.season.id}`
    );
    assert.strictEqual(
      checkA.json.season.fixtures.filter((f) => f.status === 'COMPLETED').length,
      94
    );
    console.log('   [OK] Multiple restores created genuinely independent games and left original file intact.');
  } finally {
    await srvMain.stop();
    await fs.rm(mainDir, { recursive: true, force: true }).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // TEST 12: REPLACE_EXISTING atomic rollback on mid-restore persistence failure
  // ---------------------------------------------------------------------------
  console.log('\n[12] Testing REPLACE_EXISTING atomic rollback when persistence fails mid-restore...');
  const rollbackDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-rel-rollback-'));
  const origWriteFile = fs.writeFile;
  try {
    process.env.IPL_DATA_DIR = rollbackDir;
    process.env.IPL_DISABLE_AUTO_LISTEN = '1';
    const mod = await import('../server.ts');
    const inProcSrv = http.createServer(mod.app);
    await new Promise<void>((r) => inProcSrv.listen(0, '127.0.0.1', r));
    const port = (inProcSrv.address() as { port: number }).port;
    const inProcUrl = `http://127.0.0.1:${port}`;

    try {
      // Establish baseline existing game via REPLACE_EXISTING or direct save of base94Save
      const baseSeedRes = await reqJson<{ auction: AuctionState; season: SeasonSnapshot }>(
        inProcUrl,
        '/api/portable-saves/restore',
        {
          method: 'POST',
          body: JSON.stringify({ save: base94Save, mode: 'REPLACE_EXISTING', confirmReplace: true })
        }
      );
      assert.strictEqual(baseSeedRes.status, 201);
      const originalAuctionName = baseSeedRes.json.auction.config.auctionName;
      const originalTournamentName = baseSeedRes.json.season.tournamentConfig.tournamentName;

      // Create an altered valid save targeting the exact same IDs for REPLACE_EXISTING
      const alteredSave = structuredClone(base94Save);
      alteredSave.auction!.config.auctionName = 'CORRUPTED_PARTIAL_REPLACE_AUCTION';
      alteredSave.season!.tournamentConfig.tournamentName = 'CORRUPTED_PARTIAL_REPLACE_SEASON';
      alteredSave.metadata.checksumSha256 = computePortableSaveChecksum(alteredSave);

      // Inject write failure specifically when writing the season temp file AFTER auction save succeeded
      let blockedSeasonWrite = false;
      (fs as any).writeFile = async (filePath: any, data: any, opts: any) => {
        if (typeof filePath === 'string' && filePath.includes(`${path.sep}seasons${path.sep}`) && filePath.endsWith('.tmp') && !blockedSeasonWrite) {
          blockedSeasonWrite = true;
          throw new Error('Simulated disk write I/O failure during season persistence');
        }
        return origWriteFile(filePath, data, opts);
      };

      const failedReplace = await reqJson<{ error: string }>(
        inProcUrl,
        '/api/portable-saves/restore',
        {
          method: 'POST',
          body: JSON.stringify({ save: alteredSave, mode: 'REPLACE_EXISTING', confirmReplace: true })
        }
      );
      (fs as any).writeFile = origWriteFile;
      assert.strictEqual(blockedSeasonWrite, true, 'Fault injection must fire during season write');
      assert.strictEqual(failedReplace.status, 400);
      assert.match(failedReplace.json.error, /Simulated disk write I\/O failure/);

      // Verify both auction AND season rolled back atomically in-memory AND on disk
      const afterAuction = await reqJson<{ state: AuctionState }>(
        inProcUrl,
        `/api/auctions/${base94Save.auction!.id}`
      );
      const afterSeason = await reqJson<{ season: SeasonSnapshot }>(
        inProcUrl,
        `/api/seasons/${base94Save.season!.id}`
      );
      assert.strictEqual(afterAuction.status, 200);
      assert.strictEqual(afterSeason.status, 200);
      assert.strictEqual(
        afterAuction.json.state.config.auctionName,
        originalAuctionName,
        'Auction must roll back to original name after season write failure'
      );
      assert.strictEqual(
        afterSeason.json.season.tournamentConfig.tournamentName,
        originalTournamentName,
        'Season must remain at original tournament name after rollback'
      );
      const diskAuction = JSON.parse(
        await fs.readFile(path.join(rollbackDir, 'auctions', `${base94Save.auction!.id}.json`), 'utf8')
      ) as AuctionState;
      const diskSeason = JSON.parse(
        await fs.readFile(path.join(rollbackDir, 'seasons', `${base94Save.season!.id}.json`), 'utf8')
      ) as SeasonSnapshot;
      assert.strictEqual(diskAuction.config.auctionName, originalAuctionName);
      assert.strictEqual(diskSeason.tournamentConfig.tournamentName, originalTournamentName);
      console.log('   [OK] REPLACE_EXISTING rolled back both auction & season atomically on mid-write failure.');
    } finally {
      (fs as any).writeFile = origWriteFile;
      await new Promise<void>((r) => inProcSrv.close(() => r()));
    }
  } finally {
    (fs as any).writeFile = origWriteFile;
    await fs.rm(rollbackDir, { recursive: true, force: true }).catch(() => {});
  }

  console.log('\nPASS: All 15 Portable Save Boundary, Memory & Reliability scenarios passed!');
}

void main().catch((err) => {
  console.error('\n[PORTABLE SAVE RELIABILITY FAILURE]', err);
  process.exit(1);
});
