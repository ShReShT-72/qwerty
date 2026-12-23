import { ArrowLeft, Bot, Calendar, ChevronDown, ChevronUp, Eye, Play, RotateCcw, Search, Sliders, Trash2, Trophy } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../../data/venues.ts';
import type { FranchiseCode, MatchStatus, SeasonSnapshot, TournamentFixture } from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface FixtureCalendarViewProps {
  season: SeasonSnapshot;
  busy?: boolean;
  initialFranchiseFilter?: FranchiseCode | 'ALL';
  onBackToDashboard: () => void;
  onOpenSetup: () => void;
  onOpenStandings: () => void;
  onPlayMatch: (fixtureId: string) => void;
  onSimulateMatch: (fixtureId: string) => Promise<void>;
  onOpenLiveMatch: (fixtureId: string) => void;
  onDeleteMatch?: (fixtureId: string) => Promise<void>;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

type StatusFilter = 'ALL' | 'UPCOMING' | 'IN_PROGRESS' | 'COMPLETED';

function formatMatchDate(iso: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) return iso;
  const dt = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function statusDisplay(status: MatchStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'COMPLETED':
      return { label: 'Completed', colorClass: 'text-emerald-400' };
    case 'IN_PROGRESS':
      return { label: 'In Progress', colorClass: 'text-sky-400' };
    case 'ABANDONED':
      return { label: 'No Result', colorClass: 'text-slate-400' };
    default:
      return { label: 'Upcoming', colorClass: 'text-amber-400' };
  }
}

function pairTypeLabel(fixture: TournamentFixture): string {
  if (fixture.playoffLabel) return fixture.playoffLabel;
  switch (fixture.pairType) {
    case 'DOUBLE_LEG_1':
      return 'Double-Leg Rivalry · First Meeting';
    case 'DOUBLE_LEG_2':
      return 'Double-Leg Rivalry · Reverse Fixture';
    default:
      return 'Cross-Group Fixture';
  }
}

