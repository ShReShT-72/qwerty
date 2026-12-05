import type {
  AuctionConfig,
  AuctionMode,
  AuctionPlayer,
  AuctionResultsReport,
  AuctionState,
  FranchiseInfo,
  SavedAuctionMeta,
  SimulatedMatchConditions,
  SimulationRequest,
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

  placeBid(id: string): Promise<{ state: AuctionState }> {
    return requestJson<{ state: AuctionState }>(`/api/auctions/${encodeURIComponent(id)}/bid`, {
      method: 'POST',
      body: JSON.stringify({})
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
  }
};
