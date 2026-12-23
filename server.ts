import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AuctionConfig,
  AuctionMode,
  AuctionSimulationMode,
  AuctionSpeed,
  AuctionState,
  ControlSettings,
  FranchiseCode,
  MatchControlMode,
  MatchSimSpeed,
  PoolPreset,
  SeasonSnapshot,
  SimulatedMatchConditions,
  SimulationRequest,
  VenueDistributionMode
} from './src/shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from './src/data/franchises.ts';
import { getCatalogPlayersForMode, SET_ORDER } from './src/data/players.ts';
import { DEFAULT_SIMULATED_CONDITIONS, IPL_VENUES, VENUE_BY_ID } from './src/data/venues.ts';
import {
  accelerateAuctionWithAI,
  accelerateCurrentSetWithAI,
  advanceToNextLot,
  applyFranchiseBid,
  applyHumanPassOrWithdraw,
  buildAuctionResultsReport,
  confirmSetTransition,
  createInitialAuctionState,
  getCatalogPresetCounts,
  pauseAuction,
  resolveLotInstantAI,
  startBiddingForCurrentLot,
  tickAuctionState,
  togglePauseAuction
} from './src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from './src/engine/rules.ts';
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  conductMatchTossForSeason,
  configureMatchControlForSeason,
  deleteOrResetPlayedMatchForSeason,
  ensureSeasonSchedule,
  evaluateSeasonCompliance,
  prepareMatchForSeason,
  reopenMatchSelectionForSeason,
  requestManualImpactWindowForSeason,
  signUnsoldPlayerToSeasonFranchise,
  startOrSimulateLiveMatchForSeason,
  stepLiveMatchForSeason,
  submitHumanTossDecisionForSeason,
  submitLiveMatchDecisionForSeason,
  updateMatchSelectionForSeason
} from './src/engine/seasonManager.ts';
import { runAllAISimulation } from './src/engine/simulator.ts';
import {
  computeFairMarketValueLakhs,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs
} from './src/engine/valuation.ts';
import {
  PersistenceConflictError,
  getPersistenceBackend,
  getPersistenceStore,
  isGcsBucketConfigured,
  validateImportedAuctionPayload,
  validateImportedSeasonPayload,
  type SaveEntityOptions
} from './src/server/persistence.ts';
import {
  PORTABLE_SAVE_MAX_BYTES,
  buildPortableSavePreview,
  buildPortableSaveSnapshot,
  generatePortableSaveFilename,
  parseAndMigratePortableSave,
  prepareRestoredEntities
} from './src/server/portableSave.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10_000;
const app = express();
let isShuttingDown = false;
let activeHttpServer: ReturnType<typeof app.listen> | null = null;
let activeViteServer: { close: () => Promise<void> } | null = null;
let shutdownPromise: Promise<boolean> | null = null;

app.use((req, res, next) => {
  if (!isShuttingDown) {
    next();
    return;
  }
  res.setHeader('Connection', 'close');
  if (req.path === '/api/health') {
    res.status(503).json({ ok: false, shuttingDown: true });
    return;
  }
  res.status(503).json({ error: 'Server is restarting. Please retry shortly.' });
});

const standardJsonParser = express.json({ limit: '256kb' });
app.use((req, res, next) => {
  if (
    req.path === '/api/auctions/import' ||
    req.path === '/api/seasons/import' ||
    req.path === '/api/portable-saves/preview' ||
    req.path === '/api/portable-saves/restore'
  ) {
    next();
    return;
  }
  standardJsonParser(req, res, next);
});

// Bounded in-memory authoritative state caches + per-entity mutex lock for transaction-safe mutations
const MAX_CACHED_AUCTIONS = 25;
const MAX_CACHED_SEASONS = 12;
const MAX_ACCELERATE_KEYS = 500;
const activeAuctions = new Map<string, AuctionState>();
const MAX_DELETED_TOMBSTONES = 500;
const auctionLocks = new Map<string, Promise<unknown>>();
const deletedAuctionIds = new Map<string, true>();
const deletedSeasonIds = new Map<string, true>();
const auctionCacheEpochs = new Map<string, number>();
const seasonCacheEpochs = new Map<string, number>();
const UUID_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bumpEpoch(map: Map<string, number>, id: string): number {
  const next = (map.get(id) ?? 0) + 1;
  setBoundedMapEntry(map, id, next, MAX_DELETED_TOMBSTONES);
  return next;
}

function getEpoch(map: Map<string, number>, id: string): number {
  return map.get(id) ?? 0;
}

function markAuctionDeleted(auctionId: string): void {
  bumpEpoch(auctionCacheEpochs, auctionId);
  setBoundedMapEntry(deletedAuctionIds, auctionId, true, MAX_DELETED_TOMBSTONES);
  activeAuctions.delete(auctionId);
  processedAccelerateKeys.delete(auctionId);
  getPersistenceStore().evictCachedGeneration?.('auction', auctionId);
}

function clearAuctionDeleted(auctionId: string): void {
  deletedAuctionIds.delete(auctionId);
  bumpEpoch(auctionCacheEpochs, auctionId);
}

function markSeasonDeleted(seasonId: string): void {
  bumpEpoch(seasonCacheEpochs, seasonId);
  setBoundedMapEntry(deletedSeasonIds, seasonId, true, MAX_DELETED_TOMBSTONES);
  activeSeasons.delete(seasonId);
  getPersistenceStore().evictCachedGeneration?.('season', seasonId);
}

function clearSeasonDeleted(seasonId: string): void {
  deletedSeasonIds.delete(seasonId);
  bumpEpoch(seasonCacheEpochs, seasonId);
}

function setBoundedMapEntry<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function getBoundedMapEntry<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key);
  if (value === undefined) return undefined;
  map.delete(key);
  map.set(key, value);
  return value;
}

function getPersistenceErrorStatus(err: unknown, fallbackStatus = 400): number {
  if (err instanceof PersistenceConflictError) {
    return 409;
  }
  const msg = err instanceof Error ? err.message : '';
  if (
    msg.includes('PERSISTENCE_BACKEND') ||
    msg.includes('Firestore') ||
    msg.includes('GCS_BUCKET')
  ) {
    return 500;
  }
  return fallbackStatus;
}

