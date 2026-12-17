import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AuctionPlayer, DataOrigin, PlayingRole } from '../../shared/types.ts';
import { getDynamicPlayerAge } from '../../shared/playerProfileUtils.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { api } from '../api.ts';
import { PlayerDetailModal } from './PlayerDetailModal.tsx';

export function PlayerDatabaseView() {
  const [players, setPlayers] = useState<AuctionPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | PlayingRole>('ALL');
  const [setFilter, setSetFilter] = useState<string>('ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | DataOrigin>('ALL');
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

  const listSrNoById = useMemo(() => {
    const map = new Map<string, number>();
    players.forEach((p, idx) => {
      map.set(p.id, idx + 1);
    });
    return map;
  }, [players]);

  const availableSets = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const p of players) {
      if (!seen.has(p.eligibility.auctionSet)) {
        seen.add(p.eligibility.auctionSet);
        ordered.push(p.eligibility.auctionSet);
      }
    }
    return ordered;
  }, [players]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (setFilter !== 'ALL' && p.eligibility.auctionSet !== setFilter) return false;
      if (originFilter !== 'ALL' && p.dataOrigin !== originFilter) return false;
      if (q) {
        const hit =
          p.name.toLowerCase().includes(q) ||
          p.nationality.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q) ||
          p.battingStyle.toLowerCase().includes(q) ||
          p.bowlingStyle.toLowerCase().includes(q) ||
          p.tacticalTags.some((tag) => tag.toLowerCase().includes(q)) ||
          p.eligibility.auctionSet.toLowerCase().includes(q) ||
          p.iplFranchiseHistory.some((team) => team.toLowerCase().includes(q)) ||
          (p.iplFranchiseStints ?? []).some(
            (st) =>
              st.franchiseCode.toLowerCase().includes(q) ||
              st.franchiseName.toLowerCase().includes(q)
          );
        if (!hit) return false;
      }
      return true;
    });
  }, [players, search, roleFilter, setFilter, originFilter]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            Structured Player Registry · Mega Auction
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Player Pool & Season Eligibility
          </h1>
          <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-400">
            Official ordered Mega Auction player registry showing career history, base auction price, and estimated fair market value. Click any row for complete scouting & career statistics.
          </p>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search player, country, set, or prior IPL team..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-white/[0.12] bg-[#0B111E] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          />
        </div>

        <select
          value={setFilter}
          onChange={(e) => setSetFilter(e.target.value)}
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
          value={originFilter}
          onChange={(e) => setOriginFilter(e.target.value as 'ALL' | DataOrigin)}
          className="rounded-lg border border-white/[0.12] bg-[#0B111E] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
        >
          <option value="ALL">All Entries ({filtered.length})</option>
          <option value="VERIFIED_PROFILE">Verified Profiles Only</option>
          <option value="CATALOG_ENTRY">Auction Pool Entries Only</option>
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <p className="py-14 text-center text-sm text-slate-400">Loading player registry...</p>
      ) : (
        <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">List Sr. No.</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Name</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Country</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">Age</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Specialism</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">IPL Team represented earlier</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">Base Price</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">Est. Fair Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.map((p) => {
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
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {p.nationality}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {getDynamicPlayerAge(p) ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-200 whitespace-nowrap">
                        {p.role}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300 whitespace-nowrap">
                        {(p.iplFranchiseStints ?? []).length > 0
                          ? Array.from(
                              new Set((p.iplFranchiseStints ?? []).map((s) => s.franchiseCode))
                            ).join(', ')
                          : p.iplFranchiseHistory.length > 0
                            ? p.iplFranchiseHistory.join(', ')
                            : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {formatLakhs(p.eligibility.basePriceLakhs)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-amber-400 tabular-nums whitespace-nowrap">
                        {formatLakhs(p.fairMarketValueLakhs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <PlayerDetailModal player={selectedPlayer} onClose={() => setSelectedPlayer(null)} />
    </div>
  );
}
