import type {
  AuctionConfig,
  AuctionMode,
  AuctionPlayer,
  AuctionResultsReport,
  AuctionSimulationMode,
  AuctionState,
  ControlSettings,
  FranchiseCode,
  FranchiseInfo,
  LiveMatchState,
  MatchControlMode,
  MatchSelectionValidationResult,
  PortableGameSaveFile,
  PortableGameStage,
  PortableSavePreview,
  PortableSaveRestoreMode,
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

export interface CatalogSummary {
  totalPlayers: number;
  totalSets: number;
  presetCounts: {
    FULL: number;
    STARTERS: number;
    COMPACT: number;
  };
}

export interface CatalogResponse {
  mode: AuctionMode;
  franchises: FranchiseInfo[];
  venues: VenueProfile[];
  defaultConfigs: Record<AuctionMode, AuctionConfig>;
  catalogSummary?: CatalogSummary;
  players: AuctionPlayer[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const headers: HeadersInit =
      init?.body !== undefined
        ? { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }
        : { ...(init?.headers ?? {}) };
    res = await fetch(url, {
      ...init,
      headers
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? err.message : 'Unable to reach server.',
      0
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.error === 'string'
        ? data.error
        : res.status === 413
          ? 'Uploaded save file exceeds the 30 MiB maximum upload size.'
          : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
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

  deleteAuction(id: string): Promise<{ deleted: boolean; alreadyDeleted?: boolean }> {
    return requestJson<{ deleted: boolean; alreadyDeleted?: boolean }>(
      `/api/auctions/${encodeURIComponent(id)}`,
      {
        method: 'DELETE'
      }
    );
  },

  exportAuction(id: string): Promise<{
    format: string;
    kind: 'AUCTION';
    exportedAt: string;
    auction: AuctionState;
  }> {
    return requestJson(`/api/auctions/${encodeURIComponent(id)}/export`);
  },

  importAuction(
    backup: unknown,
    overwrite = false
  ): Promise<{ imported: boolean; overwritten: boolean; state: AuctionState }> {
    return requestJson('/api/auctions/import', {
      method: 'POST',
      body: JSON.stringify({ backup, overwrite })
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

  continueSet(
    id: string,
    expectedCompletedSetNumber?: number
  ): Promise<{ state: AuctionState; alreadyContinued?: boolean }> {
    return requestJson<{ state: AuctionState; alreadyContinued?: boolean }>(
      `/api/auctions/${encodeURIComponent(id)}/continue-set`,
      {
        method: 'POST',
        body: JSON.stringify(
          expectedCompletedSetNumber !== undefined ? { expectedCompletedSetNumber } : {}
        )
      }
    );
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

  pauseAuction(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'PAUSE' })
    });
  },

  saveAuction(id: string): Promise<{ saved: boolean; updatedAt: string; state: AuctionState }> {
    return requestJson<{ saved: boolean; updatedAt: string; state: AuctionState }>(
      `/api/auctions/${encodeURIComponent(id)}/save`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  accelerateAuction(
    id: string,
    mode: AuctionSimulationMode = 'REST_OF_AUCTION',
    idempotencyKey?: string
  ): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(
      `/api/auctions/${encodeURIComponent(id)}/accelerate`,
      {
        method: 'POST',
        body: JSON.stringify(
          idempotencyKey ? { mode, idempotencyKey } : { mode }
        )
      }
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

  exportSeason(id: string): Promise<{
    format: string;
    kind: 'SEASON';
    exportedAt: string;
    season: SeasonSnapshot;
  }> {
    return requestJson(`/api/seasons/${encodeURIComponent(id)}/export`);
  },

  importSeason(
    backup: unknown,
    overwrite = false
  ): Promise<{ imported: boolean; overwritten: boolean; season: SeasonSnapshot }> {
    return requestJson('/api/seasons/import', {
      method: 'POST',
      body: JSON.stringify({ backup, overwrite })
    });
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
      franchiseCode?: FranchiseCode;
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
    fixtureId: string,
    franchiseCode?: FranchiseCode
  ): Promise<{ season: SeasonSnapshot; fixture: TournamentFixture }> {
    return requestJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      `/api/seasons/${encodeURIComponent(seasonId)}/matches/${encodeURIComponent(fixtureId)}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify(franchiseCode ? { reopen: true, franchiseCode } : { reopen: true })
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

  deleteSeason(id: string): Promise<{ deleted: boolean; alreadyDeleted?: boolean }> {
    return requestJson<{ deleted: boolean; alreadyDeleted?: boolean }>(
      `/api/seasons/${encodeURIComponent(id)}`,
      {
        method: 'DELETE'
      }
    );
  },

  exportPortableSave(payload: {
    auctionId?: string | null;
    seasonId?: string | null;
    activeFixtureId?: string | null;
    activeRouteHint?: string | null;
  }): Promise<{ filename: string; save: PortableGameSaveFile }> {
    return requestJson<{ filename: string; save: PortableGameSaveFile }>(
      '/api/portable-saves/export',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  },

  previewPortableSave(
    save: unknown,
    options?: { includeSave?: boolean; rawJson?: string }
  ): Promise<{ preview: PortableSavePreview; normalizedSave?: PortableGameSaveFile }> {
    const includeSave = options?.includeSave !== false;
    const rawJson = options?.rawJson;
    if (typeof rawJson === 'string') {
      return requestJson<{ preview: PortableSavePreview; normalizedSave?: PortableGameSaveFile }>(
        `/api/portable-saves/preview?includeSave=${includeSave ? 'true' : 'false'}`,
        {
          method: 'POST',
          body: rawJson
        }
      );
    }
    return requestJson<{ preview: PortableSavePreview; normalizedSave?: PortableGameSaveFile }>(
      `/api/portable-saves/preview?includeSave=${includeSave ? 'true' : 'false'}`,
      {
        method: 'POST',
        body: JSON.stringify({ save })
      }
    );
  },

  restorePortableSave(payload: {
    save?: unknown;
    rawJson?: string;
    mode: PortableSaveRestoreMode;
    confirmReplace?: boolean;
  }): Promise<{
    restored: boolean;
    mode: PortableSaveRestoreMode;
    replacedExisting: boolean;
    migratedFromVersion: number | null;
    migrationNotes: string[];
    auction: AuctionState | null;
    season: SeasonSnapshot | null;
    activeFixtureId: string | null;
    stage: PortableGameStage;
    stageLabel: string;
    recommendedRoute: string;
  }> {
    if (typeof payload.rawJson === 'string') {
      const params = new URLSearchParams({
        mode: payload.mode,
        confirmReplace: payload.confirmReplace ? 'true' : 'false'
      });
      return requestJson(`/api/portable-saves/restore?${params.toString()}`, {
        method: 'POST',
        body: payload.rawJson
      });
    }
    return requestJson('/api/portable-saves/restore', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }
};