function withAuctionLock<T>(auctionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = auctionLocks.get(auctionId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  auctionLocks.set(auctionId, next);
  const cleanup = () => {
    if (auctionLocks.get(auctionId) === next) {
      auctionLocks.delete(auctionId);
    }
  };
  next.then(cleanup, cleanup);
  return next;
}

async function getAuctionOrLoad(auctionId: string): Promise<AuctionState | null> {
  if (deletedAuctionIds.has(auctionId)) return null;
  const cached = getBoundedMapEntry(activeAuctions, auctionId);
  if (cached) return cached;
  const epochBefore = getEpoch(auctionCacheEpochs, auctionId);
  const loaded = await getPersistenceStore().loadAuction(auctionId);
  if (loaded) {
    // Do not repopulate cache if this auction was deleted while loading from disk
    if (deletedAuctionIds.has(auctionId) || getEpoch(auctionCacheEpochs, auctionId) !== epochBefore) {
      return null;
    }
    setBoundedMapEntry(activeAuctions, auctionId, loaded, MAX_CACHED_AUCTIONS);
  }
  return loaded;
}

async function persistAuctionOrInvalidate(
  state: AuctionState,
  options?: SaveEntityOptions
): Promise<void> {
  if (deletedAuctionIds.has(state.id)) {
    activeAuctions.delete(state.id);
    throw new PersistenceConflictError('Auction was deleted and cannot be saved.');
  }
  const store = getPersistenceStore();
  try {
    await store.saveAuction(state, options);
  } catch (err) {
    // Evict dirty in-memory copy & cached generation so next read reloads durable state
    activeAuctions.delete(state.id);
    store.evictCachedGeneration?.('auction', state.id);
    throw err;
  }
}

function sanitizeConditions(raw: unknown): SimulatedMatchConditions {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SIMULATED_CONDITIONS };
  }
  const c = raw as Record<string, unknown>;
  const dew = c.dewFactor === 'Low' || c.dewFactor === 'Heavy' ? c.dewFactor : 'Moderate';
  return {
    enabled: Boolean(c.enabled),
    isSimulatedNotice: true,
    temperatureC: clampNum(c.temperatureC, 15, 45, 31),
    humidityPct: clampNum(c.humidityPct, 15, 98, 58),
    rainProbabilityPct: clampNum(c.rainProbabilityPct, 0, 100, 10),
    dewFactor: dew,
    windKph: clampNum(c.windKph, 0, 50, 14),
    cloudCoverPct: clampNum(c.cloudCoverPct, 0, 100, 25)
  };
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function sanitizeConfig(raw: unknown): AuctionConfig {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const mode: AuctionMode = 'MEGA_AUCTION';
  const userFranchise: FranchiseCode =
    typeof body.userFranchise === 'string' && body.userFranchise in FRANCHISE_BY_CODE
      ? (body.userFranchise as FranchiseCode)
      : 'CSK';

  const defaults = getDefaultAuctionConfig(mode, userFranchise);
  const speed: AuctionSpeed =
    body.speed === 'RELAXED' || body.speed === 'FAST' ? body.speed : 'STANDARD';
  const poolPreset: PoolPreset =
    body.poolPreset === 'COMPACT' || body.poolPreset === 'STARTERS' ? body.poolPreset : 'FULL';

  const startingPurseLakhs = clampNum(
    body.startingPurseLakhs,
    5000,
    20000,
    defaults.startingPurseLakhs
  );
  const minSquadSize = clampNum(body.minSquadSize, 12, 25, defaults.minSquadSize);
  const maxSquadSize = clampNum(
    body.maxSquadSize,
    Math.max(minSquadSize, 15),
    25,
    defaults.maxSquadSize
  );
  const maxOverseas = clampNum(body.maxOverseas, 4, 10, defaults.maxOverseas);
  const activeVenueId =
    typeof body.activeVenueId === 'string' && body.activeVenueId in VENUE_BY_ID
      ? body.activeVenueId
      : defaults.activeVenueId;

  const auctionName =
    typeof body.auctionName === 'string' && body.auctionName.trim().length > 0
      ? body.auctionName.trim().slice(0, 64)
      : defaults.auctionName;

  return {
    auctionName,
    mode,
    userFranchise,
    startingPurseLakhs,
    maxSquadSize,
    minSquadSize,
    maxOverseas,
    poolPreset,
    speed,
    activeVenueId,
    venueImpactEnabled:
      typeof body.venueImpactEnabled === 'boolean' ? body.venueImpactEnabled : true,
    simulatedConditions: sanitizeConditions(body.simulatedConditions)
  };
}

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    const persistenceBackend = getPersistenceBackend();
    res.json({
      ok: true,
      persistenceBackend,
      ephemeralDisk: persistenceBackend === 'disk' && Boolean(process.env.K_SERVICE),
      gcsBucketConfigured: isGcsBucketConfigured()
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid persistence configuration.'
    });
  }
});

// Catalog: franchises, venues, default configs, and Mega Auction player database
app.get('/api/catalog', (req, res) => {
  const mode: AuctionMode = 'MEGA_AUCTION';
  const venueId = typeof req.query.venueId === 'string' ? req.query.venueId : 'wankhede';
  const venue = VENUE_BY_ID[venueId] ?? IPL_VENUES[0];
  const players = getCatalogPlayersForMode(mode).map((p) => ({
    ...p,
    salaryCapLakhs: computePlayerSalaryCapLakhs(p, p.eligibility),
    urgentSalaryCapLakhs: computePlayerUrgentSalaryCapLakhs(p, p.eligibility),
    fairMarketValueLakhs: computeFairMarketValueLakhs(p, p.eligibility, venue)
  }));

  res.json({
    mode,
    franchises: FRANCHISES,
    venues: IPL_VENUES,
    defaultConfigs: {
      MEGA_AUCTION: getDefaultAuctionConfig('MEGA_AUCTION', 'CSK')
    },
    catalogSummary: {
      totalPlayers: players.length,
      totalSets: SET_ORDER.length,
      presetCounts: getCatalogPresetCounts()
    },
    players
  });
});

// List saved auctions
app.get('/api/auctions', async (_req, res) => {
  try {
    const saved = await getPersistenceStore().listAuctions();
    res.json({ auctions: saved });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list saves.' });
  }
});

// Create new auction
app.post('/api/auctions', async (req, res) => {
  try {
    const config = sanitizeConfig(req.body?.config ?? req.body);
    const seed =
      typeof req.body?.seed === 'number' && Number.isFinite(req.body.seed)
        ? Math.floor(Math.abs(req.body.seed))
        : undefined;
    const state = createInitialAuctionState(config, { seed });
    setBoundedMapEntry(activeAuctions, state.id, state, MAX_CACHED_AUCTIONS);
    await persistAuctionOrInvalidate(state, { isNew: true });
    res.status(201).json({ state });
  } catch (err) {
    res.status(err instanceof PersistenceConflictError ? 409 : 400).json({
      error: err instanceof Error ? err.message : 'Failed to create auction.'
    });
  }
});

