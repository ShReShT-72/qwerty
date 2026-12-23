import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import { createInitialAuctionState, accelerateAuctionWithAI } from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  buildSeasonSnapshotFromAuction,
  ensureSeasonSchedule,
  prepareMatchForSeason,
  updateMatchSelectionForSeason,
  conductMatchTossForSeason,
  submitHumanTossDecisionForSeason,
  startOrSimulateLiveMatchForSeason
} from '../src/engine/seasonManager.ts';
import {
  DiskPersistenceStore,
  PersistenceConflictError,
  assertActivePersistenceBackend,
  cleanupOrphanedTempFiles,
  getPersistenceStore,
  saveAuctionToDisk,
  saveSeasonToDisk,
  setPersistenceStoreOverride
} from '../src/server/persistence.ts';
import {
  GcsPersistenceStore,
  type GcsBucketLike,
  type GcsObjectLike
} from '../src/server/gcsPersistenceStore.ts';
import { migrateDiskToGcs } from '../scripts/migrateDiskToGcs.ts';

interface StoredObject {
  data: Buffer;
  generation: number;
  metadata: Record<string, string>;
  contentType: string;
}

class InMemoryGcsBucket implements GcsBucketLike {
  readonly objects = new Map<string, StoredObject>();
  readonly downloadCounts = new Map<string, number>();
  nextGen = 1;
  failMetadataAccess = false;

  file(name: string): GcsObjectLike {
    const bucket = this;
    return {
      name,
      async save(data, options) {
        const current = bucket.objects.get(name);
        const precondition = options?.preconditionOpts?.ifGenerationMatch;
        if (precondition !== undefined) {
          const expected = String(precondition);
          const actual = current ? String(current.generation) : '0';
          if (expected !== actual) {
            throw Object.assign(
              new Error(`Condition not met for ${name} (expected=${expected}, actual=${actual})`),
              { code: 412 }
            );
          }
        }
        const buf = Buffer.isBuffer(data) ? Buffer.from(data) : Buffer.from(data, 'utf8');
        bucket.objects.set(name, {
          data: buf,
          generation: bucket.nextGen++,
          metadata: { ...(options?.metadata?.metadata ?? {}) },
          contentType: options?.contentType ?? options?.metadata?.contentType ?? 'application/octet-stream'
        });
      },
      async download() {
        bucket.downloadCounts.set(name, (bucket.downloadCounts.get(name) ?? 0) + 1);
        const current = bucket.objects.get(name);
        if (!current) {
          throw Object.assign(new Error(`No such object: ${name}`), { code: 404 });
        }
        return [Buffer.from(current.data)];
      },
      async delete(options) {
        const existed = bucket.objects.delete(name);
        if (!existed && !options?.ignoreNotFound) {
          throw Object.assign(new Error(`No such object: ${name}`), { code: 404 });
        }
      },
      async getMetadata() {
        const current = bucket.objects.get(name);
        if (!current) {
          throw Object.assign(new Error(`No such object: ${name}`), { code: 404 });
        }
        return [
          {
            generation: String(current.generation),
            metadata: { ...current.metadata }
          }
        ];
      }
    };
  }

  async getFiles(options?: { prefix?: string }): Promise<[GcsObjectLike[]]> {
    const prefix = options?.prefix ?? '';
    const matches: GcsObjectLike[] = [];
    for (const key of this.objects.keys()) {
      if (key.startsWith(prefix)) {
        matches.push(this.file(key));
      }
    }
    return [matches];
  }

  async getMetadata(): Promise<[Record<string, unknown>]> {
    if (this.failMetadataAccess) {
      throw Object.assign(new Error('Permission denied'), { code: 403 });
    }
    return [{ name: 'in-memory-test-bucket' }];
  }
}

