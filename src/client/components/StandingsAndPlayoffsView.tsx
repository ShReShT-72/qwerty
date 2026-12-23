import { ArrowLeft, Award, Bot, Crown, Eye, Flame, Play, Trash2, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  computeStandingsTable,
  computeTournamentLeaders
} from '../../engine/tournamentStatsEngine.ts';
import type { SeasonSnapshot, TournamentFixture } from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface StandingsAndPlayoffsViewProps {
  season: SeasonSnapshot;
  busy: boolean;
  onPlayMatch: (fixtureId: string) => void;
  onSimulateMatch: (fixtureId: string) => Promise<void>;
  onOpenLiveMatch: (fixtureId: string) => void;
  onDeleteMatch?: (fixtureId: string) => Promise<void>;
  onBackToDashboard: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

type LeaderTab = 'ORANGE' | 'PURPLE' | 'SIXES' | 'MVP';

export function StandingsAndPlayoffsView({
  season,
  busy,
  onPlayMatch,
  onSimulateMatch,
  onOpenLiveMatch,
  onDeleteMatch,
  onBackToDashboard,
  onSaveGame,
  savingPortable = false
}: StandingsAndPlayoffsViewProps) {
  const [leaderTab, setLeaderTab] = useState<LeaderTab>('ORANGE');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const standings = useMemo(() => computeStandingsTable(season), [season]);
  const leaders = useMemo(() => computeTournamentLeaders(season), [season]);

  const leagueFixtures = season.fixtures.filter((f) => !f.matchType || f.matchType === 'LEAGUE');
  const completedLeagueCount = leagueFixtures.filter((f) => f.status === 'COMPLETED').length;
  const allLeagueDone = leagueFixtures.length > 0 && completedLeagueCount === leagueFixtures.length;

  const findPlayoff = (type: TournamentFixture['matchType']) =>
    season.fixtures.find((f) => f.matchType === type) ?? null;

  const q1 = findPlayoff('QUALIFIER_1');
  const el = findPlayoff('ELIMINATOR');
  const q2 = findPlayoff('QUALIFIER_2');
  const finalMatch = findPlayoff('FINAL');

  const orangeLeader = leaders.topBatters[0] ?? null;
  const purpleLeader = leaders.topBowlers[0] ?? null;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            {season.tournamentConfig.tournamentName} · Live Standings, Caps & IPL Playoffs
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Points Table, Leaderboards & Playoffs
          </h1>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            League Progress: {completedLeagueCount} / {leagueFixtures.length} Matches Completed ·{' '}
            {allLeagueDone
              ? 'Top 4 Qualified for IPL Playoffs'
              : `Top 4 qualify after all ${leagueFixtures.length} league matches`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Tournament Dashboard
          </button>
        </div>
      </header>

      {/* Champion Celebration Banner */}
      {season.champion && (
        <section className="rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-500/15 via-[#0B111E] to-emerald-500/10 p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <FranchiseEmblem code={season.champion} size="lg" />
            <div>
              <p className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-widest text-amber-300">
                <Crown className="h-4 w-4" />
                OFFICIAL IPL CHAMPIONS
              </p>
              <h2 className="mt-0.5 font-display text-4xl font-extrabold text-white">
                {season.franchises[season.champion]?.name} Win the Championship!
              </h2>
              {season.runnerUp && (
                <p className="mt-1 text-xs text-slate-300">
                  Runners-up: {season.franchises[season.runnerUp]?.name} ({season.runnerUp})
                </p>
              )}
            </div>
          </div>
          {finalMatch?.result && (
            <div className="text-left sm:text-right text-xs">
              <p className="font-semibold text-emerald-300">{finalMatch.result.marginText}</p>
              {finalMatch.result.playerOfTheMatchName && (
                <p className="text-slate-300 mt-0.5">
                  Final POTM: <strong className="text-white">{finalMatch.result.playerOfTheMatchName}</strong>
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Points Table + Cap Spotlights */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Points Table */}
        <section className="xl:col-span-7 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 text-xs">
            <span className="font-semibold text-white">Official IPL Points Table</span>
            <span className="text-slate-400">Sorted by Points, Wins & Net Run Rate (NRR)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">Franchise</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">P</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">W</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">L</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">T/NR</th>
                  <th className="px-3 py-2.5 text-right font-medium">Pts</th>
                  <th className="px-3 py-2.5 text-right font-medium">NRR</th>
                  <th className="px-4 py-2.5 text-right font-medium">Form</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {standings.map((row, idx) => {
                  const isUser = row.franchiseCode === season.userFranchise;
                  const cutoffBorder = idx === 3 ? 'border-b-2 border-b-amber-400/45' : '';
                  return (
                    <tr
                      key={row.franchiseCode}
                      className={`${cutoffBorder} ${
                        isUser ? 'bg-amber-500/[0.06]' : idx < 4 ? 'bg-emerald-500/[0.02]' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5 font-mono font-bold tabular-nums">
                        <span className={idx < 4 ? 'text-emerald-400' : 'text-slate-400'}>
                          {row.position}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 font-semibold text-white">
                          <FranchiseEmblem code={row.franchiseCode} size="sm" />
                          <span>{row.franchiseCode}</span>
                          {isUser && (
                            <span className="text-[10px] font-bold text-amber-400">YOU</span>
                          )}
                          {idx < 4 && (
                            <span className="text-[10px] font-semibold text-emerald-400">Q</span>
                          )}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {row.played}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-emerald-400 tabular-nums">
                        {row.won}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-slate-400 tabular-nums">
                        {row.lost}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-slate-400 tabular-nums">
                        {row.tied + row.noResult}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-extrabold text-white tabular-nums">
                        {row.points}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          row.netRunRate > 0
                            ? 'text-emerald-400'
                            : row.netRunRate < 0
                              ? 'text-red-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.netRunRate >= 0 ? `+${row.netRunRate.toFixed(3)}` : row.netRunRate.toFixed(3)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[10px] text-slate-300 whitespace-nowrap">
                        {row.recentForm.length > 0 ? row.recentForm.join(' ') : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-white/[0.06] bg-[#080D18] px-5 py-2.5 text-[11px] text-slate-400">
            Amber divider marks Top 4 Playoff qualification spots (Q). NRR calculates full overs on all-out innings per official IPL rules.
          </div>
        </section>

        {/* Orange Cap, Purple Cap & Tournament Leaders */}
        <section className="xl:col-span-5 space-y-5">
          {/* Cap Holders Spotlight */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-amber-400/35 bg-[#0B111E] p-4 space-y-1.5">
              <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-amber-400">
                <Flame className="h-3.5 w-3.5" />
                ORANGE CAP LEADER
              </p>
              {orangeLeader ? (
                <>
                  <p className="font-display text-2xl font-extrabold text-white truncate">
                    {orangeLeader.playerName}
                  </p>
                  <p className="font-mono text-xs text-amber-300 tabular-nums">
                    {orangeLeader.runs} Runs · {orangeLeader.franchiseCode} · SR {orangeLeader.strikeRate.toFixed(1)}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-400">Complete a match to populate Orange Cap stats.</p>
              )}
            </div>

            <div className="rounded-xl border border-purple-400/35 bg-[#0B111E] p-4 space-y-1.5">
              <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-purple-300">
                <Award className="h-3.5 w-3.5" />
                PURPLE CAP LEADER
              </p>
              {purpleLeader ? (
                <>
                  <p className="font-display text-2xl font-extrabold text-white truncate">
                    {purpleLeader.playerName}
                  </p>
                  <p className="font-mono text-xs text-purple-300 tabular-nums">
                    {purpleLeader.wickets} Wickets · {purpleLeader.franchiseCode} · Econ{' '}
                    {purpleLeader.economy.toFixed(2)}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-400">Complete a match to populate Purple Cap stats.</p>
              )}
            </div>
          </div>

          {/* Leaderboards Table */}
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
              <span className="text-xs font-semibold text-white">Tournament Leaderboards</span>
              <div className="inline-flex gap-1 rounded-md bg-[#050811] p-1 text-[11px]">
                {(
                  [
                    ['ORANGE', 'Orange Cap'],
                    ['PURPLE', 'Purple Cap'],
                    ['SIXES', 'Sixes'],
                    ['MVP', 'MVP']
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setLeaderTab(k)}
                    className={`rounded px-2.5 py-1 font-semibold cursor-pointer ${
                      leaderTab === k
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {leaderTab === 'ORANGE' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Batter</th>
                      <th className="px-2 py-2 text-right">M</th>
                      <th className="px-2 py-2 text-right">Runs</th>
                      <th className="px-2 py-2 text-right">Avg</th>
                      <th className="px-3 py-2 text-right">SR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {leaders.topBatters.slice(0, 10).map((b, idx) => (
                      <tr key={b.playerId}>
                        <td className="px-3 py-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium text-white">
                          {b.playerName}{' '}
                          <span className="text-[10px] text-amber-400">({b.franchiseCode})</span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-400 tabular-nums">
                          {b.matches}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-amber-300 tabular-nums">
                          {b.runs}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.battingAverage.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.strikeRate.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                    {leaders.topBatters.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No batting stats recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {leaderTab === 'PURPLE' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Bowler</th>
                      <th className="px-2 py-2 text-right">O</th>
                      <th className="px-2 py-2 text-right">Wkts</th>
                      <th className="px-2 py-2 text-right">Econ</th>
                      <th className="px-3 py-2 text-right">BBI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {leaders.topBowlers.slice(0, 10).map((b, idx) => (
                      <tr key={b.playerId}>
                        <td className="px-3 py-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium text-white">
                          {b.playerName}{' '}
                          <span className="text-[10px] text-purple-300">({b.franchiseCode})</span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-400 tabular-nums">
                          {b.oversText}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-purple-300 tabular-nums">
                          {b.wickets}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.economy.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.bestBowlingText}
                        </td>
                      </tr>
                    ))}
                    {leaders.topBowlers.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No bowling stats recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {leaderTab === 'SIXES' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Batter</th>
                      <th className="px-2 py-2 text-right">6s</th>
                      <th className="px-2 py-2 text-right">4s</th>
                      <th className="px-3 py-2 text-right">Runs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {leaders.topSixHitters.slice(0, 10).map((b, idx) => (
                      <tr key={b.playerId}>
                        <td className="px-3 py-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium text-white">
                          {b.playerName}{' '}
                          <span className="text-[10px] text-amber-400">({b.franchiseCode})</span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-amber-300 tabular-nums">
                          {b.sixes}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.fours}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.runs}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {leaderTab === 'MVP' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Player</th>
                      <th className="px-2 py-2 text-right">Runs</th>
                      <th className="px-2 py-2 text-right">Wkts</th>
                      <th className="px-3 py-2 text-right">MVP Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {leaders.mvpLeaders.slice(0, 10).map((b, idx) => (
                      <tr key={b.playerId}>
                        <td className="px-3 py-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium text-white">
                          {b.playerName}{' '}
                          <span className="text-[10px] text-emerald-300">({b.franchiseCode})</span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.runs}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                          {b.wickets}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-emerald-400 tabular-nums">
                          {b.mvpPoints.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 4-Match IPL Playoff Bracket */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3.5">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-2xl font-extrabold text-white">
              IPL Playoff Bracket (4 Knockout Matches)
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            {allLeagueDone
              ? 'Playoffs Unlocked · Play or Simulate every knockout fixture'
              : `Unlocks automatically once all ${leagueFixtures.length} league matches complete`}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            { title: 'Qualifier 1', sub: '1st vs 2nd', fixture: q1 },
            { title: 'Eliminator', sub: '3rd vs 4th', fixture: el },
            { title: 'Qualifier 2', sub: 'Q1 Loser vs EL Winner', fixture: q2 },
            { title: 'IPL Grand Final', sub: 'Q1 Winner vs Q2 Winner', fixture: finalMatch }
          ].map(({ title, sub, fixture }) => (
            <div
              key={title}
              className="rounded-xl border border-white/[0.08] bg-[#050811] p-4 flex flex-col justify-between space-y-4"
            >
              <div>
                <p className="font-mono text-[10px] font-bold tracking-widest text-amber-400">
                  {title.toUpperCase()}
                </p>
                <p className="text-[11px] text-slate-400">{sub}</p>

                {fixture ? (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between text-sm font-bold text-white">
                      <span className="inline-flex items-center gap-2">
                        <FranchiseEmblem code={fixture.homeFranchise} size="sm" />
                        {fixture.homeFranchise}
                      </span>
                      <span className="text-xs text-slate-500">vs</span>
                      <span className="inline-flex items-center gap-2">
                        {fixture.awayFranchise}
                        <FranchiseEmblem code={fixture.awayFranchise} size="sm" />
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {fixture.venueName} · {fixture.scheduledDate}
                    </p>
                    {fixture.result && (
                      <p className="text-xs font-semibold text-emerald-400">
                        {fixture.result.marginText}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-slate-500">Awaiting prior stage completion.</p>
                )}
              </div>

              {fixture && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.06]">
                  {fixture.status === 'UPCOMING' ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onPlayMatch(fixture.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-amber-500 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-amber-400 cursor-pointer"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        PLAY MATCH
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onSimulateMatch(fixture.id)}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-white/15 bg-[#0B111E] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                      >
                        <Bot className="h-3 w-3 text-sky-400" />
                        SIM
                      </button>
                    </>
                  ) : (
                    <div className="flex w-full items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenLiveMatch(fixture.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {fixture.status === 'COMPLETED' ? 'View Scorecard' : 'Resume Match'}
                      </button>
                      {onDeleteMatch && (
                        confirmDeleteId === fixture.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void onDeleteMatch(fixture.id);
                              }}
                              className="rounded border border-red-500/50 bg-red-500/25 px-2 py-1.5 text-[10px] font-bold text-red-100 cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1 text-[10px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Delete ${title}`}
                            onClick={() => setConfirmDeleteId(fixture.id)}
                            className="rounded-md border border-red-500/25 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