// Load saved auction
app.get('/api/auctions/:id', async (req, res) => {
  try {
    const state = await getAuctionOrLoad(req.params.id);
    if (!state) {
      res.status(404).json({ error: 'Auction not found.' });
      return;
    }
    res.json({ state });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load auction.';
    const status = msg.includes('identifier format') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

// Export full saved auction JSON backup
app.get('/api/auctions/:id/export', async (req, res) => {
  try {
    const state = await getAuctionOrLoad(req.params.id);
    if (!state) {
      res.status(404).json({ error: 'Auction not found.' });
      return;
    }
    res.json({
      format: 'ipl-simulator-backup-v1',
      kind: 'AUCTION',
      exportedAt: new Date().toISOString(),
      auction: state
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to export auction.';
    const status = msg.includes('identifier format') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

// Import full auction JSON backup (validates shape before writing)
app.post('/api/auctions/import', express.json({ limit: '10mb' }), async (req, res) => {
  try {
    const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const overwrite = rawBody.overwrite === true;
    const payload = rawBody.backup !== undefined ? rawBody.backup : rawBody;
    const state = validateImportedAuctionPayload(payload);

    const outcome = await withAuctionLock(state.id, async () => {
      const existing = await getAuctionOrLoad(state.id);
      if (existing && !overwrite) {
        return {
          status: 409 as const,
          body: {
            error: `Auction "${existing.config.auctionName}" (${state.id}) already exists. Confirm overwrite to replace it.`,
            conflictId: state.id
          }
        };
      }
      clearAuctionDeleted(state.id);
      state.stateVersion = Math.max(state.stateVersion ?? 1, (existing?.stateVersion ?? 0) + 1);
      state.updatedAt = new Date().toISOString();
      await persistAuctionOrInvalidate(state, { isNew: !existing });
      setBoundedMapEntry(activeAuctions, state.id, state, MAX_CACHED_AUCTIONS);
      return {
        status: 201 as const,
        body: { imported: true, overwritten: Boolean(existing), state }
      };
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid auction backup.';
    res.status(getPersistenceErrorStatus(err, 400)).json({ error: msg });
  }
});

// Delete saved auction (idempotent, lock-safe, tombstone-protected)
app.delete('/api/auctions/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!UUID_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid auction identifier format.' });
      return;
    }
    const result = await withAuctionLock(id, async () => {
      const wasAlreadyDeleted = deletedAuctionIds.has(id);
      markAuctionDeleted(id);
      try {
        const deleted = await getPersistenceStore().deleteAuction(id);
        return { deleted, wasAlreadyDeleted };
      } catch (err) {
        // Restore visibility if the actual deletion failed on the backend store
        if (!wasAlreadyDeleted) {
          clearAuctionDeleted(id);
        }
        throw err;
      }
    });
    if (!result.deleted) {
      res.status(200).json({ deleted: true, alreadyDeleted: true });
      return;
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 500)).json({
      error: err instanceof Error ? err.message : 'Failed to delete save.'
    });
  }
});

// Place human bid (server-authoritative locked transaction)
app.post('/api/auctions/:id/bid', async (req, res) => {
  const id = req.params.id;
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (
      body.expectedLotNumber !== undefined &&
      (typeof body.expectedLotNumber !== 'number' || !Number.isFinite(body.expectedLotNumber))
    ) {
      res.status(400).json({ error: 'Invalid expectedLotNumber.' });
      return;
    }
    if (
      body.bidAmountLakhs !== undefined &&
      (typeof body.bidAmountLakhs !== 'number' || !Number.isFinite(body.bidAmountLakhs))
    ) {
      res.status(400).json({ error: 'Invalid bidAmountLakhs.' });
      return;
    }

    const expectedLotNumber =
      typeof body.expectedLotNumber === 'number' ? body.expectedLotNumber : undefined;
    const expectedPlayerId =
      typeof body.expectedPlayerId === 'string' && body.expectedPlayerId.length > 0
        ? body.expectedPlayerId
        : undefined;
    const bidAmountLakhs =
      typeof body.bidAmountLakhs === 'number' ? body.bidAmountLakhs : undefined;

    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };

      const franchiseCode = state.config.userFranchise;
      const outcome = applyFranchiseBid(state, franchiseCode, true, undefined, {
        expectedLotNumber,
        expectedPlayerId,
        bidAmountLakhs
      });
      if (!outcome.accepted) {
        return { status: 400 as const, body: { error: outcome.error ?? 'Invalid bid.', state } };
      }
      await persistAuctionOrInvalidate(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Bid error.'
    });
  }
});

// Pass or Withdraw human franchise
app.post('/api/auctions/:id/pass', async (req, res) => {
  const id = req.params.id;
  const mode = req.body?.mode === 'WITHDRAW' ? 'WITHDRAW' : 'PASS';
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const prevVersion = state.stateVersion ?? 0;
      applyHumanPassOrWithdraw(state, mode);
      if ((state.stateVersion ?? 0) !== prevVersion) {
        await persistAuctionOrInvalidate(state);
      }
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Action failed.'
    });
  }
});

// Server tick: evaluates AI agents, advances countdown, and hammers SOLD/UNSOLD safely
app.post('/api/auctions/:id/tick', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const prevVersion = state.stateVersion ?? 0;
      const prevPhase = state.phase;
      const prevCountdown = state.countdownSeconds;
      tickAuctionState(state);
      if (
        (state.stateVersion ?? 0) !== prevVersion ||
        state.phase !== prevPhase ||
        state.countdownSeconds !== prevCountdown
      ) {
        await persistAuctionOrInvalidate(state);
      }
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Tick error.'
    });
  }
});

// Advance lot: INTRO -> BIDDING, or SOLD/UNSOLD -> NEXT PLAYER (or SET_TRANSITION pause)
app.post('/api/auctions/:id/next', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const prevVersion = state.stateVersion ?? 0;
      const prevPhase = state.phase;
      if (state.phase === 'INTRO') {
        startBiddingForCurrentLot(state);
      } else {
        advanceToNextLot(state);
      }
      if ((state.stateVersion ?? 0) !== prevVersion || state.phase !== prevPhase) {
        await persistAuctionOrInvalidate(state);
      }
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Advance failed.'
    });
  }
});

// Confirm and resume from SET_TRANSITION pause (idempotent under lock)
app.post('/api/auctions/:id/continue-set', async (req, res) => {
  const id = req.params.id;
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (
      body.expectedCompletedSetNumber !== undefined &&
      (typeof body.expectedCompletedSetNumber !== 'number' ||
        !Number.isFinite(body.expectedCompletedSetNumber))
    ) {
      res.status(400).json({ error: 'Invalid expectedCompletedSetNumber.' });
      return;
    }
    const expectedCompletedSetNumber =
      typeof body.expectedCompletedSetNumber === 'number'
        ? body.expectedCompletedSetNumber
        : undefined;

    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const outcome = confirmSetTransition(state, { expectedCompletedSetNumber });
      if (outcome.error) {
        return { status: 400 as const, body: { error: outcome.error, state } };
      }
      if (outcome.transitioned) {
        await persistAuctionOrInvalidate(state);
      }
      return {
        status: 200 as const,
        body: { state, alreadyContinued: Boolean(outcome.alreadyContinued) }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Continue set failed.'
    });
  }
});

// Resolve current lot instantly with AI (useful after user withdraws/passes or wants fast lot resolution)
app.post('/api/auctions/:id/resolve-lot', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const prevVersion = state.stateVersion ?? 0;
      const prevPhase = state.phase;
      resolveLotInstantAI(state);
      if ((state.stateVersion ?? 0) !== prevVersion || state.phase !== prevPhase) {
        await persistAuctionOrInvalidate(state);
      }
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Resolve failed.'
    });
  }
});

// Pause / Resume timer (supports idempotent mode: 'PAUSE' as well as default toggle)
app.post('/api/auctions/:id/pause', async (req, res) => {
  const id = req.params.id;
  const rawMode = req.body?.mode ?? req.body?.action;
  const mode: 'PAUSE' | 'TOGGLE' = rawMode === 'PAUSE' ? 'PAUSE' : 'TOGGLE';
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const prevVersion = state.stateVersion ?? 0;
      const prevPhase = state.phase;
      if (mode === 'PAUSE') {
        pauseAuction(state);
      } else {
        togglePauseAuction(state);
      }
      if ((state.stateVersion ?? 0) !== prevVersion || state.phase !== prevPhase) {
        await persistAuctionOrInvalidate(state);
      }
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Pause toggle failed.'
    });
  }
});

// Explicit Save
app.post('/api/auctions/:id/save', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      state.stateVersion = (state.stateVersion ?? 0) + 1;
      state.updatedAt = new Date().toISOString();
      await persistAuctionOrInvalidate(state);
      return { status: 200 as const, body: { saved: true, updatedAt: state.updatedAt, state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Save failed.'
    });
  }
});

const processedAccelerateKeys = new Map<string, string>();

// Accelerate current set or remaining auction with AI
app.post('/api/auctions/:id/accelerate', async (req, res) => {
  const id = req.params.id;
  const rawMode = req.body?.mode;
  if (rawMode !== undefined && rawMode !== 'CURRENT_SET' && rawMode !== 'REST_OF_AUCTION') {
    res.status(400).json({ error: 'Invalid simulation mode.' });
    return;
  }
  const simMode: AuctionSimulationMode = rawMode === 'CURRENT_SET' ? 'CURRENT_SET' : 'REST_OF_AUCTION';
  const idempotencyKey =
    typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim().length > 0
      ? req.body.idempotencyKey.trim()
      : null;

  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };

      const cacheKey = idempotencyKey ? `${id}:${simMode}:${idempotencyKey}` : null;
      if (cacheKey && processedAccelerateKeys.get(id) === cacheKey) {
        return { status: 200 as const, body: { state } };
      }

      if (simMode === 'CURRENT_SET') {
        accelerateCurrentSetWithAI(state, false);
      } else {
        accelerateAuctionWithAI(state, true);
      }

      if (cacheKey) {
        setBoundedMapEntry(processedAccelerateKeys, id, cacheKey, MAX_ACCELERATE_KEYS);
      }

      await persistAuctionOrInvalidate(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Accelerate failed.'
    });
  }
});