async function runTests(): Promise<void> {
  const prevBackend = process.env.PERSISTENCE_BACKEND;
  const prevBucket = process.env.GCS_BUCKET;
  const prevPrefix = process.env.GCS_PREFIX;
  const prevDataDir = process.env.IPL_DATA_DIR;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-phase2b-'));

  try {
    // Test 1: Fail-loud guards for GCS (missing GCS_BUCKET) and Firestore
    process.env.PERSISTENCE_BACKEND = 'gcs';
    delete process.env.GCS_BUCKET;
    assert.throws(
      () => assertActivePersistenceBackend(),
      /GCS_BUCKET is not configured/i
    );
    assert.throws(
      () => getPersistenceStore(),
      /GCS_BUCKET is not configured/i
    );

    process.env.PERSISTENCE_BACKEND = 'firestore';
    assert.throws(
      () => assertActivePersistenceBackend(),
      /PERSISTENCE_BACKEND=firestore/i
    );
    console.log('[PASS] Test 1: Fail-loud guards for GCS & Firestore verified');

    // Test 2: GcsPersistenceStore gzipped round-trip, live match pending decision & metadata sidecars
    const bucket = new InMemoryGcsBucket();
    const gcsStore = new GcsPersistenceStore({
      bucketName: 'gs://test-ipl-saves/',
      prefix: '/prod/',
      bucket
    });

    const auction = createInitialAuctionState(getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), {
      seed: 202605
    });
    accelerateAuctionWithAI(auction, true);
    await gcsStore.saveAuction(auction, { isNew: true });

    const auctionObjPath = `prod/auctions/${auction.id}.json.gz`;
    const storedAuction = bucket.objects.get(auctionObjPath);
    assert.ok(storedAuction, 'Expected gzipped auction object in bucket');
    assert.equal(storedAuction.contentType, 'application/gzip');
    assert.ok(storedAuction.metadata.sha256?.length === 64, 'Expected sha256 object metadata');
    const uncompressedSize = Buffer.byteLength(JSON.stringify(auction), 'utf8');
    assert.ok(
      storedAuction.data.byteLength < uncompressedSize * 0.25,
      `Expected strong gzip compression (gz=${storedAuction.data.byteLength}, raw=${uncompressedSize})`
    );

    // Sidecar-based listing must NOT download .json.gz
    bucket.downloadCounts.clear();
    const auctionsList = await gcsStore.listAuctions();
    assert.equal(auctionsList.length, 1);
    assert.equal(auctionsList[0].id, auction.id);
    assert.equal(bucket.downloadCounts.get(auctionObjPath) ?? 0, 0);

    // Corrupt/delete sidecar -> fallback reads .json.gz and rebuilds sidecar
    bucket.objects.delete(`prod/auctions/${auction.id}.meta.json`);
    const rebuiltList = await gcsStore.listAuctions();
    assert.equal(rebuiltList.length, 1);
    assert.ok(bucket.objects.has(`prod/auctions/${auction.id}.meta.json`));

    // Season with live match & pending decision
    const season = buildSeasonSnapshotFromAuction(auction);
    ensureSeasonSchedule(season, true);
    const fx = season.fixtures[0];
    prepareMatchForSeason(season, fx.id);
    updateMatchSelectionForSeason(season, fx.id, {
      franchiseCode: fx.homeFranchise,
      autoSuggest: true,
      confirm: true
    });
    updateMatchSelectionForSeason(season, fx.id, {
      franchiseCode: fx.awayFranchise,
      autoSuggest: true,
      confirm: true
    });
    const tossed = conductMatchTossForSeason(season, fx.id, 0);
    if (tossed.preparation?.stage === 'TOSS') {
      submitHumanTossDecisionForSeason(season, fx.id, 'BAT');
    }
    startOrSimulateLiveMatchForSeason(season, fx.id, { simulateImmediately: false });
    await gcsStore.saveSeason(season, { isNew: true });

    const loadedSeason = await gcsStore.loadSeason(season.id);
    assert.ok(loadedSeason);
    assert.equal(loadedSeason.id, season.id);
    assert.equal(loadedSeason.sourceAuctionId, auction.id);
    assert.equal(loadedSeason.fixtures[0].status, 'IN_PROGRESS');
    assert.ok(loadedSeason.fixtures[0].matchState, 'Expected live matchState preserved');

    // findSeasonByAuctionId non-matching query skips .json.gz download using sidecar
    const seasonObjPath = `prod/seasons/${season.id}.json.gz`;
    bucket.downloadCounts.clear();
    const miss = await gcsStore.findSeasonByAuctionId('00000000-0000-4000-8000-000000000099');
    assert.equal(miss, null);
    assert.equal(bucket.downloadCounts.get(seasonObjPath) ?? 0, 0);

    const hit = await gcsStore.findSeasonByAuctionId(auction.id);
    assert.ok(hit);
    assert.equal(hit.id, season.id);

    // Health check reports ok & error cleanly
    const healthy = await gcsStore.checkHealth();
    assert.equal(healthy.ok, true);
    assert.equal(healthy.ephemeralDisk, false);
    bucket.failMetadataAccess = true;
    const unhealthy = await gcsStore.checkHealth();
    assert.equal(unhealthy.ok, false);
    bucket.failMetadataAccess = false;
    console.log('[PASS] Test 2: GcsPersistenceStore gzip, sidecars, fallback & live match round-trip verified');

    // Test 3: Optimistic concurrency (ifGenerationMatch: 0 & stale generation 412 -> PersistenceConflictError)
    await assert.rejects(
      () => gcsStore.saveAuction(auction, { isNew: true }),
      (err: unknown) => err instanceof PersistenceConflictError && err.status === 409
    );

    const writerA = new GcsPersistenceStore({ bucketName: 'test-ipl-saves', prefix: 'prod', bucket });
    const writerB = new GcsPersistenceStore({ bucketName: 'test-ipl-saves', prefix: 'prod', bucket });
    const copyA = await writerA.loadAuction(auction.id);
    const copyB = await writerB.loadAuction(auction.id);
    assert.ok(copyA && copyB);
    copyA.stateVersion = (copyA.stateVersion ?? 1) + 1;
    await writerA.saveAuction(copyA);
    copyB.stateVersion = (copyB.stateVersion ?? 1) + 1;
    await assert.rejects(
      () => writerB.saveAuction(copyB),
      (err: unknown) => err instanceof PersistenceConflictError && err.status === 409
    );
    console.log('[PASS] Test 3: Optimistic concurrency & 412 conflict detection verified');

    // Test 4: DiskPersistenceStore compact auction JSON, auction meta sidecar & stale .tmp cleanup
    process.env.PERSISTENCE_BACKEND = 'disk';
    delete process.env.GCS_BUCKET;
    process.env.IPL_DATA_DIR = tmpDir;

    await saveAuctionToDisk(auction);
    const diskAuctionPath = path.join(tmpDir, 'auctions', `${auction.id}.json`);
    const diskAuctionRaw = await fs.readFile(diskAuctionPath, 'utf8');
    assert.ok(!diskAuctionRaw.includes('\n  '), 'Expected compact JSON for auctions on disk');
    const diskMetaPath = path.join(tmpDir, 'auctions', `${auction.id}.meta.json`);
    await fs.stat(diskMetaPath);

    await saveSeasonToDisk(season);
    const diskStore = new DiskPersistenceStore();
    const diskAuctions = await diskStore.listAuctions();
    assert.equal(diskAuctions.length, 1);
    assert.equal(diskAuctions[0].id, auction.id);
    const foundOnDisk = await diskStore.findSeasonByAuctionId(auction.id);
    assert.ok(foundOnDisk && foundOnDisk.id === season.id);

    const staleTmp = path.join(tmpDir, 'auctions', `${auction.id}.json.123.deadbeef.tmp`);
    await fs.writeFile(staleTmp, 'partial', 'utf8');
    const oldTime = new Date(Date.now() - 60 * 60 * 1000);
    await fs.utimes(staleTmp, oldTime, oldTime);
    const removedCount = await cleanupOrphanedTempFiles();
    assert.equal(removedCount, 1);
    console.log('[PASS] Test 4: Disk compact JSON, auction meta sidecar, and orphan .tmp cleanup verified');

    // Test 5: migrateDiskToGcs dry-run, real upload + checksum verification, idempotent skip
    const migrationBucket = new InMemoryGcsBucket();
    const dryRun = await migrateDiskToGcs({
      dataDir: tmpDir,
      bucketName: 'mig-bucket',
      prefix: 'migrated',
      apply: false,
      bucket: migrationBucket
    });
    assert.equal(dryRun.dryRun, true);
    assert.equal(dryRun.totalFound, 2);
    assert.equal(dryRun.uploaded, 0);
    assert.equal(migrationBucket.objects.size, 0);

    const applied = await migrateDiskToGcs({
      dataDir: tmpDir,
      bucketName: 'mig-bucket',
      prefix: 'migrated',
      apply: true,
      bucket: migrationBucket
    });
    assert.equal(applied.uploaded, 2);
    assert.equal(applied.failed, 0);
    const migGz = migrationBucket.objects.get(`migrated/seasons/${season.id}.json.gz`);
    assert.ok(migGz);
    const migJson = JSON.parse(zlib.gunzipSync(migGz.data).toString('utf8'));
    assert.equal(migJson.id, season.id);
    // Original disk file untouched
    await fs.stat(diskAuctionPath);

    const rerun = await migrateDiskToGcs({
      dataDir: tmpDir,
      bucketName: 'mig-bucket',
      prefix: 'migrated',
      apply: true,
      bucket: migrationBucket
    });
    assert.equal(rerun.uploaded, 0);
    assert.equal(rerun.skipped, 2);
    console.log('[PASS] Test 5: migrateDiskToGcs dry-run, verified upload & idempotent skip verified');

    // Test 6: Server HTTP integration (/api/health, 409 conflict mapping, auction cache eviction)
    process.env.IPL_DISABLE_AUTO_LISTEN = '1';
    const { app } = await import('../server.ts');

    let failNextSaveWithConflict = false;
    const httpBucket = new InMemoryGcsBucket();
    const baseStore = new GcsPersistenceStore({
      bucketName: 'http-test-bucket',
      prefix: 'srv',
      bucket: httpBucket
    });
    setPersistenceStoreOverride({
      backend: 'gcs',
      saveAuction: async (st, opts) => {
        if (failNextSaveWithConflict) {
          failNextSaveWithConflict = false;
          throw new PersistenceConflictError('Simulated concurrent modification');
        }
        return baseStore.saveAuction(st, opts);
      },
      loadAuction: (id) => baseStore.loadAuction(id),
      deleteAuction: (id) => baseStore.deleteAuction(id),
      listAuctions: () => baseStore.listAuctions(),
      saveSeason: (s, opts) => baseStore.saveSeason(s, opts),
      loadSeason: (id) => baseStore.loadSeason(id),
      deleteSeason: (id) => baseStore.deleteSeason(id),
      listSeasons: () => baseStore.listSeasons(),
      findSeasonByAuctionId: (aid) => baseStore.findSeasonByAuctionId(aid),
      checkHealth: () => baseStore.checkHealth(),
      evictCachedGeneration: (kind, id) => baseStore.evictCachedGeneration(kind, id)
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${port}`;

      process.env.PERSISTENCE_BACKEND = 'gcs';
      process.env.GCS_BUCKET = 'http-test-bucket';
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as {
        ok: boolean;
        persistenceBackend: string;
        ephemeralDisk: boolean;
        gcsBucketConfigured: boolean;
      };
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.persistenceBackend, 'gcs');
      assert.equal(healthJson.ephemeralDisk, false);
      assert.equal(healthJson.gcsBucketConfigured, true);

      // Create auction, verify save works
      const createRes = await fetch(`${baseUrl}/api/auctions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userFranchise: 'CSK', auctionName: 'Phase 2B Test' })
      });
      assert.equal(createRes.status, 201);
      const { state: created } = (await createRes.json()) as { state: { id: string; stateVersion: number } };
      const savedVersion = created.stateVersion;

      // Trigger 409 conflict on /save and confirm dirty cache is evicted
      failNextSaveWithConflict = true;
      const conflictRes = await fetch(`${baseUrl}/api/auctions/${created.id}/save`, {
        method: 'POST'
      });
      assert.equal(conflictRes.status, 409);

      const reloadedRes = await fetch(`${baseUrl}/api/auctions/${created.id}`);
      assert.equal(reloadedRes.status, 200);
      const { state: reloaded } = (await reloadedRes.json()) as { state: { stateVersion: number } };
      assert.equal(
        reloaded.stateVersion,
        savedVersion,
        'Expected dirty stateVersion to be evicted after failed auction save'
      );
      console.log('[PASS] Test 6: Server HTTP /api/health, 409 conflict mapping & auction cache eviction verified');
    } finally {
      setPersistenceStoreOverride(null);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    console.log('ALL PHASE 2B PERSISTENCE TESTS PASSED');
  } finally {
    setPersistenceStoreOverride(null);
    if (prevBackend === undefined) delete process.env.PERSISTENCE_BACKEND;
    else process.env.PERSISTENCE_BACKEND = prevBackend;
    if (prevBucket === undefined) delete process.env.GCS_BUCKET;
    else process.env.GCS_BUCKET = prevBucket;
    if (prevPrefix === undefined) delete process.env.GCS_PREFIX;
    else process.env.GCS_PREFIX = prevPrefix;
    if (prevDataDir === undefined) delete process.env.IPL_DATA_DIR;
    else process.env.IPL_DATA_DIR = prevDataDir;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
