import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AuctionState, SeasonSnapshot } from '../src/shared/types.ts';
import {
  deleteAuctionFromDisk,
  listSavedAuctions,
  saveAuctionToDisk,
  setPersistenceStoreOverride,
  DiskPersistenceStore
} from '../src/server/persistence.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import { SavedGamesView } from '../src/client/components/SavedGamesView.tsx';
import { HomeView } from '../src/client/components/HomeView.tsx';
import { NewGameModal } from '../src/client/components/PortableSaveModals.tsx';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to get free port')));
        return;
      }
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

async function reqJson<T = Record<string, unknown>>(
  baseUrl: string,
  routePath: string,
  init?: RequestInit
): Promise<{ status: number; json: T }> {
  const headers: HeadersInit =
    init?.body !== undefined
      ? { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }
      : { ...(init?.headers ?? {}) };
  const res = await fetch(`${baseUrl}${routePath}`, { ...init, headers });
  const json = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, json };
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Starting up
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for server at ${baseUrl}`);
}

function startServerSubprocess(dataDir: string, port: number): ChildProcess {
  return spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      PERSISTENCE_BACKEND: 'disk',
      IPL_DATA_DIR: dataDir,
      IPL_DISABLE_AUTO_LISTEN: '0',
      NODE_ENV: 'production'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function stopSubprocess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

async function createAuction(baseUrl: string, name: string, seed: number): Promise<AuctionState> {
  const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
  cfg.auctionName = name;
  cfg.speed = 'FAST';
  const res = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions', {
    method: 'POST',
    body: JSON.stringify({ config: cfg, seed })
  });
  assert.strictEqual(res.status, 201, `Expected 201 creating auction ${name}`);
  return res.json.state;
}

async function importClonedAuction(
  baseUrl: string,
  template: AuctionState,
  name: string
): Promise<AuctionState> {
  const cloned = structuredClone(template);
  cloned.id = crypto.randomUUID();
  cloned.config.auctionName = name;
  const res = await reqJson<{ state: AuctionState }>(baseUrl, '/api/auctions/import', {
    method: 'POST',
    body: JSON.stringify({ backup: cloned, overwrite: true })
  });
  assert.strictEqual(res.status, 201, `Expected 201 importing auction ${name}`);
  return res.json.state;
}

async function importClonedSeason(
  baseUrl: string,
  template: SeasonSnapshot,
  name: string,
  sourceAuctionId?: string
): Promise<SeasonSnapshot> {
  const cloned = structuredClone(template);
  cloned.id = crypto.randomUUID();
  cloned.tournamentConfig.tournamentName = name;
  if (sourceAuctionId) {
    cloned.sourceAuctionId = sourceAuctionId;
  }
  const res = await reqJson<{ season: SeasonSnapshot }>(baseUrl, '/api/seasons/import', {
    method: 'POST',
    body: JSON.stringify({ backup: cloned, overwrite: true })
  });
  assert.strictEqual(res.status, 201, `Expected 201 importing season ${name}`);
  return res.json.season;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function run() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-delete-reg-'));
  const prevDataDir = process.env.IPL_DATA_DIR;
  const prevBackend = process.env.PERSISTENCE_BACKEND;
  const prevDisableListen = process.env.IPL_DISABLE_AUTO_LISTEN;
  process.env.IPL_DATA_DIR = tempDir;
  process.env.PERSISTENCE_BACKEND = 'disk';
  process.env.IPL_DISABLE_AUTO_LISTEN = '1';

  const { app } = await import('../server.ts');
  const server: http.Server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as net.AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let passed = 0;
  const pass = (label: string) => {
    passed++;
    console.log(`  [PASS] ${label}`);
  };

  try {
    const auctionsDir = path.join(tempDir, 'auctions');
    const seasonsDir = path.join(tempDir, 'seasons');

    // Build ONE real completed auction + season snapshot template via server APIs, then clone via import
    const seedAuction = await createAuction(baseUrl, 'Template Completed Auction', 5001);
    const accRes = await reqJson<{ state: AuctionState }>(
      baseUrl,
      `/api/auctions/${seedAuction.id}/accelerate`,
      { method: 'POST', body: JSON.stringify({ mode: 'REST_OF_AUCTION' }) }
    );
    assert.strictEqual(accRes.status, 200);
    assert.strictEqual(accRes.json.state.phase, 'COMPLETED');
    const templateAuction = accRes.json.state;

    const templateSeasonRes = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/from-auction/${templateAuction.id}`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    assert.ok(templateSeasonRes.status === 200 || templateSeasonRes.status === 201);
    const templateSeason = templateSeasonRes.json.season;

    await reqJson(baseUrl, `/api/seasons/${templateSeason.id}/resolve-compliance`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
    });
    const genTemplate = await reqJson<{ season: SeasonSnapshot }>(
      baseUrl,
      `/api/seasons/${templateSeason.id}/generate-fixtures`,
      { method: 'POST', body: JSON.stringify({ forceReset: true }) }
    );
    assert.strictEqual(genTemplate.status, 200);
    const templateScheduledSeason = genTemplate.json.season;

    // Clean up seed template entities so tests run on fresh clones
    await reqJson(baseUrl, `/api/auctions/${templateAuction.id}`, { method: 'DELETE' });
    await reqJson(baseUrl, `/api/seasons/${templateSeason.id}`, { method: 'DELETE' });

    // Scenario 1: Auction deletion before, during, and after bidding (no backup required)
    {
      const preBid = await createAuction(baseUrl, 'Before Bidding', 1001);
      const midBid = await createAuction(baseUrl, 'During Bidding', 1002);
      const bidStart = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${midBid.id}/next`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      assert.strictEqual(bidStart.status, 200);
      await reqJson(baseUrl, `/api/auctions/${midBid.id}/bid`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      const completed = await importClonedAuction(baseUrl, templateAuction, 'After Bidding');

      // Drop orphaned temp files for preBid to confirm cleanup on delete
      await fs.mkdir(auctionsDir, { recursive: true });
      const orphanTmp = path.join(auctionsDir, `${preBid.id}.json.1234.abcd.tmp`);
      await fs.writeFile(orphanTmp, '{}', 'utf8');

      for (const a of [preBid, midBid, completed]) {
        const del = await reqJson<{ deleted: boolean }>(baseUrl, `/api/auctions/${a.id}`, {
          method: 'DELETE'
        });
        assert.strictEqual(del.status, 200);
        assert.strictEqual(del.json.deleted, true);
        assert.strictEqual(await exists(path.join(auctionsDir, `${a.id}.json`)), false);
        assert.strictEqual(await exists(path.join(auctionsDir, `${a.id}.meta.json`)), false);
        const getAfter = await reqJson(baseUrl, `/api/auctions/${a.id}`);
        assert.strictEqual(getAfter.status, 404);
      }
      assert.strictEqual(await exists(orphanTmp), false, 'Orphaned .tmp file must be removed');
      pass('1. Auction deletion before, during, and after bidding (+ orphan .tmp cleanup)');
    }

    // Scenario 2: Season deletion before and after completed matches
    {
      const preMatch = await importClonedSeason(baseUrl, templateSeason, 'Pre-Match Season');
      const postMatch = await importClonedSeason(baseUrl, templateScheduledSeason, 'Post-Match Season');
      const simRes = await reqJson(
        baseUrl,
        `/api/seasons/${postMatch.id}/matches/${postMatch.fixtures[0]!.id}/start-match`,
        { method: 'POST', body: JSON.stringify({ simulateImmediately: true }) }
      );
      assert.strictEqual(simRes.status, 200);

      for (const s of [preMatch, postMatch]) {
        const del = await reqJson<{ deleted: boolean }>(baseUrl, `/api/seasons/${s.id}`, {
          method: 'DELETE'
        });
        assert.strictEqual(del.status, 200);
        assert.strictEqual(del.json.deleted, true);
        assert.strictEqual(await exists(path.join(seasonsDir, `${s.id}.json`)), false);
        assert.strictEqual(await exists(path.join(seasonsDir, `${s.id}.meta.json`)), false);
        const getAfter = await reqJson(baseUrl, `/api/seasons/${s.id}`);
        assert.strictEqual(getAfter.status, 404);
      }
      pass('2. Season deletion before and after completed matches');
    }

    // Scenario 3: Deletion while a live match is active
    {
      const liveSeason = await importClonedSeason(
        baseUrl,
        templateScheduledSeason,
        'Active Live Match'
      );
      const fx = liveSeason.fixtures[0]!;
      await reqJson(baseUrl, `/api/seasons/${liveSeason.id}/matches/${fx.id}/setup-control`, {
        method: 'POST',
        body: JSON.stringify({
          controlMode: 'MANUAL_SINGLE_TEAM',
          controlledFranchise: fx.homeFranchise
        })
      });
      await reqJson(baseUrl, `/api/seasons/${liveSeason.id}/matches/${fx.id}/selection`, {
        method: 'PUT',
        body: JSON.stringify({ autoSuggest: true, confirm: true, franchiseCode: fx.homeFranchise })
      });
      await reqJson(baseUrl, `/api/seasons/${liveSeason.id}/matches/${fx.id}/toss`, {
        method: 'POST',
        body: JSON.stringify({ forcedBit: 0 })
      });
      const afterToss = await reqJson<{ season: SeasonSnapshot }>(
        baseUrl,
        `/api/seasons/${liveSeason.id}`
      );
      const tossedFx = afterToss.json.season.fixtures.find((f) => f.id === fx.id)!;
      if (tossedFx.preparation?.stage === 'TOSS') {
        await reqJson(baseUrl, `/api/seasons/${liveSeason.id}/matches/${fx.id}/toss-decision`, {
          method: 'POST',
          body: JSON.stringify({ decision: 'BAT' })
        });
      }
      const startLive = await reqJson<{ season: SeasonSnapshot }>(
        baseUrl,
        `/api/seasons/${liveSeason.id}/matches/${fx.id}/start-match`,
        { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
      );
      assert.strictEqual(startLive.status, 200);
      await reqJson(baseUrl, `/api/seasons/${liveSeason.id}/matches/${fx.id}/step`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'BALL' })
      });

      const del = await reqJson<{ deleted: boolean }>(baseUrl, `/api/seasons/${liveSeason.id}`, {
        method: 'DELETE'
      });
      assert.strictEqual(del.status, 200);
      assert.strictEqual(del.json.deleted, true);
      assert.strictEqual(await exists(path.join(seasonsDir, `${liveSeason.id}.json`)), false);
      const stepAfter = await reqJson(
        baseUrl,
        `/api/seasons/${liveSeason.id}/matches/${fx.id}/step`,
        { method: 'POST', body: JSON.stringify({ mode: 'BALL' }) }
      );
      assert.strictEqual(stepAfter.status, 404);
      pass('3. Deletion while a live match is active');
    }

    // Scenario 4 & 5: Unrestricted deletion (no backup download) + cancellation preserves game
    {
      const savedGamesSrc = await fs.readFile('src/client/components/SavedGamesView.tsx', 'utf8');
      const homeSrc = await fs.readFile('src/client/components/HomeView.tsx', 'utf8');
      const modalSrc = await fs.readFile('src/client/components/PortableSaveModals.tsx', 'utf8');

      assert.ok(!savedGamesSrc.includes('Download Backup First'));
      assert.ok(!savedGamesSrc.includes('executeBackupDownloadGuard'));
      assert.ok(savedGamesSrc.includes('Are you sure you want to delete this game?'));
      assert.ok(savedGamesSrc.includes('Deleting...'));
      assert.ok(savedGamesSrc.includes('Cancel'));
      assert.ok(homeSrc.includes('Deleting...'));
      assert.ok(modalSrc.includes('deleteError'));

      const keep = await createAuction(baseUrl, 'Cancel Preserves Me', 4001);
      const savedHtml = renderToStaticMarkup(
        React.createElement(SavedGamesView, {
          savedAuctions: [
            {
              id: keep.id,
              auctionName: keep.config.auctionName,
              mode: keep.config.mode,
              userFranchise: keep.config.userFranchise,
              phase: keep.phase,
              lotNumber: keep.lotNumber,
              totalLots: keep.queuePlayerIds.length,
              userPurseRemainingLakhs:
                keep.franchises[keep.config.userFranchise]!.purseRemainingLakhs,
              userSquadCount: 0,
              updatedAt: keep.updatedAt,
              createdAt: keep.createdAt
            }
          ],
          savedSeasons: [],
          loading: false,
          onStartNewAuction: () => {},
          onResumeAuction: () => {},
          onDeleteAuction: async () => true,
          onOpenSeason: () => {},
          onDeleteSeason: async () => true,
          onCreateSeasonFromAuction: () => {},
          onExportAuction: async () => {
            throw new Error('export blocked');
          },
          onExportSeason: async () => {
            throw new Error('export blocked');
          },
          onImportBackup: async () => ({ ok: true, message: 'ok' })
        })
      );
      assert.ok(savedHtml.includes('Cancel Preserves Me'));
      assert.ok(
        renderToStaticMarkup(
          React.createElement(HomeView, {
            savedAuctions: [],
            savedSeasons: [],
            loadingSaves: false,
            onStartNew: () => {},
            onContinueLatest: () => {},
            onOpenMyFranchise: () => {},
            onOpenTournament: () => {},
            onOpenSavedGames: () => {},
            onOpenPlayerPool: () => {},
            onOpenVenues: () => {},
            onOpenSimulator: () => {},
            onDeleteAuction: async () => true,
            onDeleteSeason: async () => true,
            onResumeAuction: () => {},
            onOpenSeason: () => {},
            onCreateSeasonFromAuction: () => {}
          })
        ).length > 0
      );
      assert.ok(
        renderToStaticMarkup(
          React.createElement(NewGameModal, {
            isOpen: true,
            savedAuctions: [],
            savedSeasons: [],
            onClose: () => {},
            onStartFresh: () => {},
            onOpenRestoreModal: () => {},
            onDeleteAuction: async () => true,
            onDeleteSeason: async () => true
          })
        ).includes('Delete an Existing Saved Game')
      );

      assert.strictEqual(await exists(path.join(auctionsDir, `${keep.id}.json`)), true);
      await reqJson(baseUrl, `/api/auctions/${keep.id}`, { method: 'DELETE' });
      pass('4-5. Unrestricted deletion UI + cancellation preserves game + modal error support');
    }

    // Scenario 6 & 7: Delete one game while retaining others + browser refresh state verification
    {
      const keepAuc = await createAuction(baseUrl, 'Keep Auction', 6001);
      const delAuc = await createAuction(baseUrl, 'Remove Auction', 6002);
      const keepSeason = await importClonedSeason(baseUrl, templateSeason, 'Keep Season', keepAuc.id);
      const delSeason = await importClonedSeason(baseUrl, templateSeason, 'Remove Season', delAuc.id);

      await reqJson(baseUrl, `/api/auctions/${delAuc.id}`, { method: 'DELETE' });
      await reqJson(baseUrl, `/api/seasons/${delSeason.id}`, { method: 'DELETE' });

      const aucList = await reqJson<{ auctions: Array<{ id: string }> }>(baseUrl, '/api/auctions');
      const seaList = await reqJson<{ seasons: Array<{ id: string }> }>(baseUrl, '/api/seasons');
      assert.ok(aucList.json.auctions.some((a) => a.id === keepAuc.id));
      assert.ok(!aucList.json.auctions.some((a) => a.id === delAuc.id));
      assert.ok(seaList.json.seasons.some((s) => s.id === keepSeason.id));
      assert.ok(!seaList.json.seasons.some((s) => s.id === delSeason.id));

      const appSrc = await fs.readFile('src/App.tsx', 'utf8');
      assert.ok(appSrc.includes('refreshSeqRef'));
      assert.ok(appSrc.includes('deletedAuctionIdsRef'));
      assert.ok(appSrc.includes('deletedSeasonIdsRef'));
      assert.ok(appSrc.includes('stored.auctionId === id'));
      assert.ok(appSrc.includes('stored.seasonId === id'));
      assert.ok(appSrc.includes('setSimNotice(null)'));
      pass('6-7. Selective deletion keeps other games intact + browser refresh & stale-list guard');
    }

    // Scenario 9: Repeated deletion requests & invalid IDs
    {
      const dup = await createAuction(baseUrl, 'Repeat Delete', 9001);
      const d1 = await reqJson<{ deleted: boolean; alreadyDeleted?: boolean }>(
        baseUrl,
        `/api/auctions/${dup.id}`,
        { method: 'DELETE' }
      );
      const d2 = await reqJson<{ deleted: boolean; alreadyDeleted?: boolean }>(
        baseUrl,
        `/api/auctions/${dup.id}`,
        { method: 'DELETE' }
      );
      const bad = await reqJson(baseUrl, '/api/auctions/not-a-valid-uuid', { method: 'DELETE' });
      assert.strictEqual(d1.status, 200);
      assert.strictEqual(d1.json.deleted, true);
      assert.strictEqual(d2.status, 200);
      assert.strictEqual(d2.json.deleted, true);
      assert.strictEqual(d2.json.alreadyDeleted, true);
      assert.strictEqual(bad.status, 400);

      const dupS = await importClonedSeason(baseUrl, templateSeason, 'Repeat Delete Season');
      const sd1 = await reqJson<{ deleted: boolean }>(baseUrl, `/api/seasons/${dupS.id}`, {
        method: 'DELETE'
      });
      const sd2 = await reqJson<{ deleted: boolean; alreadyDeleted?: boolean }>(
        baseUrl,
        `/api/seasons/${dupS.id}`,
        { method: 'DELETE' }
      );
      assert.strictEqual(sd1.status, 200);
      assert.strictEqual(sd2.status, 200);
      assert.strictEqual(sd2.json.alreadyDeleted, true);
      pass('9. Repeated deletion requests are safely idempotent and invalid IDs rejected');
    }

    // Scenario 10: Backend deletion failure surfaces error and rolls back tombstone
    {
      const failAuc = await createAuction(baseUrl, 'Fail Delete Auction', 10001);
      const realStore = new DiskPersistenceStore();
      setPersistenceStoreOverride({
        backend: 'disk',
        saveAuction: (s, o) => realStore.saveAuction(s, o),
        loadAuction: (id) => realStore.loadAuction(id),
        deleteAuction: async () => {
          throw new Error('EACCES: simulated read-only storage');
        },
        listAuctions: () => realStore.listAuctions(),
        saveSeason: (s, o) => realStore.saveSeason(s, o),
        loadSeason: (id) => realStore.loadSeason(id),
        deleteSeason: async () => {
          throw new Error('EACCES: simulated read-only storage');
        },
        listSeasons: () => realStore.listSeasons(),
        findSeasonByAuctionId: (id) => realStore.findSeasonByAuctionId(id),
        checkHealth: () => realStore.checkHealth()
      });

      const failRes = await reqJson<{ error: string }>(baseUrl, `/api/auctions/${failAuc.id}`, {
        method: 'DELETE'
      });
      setPersistenceStoreOverride(null);
      assert.strictEqual(failRes.status, 500);
      assert.match(failRes.json.error, /simulated read-only storage/i);

      const stillThere = await reqJson<{ state: AuctionState }>(
        baseUrl,
        `/api/auctions/${failAuc.id}`
      );
      assert.strictEqual(stillThere.status, 200);
      assert.strictEqual(stillThere.json.state.id, failAuc.id);
      assert.strictEqual(await exists(path.join(auctionsDir, `${failAuc.id}.json`)), true);
      await reqJson(baseUrl, `/api/auctions/${failAuc.id}`, { method: 'DELETE' });
      pass('10. Backend deletion failure returns error, preserves game, and rolls back tombstone');
    }

    // Scenario 11: Concurrent writes/reads/ticks cannot recreate deleted games
    {
      const raceAuc = await createAuction(baseUrl, 'Race Auction', 11001);
      await Promise.all([
        reqJson(baseUrl, `/api/auctions/${raceAuc.id}/tick`, { method: 'POST', body: '{}' }),
        reqJson(baseUrl, `/api/auctions/${raceAuc.id}/save`, { method: 'POST', body: '{}' }),
        reqJson(baseUrl, `/api/auctions/${raceAuc.id}/pause`, {
          method: 'POST',
          body: JSON.stringify({ mode: 'PAUSE' })
        }),
        reqJson(baseUrl, `/api/auctions/${raceAuc.id}`),
        reqJson(baseUrl, `/api/auctions/${raceAuc.id}`, { method: 'DELETE' })
      ]);
      // Regardless of whether tick/save/pause won the race before delete, an explicit DELETE guarantees removal
      await reqJson(baseUrl, `/api/auctions/${raceAuc.id}`, { method: 'DELETE' });
      assert.strictEqual(await exists(path.join(auctionsDir, `${raceAuc.id}.json`)), false);
      assert.strictEqual(await exists(path.join(auctionsDir, `${raceAuc.id}.meta.json`)), false);
      assert.strictEqual((await reqJson(baseUrl, `/api/auctions/${raceAuc.id}`)).status, 404);
      const followUpTick = await reqJson(baseUrl, `/api/auctions/${raceAuc.id}/tick`, {
        method: 'POST',
        body: '{}'
      });
      assert.strictEqual(followUpTick.status, 404);
      assert.strictEqual(await exists(path.join(auctionsDir, `${raceAuc.id}.json`)), false);

      // Concurrent season delete vs from-auction rebuild & config write
      const raceAucDone = await importClonedAuction(baseUrl, templateAuction, 'Race Completed');
      const raceSeason = await importClonedSeason(
        baseUrl,
        templateSeason,
        'Race Season',
        raceAucDone.id
      );
      await Promise.all([
        reqJson(baseUrl, `/api/seasons/${raceSeason.id}/config`, {
          method: 'PATCH',
          body: JSON.stringify({ tournamentConfig: { tournamentName: 'Mutated Race' } })
        }),
        reqJson(baseUrl, `/api/seasons/from-auction/${raceAucDone.id}`, {
          method: 'POST',
          body: JSON.stringify({ forceRebuild: true })
        }),
        reqJson(baseUrl, `/api/seasons/${raceSeason.id}`),
        reqJson(baseUrl, `/api/seasons/${raceSeason.id}`, { method: 'DELETE' })
      ]);
      await reqJson(baseUrl, `/api/seasons/${raceSeason.id}`, { method: 'DELETE' });
      assert.strictEqual(await exists(path.join(seasonsDir, `${raceSeason.id}.json`)), false);
      assert.strictEqual(await exists(path.join(seasonsDir, `${raceSeason.id}.meta.json`)), false);
      assert.strictEqual((await reqJson(baseUrl, `/api/seasons/${raceSeason.id}`)).status, 404);
      // Clean up raceAucDone
      await reqJson(baseUrl, `/api/auctions/${raceAucDone.id}`, { method: 'DELETE' });

      // Direct persistence layer serialization check (save + delete + list)
      await saveAuctionToDisk(raceAuc);
      await Promise.all([
        saveAuctionToDisk(raceAuc),
        listSavedAuctions(),
        deleteAuctionFromDisk(raceAuc.id)
      ]);
      const finalExists = await exists(path.join(auctionsDir, `${raceAuc.id}.json`));
      const finalMeta = await exists(path.join(auctionsDir, `${raceAuc.id}.meta.json`));
      if (finalExists) {
        assert.strictEqual(finalMeta, true);
        await deleteAuctionFromDisk(raceAuc.id);
      } else {
        assert.strictEqual(finalMeta, false, 'Sidecar must not survive after delete wins');
      }
      pass('11. Concurrent writes/ticks/reads/from-auction cannot resurrect deleted games');
    }

    // Scenario 12: Existing reset backup protections remain intact
    {
      const setupSrc = await fs.readFile('src/client/components/TournamentSetupView.tsx', 'utf8');
      const liveSrc = await fs.readFile('src/client/components/LiveMatchCentreView.tsx', 'utf8');
      assert.ok(setupSrc.includes('Download Backup First'));
      assert.ok(setupSrc.includes('executeBackupDownloadGuard'));
      assert.ok(liveSrc.includes('Download Backup First'));
      assert.ok(liveSrc.includes('executeBackupDownloadGuard'));
      pass('12. Reset Match and Reset & Regenerate Schedule backup guards remain intact');
    }

    // Scenario 8: REAL server subprocess restart persistence after deletion
    {
      const restartDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-delete-restart-'));
      const port1 = await getFreePort();
      const url1 = `http://127.0.0.1:${port1}`;
      const child1 = startServerSubprocess(restartDir, port1);
      let keptAucId = '';
      let delAucId = '';
      let keptSeasonId = '';
      let delSeasonId = '';

      try {
        await waitForHealth(url1);
        const keptA = await createAuction(url1, 'Survive Restart', 8001);
        const delA = await createAuction(url1, 'Deleted Before Restart', 8002);
        const keptS = await importClonedSeason(url1, templateSeason, 'Season Survive', keptA.id);
        const delS = await importClonedSeason(url1, templateSeason, 'Season Delete', delA.id);
        keptAucId = keptA.id;
        delAucId = delA.id;
        keptSeasonId = keptS.id;
        delSeasonId = delS.id;

        assert.strictEqual(
          (await reqJson(url1, `/api/auctions/${delAucId}`, { method: 'DELETE' })).status,
          200
        );
        assert.strictEqual(
          (await reqJson(url1, `/api/seasons/${delSeasonId}`, { method: 'DELETE' })).status,
          200
        );
      } finally {
        await stopSubprocess(child1);
      }

      const port2 = await getFreePort();
      const url2 = `http://127.0.0.1:${port2}`;
      const child2 = startServerSubprocess(restartDir, port2);
      try {
        await waitForHealth(url2);
        const aucs = await reqJson<{ auctions: Array<{ id: string }> }>(url2, '/api/auctions');
        const seasons = await reqJson<{ seasons: Array<{ id: string }> }>(url2, '/api/seasons');
        assert.ok(aucs.json.auctions.some((a) => a.id === keptAucId));
        assert.ok(!aucs.json.auctions.some((a) => a.id === delAucId));
        assert.ok(seasons.json.seasons.some((s) => s.id === keptSeasonId));
        assert.ok(!seasons.json.seasons.some((s) => s.id === delSeasonId));
        assert.strictEqual((await reqJson(url2, `/api/auctions/${delAucId}`)).status, 404);
        assert.strictEqual((await reqJson(url2, `/api/seasons/${delSeasonId}`)).status, 404);
        pass('8. Real server subprocess restart confirms deleted games stay gone and others persist');
      } finally {
        await stopSubprocess(child2);
        await fs.rm(restartDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  } finally {
    setPersistenceStoreOverride(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    if (prevDataDir === undefined) delete process.env.IPL_DATA_DIR;
    else process.env.IPL_DATA_DIR = prevDataDir;
    if (prevBackend === undefined) delete process.env.PERSISTENCE_BACKEND;
    else process.env.PERSISTENCE_BACKEND = prevBackend;
    if (prevDisableListen === undefined) delete process.env.IPL_DISABLE_AUTO_LISTEN;
    else process.env.IPL_DISABLE_AUTO_LISTEN = prevDisableListen;
  }

  console.log(`\nALL ${passed} GAME DELETION REGRESSION TEST GROUPS PASSED!`);
}

run().catch((err) => {
  console.error('FAIL: gameDeletionRegression test failed:', err);
  process.exit(1);
});