// Update venue & simulated weather conditions during an auction
app.post('/api/auctions/:id/conditions', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      if (typeof req.body?.activeVenueId === 'string' && req.body.activeVenueId in VENUE_BY_ID) {
        state.config.activeVenueId = req.body.activeVenueId;
      }
      if (typeof req.body?.venueImpactEnabled === 'boolean') {
        state.config.venueImpactEnabled = req.body.venueImpactEnabled;
      }
      if (req.body?.simulatedConditions) {
        state.config.simulatedConditions = sanitizeConditions(req.body.simulatedConditions);
      }
      state.stateVersion = (state.stateVersion ?? 0) + 1;
      state.updatedAt = new Date().toISOString();
      await persistAuctionOrInvalidate(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Update conditions failed.'
    });
  }
});

// Get final results report for a completed (or in-progress) auction
app.get('/api/auctions/:id/results', async (req, res) => {
  try {
    const state = await getAuctionOrLoad(req.params.id);
    if (!state) {
      res.status(404).json({ error: 'Auction not found.' });
      return;
    }
    const report = buildAuctionResultsReport(state);
    res.json({ report });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Report generation failed.' });
  }
});

// Dedicated 10-AI Simulation Endpoint (Mega Auction)
app.post('/api/simulate', (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const simReq: SimulationRequest = {
      mode: 'MEGA_AUCTION',
      seed: clampNum(body.seed, 1, 9999999, 202601),
      startingPurseLakhs:
        typeof body.startingPurseLakhs === 'number'
          ? clampNum(body.startingPurseLakhs, 5000, 20000, 12000)
          : undefined,
      maxSquadSize:
        typeof body.maxSquadSize === 'number' ? clampNum(body.maxSquadSize, 15, 25, 25) : undefined,
      minSquadSize:
        typeof body.minSquadSize === 'number' ? clampNum(body.minSquadSize, 12, 25, 24) : undefined,
      maxOverseas:
        typeof body.maxOverseas === 'number' ? clampNum(body.maxOverseas, 4, 10, 8) : undefined,
      poolPreset:
        body.poolPreset === 'COMPACT' || body.poolPreset === 'STARTERS' ? body.poolPreset : 'FULL',
      activeVenueId:
        typeof body.activeVenueId === 'string' && body.activeVenueId in VENUE_BY_ID
          ? body.activeVenueId
          : 'wankhede',
      venueImpactEnabled:
        typeof body.venueImpactEnabled === 'boolean' ? body.venueImpactEnabled : true,
      simulatedConditions: body.simulatedConditions
        ? sanitizeConditions(body.simulatedConditions)
        : undefined
    };

    const report = runAllAISimulation(simReq);
    res.json({ report });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Simulation failed.' });
  }
});

// ==================== SEASON SNAPSHOTS & TOURNAMENT ENTRY ====================

const activeSeasons = new Map<string, SeasonSnapshot>();

export { app };

function refreshStaleHumanRoleMixCompliance(season: SeasonSnapshot): void {
  const hasStaleHumanRoleMix = season.complianceIssues.some(
    (issue) =>
      (issue.code === 'ROLE_IMBALANCE' || issue.code === 'LOW_BOWLERS') &&
      Boolean(season.franchises[issue.franchiseCode]?.isHuman)
  );
  if (hasStaleHumanRoleMix) {
    season.complianceIssues = evaluateSeasonCompliance(
      season.franchises,
      season.auctionConfig.minSquadSize,
      season.auctionConfig.maxOverseas,
      season.auctionConfig.maxSquadSize
    );
  }
}

async function getSeasonOrLoad(seasonId: string): Promise<SeasonSnapshot | null> {
  if (deletedSeasonIds.has(seasonId)) return null;
  const cached = getBoundedMapEntry(activeSeasons, seasonId);
  if (cached) {
    refreshStaleHumanRoleMixCompliance(cached);
    return cached;
  }
  const epochBefore = getEpoch(seasonCacheEpochs, seasonId);
  const loaded = await getPersistenceStore().loadSeason(seasonId);
  if (loaded) {
    // Do not repopulate cache if this season was deleted while loading from disk
    if (deletedSeasonIds.has(seasonId) || getEpoch(seasonCacheEpochs, seasonId) !== epochBefore) {
      return null;
    }
    refreshStaleHumanRoleMixCompliance(loaded);
    setBoundedMapEntry(activeSeasons, seasonId, loaded, MAX_CACHED_SEASONS);
  }
  return loaded;
}

async function persistSeasonOrInvalidate(
  season: SeasonSnapshot,
  options?: SaveEntityOptions
): Promise<void> {
  if (deletedSeasonIds.has(season.id)) {
    activeSeasons.delete(season.id);
    throw new PersistenceConflictError('Season was deleted and cannot be saved.');
  }
  const store = getPersistenceStore();
  try {
    await store.saveSeason(season, options);
  } catch (err) {
    // Evict dirty in-memory copy & cached generation so next read reloads durable state
    activeSeasons.delete(season.id);
    store.evictCachedGeneration?.('season', season.id);
    throw err;
  }
}

app.get('/api/seasons', async (_req, res) => {
  try {
    const seasons = await getPersistenceStore().listSeasons();
    res.json({ seasons });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list seasons.' });
  }
});

