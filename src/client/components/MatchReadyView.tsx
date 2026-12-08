import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Play,
  ShieldCheck,
  Sparkles,
  Trophy
} from 'lucide-react';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../../data/venues.ts';
import {
  getBattingPositionLabel,
  getPlayerBattingRating,
  getPlayerBowlingRating
} from '../../engine/matchPrepEngine.ts';
import type {
  SeasonFranchiseSnapshot,
  SeasonSnapshot,
  TeamMatchSelection,
  TournamentFixture,
  TournamentPlayerRecord
} from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface MatchReadyViewProps {
  season: SeasonSnapshot;
  fixture: TournamentFixture;
  busy: boolean;
  onStartMatch: () => Promise<void>;
  onEditPlayingXI: () => Promise<void>;
  onBackToFixtures: () => void;
  onBackToDashboard: () => void;
  onSaveGame?: () => void | Promise<void>;
  savingPortable?: boolean;
}

function TeamLineupPanel({
  team,
  selection,
  isUserSide,
  impactEnabled
}: {
  team: SeasonFranchiseSnapshot;
  selection: TeamMatchSelection;
  isUserSide: boolean;
  impactEnabled: boolean;
}) {
  const squadMap = new Map(team.squad.map((p) => [p.playerId, p]));
  const orderedXI = selection.battingOrderIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const preferredBowlers = selection.preferredBowlerIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const bench = selection.substituteBenchIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const impactSet = new Set(selection.impactPlayerCandidateIds);

  const captainName = squadMap.get(selection.captainId)?.name ?? '—';
  const vcName = squadMap.get(selection.viceCaptainId)?.name ?? '—';
  const wkName = squadMap.get(selection.wicketkeeperId)?.name ?? '—';

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden flex flex-col">
      <div className="border-b border-white/[0.08] p-5 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FranchiseEmblem code={team.code} size="md" />
            <div>
              <p className="text-[11px] font-semibold text-amber-400">
                {isUserSide ? 'YOUR FRANCHISE LINEUP' : 'AI FRANCHISE LINEUP'}
              </p>
              <h2 className="font-display text-2xl font-extrabold text-white">{team.name}</h2>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            XI Confirmed
          </span>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-300">
          <span>
            <strong className="text-slate-400">Captain:</strong> {captainName}
          </span>
          <span>
            <strong className="text-slate-400">Vice-Captain:</strong> {vcName}
          </span>
          <span>
            <strong className="text-slate-400">Wicketkeeper:</strong> {wkName}
          </span>
        </div>

        {selection.selectionReasoning && (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {selection.selectionReasoning}
          </p>
        )}
      </div>

      {/* Batting XI Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
            <tr>
              <th className="px-4 py-2 font-medium">#</th>
              <th className="px-4 py-2 font-medium">Player</th>
              <th className="px-4 py-2 font-medium">Slot & Role</th>
              <th className="px-4 py-2 text-right font-medium">Bat / Bowl</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {orderedXI.map((p, idx) => (
              <tr key={p.playerId} className="hover:bg-white/[0.02]">
                <td className="px-4 py-2 font-mono font-bold text-amber-400 tabular-nums">
                  {idx + 1}
                </td>
                <td className="px-4 py-2">
                  <span className="font-semibold text-white">{p.name}</span>
                  {p.playerId === selection.captainId && (
                    <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                      C
                    </span>
                  )}
                  {p.playerId === selection.viceCaptainId && (
                    <span className="ml-1 rounded bg-sky-500/20 px-1 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                      VC
                    </span>
                  )}
                  {p.playerId === selection.wicketkeeperId && (
                    <span className="ml-1 rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      WK
                    </span>
                  )}
                  {p.isOverseas && (
                    <span className="ml-1 text-[10px] font-bold text-amber-300">(OS)</span>
                  )}
                </td>
                <td className="px-4 py-2 text-[11px] text-slate-300">
                  {getBattingPositionLabel(idx)} · {p.role}
                </td>
                <td className="px-4 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                  <span className="text-amber-300">{getPlayerBattingRating(p)}</span>
                  <span className="text-slate-600"> / </span>
                  <span className="text-sky-300">{getPlayerBowlingRating(p)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bowling Plan + Bench & Impact Subs */}
      <div className="border-t border-white/[0.08] p-4 space-y-3 text-xs bg-[#080D18]">
        <div>
          <p className="text-[11px] font-semibold text-sky-400">
            Preferred Bowling Options ({preferredBowlers.length})
          </p>
          <p className="mt-0.5 text-slate-300">
            {preferredBowlers.length > 0
              ? preferredBowlers.map((p, idx) => `${idx + 1}. ${p.name}`).join(' · ')
              : 'None nominated'}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-semibold text-slate-400">
            Substitute Bench ({bench.length})
            {impactEnabled ? ' & Impact Player Nominees' : ''}
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {bench.map((p) => {
              const isPrimaryImp = selection.primaryImpactPlayerId === p.playerId;
              const isListedImp = impactSet.has(p.playerId);
              return (
                <span
                  key={p.playerId}
                  className={`rounded border px-2 py-0.5 text-[11px] ${
                    isPrimaryImp
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 font-semibold'
                      : isListedImp
                        ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                        : 'border-white/10 bg-[#050811] text-slate-400'
                  }`}
                >
                  {p.name}
                  {p.isOverseas ? ' (OS)' : ''}
                  {isPrimaryImp ? ' · Primary Impact' : isListedImp ? ' · Impact Sub' : ''}
                </span>
              );
            })}
            {bench.length === 0 && <span className="text-slate-500">No bench players available.</span>}
          </div>
        </div>
      </div>
    </section>
  );
}

