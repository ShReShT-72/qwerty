import type {
  AuctionConfig,
  AuctionMode,
  AuctionPlayer,
  AuctionResultsReport,
  AuctionState,
  ControlSettings,
  FranchiseCode,
  FranchiseInfo,
  LiveMatchState,
  MatchControlMode,
  MatchSelectionValidationResult,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot,
  SimulatedMatchConditions,
  SimulationRequest,
  TeamMatchSelection,
  TossDecision,
  TournamentFixture,
  TournamentSetupConfig,
  VenueProfile
} from '../shared/types.ts';

export interface CatalogResponse {
  mode: AuctionMode;
  franchises: FranchiseInfo[];
  venues: VenueProfile[];
  defaultConfigs: Record<AuctionMode, AuctionConfig>;
  players: AuctionPlayer[];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  getCatalog(mode: AuctionMode = 'MEGA_AUCTION', venueId = 'wankhede'): Promise<CatalogResponse> {
    return requestJson<CatalogResponse>(
      `/api/catalog?mode=${encodeURIComponent(mode)}&venueId=${encodeURIComponent(venueId)}`
    );
  },

  listSavedAuctions(): Promise<{ auctions: SavedAuctionMeta[] }> {
    return requestJson<{ auctions: SavedAuctionMeta[] }>('/api/auctions');
  },

