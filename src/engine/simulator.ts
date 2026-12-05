import type { AuctionResultsReport, SimulationRequest } from '../shared/types.ts';
import { getDefaultAuctionConfig } from './rules.ts';
import {
  accelerateAuctionWithAI,
  buildAuctionResultsReport,
  createInitialAuctionState
} from './auctionEngine.ts';

export function runAllAISimulation(req: SimulationRequest): AuctionResultsReport {
  const baseConfig = getDefaultAuctionConfig(req.mode, 'CSK');
  const config = {
    ...baseConfig,
    auctionName:
      req.mode === 'MOCK_2026'
        ? `2026 Mock AI Simulation (Seed #${req.seed})`
        : `Mega Auction AI Simulation (Seed #${req.seed})`,
    startingPurseLakhs: req.startingPurseLakhs ?? baseConfig.startingPurseLakhs,
    maxSquadSize: req.maxSquadSize ?? baseConfig.maxSquadSize,
    minSquadSize: req.minSquadSize ?? baseConfig.minSquadSize,
    maxOverseas: req.maxOverseas ?? baseConfig.maxOverseas,
    poolPreset: req.poolPreset ?? 'FULL',
    activeVenueId: req.activeVenueId ?? baseConfig.activeVenueId,
    venueImpactEnabled: req.venueImpactEnabled ?? true,
    simulatedConditions: req.simulatedConditions ?? baseConfig.simulatedConditions
  };

  const state = createInitialAuctionState(config, {
    id: `sim_${req.seed}`,
    seed: req.seed,
    allAI: true
  });

  accelerateAuctionWithAI(state, true);
  return buildAuctionResultsReport(state);
}
