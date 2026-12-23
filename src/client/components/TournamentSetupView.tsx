import { ArrowLeft, Calendar, CheckCircle2, Play, Shield, Sliders, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  FranchiseCode,
  MatchSimSpeed,
  SavedAuctionMeta,
  SeasonSnapshot,
  TournamentSetupConfig,
  VenueDistributionMode
} from '../../shared/types.ts';
import { FRANCHISES } from '../../data/franchises.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';
import { executeBackupDownloadGuard } from '../dataSafety.ts';

interface TournamentSetupViewProps {
  season: SeasonSnapshot | null;
  completedAuctions: SavedAuctionMeta[];
  onFinalizeFromAuction: (auctionId: string) => Promise<void>;
  onSaveTournamentSetup: (config: Partial<TournamentSetupConfig>, finalize: boolean) => Promise<void>;
  onGenerateSchedule: (config: Partial<TournamentSetupConfig>, forceReset: boolean) => Promise<void>;
  onOpenDashboard: () => void;
  onOpenFixtures: () => void;
  onBackToSquadReview: () => void;
  onStartNewAuction: () => void;
  busy: boolean;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

export function TournamentSetupView({
  season,
  completedAuctions,
  onFinalizeFromAuction,
  onSaveTournamentSetup,
  onGenerateSchedule,
  onOpenDashboard,
  onOpenFixtures,
  onBackToSquadReview,
  onStartNewAuction,
  busy,
  onSaveGame,
  savingPortable = false
}: TournamentSetupViewProps) {
  const [draft, setDraft] = useState<TournamentSetupConfig | null>(() =>
    season ? { ...season.tournamentConfig } : null
  );
  const [inspectTeam, setInspectTeam] = useState<FranchiseCode | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBackupDone, setResetBackupDone] = useState(false);
  const [resetBackupBusy, setResetBackupBusy] = useState(false);
  const [resetBackupError, setResetBackupError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(season ? { ...season.tournamentConfig } : null);
    setSavedNotice(null);
    setConfirmReset(false);
    setResetBackupDone(false);
    setResetBackupError(null);
  }, [season?.id, season?.updatedAt]);

  const handleDownloadBackupBeforeReset = async () => {
    if (!onSaveGame || resetBackupBusy || resetBackupDone) return;
    setResetBackupBusy(true);
    setResetBackupError(null);
    const guard = await executeBackupDownloadGuard(onSaveGame);
    setResetBackupBusy(false);
    if (guard.ok) {
      setResetBackupDone(true);
    } else {
      setResetBackupError(guard.error ?? 'Backup download failed.');
    }
  };

  const activeConfig = draft ?? season?.tournamentConfig ?? null;

  if (!season || !activeConfig) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 space-y-6">
        <header className="border-b border-white/[0.08] pb-5">
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            Start IPL Tournament
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white">
            Tournament Entry Requires a Completed Mega Auction
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Your tournament teams are created exclusively from the ten squads acquired in the Mega Auction. Complete an auction or select a completed auction below to generate its Season Snapshot.
          </p>
        </header>

        {completedAuctions.length > 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] divide-y divide-white/[0.08]">
            {completedAuctions.map((a) => (
              <div
                key={a.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
              >
                <div>
                  <p className="text-xs text-emerald-400 font-semibold">
                    Completed Mega Auction · {a.userFranchise}
                  </p>
                  <p className="mt-0.5 text-base font-bold text-white">{a.auctionName}</p>
                  <p className="text-xs font-mono text-slate-400 tabular-nums">
                    Squad {a.userSquadCount} · Purse Left {formatLakhs(a.userPurseRemainingLakhs)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onFinalizeFromAuction(a.id)}
                  className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  Load Squads into Tournament Setup
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-10 text-center space-y-4">
            <p className="text-sm text-slate-300">
              No completed Mega Auction found yet. Start and complete a Mega Auction to build all ten IPL squads first.
            </p>
            <button
              type="button"
              onClick={onStartNewAuction}
              className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 cursor-pointer"
            >
              Start Mega Auction
            </button>
          </div>
        )}
      </div>
    );
  }

  const userTeam = season.franchises[season.userFranchise];
  const inspectedTeam = inspectTeam ? season.franchises[inspectTeam] : null;
  const hasBlockingIssues = season.complianceIssues.some((i) => i.severity === 'ERROR');
  const hasSchedule = season.fixtures.length > 0;

  const handleSave = async (finalize: boolean) => {
    setSavedNotice(null);
    await onSaveTournamentSetup(activeConfig, finalize);
    setSavedNotice(
      hasSchedule
        ? `Tournament settings updated. Existing ${season.fixtures.length}-match schedule and match results were preserved.`
        : finalize
          ? 'Tournament configuration saved to Season Snapshot.'
          : 'Tournament settings updated.'
    );
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            IPL Tournament Setup · Connected to Mega Auction Snapshot
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            {activeConfig.tournamentName || 'IPL Championship Season'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Configure season rules, match dates, rest intervals, and venue strategy. All ten squads retain their exact auction players, prices, and purse balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            onClick={onBackToSquadReview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Squad Review
          </button>

          {hasSchedule ? (
            <>
              <button
                type="button"
                onClick={onOpenFixtures}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap cursor-pointer"
              >
                <Calendar className="h-3.5 w-3.5 text-amber-400" />
                <span>Fixture Calendar ({season.fixtures.length})</span>
              </button>
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Tournament Dashboard</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || hasBlockingIssues}
              onClick={() => void onGenerateSchedule(activeConfig, false)}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>
                {busy
                  ? 'Generating Schedule...'
                  : `Generate ${activeConfig.totalLeagueMatches}-Match Schedule & Start`}
              </span>
            </button>
          )}
        </div>
      </header>

      {savedNotice && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-5 py-4 text-xs text-emerald-100">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">{savedNotice}</p>
              <p className="mt-0.5 text-emerald-200/90">
                All 10 auction squads, budgets, attributes, and tournament settings are persisted on the server.
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] font-bold text-emerald-300 shrink-0">
            {season.status}
          </span>
        </div>
      )}

      {/* User Franchise + Format Overview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: User Franchise Summary + Tournament Config Form */}
        <div className="lg:col-span-7 space-y-6">
          {/* Selected Franchise Strip */}
          <section className="rounded-xl border border-amber-500/25 bg-[#0B111E] p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <FranchiseEmblem code={userTeam.code} size="lg" />
                <div>
                  <p className="text-xs font-semibold text-amber-400">
                    Your Selected Franchise · Manager & Captain
                  </p>
                  <h2 className="font-display text-3xl font-extrabold text-white">
                    {userTeam.name} ({userTeam.code})
                  </h2>
                  <p className="text-xs text-slate-400">
                    {userTeam.squad.length} Players · {userTeam.analysis.overseasCount} Overseas ·
                    Purse Left{' '}
                    <span className="font-mono text-white tabular-nums">
                      {formatLakhs(userTeam.purseRemainingLakhs)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right text-xs">
                <p className="text-slate-400">Default Control Mode</p>
                <p className="mt-0.5 font-semibold text-emerald-400">
                  {activeConfig.controlSettings.fullAutoMatch
                    ? 'Full Auto Mode'
                    : activeConfig.controlSettings.manualControl
                      ? 'Manual Control (Default)'
                      : 'Hybrid Custom Control'}
                </p>
              </div>
            </div>
          </section>

          {/* Tournament Configuration Card */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-2xl font-bold text-white">
                  Tournament Configuration
                </h2>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSave(false)}
                className="rounded-lg border border-white/15 bg-[#050811] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                Save Changes
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label htmlFor="t-name" className="block font-medium text-slate-300">
                  Tournament Name
                </label>
                <input
                  id="t-name"
                  type="text"
                  maxLength={72}
                  value={activeConfig.tournamentName}
                  onChange={(e) =>
                    setDraft({ ...activeConfig, tournamentName: e.target.value })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="t-date" className="block font-medium text-slate-300">
                  Opening Matchday Date
                </label>
                <input
                  id="t-date"
                  type="date"
                  value={activeConfig.startDate}
                  onChange={(e) => setDraft({ ...activeConfig, startDate: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 font-mono text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="t-overs" className="block font-medium text-slate-300">
                  Match Duration (Overs per Innings)
                </label>
                <select
                  id="t-overs"
                  value={activeConfig.oversPerInnings}
                  onChange={(e) => {
                    const overs = Number(e.target.value);
                    setDraft({
                      ...activeConfig,
                      oversPerInnings: overs,
                      maxOversPerBowler: Math.max(1, Math.ceil(overs / 5))
                    });
                  }}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value={20}>20 Overs (Official T20 Standard)</option>
                  <option value={15}>15 Overs (Compact T15)</option>
                  <option value={10}>10 Overs (Express T10)</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-speed" className="block font-medium text-slate-300">
                  Default Match Simulation Speed
                </label>
                <select
                  id="t-speed"
                  value={activeConfig.matchSpeed}
                  onChange={(e) =>
                    setDraft({ ...activeConfig, matchSpeed: e.target.value as MatchSimSpeed })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="BALL_BY_BALL">Ball-by-Ball (Full Manual Control)</option>
                  <option value="OVER_BY_OVER">Over-by-Over (Pause at Key Prompts)</option>
                  <option value="FAST">Fast Simulation (Still Pauses for User)</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-venue-dist" className="block font-medium text-slate-300">
                  Venue Distribution
                </label>
                <select
                  id="t-venue-dist"
                  value={activeConfig.venueDistribution}
                  onChange={(e) =>
                    setDraft({
                      ...activeConfig,
                      venueDistribution: e.target.value as VenueDistributionMode
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="HOME_AND_AWAY">Home & Away (Home Venue per Host)</option>
                  <option value="NEUTRAL_ROTATION">Balanced 10-Venue Caravan Rotation</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-rest-days" className="block font-medium text-slate-300">
                  Minimum Rest Interval Between Matches
                </label>
                <select
                  id="t-rest-days"
                  value={activeConfig.minRestDays ?? 3}
                  onChange={(e) =>
                    setDraft({ ...activeConfig, minRestDays: Number(e.target.value) })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 font-mono text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value={1}>1 Day Step (Zero Same-Day Overlap)</option>
                  <option value={2}>2 Days Between Games (1 Full Rest Day)</option>
                  <option value={3}>3 Days Between Games (2+ Rest Days, Default)</option>
                  <option value={4}>4 Days Between Games (Extended Recovery)</option>
                  <option value={5}>5 Days Between Games (Relaxed Calendar)</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-matches-day" className="block font-medium text-slate-300">
                  Daily Match Capacity
                </label>
                <select
                  id="t-matches-day"
                  value={activeConfig.matchesPerDay ?? 2}
                  onChange={(e) =>
                    setDraft({ ...activeConfig, matchesPerDay: Number(e.target.value) })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value={2}>Up to 2 Matches / Day (Doubleheaders Allowed)</option>
                  <option value={1}>1 Match / Day (Single Evening Broadcast)</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-os-xi" className="block font-medium text-slate-300">
                  Max Overseas in Playing XI
                </label>
                <select
                  id="t-os-xi"
                  value={activeConfig.maxOverseasInXI}
                  onChange={(e) =>
                    setDraft({ ...activeConfig, maxOverseasInXI: Number(e.target.value) })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050811] px-3 py-2.5 font-mono text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value={4}>4 Overseas (Standard IPL Rule)</option>
                  <option value={5}>5 Overseas (Expanded Rule)</option>
                </select>
              </div>

              <label className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#050811] px-3.5 py-2.5 text-slate-200 cursor-pointer">
                <span>IPL Impact Player Rule</span>
                <input
                  type="checkbox"
                  checked={activeConfig.impactPlayerEnabled}
                  onChange={(e) =>
                    setDraft({ ...activeConfig, impactPlayerEnabled: e.target.checked })
                  }
                  className="accent-amber-500"
                />
              </label>
            </div>

            {hasSchedule && (
              <div className="border-t border-white/[0.08] pt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs">
                <p className="text-slate-400">
                  Your {season.fixtures.length}-match schedule is locked and persisted. Saving settings preserves existing fixtures and match results.
                </p>
                {confirmReset ? (
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {onSaveGame && !resetBackupDone && (
                        <button
                          type="button"
                          disabled={resetBackupBusy || busy}
                          onClick={() => void handleDownloadBackupBeforeReset()}
                          className="rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-3 py-2 font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                        >
                          {resetBackupBusy ? 'Downloading Backup...' : 'Download Backup First'}
                        </button>
                      )}
                      {onSaveGame && resetBackupDone && (
                        <span className="text-[11px] font-semibold text-emerald-300">
                          Backup downloaded
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy || resetBackupBusy || (Boolean(onSaveGame) && !resetBackupDone)}
                        onClick={() => void onGenerateSchedule(activeConfig, true)}
                        className="rounded-lg border border-red-500/40 bg-red-500/20 px-3.5 py-2 font-bold text-red-200 hover:bg-red-500/30 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Confirm Schedule Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmReset(false);
                          setResetBackupDone(false);
                          setResetBackupError(null);
                        }}
                        className="px-2 py-2 text-slate-400 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    {resetBackupError && (
                      <p className="text-[11px] font-medium text-red-300 max-w-sm text-right">
                        {resetBackupError}
                      </p>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(true);
                      setResetBackupDone(false);
                      setResetBackupError(null);
                    }}
                    className="rounded-lg border border-white/15 bg-[#050811] px-3.5 py-2 font-semibold text-amber-300 hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Reset & Regenerate Schedule
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right: Format Info & 10 Participating Franchises */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-white/[0.08] pb-3.5">
              <Calendar className="h-4 w-4 text-amber-400" />
              <h2 className="font-display text-2xl font-bold text-white">
                Tournament Format Blueprint
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-white/[0.06] bg-[#050811] p-3">
                <p className="text-slate-400">Participating Teams</p>
                <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">10 Teams</p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-[#050811] p-3">
                <p className="text-slate-400">Total Season Matches</p>
                <p className="mt-1 font-mono text-xl font-bold text-amber-400 tabular-nums">
                  {activeConfig.totalLeagueMatches + activeConfig.playoffMatches} Matches
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-[#050811] p-3">
                <p className="text-slate-400">League Stage</p>
                <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                  {activeConfig.totalLeagueMatches} Matches ({activeConfig.leagueMatchesPerTeam} / Team)
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-[#050811] p-3">
                <p className="text-slate-400">IPL Playoffs</p>
                <p className="mt-1 font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {activeConfig.playoffMatches} Matches (Top {activeConfig.playoffQualifiers})
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-400">
              Full double round-robin league ({Math.floor(activeConfig.leagueMatchesPerTeam / 2)} Home +{' '}
              {Math.floor(activeConfig.leagueMatchesPerTeam / 2)} Away per franchise) followed by Qualifier 1, Eliminator, Qualifier 2, and the Grand Final. Win = {activeConfig.pointsPerWin} pts · Tie/NR = {activeConfig.pointsPerNoResult} pt.
            </p>
          </section>

          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-white">
                <Users className="h-3.5 w-3.5 text-amber-400" />
                10 Participating Auction Squads
              </span>
              <span className="text-slate-400">Click team to inspect roster</span>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {FRANCHISES.map((info) => {
                const team = season.franchises[info.code];
                return (
                  <button
                    key={info.code}
                    type="button"
                    onClick={() => setInspectTeam(info.code)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left text-xs hover:bg-white/[0.03] cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FranchiseEmblem code={info.code} size="sm" />
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {team.name}
                          {team.isHuman && (
                            <span className="ml-1.5 text-[10px] font-bold text-amber-400">YOU</span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          WK {team.analysis.wicketkeepers} · Pace {team.analysis.paceBowlers} · Spin{' '}
                          {team.analysis.spinBowlers} · AR {team.analysis.allRounders}
                        </p>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0">
                      <p className="font-bold text-white">{team.squad.length} Players</p>
                      <p className="text-[11px] text-amber-400">
                        {formatLakhs(team.purseRemainingLakhs)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Quick Squad Inspection Drawer Modal */}
      {inspectedTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-white/15 bg-[#0B111E] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div className="flex items-center gap-3">
                <FranchiseEmblem code={inspectedTeam.code} size="md" />
                <div>
                  <p className="text-xs text-amber-400 font-semibold">
                    {inspectedTeam.isHuman ? 'Your Auction Squad' : 'AI Rival Auction Squad'}
                  </p>
                  <h3 className="font-display text-2xl font-extrabold text-white">
                    {inspectedTeam.name} ({inspectedTeam.squad.length} Players)
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectTeam(null)}
                className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Player</th>
                    <th className="px-4 py-2.5 font-medium">Role</th>
                    <th className="px-4 py-2.5 text-right font-medium">Bought For</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {inspectedTeam.squad.map((p) => (
                    <tr key={p.playerId}>
                      <td className="px-4 py-2.5 font-medium text-white">
                        {p.name}{' '}
                        <span className="text-[11px] text-slate-400">
                          ({p.isOverseas ? 'OS' : 'IND'})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{p.role}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-amber-400 tabular-nums">
                        {formatLakhs(p.purchasePriceLakhs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#050811] px-5 py-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-emerald-400" />
                Retained directly from Mega Auction snapshot
              </span>
              <span className="font-mono text-amber-400 tabular-nums">
                Purse Left {formatLakhs(inspectedTeam.purseRemainingLakhs)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