  createAuction(config: AuctionConfig, seed?: number): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>('/api/auctions', {
      method: 'POST',
      body: JSON.stringify({ config, seed })
    });
  },

  getAuction(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}`);
  },

  deleteAuction(id: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/api/auctions/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  placeBid(
    id: string,
    expected?: { expectedLotNumber?: number; expectedPlayerId?: string; bidAmountLakhs?: number }
  ): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/bid`, {
      method: 'POST',
      body: JSON.stringify(expected ?? {})
    });
  },

  passOrWithdraw(id: string, mode: 'PASS' | 'WITHDRAW'): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/pass`, {
      method: 'POST',
      body: JSON.stringify({ mode })
    });
  },

  tickAuction(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/tick`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  nextLot(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/next`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  resolveLot(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/resolve-lot`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  togglePause(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  saveAuction(id: string): Promise<{ saved: boolean; updatedAt: string; state: AuctionState }> {
    return requestJson<{ saved: boolean; updatedAt: string; state: AuctionState }>(
      `/api/auctions/${encodeURIComponent(id)}/save`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  accelerateAuction(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(
      `/api/auctions/${encodeURIComponent(id)}/accelerate`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  updateConditions(
    id: string,
    payload: {
      activeVenueId?: string;
      venueImpactEnabled?: boolean;
      simulatedConditions?: SimulatedMatchConditions;
    }
  ): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(
      `/api/auctions/${encodeURIComponent(id)}/conditions`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  getResults(id: string): Promise<{ report: AuctionResultsReport }> {
    return requestJson<{ report: AuctionResultsReport }>(
      `/api/auctions/${encodeURIComponent(id)}/results`
    );
  },

  runSimulation(req: SimulationRequest): Promise<{ report: AuctionResultsReport }> {
    return requestJson<{ report: AuctionResultsReport }>('/api/simulate', {
      method: 'POST',
      body: JSON.stringify(req)
    });
  },

  listSavedSeasons(): Promise<{ seasons: SavedSeasonMeta[] }> {
    return requestJson<{ seasons: SavedSeasonMeta[] }>('/api/seasons');
  },

  getSeason(id: string): Promise<{ season: SeasonSnapshot }> {
    return requestJson<{ season: SeasonSnapshot }>(`/api/seasons/${encodeURIComponent(id)}`);
  },

  createSeasonFromAuction(
    auctionId: string,
    forceRebuild = false
  ): Promise<{ season: SeasonSnapshot; reused: boolean }> {
    return requestJson<{ season: SeasonSnapshot; reused: boolean }>(
      `/api/seasons/from-auction/${encodeURIComponent(auctionId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ forceRebuild })
      }
    );
  },

  resolveSeasonCompliance(
    seasonId: string,
    payload:
      | { mode: 'AUTO_RESOLVE'; franchiseCode?: FranchiseCode }
      | { mode: 'SIGN_PLAYER'; franchiseCode: FranchiseCode; playerId: string }
  ): Promise<{ season: SeasonSnapshot }> {
    return requestJson<{ season: SeasonSnapshot }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/resolve-compliance`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  },

  updateSeasonConfig(
    seasonId: string,
    tournamentConfig: Partial<TournamentSetupConfig>,
    finalizeSetup = false
  ): Promise<{ season: SeasonSnapshot }> {
    return requestJson<{ season: SeasonSnapshot }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/config`,
      {
        method: 'PATCH',
        body: JSON.stringify({ tournamentConfig, finalizeSetup })
      }
    );
  },

  generateSeasonFixtures(
    seasonId: string,
    forceReset = false
  ): Promise<{ season: SeasonSnapshot; reused: boolean }> {
    return requestJson<{ season: SeasonSnapshot; reused: boolean }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/generate-fixtures`,
      {
        method: 'POST',
        body: JSON.stringify({ forceReset })
      }
    );
  },

  initMatchPrep(
    seasonId: string,
    fixtureId: string
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    previousSelectionAvailable: boolean;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      previousSelectionAvailable: boolean;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/init-prep`,
      {
        method: 'POST',
        body: JSON.stringify({})
      }
    );
  },

  saveMatchSelection(
    seasonId: string,
    fixtureId: string,
    payload: {
      selection?: Partial<TeamMatchSelection>;
      confirm?: boolean;
      copyFromPrevious?: boolean;
      autoSuggest?: boolean;
    }
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    validation: MatchSelectionValidationResult;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      validation: MatchSelectionValidationResult;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify(payload)
      }
    );
  },

  reopenMatchSelection(
    seasonId: string,
    fixtureId: string
  ): Promise<{ season: SeasonSnapshot; fixture: TournamentFixture }> {
    return requestJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({ reopen: true })
      }
    );
  },

  conductMatchToss(
    seasonId: string,
    fixtureId: string,
    forcedBit?: 0 | 1
  ): Promise<{ season: SeasonSnapshot; fixture: TournamentFixture }> {
    return requestJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/toss`,
      {
        method: 'POST',
        body: JSON.stringify(forcedBit !== undefined ? { forcedBit } : {})
      }
    );
  },

  submitTossDecision(
    seasonId: string,
    fixtureId: string,
    decision: TossDecision
  ): Promise<{ season: SeasonSnapshot; fixture: TournamentFixture }> {
    return requestJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/toss-decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision })
      }
    );
  },

  setupMatchControl(
    seasonId: string,
    fixtureId: string,
    payload: {
      controlMode: MatchControlMode;
      controlledFranchise?: FranchiseCode | null;
      controlSettingsOverride?: ControlSettings | null;
    }
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    previousSelectionAvailable: boolean;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      previousSelectionAvailable: boolean;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/setup-control`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  },

  startOrSimulateMatch(
    seasonId: string,
    fixtureId: string,
    simulateImmediately = false
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    liveMatchState: LiveMatchState;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      liveMatchState: LiveMatchState;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/start-match`,
      {
        method: 'POST',
        body: JSON.stringify({ simulateImmediately })
      }
    );
  },

  stepLiveMatch(
    seasonId: string,
    fixtureId: string,
    mode: 'BALL' | 'OVER' | 'FAST',
    autoContinueInningsBreak = false
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    liveMatchState: LiveMatchState;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      liveMatchState: LiveMatchState;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/step`,
      {
        method: 'POST',
        body: JSON.stringify({ mode, autoContinueInningsBreak })
      }
    );
  },

  submitLiveMatchDecision(
    seasonId: string,
    fixtureId: string,
    payload: {
      type:
        | 'SELECT_NEXT_BATTER'
        | 'SELECT_BOWLER'
        | 'IMPACT_PLAYER_DECISION'
        | 'START_SECOND_INNINGS';
      playerId?: string;
      replacePlayerId?: string;
      skipImpact?: boolean;
    }
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    liveMatchState: LiveMatchState;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      liveMatchState: LiveMatchState;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/decision`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  },

  openImpactWindow(
    seasonId: string,
    fixtureId: string
  ): Promise<{
    season: SeasonSnapshot;
    fixture: TournamentFixture;
    liveMatchState: LiveMatchState;
  }> {
    return requestJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      liveMatchState: LiveMatchState;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/impact-window`,
      {
        method: 'POST',
        body: JSON.stringify({})
      }
    );
  },

  deletePlayedMatch(
    seasonId: string,
    fixtureId: string
  ): Promise<{
    deleted: boolean;
    season: SeasonSnapshot;
    fixture: TournamentFixture;
  }> {
    return requestJson<{
      deleted: boolean;
      season: SeasonSnapshot;
      fixture: TournamentFixture;
    }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}`,
      {
        method: 'DELETE'
      }
    );
  },

  deleteSeason(id: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/api/seasons/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  }
};