export function FixtureCalendarView({
  season,
  busy = false,
  initialFranchiseFilter = 'ALL',
  onBackToDashboard,
  onOpenSetup,
  onOpenStandings,
  onPlayMatch,
  onSimulateMatch,
  onOpenLiveMatch,
  onDeleteMatch,
  onSaveGame,
  savingPortable = false
}: FixtureCalendarViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [franchiseFilter, setFranchiseFilter] = useState<FranchiseCode | 'ALL'>(
    initialFranchiseFilter
  );
  const [venueFilter, setVenueFilter] = useState<string>('ALL');
  const [matchdayFilter, setMatchdayFilter] = useState<number | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setFranchiseFilter(initialFranchiseFilter);
  }, [initialFranchiseFilter]);

  const fixtures = season.fixtures ?? [];
  const leagueFixtures = fixtures.filter((f) => !f.matchType || f.matchType === 'LEAGUE');
  const userMatchesCount = fixtures.filter(
    (f) => f.homeFranchise === season.userFranchise || f.awayFranchise === season.userFranchise
  ).length;
  const matchesPerTeam = season.tournamentConfig.leagueMatchesPerTeam || 18;
  const halfMatches = Math.floor(matchesPerTeam / 2);

  const counts = useMemo(() => {
    const upcoming = fixtures.filter((f) => f.status === 'UPCOMING').length;
    const inProgress = fixtures.filter((f) => f.status === 'IN_PROGRESS').length;
    const completed = fixtures.filter((f) => f.status === 'COMPLETED').length;
    return { all: fixtures.length, upcoming, inProgress, completed };
  }, [fixtures]);

  const filteredFixtures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fixtures.filter((f) => {
      if (statusFilter === 'UPCOMING' && f.status !== 'UPCOMING') return false;
      if (statusFilter === 'IN_PROGRESS' && f.status !== 'IN_PROGRESS') return false;
      if (statusFilter === 'COMPLETED' && f.status !== 'COMPLETED') return false;
      if (
        franchiseFilter !== 'ALL' &&
        f.homeFranchise !== franchiseFilter &&
        f.awayFranchise !== franchiseFilter
      ) {
        return false;
      }
      if (venueFilter !== 'ALL' && f.venueId !== venueFilter) return false;
      if (matchdayFilter !== 'ALL' && f.matchday !== matchdayFilter) return false;

      if (q.length > 0) {
        const homeName = FRANCHISE_BY_CODE[f.homeFranchise]?.name.toLowerCase() ?? '';
        const awayName = FRANCHISE_BY_CODE[f.awayFranchise]?.name.toLowerCase() ?? '';
        const haystack = [
          f.id.toLowerCase(),
          `match ${f.matchNumber}`,
          `m${f.matchNumber}`,
          f.playoffLabel?.toLowerCase() ?? '',
          f.homeFranchise.toLowerCase(),
          f.awayFranchise.toLowerCase(),
          homeName,
          awayName,
          f.venueName.toLowerCase(),
          f.venueCity.toLowerCase(),
          f.scheduledDate
        ].join(' ');
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [fixtures, statusFilter, franchiseFilter, venueFilter, matchdayFilter, searchQuery]);

  const matchdays = useMemo(() => {
    const set = new Set<number>();
    for (const f of fixtures) set.add(f.matchday);
    return Array.from(set).sort((a, b) => a - b);
  }, [fixtures]);

  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    franchiseFilter !== 'ALL' ||
    venueFilter !== 'ALL' ||
    matchdayFilter !== 'ALL' ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setStatusFilter('ALL');
    setFranchiseFilter('ALL');
    setVenueFilter('ALL');
    setMatchdayFilter('ALL');
    setSearchQuery('');
  };

  if (fixtures.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 space-y-5 text-center">
        <Calendar className="mx-auto h-8 w-8 text-amber-400" />
        <h1 className="font-display text-4xl font-extrabold text-white">
          No Tournament Schedule Generated Yet
        </h1>
        <p className="text-sm text-slate-400">
          Generate the 90-match IPL double round-robin calendar from Tournament Setup to view all fixtures.
        </p>
        <div className="flex justify-center gap-3">
          <button
            type="button"
            onClick={onOpenSetup}
            className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 cursor-pointer"
          >
            Open Tournament Setup
          </button>
          <button
            type="button"
            onClick={onBackToDashboard}
            className="rounded-lg border border-white/15 bg-[#0B111E] px-5 py-3 text-xs font-semibold text-white cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const firstDate = fixtures[0]?.scheduledDate;
  const lastDate = fixtures[fixtures.length - 1]?.scheduledDate;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            {season.tournamentConfig.tournamentName} · Official IPL Calendar
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Fixture Schedule ({fixtures.length} Matches)
          </h1>
          <p className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            {formatMatchDate(firstDate)} – {formatMatchDate(lastDate)} · {leagueFixtures.length} League ({matchesPerTeam}/team: {halfMatches}H / {halfMatches}A)
            {fixtures.length > leagueFixtures.length ? ` + ${fixtures.length - leagueFixtures.length} Playoffs` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Tournament Dashboard
          </button>
          <button
            type="button"
            onClick={onOpenStandings}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/20 whitespace-nowrap cursor-pointer"
          >
            <Trophy className="h-3.5 w-3.5" />
            Standings & Caps
          </button>
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5 text-amber-400" />
            Schedule Settings
          </button>
        </div>
      </header>

      {/* Filters & Search Bar */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status Segmented Filter */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#050811] p-1 border border-white/[0.06]">
            {(
              [
                ['ALL', `All (${counts.all})`],
                ['UPCOMING', `Upcoming (${counts.upcoming})`],
                ...(counts.inProgress > 0 ? [['IN_PROGRESS', `Live (${counts.inProgress})`] as const] : []),
                ['COMPLETED', `Completed (${counts.completed})`]
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === value
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Quick User Team + Reset Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setFranchiseFilter((prev) =>
                  prev === season.userFranchise ? 'ALL' : season.userFranchise
                )
              }
              className={`rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                franchiseFilter === season.userFranchise
                  ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                  : 'border-white/15 bg-[#050811] text-slate-200 hover:bg-white/5'
              }`}
            >
              My Franchise ({season.userFranchise} · {userMatchesCount})
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050811] px-3 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Search & Dropdown Filters */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search franchise, city, or match #"
              aria-label="Search franchise, city, or match number"
              className="w-full rounded-lg border border-white/15 bg-[#050811] pl-9 pr-3 py-2.5 text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by franchise"
            value={franchiseFilter}
            onChange={(e) => setFranchiseFilter(e.target.value as FranchiseCode | 'ALL')}
            className="w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="ALL">All Franchises (10)</option>
            {FRANCHISES.map((f) => (
              <option key={f.code} value={f.code}>
                {f.code} — {f.name}
                {f.code === season.userFranchise ? ' (You)' : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by venue"
            value={venueFilter}
            onChange={(e) => setVenueFilter(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="ALL">All Stadiums (10)</option>
            {IPL_VENUES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.city})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by matchday"
            value={matchdayFilter === 'ALL' ? 'ALL' : String(matchdayFilter)}
            onChange={(e) =>
              setMatchdayFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
            }
            className="w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="ALL">All Matchdays (1–{matchdays.length})</option>
            {matchdays.map((md) => (
              <option key={md} value={md}>
                Matchday {md}
              </option>
            ))}
          </select>
        </div>
      </section>

      <div className="flex items-center justify-between text-xs text-slate-400 px-1">
        <span>
          Showing <strong className="font-mono text-white tabular-nums">{filteredFixtures.length}</strong> of{' '}
          <span className="font-mono tabular-nums">{fixtures.length}</span> scheduled fixtures
        </span>
        <span>Play any match interactively or simulate AI vs AI in any order</span>
      </div>

      {/* Fixture Table */}
      {filteredFixtures.length === 0 ? (
        <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-12 text-center space-y-3">
          <p className="text-sm text-slate-300">No matches correspond to the active filter selection.</p>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
          >
            Clear All Filters
          </button>
        </section>
      ) : (
        <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Match</th>
                  <th className="px-4 py-3 font-medium">Matchday</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Home vs Away</th>
                  <th className="px-4 py-3 font-medium">Venue</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Action / Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredFixtures.map((fixture) => {
                  const expanded = expandedMatchId === fixture.id;
                  const statusMeta = statusDisplay(fixture.status);
                  const venue = VENUE_BY_ID[fixture.venueId];
                  const home = FRANCHISE_BY_CODE[fixture.homeFranchise];
                  const away = FRANCHISE_BY_CODE[fixture.awayFranchise];
                  const userPlaying =
                    fixture.homeFranchise === season.userFranchise ||
                    fixture.awayFranchise === season.userFranchise;

                  return (
                    <Fragment key={fixture.id}>
                      <tr
                        onClick={() => setExpandedMatchId(expanded ? null : fixture.id)}
                        className={`transition-colors cursor-pointer ${
                          userPlaying ? 'bg-amber-500/[0.03] hover:bg-amber-500/[0.06]' : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono font-bold text-white tabular-nums whitespace-nowrap">
                          #{String(fixture.matchNumber).padStart(2, '0')}
                          {fixture.playoffLabel && (
                            <span className="ml-1.5 text-[10px] font-bold text-amber-400">
                              {fixture.playoffLabel}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          MD {fixture.matchday}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {formatMatchDate(fixture.scheduledDate)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2.5">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                              <FranchiseEmblem code={fixture.homeFranchise} size="sm" />
                              <span
                                className={
                                  fixture.homeFranchise === season.userFranchise
                                    ? 'text-amber-400 font-bold'
                                    : ''
                                }
                              >
                                {fixture.homeFranchise}
                              </span>
                            </span>
                            <span className="text-slate-500">vs</span>
                            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                              <FranchiseEmblem code={fixture.awayFranchise} size="sm" />
                              <span
                                className={
                                  fixture.awayFranchise === season.userFranchise
                                    ? 'text-amber-400 font-bold'
                                    : ''
                                }
                              >
                                {fixture.awayFranchise}
                              </span>
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          <span className="text-white">{fixture.venueName}</span>
                          <span className="text-slate-400"> · {fixture.venueCity}</span>
                        </td>
                        <td className={`px-4 py-3 font-semibold whitespace-nowrap ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-300 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2 justify-end">
                            {fixture.status === 'UPCOMING' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onPlayMatch(fixture.id);
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                  PLAY MATCH
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void onSimulateMatch(fixture.id);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#050811] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                                >
                                  <Bot className="h-3 w-3 text-sky-400" />
                                  SIM
                                </button>
                              </>
                            )}
                            {fixture.status === 'IN_PROGRESS' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenLiveMatch(fixture.id);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-sky-400/45 bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                              >
                                <Play className="h-3 w-3 fill-current" />
                                RESUME LIVE
                              </button>
                            )}
                            {fixture.status === 'COMPLETED' && (
                              <>
                                <span className="font-medium text-emerald-300 mr-1">
                                  {fixture.result?.marginText ?? 'Completed'}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenLiveMatch(fixture.id);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                                >
                                  <Eye className="h-3 w-3" />
                                  SCORECARD
                                </button>
                              </>
                            )}
                            {onDeleteMatch &&
                              (fixture.status === 'COMPLETED' || fixture.status === 'IN_PROGRESS') &&
                              (confirmDeleteId === fixture.id ? (
                                <span
                                  className="inline-flex items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      void onDeleteMatch(fixture.id);
                                    }}
                                    className="rounded border border-red-500/50 bg-red-500/25 px-2 py-1 text-[11px] font-bold text-red-100 hover:bg-red-500/40 cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-label={`Delete match #${fixture.matchNumber}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteId(fixture.id);
                                  }}
                                  className="rounded border border-red-500/25 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ))}
                            {expanded ? (
                              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                            )}
                          </span>
                        </td>
                      </tr>

                      {expanded && (
                        <tr className="bg-[#070B14]">
                          <td colSpan={7} className="px-5 py-4 text-xs text-slate-300">
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                              <div className="space-y-1">
                                <p className="font-semibold text-white">
                                  {home.name} (Home) vs {away.name} (Away) ·{' '}
                                  <span className="text-amber-400">{pairTypeLabel(fixture)}</span>
                                </p>
                                {fixture.result && (
                                  <div className="space-y-0.5 font-mono tabular-nums">
                                    <p className="text-emerald-300">
                                      {fixture.homeFranchise}: {fixture.result.homeScoreText} · {fixture.awayFranchise}:{' '}
                                      {fixture.result.awayScoreText}
                                      {fixture.result.playerOfTheMatchName
                                        ? ` · POTM: ${fixture.result.playerOfTheMatchName}`
                                        : ''}
                                    </p>
                                    {fixture.result.superOverPlayed && fixture.result.superOverSummaryText && (
                                      <p className="text-amber-300 font-semibold">
                                        {fixture.result.superOverSummaryText}
                                      </p>
                                    )}
                                  </div>
                                )}
                                {venue && (
                                  <p className="text-slate-400">
                                    Pitch Intel: {venue.pitchBehaviour} Avg 1st Innings{' '}
                                    <span className="font-mono text-white tabular-nums">
                                      {venue.avgFirstInningsScore}
                                    </span>{' '}
                                    · Batting{' '}
                                    <span className="font-mono text-white tabular-nums">
                                      {venue.battingFriendliness}
                                    </span>{' '}
                                    · Spin{' '}
                                    <span className="font-mono text-white tabular-nums">
                                      {venue.spinAssistance}
                                    </span>{' '}
                                    · Pace{' '}
                                    <span className="font-mono text-white tabular-nums">
                                      {venue.paceAssistance}
                                    </span>{' '}
                                    · Boundary {venue.boundarySize}
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {fixture.status === 'UPCOMING' ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => onPlayMatch(fixture.id)}
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 cursor-pointer"
                                    >
                                      <Play className="h-3.5 w-3.5 fill-current" />
                                      PLAY MATCH (Choose Team)
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void onSimulateMatch(fixture.id)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                                    >
                                      <Bot className="h-3.5 w-3.5 text-sky-400" />
                                      SIMULATE MATCH (AI vs AI)
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onOpenLiveMatch(fixture.id)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    {fixture.status === 'IN_PROGRESS' ? 'Resume Live Match Centre' : 'Open Full Match Scorecard'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