export function MatchReadyView({
  season,
  fixture,
  busy,
  onStartMatch,
  onEditPlayingXI,
  onBackToFixtures,
  onBackToDashboard,
  onSaveGame,
  savingPortable = false
}: MatchReadyViewProps) {
  const prep = fixture.preparation;
  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];

  if (!prep || !prep.homeSelection.isConfirmed || !prep.awaySelection.isConfirmed) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center space-y-4">
        <h1 className="font-display text-3xl font-extrabold text-white">
          Match Lineups Not Yet Confirmed
        </h1>
        <p className="text-sm text-slate-400">
          Complete Playing XI selection and the coin toss before opening the Match Ready briefing.
        </p>
        <button
          type="button"
          onClick={() => void onEditPlayingXI()}
          className="rounded-lg bg-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 cursor-pointer"
        >
          Go to Playing XI Selection
        </button>
      </div>
    );
  }

  const tossWinnerName = prep.tossWinner ? FRANCHISE_BY_CODE[prep.tossWinner].name : 'TBD';
  const battingFirstCode =
    prep.tossWinner && prep.tossDecision
      ? prep.tossDecision === 'BAT'
        ? prep.tossWinner
        : prep.tossWinner === fixture.homeFranchise
          ? fixture.awayFranchise
          : fixture.homeFranchise
      : null;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      {/* Broadcast Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-emerald-400">
            MATCH READY · MATCH #{fixture.matchNumber} · MATCHDAY {fixture.matchday} · {fixture.scheduledDate}
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            {fixture.homeFranchise} vs {fixture.awayFranchise} — Official Team Sheet
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {venue.name}, {venue.city} · {venue.pitchBehaviour}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void onEditPlayingXI()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Playing XI
          </button>
          <button
            type="button"
            onClick={onBackToFixtures}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Fixture Calendar
          </button>
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            Dashboard
          </button>
        </div>
      </header>

      {/* Toss & Venue Summary Banner */}
      <section className="rounded-xl border border-emerald-400/30 bg-[#0B111E] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          {prep.tossWinner && <FranchiseEmblem code={prep.tossWinner} size="md" />}
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              Pre-Match Briefing & Toss Locked
            </p>
            <p className="text-base font-bold text-white">
              {tossWinnerName} won the toss ({prep.tossCoinFace}) and elected to{' '}
              <span className="text-amber-400">
                {prep.tossDecision === 'BAT' ? 'Bat First' : 'Bowl First'}
              </span>
              {battingFirstCode && (
                <span className="text-slate-300 font-normal">
                  {' '}
                  · {battingFirstCode} opens the batting
                </span>
              )}
            </p>
            {prep.tossReasoning && (
              <p className="text-xs text-slate-300">{prep.tossReasoning}</p>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs shrink-0 space-y-2 max-w-md">
          <p className="flex items-center gap-1.5 font-bold text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            Match Lineups & Toss Confirmed
          </p>
          <p className="text-[11px] text-slate-300">
            {prep.controlMode === 'AI_SIMULATE_BOTH'
              ? 'Both franchises are AI-controlled. Launch live simulation or simulate the full match.'
              : `Controlling ${prep.controlledFranchise ?? season.userFranchise} vs AI. Launch the Live Match Centre to begin ball-by-ball play.`}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onStartMatch()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{busy ? 'Starting Match...' : 'Start Live Match'}</span>
          </button>
        </div>
      </section>

      {/* Side-by-Side Confirmed Lineups */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <TeamLineupPanel
          team={homeTeam}
          selection={prep.homeSelection}
          isUserSide={
            prep.controlMode === 'MANUAL_SINGLE_TEAM' &&
            (prep.controlledFranchise ?? season.userFranchise) === homeTeam.code
          }
          impactEnabled={season.tournamentConfig.impactPlayerEnabled}
        />
        <TeamLineupPanel
          team={awayTeam}
          selection={prep.awaySelection}
          isUserSide={
            prep.controlMode === 'MANUAL_SINGLE_TEAM' &&
            (prep.controlledFranchise ?? season.userFranchise) === awayTeam.code
          }
          impactEnabled={season.tournamentConfig.impactPlayerEnabled}
        />
      </div>
    </div>
  );
}
