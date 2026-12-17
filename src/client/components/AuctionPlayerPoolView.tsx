import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AuctionPlayer, AuctionState, DataOrigin, PlayingRole } from '../../shared/types.ts';
import { getDynamicPlayerAge } from '../../shared/playerProfileUtils.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { api } from '../api.ts';
import { PlayerDetailModal } from './PlayerDetailModal.tsx';

interface AuctionPlayerPoolViewProps {
  auctionState?: AuctionState | null;
  onBack: () => void;
}

export function AuctionPlayerPoolView({ auctionState, onBack }: AuctionPlayerPoolViewProps) {
  const [players, setPlayers] = useState<AuctionPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedSet, setSelectedSet] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | PlayingRole>('ALL');
  const [nationalityFilter, setNationalityFilter] = useState<'ALL' | 'INDIAN' | 'OVERSEAS'>('ALL');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'YET_TO_AUCTION' | 'CURRENT' | 'SOLD' | 'UNSOLD'
  >('ALL');
  const [selectedPlayer, setSelectedPlayer] = useState<AuctionPlayer | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getCatalog('MEGA_AUCTION')
      .then((res) => {
        if (active) setPlayers(res.players);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Compute auction status for each player if auctionState is active
  const playerStatuses = useMemo(() => {
    const map = new Map<
      string,
      {
        status: 'YET_TO_AUCTION' | 'CURRENT' | 'SOLD' | 'UNSOLD';
        franchiseCode?: string;
        priceLakhs?: number;
      }
    >();

    if (!auctionState) {
      players.forEach((p) => {
        map.set(p.id, { status: 'YET_TO_AUCTION' });
      });
      return map;
    }

    if (auctionState.currentPlayer) {
      map.set(auctionState.currentPlayer.id, { status: 'CURRENT' });
    }

    auctionState.soldPlayers.forEach((s) => {
      map.set(s.player.id, {
        status: 'SOLD',
        franchiseCode: s.franchiseCode,
        priceLakhs: s.priceLakhs
      });
    });

    auctionState.unsoldPlayerIds.forEach((id) => {
      map.set(id, { status: 'UNSOLD' });
    });

    players.forEach((p) => {
      if (!map.has(p.id)) {
        map.set(p.id, { status: 'YET_TO_AUCTION' });
      }
    });

    return map;
  }, [players, auctionState]);

  const availableSets = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const p of players) {
      const setName = p.eligibility.auctionSet;
      if (!seen.has(setName)) {
        seen.add(setName);
        ordered.push(setName);
      }
    }
    return ordered;
  }, [players]);

  const currentSetIndex = availableSets.indexOf(selectedSet);

  const handlePrevSet = () => {
    if (selectedSet === 'ALL') {
      setSelectedSet(availableSets[availableSets.length - 1] ?? 'ALL');
    } else if (currentSetIndex > 0) {
      setSelectedSet(availableSets[currentSetIndex - 1]);
    } else {
      setSelectedSet('ALL');
    }
  };

  const handleNextSet = () => {
    if (selectedSet === 'ALL') {
      setSelectedSet(availableSets[0] ?? 'ALL');
    } else if (currentSetIndex >= 0 && currentSetIndex < availableSets.length - 1) {
      setSelectedSet(availableSets[currentSetIndex + 1]);
    } else {
      setSelectedSet('ALL');
    }
  };

  const listSrNoById = useMemo(() => {
    const map = new Map<string, number>();
    players.forEach((p, idx) => {
      map.set(p.id, idx + 1);
    });
    return map;
  }, [players]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (selectedSet !== 'ALL' && p.eligibility.auctionSet !== selectedSet) return false;
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (nationalityFilter === 'INDIAN' && p.isOverseas) return false;
      if (nationalityFilter === 'OVERSEAS' && !p.isOverseas) return false;

      const stInfo = playerStatuses.get(p.id);
      if (statusFilter !== 'ALL') {
        if (!stInfo || stInfo.status !== statusFilter) return false;
      }

      if (q) {
        const hit =
          p.name.toLowerCase().includes(q) ||
          p.nationality.toLowerCase().includes(q) ||
          p.eligibility.auctionSet.toLowerCase().includes(q) ||
          p.iplFranchiseHistory.some((team) => team.toLowerCase().includes(q)) ||
          (p.iplFranchiseStints ?? []).some(
            (st) =>
              st.franchiseCode.toLowerCase().includes(q) ||
              st.franchiseName.toLowerCase().includes(q)
          ) ||
          p.battingStyle.toLowerCase().includes(q) ||
          p.bowlingStyle.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [players, search, selectedSet, roleFilter, nationalityFilter, statusFilter, playerStatuses]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            {auctionState ? 'Live Auction Pool & Status Synchronization' : 'Comprehensive Mega Auction Registry'}
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Auction Player Pool ({players.length} Players · {availableSets.length} Sets)
          </h1>
          <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-400">
            {loading
              ? 'Loading the Mega Auction registry and ordered auction sets. Filter by role, nationality, base price, and real-time auction status.'
              : `Browse all ${players.length} cricketers across the ${availableSets.length} ordered auction sets. Filter by role, nationality, base price, and real-time auction status. Click any player for complete career stats and scouting attributes.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{auctionState ? 'Return to Live Auction' : 'Back to Home'}</span>
        </button>
      </header>

      {/* Set Navigation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B111E] p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrevSet}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#050811] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Prev Set</span>
          </button>
          <span className="font-display text-sm font-bold text-amber-400 px-2">
            {selectedSet === 'ALL' ? `All ${availableSets.length} Auction Sets` : selectedSet}
          </span>
          <button
            type="button"
            onClick={handleNextSet}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#050811] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <span>Next Set</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>Showing <strong className="text-white">{filtered.length}</strong> matching players</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search name, set, country, style, prior team..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-white/[0.12] bg-[#0B111E] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          />
        </div>

        <select
          value={selectedSet}
          onChange={(e) => setSelectedSet(e.target.value)}
          className="rounded-lg border border-white/[0.12] bg-[#0B111E] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
        >
          <option value="ALL">All Auction Sets ({availableSets.length})</option>
          {availableSets.map((setName) => (
            <option key={setName} value={setName}>
              {setName}
            </option>
          ))}
        </select>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'ALL' | PlayingRole)}
          className="rounded-lg border border-white/[0.12] bg-[#0B111E] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
        >
          <option value="ALL">All Specialisms</option>
          <option value="Batter">Batter</option>
          <option value="Wicketkeeper Batter">Wicketkeeper Batter</option>
          <option value="Batting All-rounder">Batting All-rounder</option>
          <option value="Bowling All-rounder">Bowling All-rounder</option>
          <option value="Fast Bowler">Fast Bowler</option>
          <option value="Spin Bowler">Spin Bowler</option>
        </select>

        <select
          value={nationalityFilter}
          onChange={(e) => setNationalityFilter(e.target.value as 'ALL' | 'INDIAN' | 'OVERSEAS')}
          className="rounded-lg border border-white/[0.12] bg-[#0B111E] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
        >
          <option value="ALL">All Nationalities</option>
          <option value="INDIAN">Indian Only</option>
          <option value="OVERSEAS">Overseas Only</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'ALL' | 'YET_TO_AUCTION' | 'CURRENT' | 'SOLD' | 'UNSOLD')
          }
          className="rounded-lg border border-white/[0.12] bg-[#0B111E] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
        >
          <option value="ALL">All Auction Statuses</option>
          <option value="YET_TO_AUCTION">Yet to be Auctioned</option>
          <option value="CURRENT">Currently Under Auction</option>
          <option value="SOLD">Sold</option>
          <option value="UNSOLD">Unsold</option>
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <p className="py-14 text-center text-sm text-slate-400">Loading auction player pool...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-12 text-center text-sm text-slate-400 space-y-3">
          <p>No players found matching your search and filter criteria.</p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedSet('ALL');
              setRoleFilter('ALL');
              setNationalityFilter('ALL');
              setStatusFilter('ALL');
            }}
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">List Sr.</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Player Name</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">Age</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Specialism</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Nationality</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Batting / Bowling Style</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Auction Set</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">Base Price</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Auction Status</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">Purchase Info</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.map((p) => {
                  const st = playerStatuses.get(p.id) ?? { status: 'YET_TO_AUCTION' };
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedPlayer(p)}
                      className="cursor-pointer transition-colors hover:bg-white/[0.03]"
                    >
                      <td className="px-4 py-3 font-mono text-slate-400 tabular-nums">
                        {listSrNoById.get(p.id) ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-semibold text-white whitespace-nowrap">
                        {p.name}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {getDynamicPlayerAge(p) ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-200 whitespace-nowrap">{p.role}</td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {p.isOverseas ? 'Overseas' : 'Indian'}
                      </td>
                      <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                        {p.battingStyle} · {p.bowlingStyle}
                      </td>
                      <td className="px-4 py-3 text-amber-300 whitespace-nowrap font-medium">
                        {p.eligibility.auctionSet}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {formatLakhs(p.eligibility.basePriceLakhs)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {st.status === 'CURRENT' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                            Current Lot
                          </span>
                        )}
                        {st.status === 'SOLD' && (
                          <span className="inline-flex items-center rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                            Sold ({st.franchiseCode})
                          </span>
                        )}
                        {st.status === 'UNSOLD' && (
                          <span className="inline-flex items-center rounded-full bg-red-500/20 border border-red-500/40 px-2.5 py-0.5 text-[11px] font-bold text-red-300">
                            Unsold
                          </span>
                        )}
                        {st.status === 'YET_TO_AUCTION' && (
                          <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] text-slate-300">
                            Yet to auction
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                        {st.status === 'SOLD' && st.priceLakhs !== undefined
                          ? formatLakhs(st.priceLakhs)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Player Detail Modal */}
      <PlayerDetailModal player={selectedPlayer} onClose={() => setSelectedPlayer(null)} />
    </div>
  );
}