app.get('/api/seasons/:id', async (req, res) => {
  try {
    const season = await getSeasonOrLoad(req.params.id);
    if (!season) {
      res.status(404).json({ error: 'Season snapshot not found.' });
      return;
    }
    res.json({ season });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load season.';
    const status = msg.includes('identifier format') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

// Export full saved season JSON backup (including all 94 fixtures, live match states & scorecards)
app.get('/api/seasons/:id/export', async (req, res) => {
  try {
    const season = await getSeasonOrLoad(req.params.id);
    if (!season) {
      res.status(404).json({ error: 'Season snapshot not found.' });
      return;
    }
    res.json({
      format: 'ipl-simulator-backup-v1',
      kind: 'SEASON',
      exportedAt: new Date().toISOString(),
      season
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to export season.';
    const status = msg.includes('identifier format') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

// Import full season JSON backup (validates shape before writing)
app.post('/api/seasons/import', express.json({ limit: '25mb' }), async (req, res) => {
  try {
    const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const overwrite = rawBody.overwrite === true;
    const payload = rawBody.backup !== undefined ? rawBody.backup : rawBody;
    const season = validateImportedSeasonPayload(payload);
    refreshStaleHumanRoleMixCompliance(season);

    const outcome = await withAuctionLock(`season_${season.id}`, async () => {
      const existing = await getSeasonOrLoad(season.id);
      if (existing && !overwrite) {
        return {
          status: 409 as const,
          body: {
            error: `Season "${existing.tournamentConfig.tournamentName}" (${season.id}) already exists. Confirm overwrite to replace it.`,
            conflictId: season.id
          }
        };
      }
      clearSeasonDeleted(season.id);
      season.updatedAt = new Date().toISOString();
      setBoundedMapEntry(activeSeasons, season.id, season, MAX_CACHED_SEASONS);
      await persistSeasonOrInvalidate(season, { isNew: !existing });
      return {
        status: 201 as const,
        body: { imported: true, overwritten: Boolean(existing), season }
      };
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid season backup.';
    res.status(getPersistenceErrorStatus(err, 400)).json({ error: msg });
  }
});

app.post('/api/seasons/from-auction/:auctionId', async (req, res) => {
  const auctionId = req.params.auctionId;
  try {
    const result = await withAuctionLock(auctionId, async () => {
      const auction = await getAuctionOrLoad(auctionId);
      if (!auction) {
        return { status: 404 as const, body: { error: 'Auction not found.' } };
      }
      if (auction.phase !== 'COMPLETED') {
        return {
          status: 400 as const,
          body: { error: 'Complete the Mega Auction before finalizing squads.' }
        };
      }

      const existing = await getPersistenceStore().findSeasonByAuctionId(auctionId);
      if (existing) {
        return withAuctionLock(`season_${existing.id}`, async () => {
          const currentSeason = await getSeasonOrLoad(existing.id);
          if (currentSeason && req.body?.forceRebuild !== true) {
            setBoundedMapEntry(activeSeasons, currentSeason.id, currentSeason, MAX_CACHED_SEASONS);
            return { status: 200 as const, body: { season: currentSeason, reused: true } };
          }
          const targetId = currentSeason ? currentSeason.id : undefined;
          const season = buildSeasonSnapshotFromAuction(auction, targetId);
          setBoundedMapEntry(activeSeasons, season.id, season, MAX_CACHED_SEASONS);
          await persistSeasonOrInvalidate(season, { isNew: !currentSeason });
          return { status: 201 as const, body: { season, reused: false } };
        });
      }

      const season = buildSeasonSnapshotFromAuction(auction, undefined);
      return withAuctionLock(`season_${season.id}`, async () => {
        setBoundedMapEntry(activeSeasons, season.id, season, MAX_CACHED_SEASONS);
        await persistSeasonOrInvalidate(season, { isNew: true });
        return { status: 201 as const, body: { season, reused: false } };
      });
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 400)).json({
      error: err instanceof Error ? err.message : 'Snapshot creation failed.'
    });
  }
});

app.post('/api/seasons/:id/resolve-compliance', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const mode = req.body?.mode === 'SIGN_PLAYER' ? 'SIGN_PLAYER' : 'AUTO_RESOLVE';
      if (mode === 'SIGN_PLAYER') {
        const fc = req.body?.franchiseCode;
        const pid = req.body?.playerId;
        if (typeof fc !== 'string' || !(fc in FRANCHISE_BY_CODE) || typeof pid !== 'string') {
          return { status: 400 as const, body: { error: 'Valid franchiseCode and playerId required.' } };
        }
        signUnsoldPlayerToSeasonFranchise(season, fc as FranchiseCode, pid);
      } else {
        const fc =
          typeof req.body?.franchiseCode === 'string' && req.body.franchiseCode in FRANCHISE_BY_CODE
            ? (req.body.franchiseCode as FranchiseCode)
            : undefined;
        autoResolveSeasonCompliance(season, fc);
      }
      await persistSeasonOrInvalidate(season);
      return { status: 200 as const, body: { season } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Compliance update failed.' });
  }
});

app.patch('/api/seasons/:id/config', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }

      const raw = (req.body?.tournamentConfig ?? req.body ?? {}) as Record<string, unknown>;
      const tc = season.tournamentConfig;

      if (typeof raw.tournamentName === 'string' && raw.tournamentName.trim().length > 0) {
        tc.tournamentName = raw.tournamentName.trim().slice(0, 72);
      }
      if (typeof raw.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.startDate)) {
        tc.startDate = raw.startDate;
      }
      if (typeof raw.oversPerInnings === 'number') {
        tc.oversPerInnings = clampNum(raw.oversPerInnings, 5, 20, tc.oversPerInnings);
        tc.maxOversPerBowler = Math.max(1, Math.ceil(tc.oversPerInnings / 5));
      }
      if (typeof raw.maxOversPerBowler === 'number') {
        tc.maxOversPerBowler = clampNum(
          raw.maxOversPerBowler,
          1,
          Math.max(1, tc.oversPerInnings),
          tc.maxOversPerBowler
        );
      }
      if (typeof raw.maxOverseasInXI === 'number') {
        tc.maxOverseasInXI = clampNum(raw.maxOverseasInXI, 1, 8, tc.maxOverseasInXI);
      }
      if (typeof raw.impactPlayerEnabled === 'boolean') {
        tc.impactPlayerEnabled = raw.impactPlayerEnabled;
      }
      if (typeof raw.pointsPerWin === 'number') {
        tc.pointsPerWin = clampNum(raw.pointsPerWin, 1, 5, tc.pointsPerWin);
      }
      if (typeof raw.pointsPerNoResult === 'number') {
        tc.pointsPerNoResult = clampNum(raw.pointsPerNoResult, 0, 3, tc.pointsPerNoResult);
      }
      if (raw.matchSpeed === 'BALL_BY_BALL' || raw.matchSpeed === 'OVER_BY_OVER' || raw.matchSpeed === 'FAST') {
        tc.matchSpeed = raw.matchSpeed as MatchSimSpeed;
      }
      if (raw.venueDistribution === 'HOME_AND_AWAY' || raw.venueDistribution === 'NEUTRAL_ROTATION') {
        tc.venueDistribution = raw.venueDistribution as VenueDistributionMode;
      }
      if (typeof raw.minRestDays === 'number') {
        tc.minRestDays = clampNum(raw.minRestDays, 1, 5, tc.minRestDays);
      }
      if (typeof raw.matchesPerDay === 'number') {
        tc.matchesPerDay = clampNum(raw.matchesPerDay, 1, 2, tc.matchesPerDay);
      }
      if (raw.controlSettings && typeof raw.controlSettings === 'object') {
        const cs = raw.controlSettings as Partial<ControlSettings>;
        const nextCS: ControlSettings = {
          manualControl:
            typeof cs.manualControl === 'boolean' ? cs.manualControl : tc.controlSettings.manualControl,
          autoPlayingXI:
            typeof cs.autoPlayingXI === 'boolean' ? cs.autoPlayingXI : tc.controlSettings.autoPlayingXI,
          autoBattingOrder:
            typeof cs.autoBattingOrder === 'boolean'
              ? cs.autoBattingOrder
              : tc.controlSettings.autoBattingOrder,
          autoBowlingChanges:
            typeof cs.autoBowlingChanges === 'boolean'
              ? cs.autoBowlingChanges
              : tc.controlSettings.autoBowlingChanges,
          autoImpactPlayer:
            typeof cs.autoImpactPlayer === 'boolean'
              ? cs.autoImpactPlayer
              : tc.controlSettings.autoImpactPlayer,
          fullAutoMatch:
            typeof cs.fullAutoMatch === 'boolean' ? cs.fullAutoMatch : tc.controlSettings.fullAutoMatch
        };
        if (nextCS.fullAutoMatch) {
          nextCS.manualControl = false;
          nextCS.autoPlayingXI = true;
          nextCS.autoBattingOrder = true;
          nextCS.autoBowlingChanges = true;
          nextCS.autoImpactPlayer = true;
        } else if (nextCS.manualControl && nextCS.autoPlayingXI && nextCS.autoBattingOrder && nextCS.autoBowlingChanges && nextCS.autoImpactPlayer) {
          nextCS.fullAutoMatch = true;
          nextCS.manualControl = false;
        }
        tc.controlSettings = nextCS;
      }

      // Preserve existing fixtures and completed match results when updating settings
      if (req.body?.finalizeSetup === true && season.status !== 'TOURNAMENT_ACTIVE') {
        season.status = 'TOURNAMENT_SETUP_READY';
      }

      season.updatedAt = new Date().toISOString();
      await persistSeasonOrInvalidate(season);
      return { status: 200 as const, body: { season } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update tournament setup.' });
  }
});

// Generate (or reuse) 70-match IPL double round-robin schedule for a SeasonSnapshot
app.post('/api/seasons/:id/generate-fixtures', async (req, res) => {
  const id = req.params.id;
  const forceReset = req.body?.forceReset === true;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = ensureSeasonSchedule(season, forceReset);
      if (!outcome.reused) {
        await persistSeasonOrInvalidate(outcome.season);
      }
      return { status: 200 as const, body: { season: outcome.season, reused: outcome.reused } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate fixtures.' });
  }
});

// ==================== PHASE 3: MATCH PREP, PLAYING XI & TOSS ====================

app.post('/api/seasons/:id/matches/:fixtureId/init-prep', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = prepareMatchForSeason(season, fixtureId);
      if (outcome.initialized) {
        await persistSeasonOrInvalidate(season);
      }
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          previousSelectionAvailable: outcome.previousSelectionAvailable
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to initialize match preparation.'
    });
  }
});

app.put('/api/seasons/:id/matches/:fixtureId/selection', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }

      if (req.body?.reopen === true) {
        const targetCode =
          typeof req.body?.franchiseCode === 'string' && req.body.franchiseCode in FRANCHISE_BY_CODE
            ? (req.body.franchiseCode as FranchiseCode)
            : undefined;
        const fixture = reopenMatchSelectionForSeason(season, fixtureId, targetCode);
        await persistSeasonOrInvalidate(season);
        return { status: 200 as const, body: { season, fixture } };
      }

      const targetCode =
        typeof req.body?.franchiseCode === 'string' && req.body.franchiseCode in FRANCHISE_BY_CODE
          ? (req.body.franchiseCode as FranchiseCode)
          : undefined;
      const outcome = updateMatchSelectionForSeason(season, fixtureId, {
        franchiseCode: targetCode,
        selection: req.body?.selection,
        confirm: req.body?.confirm === true,
        copyFromPrevious: req.body?.copyFromPrevious === true,
        autoSuggest: req.body?.autoSuggest === true
      });

      if (!outcome.accepted) {
        return {
          status: 400 as const,
          body: {
            error: outcome.validation.errors[0] ?? 'Playing XI failed validation.',
            validation: outcome.validation,
            season,
            fixture: outcome.fixture
          }
        };
      }

      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          validation: outcome.validation
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to update Playing XI selection.'
    });
  }
});

