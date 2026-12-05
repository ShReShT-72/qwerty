import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AuctionConfig,
  AuctionMode,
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
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  conductMatchTossForSeason,
  configureMatchControlForSeason,
  deleteOrResetPlayedMatchForSeason,
  ensureSeasonSchedule,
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
  deleteAuctionFromDisk,
  deleteSeasonFromDisk,
  findSeasonByAuctionId,
  listSavedAuctions,
  listSavedSeasons,
  loadAuctionFromDisk,
  loadSeasonFromDisk,
  saveAuctionToDisk,
  saveSeasonToDisk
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
  const cleanup = () => {
    if (auctionLocks.get(auctionId) === next) {
      auctionLocks.delete(auctionId);
    }
  };
  next.then(cleanup, cleanup);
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
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const expectedLotNumber =
      typeof body.expectedLotNumber === 'number' && Number.isFinite(body.expectedLotNumber)
        ? body.expectedLotNumber
        : undefined;
    const expectedPlayerId =
      typeof body.expectedPlayerId === 'string' && body.expectedPlayerId.length > 0
        ? body.expectedPlayerId
        : undefined;
    const bidAmountLakhs =
      typeof body.bidAmountLakhs === 'number' && Number.isFinite(body.bidAmountLakhs)
        ? body.bidAmountLakhs
        : undefined;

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
      const prevVersion = state.stateVersion ?? 0;
      const prevPhase = state.phase;
      const prevCountdown = state.countdownSeconds;
      tickAuctionState(state);
      if (
        (state.stateVersion ?? 0) !== prevVersion ||
        state.phase !== prevPhase ||
        state.countdownSeconds !== prevCountdown
      ) {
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
      state.stateVersion = (state.stateVersion ?? 0) + 1;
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
      state.stateVersion = (state.stateVersion ?? 0) + 1;
      state.updatedAt = new Date().toISOString();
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

// ==================== SEASON SNAPSHOTS & TOURNAMENT ENTRY ====================

const activeSeasons = new Map<string, SeasonSnapshot>();

async function getSeasonOrLoad(seasonId: string): Promise<SeasonSnapshot | null> {
  const cached = activeSeasons.get(seasonId);
  if (cached) return cached;
  const disk = await loadSeasonFromDisk(seasonId);
  if (disk) {
    activeSeasons.set(seasonId, disk);
  }
  return disk;
}

app.get('/api/seasons', async (_req, res) => {
  try {
    const seasons = await listSavedSeasons();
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
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid season ID.' });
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

      const existing = await findSeasonByAuctionId(auctionId);
      if (existing && req.body?.forceRebuild !== true) {
        activeSeasons.set(existing.id, existing);
        return { status: 200 as const, body: { season: existing, reused: true } };
      }

      const season = buildSeasonSnapshotFromAuction(auction, existing?.id);
      activeSeasons.set(season.id, season);
      await saveSeasonToDisk(season);
      return { status: 201 as const, body: { season, reused: false } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Snapshot creation failed.' });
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
        await saveSeasonToDisk(outcome.season);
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
        await saveSeasonToDisk(season);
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
        const fixture = reopenMatchSelectionForSeason(season, fixtureId);
        await saveSeasonToDisk(season);
        return { status: 200 as const, body: { season, fixture } };
      }

      const outcome = updateMatchSelectionForSeason(season, fixtureId, {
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

      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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
      await saveSeasonToDisk(season);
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

app.delete('/api/seasons/:id', async (req, res) => {
  const id = req.params.id;
  try {
    const deleted = await withAuctionLock(`season_${id}`, async () => {
      activeSeasons.delete(id);
      return deleteSeasonFromDisk(id);
    });
    if (!deleted) {
      res.status(404).json({ error: 'Saved season not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete season.' });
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
