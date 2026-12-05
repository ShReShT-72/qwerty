import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AuctionConfig,
  AuctionMode,
  AuctionSpeed,
  AuctionState,
  FranchiseCode,
  PoolPreset,
  SimulatedMatchConditions,
  SimulationRequest
} from './src/shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from './src/data/franchises.ts';
import { getCatalogPlayersForMode } from './src/data/players.ts';
import { DEFAULT_SIMULATED_CONDITIONS, IPL_VENUES, VENUE_BY_ID } from './src/data/venues.ts';
import {
  accelerateAuctionWithAI,
  advanceToNextLot,
  applyFranchiseBid,
  applyHumanPassOrWithdraw,
  buildAuctionResultsReport,
  createInitialAuctionState,
  resolveLotInstantAI,
  startBiddingForCurrentLot,
  tickAuctionState,
  togglePauseAuction
} from './src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from './src/engine/rules.ts';
import { runAllAISimulation } from './src/engine/simulator.ts';
import { computeFairMarketValueLakhs, computePlayerSalaryCapLakhs } from './src/engine/valuation.ts';
import {
  deleteAuctionFromDisk,
  listSavedAuctions,
  loadAuctionFromDisk,
  saveAuctionToDisk
} from './src/server/persistence.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '256kb' }));

// In-memory authoritative state cache + per-auction mutex lock for transaction-safe bids
const activeAuctions = new Map<string, AuctionState>();
const auctionLocks = new Map<string, Promise<unknown>>();

function withAuctionLock<T>(auctionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = auctionLocks.get(auctionId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  auctionLocks.set(auctionId, next);
  next.finally(() => {
    if (auctionLocks.get(auctionId) === next) {
      auctionLocks.delete(auctionId);
    }
  });
  return next;
}

async function getAuctionOrLoad(auctionId: string): Promise<AuctionState | null> {
  const cached = activeAuctions.get(auctionId);
  if (cached) return cached;
  const disk = await loadAuctionFromDisk(auctionId);
  if (disk) {
    activeAuctions.set(auctionId, disk);
  }
  return disk;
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
  const mode: AuctionMode = body.mode === 'MOCK_2026' ? 'MOCK_2026' : 'MEGA_AUCTION';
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
  const minSquadSize = clampNum(body.minSquadSize, 12, 20, defaults.minSquadSize);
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
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Catalog: franchises, venues, default configs, and player database (with mode-specific eligibility)
app.get('/api/catalog', (req, res) => {
  const mode: AuctionMode = req.query.mode === 'MOCK_2026' ? 'MOCK_2026' : 'MEGA_AUCTION';
  const venueId = typeof req.query.venueId === 'string' ? req.query.venueId : 'wankhede';
  const venue = VENUE_BY_ID[venueId] ?? IPL_VENUES[0];
  const players = getCatalogPlayersForMode(mode).map((p) => ({
    ...p,
    salaryCapLakhs: computePlayerSalaryCapLakhs(p, p.eligibility),
    fairMarketValueLakhs: computeFairMarketValueLakhs(p, p.eligibility, venue)
  }));

  res.json({
    mode,
    franchises: FRANCHISES,
    venues: IPL_VENUES,
    defaultConfigs: {
      MEGA_AUCTION: getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
      MOCK_2026: getDefaultAuctionConfig('MOCK_2026', 'CSK')
    },
    players
  });
});

// List saved auctions
app.get('/api/auctions', async (_req, res) => {
  try {
    const saved = await listSavedAuctions();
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
    activeAuctions.set(state.id, state);
    await saveAuctionToDisk(state);
    res.status(201).json({ state });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create auction.' });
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
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid auction ID.' });
  }
});

// Delete saved auction
app.delete('/api/auctions/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const deleted = await withAuctionLock(id, async () => {
      activeAuctions.delete(id);
      return deleteAuctionFromDisk(id);
    });
    if (!deleted) {
      res.status(404).json({ error: 'Saved auction not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete save.' });
  }
});

// Place human bid (server-authoritative locked transaction)
app.post('/api/auctions/:id/bid', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };

      const franchiseCode = state.config.userFranchise;
      const outcome = applyFranchiseBid(state, franchiseCode, true);
      if (!outcome.accepted) {
        return { status: 400 as const, body: { error: outcome.error ?? 'Invalid bid.', state } };
      }
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Bid error.' });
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
      applyHumanPassOrWithdraw(state, mode);
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Action failed.' });
  }
});

// Server tick: evaluates AI agents, advances countdown, and hammers SOLD/UNSOLD safely
app.post('/api/auctions/:id/tick', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      const prevPhase = state.phase;
      tickAuctionState(state);
      if (state.phase !== prevPhase && (state.phase === 'SOLD' || state.phase === 'UNSOLD' || state.phase === 'COMPLETED')) {
        await saveAuctionToDisk(state);
      }
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Tick error.' });
  }
});

// Advance lot: INTRO -> BIDDING, or SOLD/UNSOLD -> NEXT PLAYER
app.post('/api/auctions/:id/next', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      if (state.phase === 'INTRO') {
        startBiddingForCurrentLot(state);
      } else {
        advanceToNextLot(state);
      }
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Advance failed.' });
  }
});

// Resolve current lot instantly with AI (useful after user withdraws/passes or wants fast lot resolution)
app.post('/api/auctions/:id/resolve-lot', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      resolveLotInstantAI(state);
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Resolve failed.' });
  }
});

// Pause / Resume timer
app.post('/api/auctions/:id/pause', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      togglePauseAuction(state);
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Pause toggle failed.' });
  }
});

// Explicit Save
app.post('/api/auctions/:id/save', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      state.updatedAt = new Date().toISOString();
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { saved: true, updatedAt: state.updatedAt, state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Save failed.' });
  }
});

// Accelerate remaining auction with AI
app.post('/api/auctions/:id/accelerate', async (req, res) => {
  const id = req.params.id;
  try {
    const result = await withAuctionLock(id, async () => {
      const state = await getAuctionOrLoad(id);
      if (!state) return { status: 404 as const, body: { error: 'Auction not found.' } };
      accelerateAuctionWithAI(state, true);
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Accelerate failed.' });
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
      await saveAuctionToDisk(state);
      return { status: 200 as const, body: { state } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update conditions failed.' });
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

// Dedicated 10-AI Simulation Endpoint
app.post('/api/simulate', (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const simReq: SimulationRequest = {
      mode: body.mode === 'MOCK_2026' ? 'MOCK_2026' : 'MEGA_AUCTION',
      seed: clampNum(body.seed, 1, 9999999, 202601),
      startingPurseLakhs:
        typeof body.startingPurseLakhs === 'number'
          ? clampNum(body.startingPurseLakhs, 5000, 20000, 12000)
          : undefined,
      maxSquadSize:
        typeof body.maxSquadSize === 'number' ? clampNum(body.maxSquadSize, 15, 25, 25) : undefined,
      minSquadSize:
        typeof body.minSquadSize === 'number' ? clampNum(body.minSquadSize, 12, 20, 18) : undefined,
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

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', async (_req, res) => {
      const indexHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
      res.type('html').send(indexHtml);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IPL AI Auction Simulator listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