app.post('/api/seasons/:id/matches/:fixtureId/toss', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  const rawBit = req.body?.forcedBit;
  const forcedBit = rawBit === 0 || rawBit === 1 ? (rawBit as 0 | 1) : undefined;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const fixture = conductMatchTossForSeason(season, fixtureId, forcedBit);
      await persistSeasonOrInvalidate(season);
      return { status: 200 as const, body: { season, fixture } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to conduct toss.' });
  }
});

app.post('/api/seasons/:id/matches/:fixtureId/toss-decision', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  const decision = req.body?.decision;
  if (decision !== 'BAT' && decision !== 'BOWL') {
    res.status(400).json({ error: 'Toss decision must be BAT or BOWL.' });
    return;
  }
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const fixture = submitHumanTossDecisionForSeason(season, fixtureId, decision);
      await persistSeasonOrInvalidate(season);
      return { status: 200 as const, body: { season, fixture } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save toss decision.' });
  }
});

// ==================== PHASE 4: LIVE CRICKET MATCH ENGINE ====================

app.post('/api/seasons/:id/matches/:fixtureId/setup-control', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  const controlMode: MatchControlMode =
    req.body?.controlMode === 'AI_SIMULATE_BOTH' ? 'AI_SIMULATE_BOTH' : 'MANUAL_SINGLE_TEAM';
  const controlledFranchise =
    typeof req.body?.controlledFranchise === 'string' && req.body.controlledFranchise in FRANCHISE_BY_CODE
      ? (req.body.controlledFranchise as FranchiseCode)
      : null;
  const controlSettingsOverride =
    req.body?.controlSettingsOverride && typeof req.body.controlSettingsOverride === 'object'
      ? (req.body.controlSettingsOverride as ControlSettings)
      : null;

  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = configureMatchControlForSeason(season, fixtureId, {
        controlMode,
        controlledFranchise,
        controlSettingsOverride
      });
      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          previousSelectionAvailable: outcome.previousSelectionAvailable
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to configure match team control.'
    });
  }
});

app.post('/api/seasons/:id/matches/:fixtureId/start-match', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  const simulateImmediately = req.body?.simulateImmediately === true;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = startOrSimulateLiveMatchForSeason(season, fixtureId, {
        simulateImmediately
      });
      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          liveMatchState: outcome.liveMatchState
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to start live match.'
    });
  }
});

app.post('/api/seasons/:id/matches/:fixtureId/step', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  const rawMode = req.body?.mode;
  const mode: 'BALL' | 'OVER' | 'FAST' =
    rawMode === 'OVER' ? 'OVER' : rawMode === 'FAST' ? 'FAST' : 'BALL';
  const autoContinueInningsBreak = req.body?.autoContinueInningsBreak === true;

  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = stepLiveMatchForSeason(
        season,
        fixtureId,
        mode,
        autoContinueInningsBreak
      );
      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          liveMatchState: outcome.liveMatchState
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to advance live match.'
    });
  }
});

app.post('/api/seasons/:id/matches/:fixtureId/decision', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  const rawType = req.body?.type;
  if (
    rawType !== 'SELECT_NEXT_BATTER' &&
    rawType !== 'SELECT_BOWLER' &&
    rawType !== 'IMPACT_PLAYER_DECISION' &&
    rawType !== 'START_SECOND_INNINGS'
  ) {
    res.status(400).json({ error: 'Invalid live match decision type.' });
    return;
  }

  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = submitLiveMatchDecisionForSeason(season, fixtureId, {
        type: rawType,
        playerId: typeof req.body?.playerId === 'string' ? req.body.playerId : undefined,
        replacePlayerId:
          typeof req.body?.replacePlayerId === 'string' ? req.body.replacePlayerId : undefined,
        skipImpact: req.body?.skipImpact === true
      });
      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          liveMatchState: outcome.liveMatchState
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to apply live match decision.'
    });
  }
});

app.post('/api/seasons/:id/matches/:fixtureId/impact-window', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = requestManualImpactWindowForSeason(season, fixtureId);
      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          season,
          fixture: outcome.fixture,
          liveMatchState: outcome.liveMatchState
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to open Impact Player window.'
    });
  }
});

