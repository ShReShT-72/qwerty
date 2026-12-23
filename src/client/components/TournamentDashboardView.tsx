import { ArrowRight, Bot, Calendar, CheckCircle2, Crown, Eye, Play, ShieldCheck, Sliders, Trash2, Trophy } from 'lucide-react';
import { useState } from 'react';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { VENUE_BY_ID } from '../../data/venues.ts';
import { formatLakhs } from '../../engine/rules.ts';
import type { FranchiseCode, SeasonSnapshot, TournamentFixture } from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface TournamentDashboardViewProps {
  season: SeasonSnapshot;
  busy: boolean;
  onGenerateSchedule: (forceReset?: boolean) => Promise<void>;
  onOpenFixtures: (franchiseFilter?: FranchiseCode | 'ALL') => void;
  onPlayMatch: (fixtureId: string) => void;
  onSimulateMatch: (fixtureId: string) => Promise<void>;
  onOpenLiveMatch: (fixtureId: string) => void;
  onDeleteMatch?: (fixtureId: string) => Promise<void>;
  onOpenStandings: () => void;
  onOpenSetup: () => void;
  onOpenSquadReview: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

function formatDisplayDate(iso: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) return iso;
  const date = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function stageLabel(stage: SeasonSnapshot['tournamentStage']): string {
  switch (stage) {
    case 'LEAGUE_STAGE':
      return 'League Stage Active';
    case 'PLAYOFFS':
      return 'IPL Playoffs';
    case 'COMPLETED':
      return 'Tournament Completed';
    default:
      return 'Pre-Tournament Setup';
  }
}

function FixtureSpotlightCard({
  heading,
  fixture,
  userFranchise,
  busy,
  onViewAll,
  onPlayMatch,
  onSimulateMatch,
  onOpenLiveMatch,
  onDeleteMatch
}: {
  heading: string;
  fixture: TournamentFixture | null;
  userFranchise: FranchiseCode;
  busy: boolean;
  onViewAll: () => void;
  onPlayMatch: (fixtureId: string) => void;
  onSimulateMatch: (fixtureId: string) => Promise<void>;
  onOpenLiveMatch: (fixtureId: string) => void;
  onDeleteMatch?: (fixtureId: string) => Promise<void>;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!fixture) {
    return (
      <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-2">
        <p className="text-xs font-semibold text-slate-400">{heading}</p>
        <p className="text-sm text-slate-300">No upcoming fixture available.</p>
      </div>
    );
  }

  const home = FRANCHISE_BY_CODE[fixture.homeFranchise];
  const away = FRANCHISE_BY_CODE[fixture.awayFranchise];

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 flex flex-col justify-between space-y-5">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5 text-xs">
        <span className="font-semibold text-amber-400">{heading}</span>
        <span className="font-mono text-slate-300 tabular-nums">
          {fixture.playoffLabel ?? `Match ${fixture.matchNumber} · MD ${fixture.matchday}`} · {formatDisplayDate(fixture.scheduledDate)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <FranchiseEmblem code={fixture.homeFranchise} size="md" />
          <div className="min-w-0">
            <p className="font-display text-2xl font-extrabold text-white truncate">
              {fixture.homeFranchise}
              {fixture.homeFranchise === userFranchise && (
                <span className="ml-1.5 text-xs font-bold text-amber-400">YOU</span>
              )}
            </p>
            <p className="text-xs text-slate-400 truncate">{home.name} · Home</p>
          </div>
        </div>

        <span className="font-display text-lg font-bold text-slate-500 shrink-0">VS</span>

        <div className="flex items-center justify-end gap-3 min-w-0 text-right">
          <div className="min-w-0">
            <p className="font-display text-2xl font-extrabold text-white truncate">
              {fixture.awayFranchise}
              {fixture.awayFranchise === userFranchise && (
                <span className="ml-1.5 text-xs font-bold text-amber-400">YOU</span>
              )}
            </p>
            <p className="text-xs text-slate-400 truncate">{away.name} · Away</p>
          </div>
          <FranchiseEmblem code={fixture.awayFranchise} size="md" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3.5 text-xs">
        <div className="text-slate-400">
          <span className="text-slate-200 font-medium">{fixture.venueName}</span> · {fixture.venueCity}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {fixture.status === 'UPCOMING' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPlayMatch(fixture.id)}
                className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>PLAY MATCH</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSimulateMatch(fixture.id)}
                className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#050811] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Bot className="h-3 w-3 text-sky-400" />
                <span>SIMULATE</span>
              </button>
            </>
          )}
          {(fixture.status === 'IN_PROGRESS' || fixture.status === 'COMPLETED') && (
            <>
              <button
                type="button"
                onClick={() => onOpenLiveMatch(fixture.id)}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 whitespace-nowrap cursor-pointer"
              >
                <Eye className="h-3 w-3" />
                <span>{fixture.status === 'IN_PROGRESS' ? 'RESUME LIVE' : 'SCORECARD'}</span>
              </button>
              {onDeleteMatch && (
                confirmDelete ? (
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setConfirmDelete(false);
                        void onDeleteMatch(fixture.id);
                      }}
                      className="rounded border border-red-500/50 bg-red-500/25 px-2 py-1 text-[11px] font-bold text-red-100 cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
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
                    onClick={() => setConfirmDelete(true)}
                    className="rounded-md border border-red-500/25 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )
              )}
            </>
          )}
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300 whitespace-nowrap cursor-pointer ml-1"
          >
            <span>Full Schedule</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function TournamentDashboardView({
  season,
  busy,
  onGenerateSchedule,
  onOpenFixtures,
  onPlayMatch,
  onSimulateMatch,
  onOpenLiveMatch,
  onDeleteMatch,
  onOpenStandings,
  onOpenSetup,
  onOpenSquadReview,
  onSaveGame,
  savingPortable = false
}: TournamentDashboardViewProps) {
  const fixtures = season.fixtures ?? [];
  const leagueFixtures = fixtures.filter((f) => !f.matchType || f.matchType === 'LEAGUE');
  const totalMatches = fixtures.length;
  const leagueTotal = leagueFixtures.length;
  const completedMatches = fixtures.filter((f) => f.status === 'COMPLETED').length;
  const upcomingMatches = fixtures.filter(
    (f) => f.status === 'UPCOMING' || f.status === 'IN_PROGRESS'
  ).length;
  const progressPct = totalMatches > 0 ? Math.round((completedMatches / totalMatches) * 100) : 0;

  const activeLiveFixture = fixtures.find((f) => f.status === 'IN_PROGRESS') ?? null;
  const nextLeagueFixture =
    activeLiveFixture ?? fixtures.find((f) => f.status === 'UPCOMING') ?? null;
  const nextUserFixture =
    fixtures.find(
      (f) =>
        (f.status === 'IN_PROGRESS' || f.status === 'UPCOMING') &&
        (f.homeFranchise === season.userFranchise || f.awayFranchise === season.userFranchise)
    ) ?? null;

  const userTeam = season.franchises[season.userFranchise];
  const hasBlockingIssues = season.complianceIssues.some((i) => i.severity === 'ERROR');
  const upcomingPreview = fixtures
    .filter((f) => f.status === 'UPCOMING' || f.status === 'IN_PROGRESS')
    .slice(0, 6);

  // Live league fixture tallies computed directly from persisted league fixtures
  const tallyByTeam = FRANCHISES.map((f) => {
    const team = season.franchises[f.code];
    const teamFixtures = leagueFixtures.filter(
      (m) => m.homeFranchise === f.code || m.awayFranchise === f.code
    );
    const homeCount = teamFixtures.filter((m) => m.homeFranchise === f.code).length;
    const awayCount = teamFixtures.filter((m) => m.awayFranchise === f.code).length;
    const opponents = new Set(
      teamFixtures.map((m) => (m.homeFranchise === f.code ? m.awayFranchise : m.homeFranchise))
    );
    const homeVenue = VENUE_BY_ID[team.homeVenueId];
    return {
      code: f.code,
      name: team.name,
      isHuman: team.isHuman,
      squadCount: team.squad.length,
      purseRemainingLakhs: team.purseRemainingLakhs,
      homeVenueName: homeVenue ? `${homeVenue.name} (${homeVenue.city})` : team.homeVenueId,
      total: teamFixtures.length,
      home: homeCount,
      away: awayCount,
      uniqueOpponents: opponents.size
    };
  });

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      {/* Broadcast Dashboard Header */}
      <header className="flex flex-col gap-5 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            {stageLabel(season.tournamentStage)} · {season.userFranchise} Managed Franchise
          </p>
          <h1 className="font-display text-4xl font-extrabold text-white sm:text-5xl [text-wrap:balance]">
            {season.tournamentConfig.tournamentName}
          </h1>
          <p className="text-xs text-slate-400">
            {userTeam.name} ({userTeam.code}) · {season.tournamentConfig.oversPerInnings} Overs/Innings ·{' '}
            {season.tournamentConfig.venueDistribution === 'HOME_AND_AWAY'
              ? 'Home & Away Format'
              : '10-Venue Rotation'}{' '}
            · Control:{' '}
            <span className="text-emerald-400 font-semibold">
              {season.tournamentConfig.controlSettings.fullAutoMatch
                ? 'Full Auto'
                : season.tournamentConfig.controlSettings.manualControl
                  ? 'Manual (Default)'
                  : 'Hybrid'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            onClick={onOpenSquadReview}
            className="rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
          >
            Auction Squads
          </button>
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5 text-amber-400" />
            Tournament Setup
          </button>
          {totalMatches > 0 && (
            <button
              type="button"
              onClick={onOpenStandings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/20 whitespace-nowrap cursor-pointer"
            >
              <Trophy className="h-3.5 w-3.5" />
              Standings & Caps
            </button>
          )}
          {totalMatches > 0 ? (
            <button
              type="button"
              onClick={() => onOpenFixtures('ALL')}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap cursor-pointer"
            >
              <Calendar className="h-4 w-4" />
              <span>Fixture Calendar ({totalMatches})</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || hasBlockingIssues}
              onClick={() => void onGenerateSchedule(false)}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Calendar className="h-4 w-4" />
              <span>{busy ? 'Generating Schedule...' : 'Generate 90-Match Schedule'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Champion Banner */}
      {season.champion && (
        <section className="rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-500/15 via-[#0B111E] to-emerald-500/10 p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <FranchiseEmblem code={season.champion} size="lg" />
            <div>
              <p className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-widest text-amber-300">
                <Crown className="h-4 w-4" />
                TOURNAMENT CHAMPIONS
              </p>
              <h2 className="font-display text-3xl font-extrabold text-white">
                {season.franchises[season.champion]?.name} Won the IPL Title!
              </h2>
              {season.runnerUp && (
                <p className="text-xs text-slate-300">
                  Runners-up: {season.franchises[season.runnerUp]?.name} ({season.runnerUp})
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenStandings}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shrink-0 cursor-pointer"
          >
            <Trophy className="h-4 w-4" />
            <span>View Playoff Bracket & Awards</span>
          </button>
        </section>
      )}

      {/* Live Season KPI Strip */}
      <section className="grid grid-cols-2 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0B111E] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <p className="text-xs text-slate-400">Participating Teams</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
            {Object.keys(season.franchises).length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">League Matches</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
            {leagueTotal}
            {totalMatches > leagueTotal && (
              <span className="ml-1 text-xs font-normal text-amber-400">+{totalMatches - leagueTotal} PO</span>
            )}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Completed</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {completedMatches}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Remaining</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-400 tabular-nums">
            {upcomingMatches}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-400">Current Stage</p>
          <p className="mt-1 text-base font-bold text-white">
            {stageLabel(season.tournamentStage)}
          </p>
        </div>
        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Progress</span>
            <span className="font-mono font-bold text-white tabular-nums">{progressPct}%</span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#050811]">
            <div
              className="h-full bg-amber-400 transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </section>

      {totalMatches === 0 ? (
        <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-10 text-center space-y-4">
          <Trophy className="mx-auto h-8 w-8 text-amber-400" />
          <h2 className="font-display text-2xl font-bold text-white">
            Generate the Official 90-Match IPL Schedule
          </h2>
          <p className="mx-auto max-w-2xl text-sm text-slate-400">
            All ten Mega Auction squads are locked in your Season Snapshot. Generate the 18-round double round-robin calendar ({season.tournamentConfig.startDate}, {season.tournamentConfig.minRestDays}-day minimum team rest) to enter the League Stage.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              disabled={busy || hasBlockingIssues}
              onClick={() => void onGenerateSchedule(false)}
              className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Generating 90 Fixtures...' : 'Generate 90-Match Schedule'}
            </button>
            <button
              type="button"
              onClick={onOpenSetup}
              className="rounded-lg border border-white/15 bg-[#050811] px-5 py-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              Customize Start Date & Venue Strategy
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Next Scheduled Match Spotlights */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <FixtureSpotlightCard
              heading={activeLiveFixture ? 'Live Match In Progress' : 'Next Scheduled Match'}
              fixture={nextLeagueFixture}
              userFranchise={season.userFranchise}
              busy={busy}
              onViewAll={() => onOpenFixtures('ALL')}
              onPlayMatch={onPlayMatch}
              onSimulateMatch={onSimulateMatch}
              onOpenLiveMatch={onOpenLiveMatch}
              onDeleteMatch={onDeleteMatch}
            />
            <FixtureSpotlightCard
              heading={`Your Franchise Next Match (${season.userFranchise})`}
              fixture={nextUserFixture}
              userFranchise={season.userFranchise}
              busy={busy}
              onViewAll={() => onOpenFixtures(season.userFranchise)}
              onPlayMatch={onPlayMatch}
              onSimulateMatch={onSimulateMatch}
              onOpenLiveMatch={onOpenLiveMatch}
              onDeleteMatch={onDeleteMatch}
            />
          </section>

          {/* Schedule Validation Summary Strip */}
          {season.scheduleValidation && (
            <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs">
              <div className="flex items-center gap-2.5 text-slate-300">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  <strong className="text-white">Schedule Integrity Verified:</strong>{' '}
                  <span className="font-mono tabular-nums">
                    {season.scheduleValidation.totalFixtures}
                  </span>{' '}
                  league fixtures across{' '}
                  <span className="font-mono tabular-nums">
                    {season.scheduleValidation.roundsCount}
                  </span>{' '}
                  matchdays · 0 round/day overlaps · Min observed rest{' '}
                  <span className="font-mono tabular-nums text-emerald-400">
                    {season.scheduleValidation.minRestDaysObserved}d
                  </span>{' '}
                  (configured{' '}
                  <span className="font-mono tabular-nums">
                    {season.scheduleValidation.minRestDaysConfigured}d
                  </span>
                  ) · 45 home/away pairs reversed (9 Home + 9 Away per franchise)
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 shrink-0">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Persisted on Server
              </span>
            </section>
          )}

          {/* Upcoming Slate + Franchise Schedule Verification Matrix */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Next 6 Upcoming Fixtures */}
            <section className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 text-xs">
                <span className="font-semibold text-white">Upcoming Match Queue</span>
                <button
                  type="button"
                  onClick={() => onOpenFixtures('ALL')}
                  className="font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  View All {totalMatches} →
                </button>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {upcomingPreview.length === 0 ? (
                  <p className="p-6 text-xs text-slate-400">
                    All scheduled fixtures have completed. Visit Standings & Caps to review final honours.
                  </p>
                ) : (
                  upcomingPreview.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-xs hover:bg-white/[0.02]"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {m.playoffLabel ?? `#${m.matchNumber} · MD ${m.matchday}`} · {formatDisplayDate(m.scheduledDate)}
                        </p>
                        <p className="mt-0.5 font-bold text-white">
                          <span className={m.homeFranchise === season.userFranchise ? 'text-amber-400' : ''}>
                            {m.homeFranchise}
                          </span>{' '}
                          vs{' '}
                          <span className={m.awayFranchise === season.userFranchise ? 'text-amber-400' : ''}>
                            {m.awayFranchise}
                          </span>
                        </p>
                        <p className="truncate text-[11px] text-slate-400">
                          {m.venueName}, {m.venueCity}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {m.status === 'IN_PROGRESS' ? (
                          <button
                            type="button"
                            onClick={() => onOpenLiveMatch(m.id)}
                            className="rounded border border-sky-400/45 bg-sky-500/15 px-2.5 py-1 font-mono text-[11px] font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                          >
                            RESUME
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onPlayMatch(m.id)}
                              className="rounded bg-amber-500 px-2.5 py-1 font-mono text-[11px] font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                            >
                              PLAY
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onSimulateMatch(m.id)}
                              className="rounded border border-white/15 bg-[#050811] px-2 py-1 font-mono text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                            >
                              SIM
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* 10 Franchises Participating & Home/Away Distribution */}
            <section className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 text-xs">
                <span className="font-semibold text-white">
                  10 Auction Franchises — Home/Away Schedule Distribution
                </span>
                <span className="text-slate-400">Exact Mega Auction squads attached</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#050811] text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Franchise</th>
                      <th className="px-4 py-2.5 font-medium">Home Venue</th>
                      <th className="px-4 py-2.5 text-right font-medium">Squad</th>
                      <th className="px-4 py-2.5 text-right font-medium">League</th>
                      <th className="px-4 py-2.5 text-right font-medium">Home</th>
                      <th className="px-4 py-2.5 text-right font-medium">Away</th>
                      <th className="px-4 py-2.5 text-right font-medium">Purse Left</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {tallyByTeam.map((row) => (
                      <tr
                        key={row.code}
                        onClick={() => onOpenFixtures(row.code)}
                        className="hover:bg-white/[0.03] cursor-pointer"
                      >
                        <td className="px-4 py-2.5 font-semibold text-white whitespace-nowrap">
                          <span className="inline-flex items-center gap-2">
                            <FranchiseEmblem code={row.code} size="sm" />
                            <span>{row.code}</span>
                            {row.isHuman && (
                              <span className="text-[10px] font-bold text-amber-400">YOU</span>
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300 max-w-[230px] truncate">
                          {row.homeVenueName}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                          {row.squadCount}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-white tabular-nums">
                          {row.total}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-emerald-400 tabular-nums">
                          {row.home}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-sky-400 tabular-nums">
                          {row.away}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-amber-400 tabular-nums">
                          {formatLakhs(row.purseRemainingLakhs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