app.delete('/api/seasons/:id/matches/:fixtureId', async (req, res) => {
  const id = req.params.id;
  const fixtureId = req.params.fixtureId;
  try {
    const result = await withAuctionLock(`season_${id}`, async () => {
      const season = await getSeasonOrLoad(id);
      if (!season) {
        return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
      }
      const outcome = deleteOrResetPlayedMatchForSeason(season, fixtureId);
      await persistSeasonOrInvalidate(season);
      return {
        status: 200 as const,
        body: {
          deleted: true,
          season,
          fixture: outcome.fixture
        }
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to delete played match.'
    });
  }
});

// Delete saved season (idempotent, lock-safe, tombstone-protected)
app.delete('/api/seasons/:id', async (req, res) => {
  const id = req.params.id;
  try {
    if (!UUID_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid season identifier format.' });
      return;
    }
    const result = await withAuctionLock(`season_${id}`, async () => {
      const wasAlreadyDeleted = deletedSeasonIds.has(id);
      markSeasonDeleted(id);
      try {
        const deleted = await getPersistenceStore().deleteSeason(id);
        return { deleted, wasAlreadyDeleted };
      } catch (err) {
        // Restore visibility if the actual deletion failed on the backend store
        if (!wasAlreadyDeleted) {
          clearSeasonDeleted(id);
        }
        throw err;
      }
    });
    if (!result.deleted) {
      res.status(200).json({ deleted: true, alreadyDeleted: true });
      return;
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(getPersistenceErrorStatus(err, 500)).json({
      error: err instanceof Error ? err.message : 'Failed to delete season.'
    });
  }
});

// ==================== PORTABLE GAME SAVE FILES & RESTORE ====================

const UUID_PARAM_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapPortableStageToRoute(stage: string, hasSeason: boolean): string {
  switch (stage) {
    case 'LIVE_MATCH':
      return 'LIVE_MATCH';
    case 'MATCH_READY':
      return 'MATCH_READY';
    case 'MATCH_TOSS':
      return 'MATCH_TOSS';
    case 'MATCH_PREP':
      return 'MATCH_PREP';
    case 'TOURNAMENT_ACTIVE':
    case 'TOURNAMENT_COMPLETED':
      return 'TOURNAMENT';
    case 'TOURNAMENT_SETUP':
      return 'TOURNAMENT_SETUP';
    case 'SQUADS_FINALISED':
      return 'SQUAD_READY';
    case 'AUCTION_COMPLETED':
      return hasSeason ? 'SQUAD_READY' : 'AUCTION';
    default:
      return 'AUCTION';
  }
}

async function generateAuthoritativePortableSave(params: {
  auctionId?: string | null;
  seasonId?: string | null;
  activeFixtureId?: string | null;
  activeRouteHint?: string | null;
}) {
  const auctionId =
    typeof params.auctionId === 'string' && params.auctionId.trim().length > 0
      ? params.auctionId.trim()
      : null;
  const seasonId =
    typeof params.seasonId === 'string' && params.seasonId.trim().length > 0
      ? params.seasonId.trim()
      : null;

  if (!auctionId && !seasonId) {
    return {
      status: 400 as const,
      body: { error: 'Specify auctionId or seasonId to export a portable game save.' }
    };
  }
  if (auctionId && !UUID_PARAM_REGEX.test(auctionId)) {
    return { status: 400 as const, body: { error: 'Invalid auction identifier format.' } };
  }
  if (seasonId && !UUID_PARAM_REGEX.test(seasonId)) {
    return { status: 400 as const, body: { error: 'Invalid season identifier format.' } };
  }

  let auction: AuctionState | null = null;
  let season: SeasonSnapshot | null = null;

  if (auctionId) {
    auction = await withAuctionLock(auctionId, () => getAuctionOrLoad(auctionId));
    if (!auction && !seasonId) {
      return { status: 404 as const, body: { error: 'Auction not found.' } };
    }
  }

  if (seasonId) {
    season = await withAuctionLock(`season_${seasonId}`, () => getSeasonOrLoad(seasonId));
    if (!season && !auction) {
      return { status: 404 as const, body: { error: 'Season snapshot not found.' } };
    }
  } else if (auction) {
    const linked = await getPersistenceStore().findSeasonByAuctionId(auction.id);
    if (linked) {
      season = await withAuctionLock(`season_${linked.id}`, () => getSeasonOrLoad(linked.id));
    }
  }

  if (season && !auction && season.sourceAuctionId && UUID_PARAM_REGEX.test(season.sourceAuctionId)) {
    auction = await withAuctionLock(season.sourceAuctionId, () =>
      getAuctionOrLoad(season!.sourceAuctionId)
    );
  }

  if (!auction && !season) {
    return { status: 404 as const, body: { error: 'No active game data found to export.' } };
  }

  const save = buildPortableSaveSnapshot({
    auction,
    season,
    activeFixtureId: params.activeFixtureId ?? null,
    activeRouteHint: params.activeRouteHint ?? null
  });
  const filename = generatePortableSaveFilename(save.metadata.gameName, save.metadata.savedAt);
  return { status: 200 as const, body: { filename, save } };
}

app.post('/api/portable-saves/export', async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const outcome = await generateAuthoritativePortableSave({
      auctionId: typeof body.auctionId === 'string' ? body.auctionId : null,
      seasonId: typeof body.seasonId === 'string' ? body.seasonId : null,
      activeFixtureId: typeof body.activeFixtureId === 'string' ? body.activeFixtureId : null,
      activeRouteHint: typeof body.activeRouteHint === 'string' ? body.activeRouteHint : null
    });
    if (outcome.status === 200 && 'filename' in outcome.body) {
      res.setHeader('X-Suggested-Filename', outcome.body.filename);
    }
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to export portable game save.';
    const status = msg.includes('identifier format') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

app.get('/api/portable-saves/download', async (req, res) => {
  try {
    const outcome = await generateAuthoritativePortableSave({
      auctionId: typeof req.query.auctionId === 'string' ? req.query.auctionId : null,
      seasonId: typeof req.query.seasonId === 'string' ? req.query.seasonId : null,
      activeFixtureId: typeof req.query.activeFixtureId === 'string' ? req.query.activeFixtureId : null,
      activeRouteHint: typeof req.query.activeRouteHint === 'string' ? req.query.activeRouteHint : null
    });
    if (outcome.status !== 200 || !('save' in outcome.body)) {
      res.status(outcome.status).json(outcome.body);
      return;
    }
    const { filename, save } = outcome.body;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Suggested-Filename', filename);
    res.status(200).send(JSON.stringify(save));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to download portable game save.';
    const status = msg.includes('identifier format') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

const PORTABLE_SAVE_ENVELOPE_ALLOWANCE_BYTES = 256;
const portableSaveJsonParser = express.json({
  limit: PORTABLE_SAVE_MAX_BYTES + PORTABLE_SAVE_ENVELOPE_ALLOWANCE_BYTES,
  verify: (_req, _res, buf) => {
    if (buf.length > PORTABLE_SAVE_MAX_BYTES) {
      const prefix = buf.subarray(0, 64).toString('utf8');
      if (!/^\s*\{\s*"save"\s*:/.test(prefix)) {
        throw Object.assign(
          new Error(
            `Portable save upload exceeds the 30 MiB (${PORTABLE_SAVE_MAX_BYTES.toLocaleString()} bytes) maximum size.`
          ),
          { status: 413, type: 'entity.too.large' }
        );
      }
    }
  }
});

app.post('/api/portable-saves/preview', portableSaveJsonParser, async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const payload = body.save !== undefined ? body.save : body;
    const parsed = parseAndMigratePortableSave(payload, { cloneEntities: false });

    const existingAuction = parsed.save.auction
      ? await getAuctionOrLoad(parsed.save.auction.id)
      : null;
    const existingSeason = parsed.save.season
      ? await getSeasonOrLoad(parsed.save.season.id)
      : null;

    const preview = buildPortableSavePreview(parsed, {
      existingAuction,
      existingSeason
    });
    if (req.query.includeSave === 'false') {
      res.status(200).json({ preview });
      return;
    }
    res.status(200).json({ preview, normalizedSave: parsed.save });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid portable save file.';
    res.status(getPersistenceErrorStatus(err, 400)).json({ error: msg });
  }
});

app.post('/api/portable-saves/restore', portableSaveJsonParser, async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const hasWrapper = body.save !== undefined;
    const rawMode = hasWrapper ? body.mode : (req.query.mode ?? body.mode);
    const mode = rawMode === 'REPLACE_EXISTING' ? 'REPLACE_EXISTING' : 'NEW_GAME';
    const rawConfirm = hasWrapper
      ? body.confirmReplace
      : (req.query.confirmReplace ?? body.confirmReplace);
    const confirmReplace = rawConfirm === true || rawConfirm === 'true';
    const payload = hasWrapper ? body.save : body;

    const parsed = parseAndMigratePortableSave(payload, { cloneEntities: false });
    const prepared = prepareRestoredEntities(parsed, mode, confirmReplace, { mutateInPlace: true });
    if (prepared.season) {
      refreshStaleHumanRoleMixCompliance(prepared.season);
    }

    const auctionLockKey = prepared.auction?.id ?? `noop_a_${crypto.randomUUID()}`;
    const seasonLockKey = prepared.season
      ? `season_${prepared.season.id}`
      : `noop_s_${crypto.randomUUID()}`;

    const result = await withAuctionLock(auctionLockKey, () =>
      withAuctionLock(seasonLockKey, async () => {
        const prevAuction =
          mode === 'REPLACE_EXISTING' && prepared.auction
            ? await getAuctionOrLoad(prepared.auction.id)
            : null;
        const prevSeason =
          mode === 'REPLACE_EXISTING' && prepared.season
            ? await getSeasonOrLoad(prepared.season.id)
            : null;
        const prevAuctionClone = prevAuction ? structuredClone(prevAuction) : null;
        const prevSeasonClone = prevSeason ? structuredClone(prevSeason) : null;

        const store = getPersistenceStore();
        let auctionWritten = false;
        let seasonWritten = false;
        try {
          if (prepared.auction) {
            clearAuctionDeleted(prepared.auction.id);
            await store.saveAuction(prepared.auction, { isNew: !prevAuction });
            auctionWritten = true;
            setBoundedMapEntry(activeAuctions, prepared.auction.id, prepared.auction, MAX_CACHED_AUCTIONS);
          }
          if (prepared.season) {
            clearSeasonDeleted(prepared.season.id);
            setBoundedMapEntry(activeSeasons, prepared.season.id, prepared.season, MAX_CACHED_SEASONS);
            await persistSeasonOrInvalidate(prepared.season, { isNew: !prevSeason });
            seasonWritten = true;
          }
        } catch (writeErr) {
          // Roll back only entities that actually wrote so concurrent 412 conflicts are never clobbered
          if (prepared.auction) {
            if (auctionWritten) {
              if (prevAuctionClone) {
                setBoundedMapEntry(activeAuctions, prevAuctionClone.id, prevAuctionClone, MAX_CACHED_AUCTIONS);
                await store.saveAuction(prevAuctionClone).catch(() => {});
              } else {
                activeAuctions.delete(prepared.auction.id);
                await store.deleteAuction(prepared.auction.id).catch(() => {});
              }
            } else {
              activeAuctions.delete(prepared.auction.id);
              store.evictCachedGeneration?.('auction', prepared.auction.id);
            }
          }
          if (prepared.season) {
            if (seasonWritten) {
              if (prevSeasonClone) {
                setBoundedMapEntry(activeSeasons, prevSeasonClone.id, prevSeasonClone, MAX_CACHED_SEASONS);
                await store.saveSeason(prevSeasonClone).catch(() => {});
              } else {
                activeSeasons.delete(prepared.season.id);
                await store.deleteSeason(prepared.season.id).catch(() => {});
              }
            } else {
              activeSeasons.delete(prepared.season.id);
              store.evictCachedGeneration?.('season', prepared.season.id);
            }
          }
          throw writeErr;
        }

        return {
          restored: true,
          mode,
          replacedExisting: mode === 'REPLACE_EXISTING' && Boolean(prevAuction || prevSeason),
          migratedFromVersion: parsed.migratedFromVersion,
          migrationNotes: parsed.migrationNotes,
          auction: prepared.auction,
          season: prepared.season,
          activeFixtureId: prepared.activeFixtureId,
          stage: prepared.stage,
          stageLabel: parsed.save.metadata.stageLabel,
          recommendedRoute: mapPortableStageToRoute(prepared.stage, Boolean(prepared.season))
        };
      })
    );

    res.status(201).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to restore portable save file.';
    res.status(getPersistenceErrorStatus(err, 400)).json({ error: msg });
  }
});

app.use(
  ['/api/portable-saves', '/api/auctions/import', '/api/seasons/import'],
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (
      typeof err === 'object' &&
      err !== null &&
      (('type' in err && err.type === 'entity.too.large') ||
        ('status' in err && err.status === 413))
    ) {
      const limitLabel = req.originalUrl.startsWith('/api/auctions/import')
        ? '10 MiB'
        : req.originalUrl.startsWith('/api/seasons/import')
          ? '25 MiB'
          : `30 MiB (${PORTABLE_SAVE_MAX_BYTES.toLocaleString()} bytes)`;
      res.status(413).json({
        error: `Uploaded save file exceeds the maximum allowed size of ${limitLabel}.`
      });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid or corrupted JSON in uploaded save file.' });
      return;
    }
    next(err);
  }
);

export async function drainActiveLocks(timeoutMs = SHUTDOWN_TIMEOUT_MS): Promise<boolean> {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (auctionLocks.size > 0) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return false;
    }
    const snapshot = Array.from(auctionLocks.values());
    let timer: ReturnType<typeof setTimeout> | null = null;
    const settled = await Promise.race([
      Promise.allSettled(snapshot).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), remainingMs);
      })
    ]);
    if (timer) clearTimeout(timer);
    if (!settled) return false;
  }
  return true;
}

export function gracefulShutdown(
  signal: string,
  timeoutMs = SHUTDOWN_TIMEOUT_MS
): Promise<boolean> {
  if (shutdownPromise) return shutdownPromise;
  isShuttingDown = true;
  console.log(`[server] Received ${signal}. Starting graceful shutdown...`);

  shutdownPromise = (async () => {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    let timedOut = false;

    const closeHttp = new Promise<void>((resolve) => {
      if (!activeHttpServer) {
        resolve();
        return;
      }
      activeHttpServer.close((err) => {
        if (err) {
          console.error('[server] Error closing HTTP server:', err.message);
        }
        resolve();
      });
    });

    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    const httpClosed = await Promise.race([
      closeHttp.then(() => true),
      new Promise<boolean>((resolve) => {
        closeTimer = setTimeout(() => resolve(false), Math.max(0, deadline - Date.now()));
      })
    ]);
    if (closeTimer) clearTimeout(closeTimer);
    if (!httpClosed) {
      timedOut = true;
      console.error('[server] Timed out waiting for in-flight HTTP requests to close.');
    }

    const locksDrained = await drainActiveLocks(Math.max(0, deadline - Date.now()));
    if (!locksDrained) {
      timedOut = true;
      console.error(
        `[server] Timed out with ${auctionLocks.size} active auction/season lock(s) remaining.`
      );
    }

    if (activeViteServer) {
      await activeViteServer.close().catch((err) => {
        console.error('[server] Error closing Vite dev server:', err);
      });
      activeViteServer = null;
    }

    console.log(
      timedOut
        ? '[server] Graceful shutdown completed with timeout.'
        : '[server] Graceful shutdown completed cleanly.'
    );
    return !timedOut;
  })();

  return shutdownPromise;
}

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa'
    });
    activeViteServer = vite;
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const code = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middleware mode */'
        );
        res.type('application/javascript').send(code);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', async (_req, res, next) => {
      try {
        const indexHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
        res.type('html').send(indexHtml);
      } catch (err) {
        next(err);
      }
    });
  }

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      console.error('[server] Unhandled request error:', err);
      res.status(500).json({ error: 'An unexpected server error occurred.' });
    }
  );

  try {
    const store = getPersistenceStore();
    if (store.cleanupTempFiles) {
      await store.cleanupTempFiles();
    }
  } catch {
    // Non-fatal; startup proceeds even if temp cleanup or unconfigured backend check runs later
  }

  activeHttpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`IPL AI Auction Simulator listening on http://0.0.0.0:${PORT}`);
  });
  return activeHttpServer;
}

if (process.env.IPL_DISABLE_AUTO_LISTEN !== '1') {
  process.on('unhandledRejection', (reason) => {
    console.error('[server] Unhandled promise rejection:', reason);
  });

  const handleShutdownSignal = (signal: NodeJS.Signals) => {
    const forceTimer = setTimeout(() => {
      console.error(`[server] Force exiting after ${SHUTDOWN_TIMEOUT_MS + 1000}ms shutdown limit.`);
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS + 1000);
    forceTimer.unref();

    gracefulShutdown(signal, SHUTDOWN_TIMEOUT_MS)
      .then((clean) => {
        clearTimeout(forceTimer);
        process.exit(clean ? 0 : 1);
      })
      .catch((err) => {
        clearTimeout(forceTimer);
        console.error('[server] Graceful shutdown failed:', err);
        process.exit(1);
      });
  };

  process.once('SIGTERM', () => handleShutdownSignal('SIGTERM'));
  process.once('SIGINT', () => handleShutdownSignal('SIGINT'));

  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
