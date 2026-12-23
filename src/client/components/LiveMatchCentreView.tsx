import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  FastForward,
  Flame,
  Play,
  Shield,
  SkipForward,
  Sparkles,
  Thermometer,
  Trash2,
  Trophy,
  UserCheck
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../../data/venues.ts';
import {
  formatOversFromBalls,
  getActiveInnings,
  getActiveSuperOverRound,
  getImpactSwapOptions,
  recommendImpactSubstitution
} from '../../engine/cricketMatchEngine.ts';
import {
  getPlayerBattingRating,
  getPlayerBowlingRating,
  isSpinBowlerProfile
} from '../../engine/matchPrepEngine.ts';
import type {
  FranchiseCode,
  ImpactSubstitutionRecord,
  InningsScorecard,
  SeasonSnapshot,
  TournamentFixture,
  TournamentPlayerRecord
} from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';
import { executeBackupDownloadGuard } from '../dataSafety.ts';

interface LiveMatchCentreViewProps {
  season: SeasonSnapshot;
  fixture: TournamentFixture;
  busy: boolean;
  queuedImpactPending?: boolean;
  onStepMatch: (mode: 'BALL' | 'OVER' | 'FAST') => Promise<void>;
  onOpenImpactWindow: () => Promise<void>;
  onSubmitDecision: (payload: {
    type:
      | 'SELECT_NEXT_BATTER'
      | 'SELECT_BOWLER'
      | 'IMPACT_PLAYER_DECISION'
      | 'START_SECOND_INNINGS';
    playerId?: string;
    replacePlayerId?: string;
    skipImpact?: boolean;
  }) => Promise<void>;
  onFinishWithAI: () => Promise<void>;
  onDeleteMatch?: (fixtureId: string) => Promise<void>;
  onBackToFixtures: () => void;
  onOpenStandings: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

type MatchTab = 'COMMENTARY' | 'SCORECARD' | 'CONDITIONS';

function formatRate(runs: number, legalBalls: number): string {
  if (legalBalls === 0) return '0.00';
  return (runs / (legalBalls / 6)).toFixed(2);
}

function ballBubbleClass(label: string): string {
  if (label === 'W') return 'border-red-500/60 bg-red-500/20 text-red-300';
  if (label === '6' || label.includes('+6')) return 'border-amber-400/70 bg-amber-500/25 text-amber-200';
  if (label === '4' || label.includes('+4')) return 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200';
  if (label.startsWith('Wd') || label.startsWith('Nb')) return 'border-sky-400/50 bg-sky-500/15 text-sky-200';
  return 'border-white/15 bg-[#050811] text-slate-300';
}

function InningsCardSection({
  innings,
  season,
  titleOverride
}: {
  innings: InningsScorecard;
  season: SeasonSnapshot;
  titleOverride?: string;
}) {
  const batTeam = season.franchises[innings.battingFranchise];
  const bowlTeam = season.franchises[innings.bowlingFranchise];
  const batMap = new Map(batTeam.squad.map((p) => [p.playerId, p]));
  const bowlMap = new Map(bowlTeam.squad.map((p) => [p.playerId, p]));

  const activeBatters = innings.battingCard.filter(
    (b) =>
      b.balls > 0 ||
      b.isOut ||
      b.playerId === innings.strikerId ||
      b.playerId === innings.nonStrikerId
  );
  const yetToBat = innings.battingCard.filter(
    (b) =>
      b.balls === 0 &&
      !b.isOut &&
      b.playerId !== innings.strikerId &&
      b.playerId !== innings.nonStrikerId
  );

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden space-y-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#080D18] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <FranchiseEmblem code={innings.battingFranchise} size="sm" />
          <span className="font-display text-xl font-extrabold text-white">
            {titleOverride ??
              `${batTeam.name} (${innings.inningsNumber === 1 ? '1st Innings' : '2nd Innings'})`}
          </span>
        </div>
        <div className="font-mono text-base font-extrabold text-amber-400 tabular-nums">
          {innings.runs}/{innings.wickets}{' '}
          <span className="text-xs font-normal text-slate-400">
            ({formatOversFromBalls(innings.legalBalls)} / {innings.maxBalls / 6} ov · RR {formatRate(innings.runs, innings.legalBalls)})
          </span>
        </div>
      </div>

      {/* Batting Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
            <tr>
              <th className="px-4 py-2 font-medium">Batter</th>
              <th className="px-4 py-2 font-medium">Dismissal</th>
              <th className="px-3 py-2 text-right font-medium">R</th>
              <th className="px-3 py-2 text-right font-medium">B</th>
              <th className="px-3 py-2 text-right font-medium">4s</th>
              <th className="px-3 py-2 text-right font-medium">6s</th>
              <th className="px-4 py-2 text-right font-medium">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {activeBatters.map((b) => {
              const onStrike = b.playerId === innings.strikerId;
              const atCrease = onStrike || b.playerId === innings.nonStrikerId;
              const sr = b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0';
              const profile = batMap.get(b.playerId);

              return (
                <tr key={b.playerId} className={atCrease && !b.isOut ? 'bg-amber-500/[0.05]' : ''}>
                  <td className="px-4 py-2 font-semibold text-white whitespace-nowrap">
                    {b.name}
                    {onStrike && !innings.isCompleted && (
                      <span className="ml-1 text-amber-400 font-bold">*</span>
                    )}
                    {profile?.isOverseas && (
                      <span className="ml-1 text-[10px] text-amber-300">(OS)</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-slate-400">
                    {b.isOut ? b.dismissalText : innings.isCompleted ? 'not out' : 'batting'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-white tabular-nums">
                    {b.runs}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-300 tabular-nums">
                    {b.balls}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-400 tabular-nums">
                    {b.fours}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-400 tabular-nums">
                    {b.sixes}
                  </td>
                  <td className="px-4 py-2 text-right font-mono text-slate-300 tabular-nums">{sr}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Extras + Yet to Bat + FOW */}
      <div className="border-t border-white/[0.06] bg-[#080D18] px-4 py-3 text-[11px] text-slate-400 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Extras: <strong className="font-mono text-white">{innings.extras.total}</strong> (w{' '}
            {innings.extras.wides}, nb {innings.extras.noBalls}, b {innings.extras.byes}, lb{' '}
            {innings.extras.legByes})
          </span>
          {yetToBat.length > 0 && (
            <span className="truncate max-w-xl">
              Yet to bat: <span className="text-slate-300">{yetToBat.map((b) => b.name).join(', ')}</span>
            </span>
          )}
        </div>
        {innings.fallOfWickets.length > 0 && (
          <p className="leading-relaxed">
            <strong className="text-slate-300">Fall of Wickets:</strong>{' '}
            {innings.fallOfWickets
              .map((f) => `${f.wicketNumber}-${f.score} (${f.batterName}, ${f.oversText} ov)`)
              .join(' · ')}
          </p>
        )}
      </div>

      {/* Bowling Card */}
      <div className="border-t border-white/[0.08] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
            <tr>
              <th className="px-4 py-2 font-medium">Bowler ({innings.bowlingFranchise})</th>
              <th className="px-3 py-2 text-right font-medium">O</th>
              <th className="px-3 py-2 text-right font-medium">M</th>
              <th className="px-3 py-2 text-right font-medium">R</th>
              <th className="px-3 py-2 text-right font-medium">W</th>
              <th className="px-3 py-2 text-right font-medium">Wd / Nb</th>
              <th className="px-4 py-2 text-right font-medium">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {innings.bowlingCard
              .filter((bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0 || bw.playerId === innings.currentBowlerId)
              .map((bw) => {
                const isBowlingNow = bw.playerId === innings.currentBowlerId && !innings.isCompleted;
                const prof = bowlMap.get(bw.playerId);
                return (
                  <tr key={bw.playerId} className={isBowlingNow ? 'bg-sky-500/[0.06]' : ''}>
                    <td className="px-4 py-2 font-semibold text-white whitespace-nowrap">
                      {bw.name}
                      {isBowlingNow && <span className="ml-1 text-sky-400">*</span>}
                      {prof?.isOverseas && (
                        <span className="ml-1 text-[10px] text-amber-300">(OS)</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-300 tabular-nums">
                      {formatOversFromBalls(bw.legalBalls)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-400 tabular-nums">
                      {bw.maidens}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-300 tabular-nums">
                      {bw.runsConceded}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-amber-400 tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-400 tabular-nums">
                      {bw.wides}/{bw.noBalls}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-slate-300 tabular-nums">
                      {formatRate(bw.runsConceded, bw.legalBalls)}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function LiveMatchCentreView({
  season,
  fixture,
  busy,
  queuedImpactPending = false,
  onStepMatch,
  onOpenImpactWindow,
  onSubmitDecision,
  onFinishWithAI,
  onDeleteMatch,
  onBackToFixtures,
  onOpenStandings,
  onSaveGame,
  savingPortable = false
}: LiveMatchCentreViewProps) {
  const [tab, setTab] = useState<MatchTab>('COMMENTARY');
  const [selectedImpactSubId, setSelectedImpactSubId] = useState('');
  const [selectedReplaceId, setSelectedReplaceId] = useState('');
  const [impactConfirmStep, setImpactConfirmStep] = useState(false);
  const [confirmDeleteMatch, setConfirmDeleteMatch] = useState(false);
  const [deleteBackupDone, setDeleteBackupDone] = useState(false);
  const [deleteBackupBusy, setDeleteBackupBusy] = useState(false);
  const [deleteBackupError, setDeleteBackupError] = useState<string | null>(null);

  const matchState = fixture.matchState;
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  const conditions = season.auctionConfig.simulatedConditions;

  useEffect(() => {
    setSelectedImpactSubId('');
    setSelectedReplaceId('');
    setImpactConfirmStep(false);
  }, [matchState?.pendingDecision?.type, matchState?.pendingDecision?.teamCode]);

  useEffect(() => {
    setConfirmDeleteMatch(false);
    setDeleteBackupDone(false);
    setDeleteBackupBusy(false);
    setDeleteBackupError(null);
  }, [fixture.id]);

  if (!matchState) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center space-y-4">
        <h1 className="font-display text-3xl font-extrabold text-white">Match Not Started</h1>
        <p className="text-sm text-slate-400">
          This fixture has not entered live simulation yet. Return to the calendar to play or simulate it.
        </p>
        <button
          type="button"
          onClick={onBackToFixtures}
          className="rounded-lg bg-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 cursor-pointer"
        >
          Back to Fixtures
        </button>
      </div>
    );
  }

  const activeSuperOverRound = getActiveSuperOverRound(matchState);
  const superOverState = matchState.superOver ?? null;
  const isInSuperOver = Boolean(activeSuperOverRound);
  const innings = getActiveInnings(matchState) ?? matchState.innings[0];
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const wicketsRemainingInSO = isInSuperOver ? Math.max(0, 2 - innings.wickets) : null;

  const batTeam = season.franchises[innings.battingFranchise];
  const bowlTeam = season.franchises[innings.bowlingFranchise];
  const findBatPlayer = (id: string | null) =>
    id ? batTeam.squad.find((p) => p.playerId === id) : undefined;
  const findBowlPlayer = (id: string | null) =>
    id ? bowlTeam.squad.find((p) => p.playerId === id) : undefined;

  const strikerEntry = innings.battingCard.find((b) => b.playerId === innings.strikerId) ?? null;
  const nonStrikerEntry =
    innings.battingCard.find((b) => b.playerId === innings.nonStrikerId) ?? null;
  const bowlerEntry =
    innings.bowlingCard.find((b) => b.playerId === innings.currentBowlerId) ?? null;

  const ballsRemaining = Math.max(0, innings.maxBalls - innings.legalBalls);
  const runsNeeded =
    innings.inningsNumber === 2 && innings.target !== null
      ? Math.max(0, innings.target - innings.runs)
      : null;
  const requiredRate =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded / ballsRemaining) * 6).toFixed(2)
      : '0.00';

  const pd = matchState.pendingDecision;
  const controlledTeamName = matchState.controlledFranchise
    ? FRANCHISE_BY_CODE[matchState.controlledFranchise].name
    : null;

  const impactOpts =
    pd?.type === 'IMPACT_PLAYER_DECISION'
      ? getImpactSwapOptions(matchState, season, fixture, pd.teamCode)
      : null;

  const controlledCode = matchState.controlledFranchise;
  const controlledSide =
    controlledCode === fixture.homeFranchise
      ? 'home'
      : controlledCode === fixture.awayFranchise
        ? 'away'
        : null;
  const manualImpactControlActive =
    matchState.controlMode === 'MANUAL_SINGLE_TEAM' &&
    Boolean(controlledCode) &&
    !matchState.controlSettings.fullAutoMatch &&
    !matchState.controlSettings.autoImpactPlayer &&
    season.tournamentConfig.impactPlayerEnabled &&
    !isInSuperOver &&
    matchState.phase !== 'SUPER_OVER_BREAK' &&
    matchState.phase !== 'COMPLETED';
  const usedManualImpact = controlledSide ? matchState.impactSubUsed[controlledSide] : null;
  const persistentImpactOpts =
    manualControlEligibleOptions();

  function manualControlEligibleOptions() {
    if (!manualControlActiveCheck()) return null;
    return getImpactSwapOptions(matchState!, season, fixture, controlledCode!);
  }

  function manualControlActiveCheck(): boolean {
    return Boolean(manualImpactControlActive && controlledCode && !usedManualImpact);
  }

  const activeSubObj = impactOpts?.eligibleSubs.find((s) => s.playerId === selectedImpactSubId);
  const validReplacePlayers = impactOpts
    ? impactOpts.replaceablePlayers.filter((rep) => {
        if (!activeSubObj) return true;
        const nextOs =
          impactOpts.currentOverseasCount -
          (rep.isOverseas ? 1 : 0) +
          (activeSubObj.isOverseas ? 1 : 0);
        return nextOs <= impactOpts.maxOverseasInXI;
      })
    : [];
  const activeRepObj = validReplacePlayers.find((r) => r.playerId === selectedReplaceId);

  const manualImpactRec =
    manualImpactControlActive && !usedManualImpact && controlledCode && persistentImpactOpts?.canUse
      ? recommendImpactSubstitution(matchState, season, fixture, controlledCode)
      : null;

  const pendingImpactRec =
    pd?.type === 'IMPACT_PLAYER_DECISION' && impactOpts?.canUse
      ? recommendImpactSubstitution(matchState, season, fixture, pd.teamCode)
      : null;

  const resolveSquadPlayerRole = (franchiseCode: FranchiseCode, playerId: string): string => {
    const p = season.franchises[franchiseCode]?.squad.find((sp) => sp.playerId === playerId);
    return p?.role ?? 'Squad Player';
  };

  const activeImpactRecords: ImpactSubstitutionRecord[] = [
    matchState.impactSubUsed.home,
    matchState.impactSubUsed.away
  ].filter((rec): rec is ImpactSubstitutionRecord => Boolean(rec));

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 space-y-6">
      {/* Top Broadcast Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-mono font-bold tracking-widest text-amber-400">
              {fixture.playoffLabel ?? `MATCH #${fixture.matchNumber}`} · {fixture.scheduledDate}
            </span>
            <span className="text-slate-600">·</span>
            {matchState.controlMode === 'MANUAL_SINGLE_TEAM' && matchState.controlledFranchise ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <UserCheck className="h-3.5 w-3.5" />
                Controlling {matchState.controlledFranchise} ({controlledTeamName}) vs AI {matchState.opposingFranchise}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-sky-400">
                <Bot className="h-3.5 w-3.5" />
                AI vs AI Full Simulation
              </span>
            )}
          </div>
          <h1 className="font-display text-3xl font-extrabold text-white sm:text-4xl">
            {fixture.homeFranchise} vs {fixture.awayFranchise} — Live Match Centre
          </h1>
          <p className="text-xs text-slate-400">
            {venue.name}, {venue.city} · {fixture.preparation?.tossReasoning ?? ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          {onDeleteMatch && (
            confirmDeleteMatch ? (
              <div className="flex flex-col items-end gap-1">
                <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-xs">
                  <span className="text-red-200 font-medium">Reset match?</span>
                  {onSaveGame && !deleteBackupDone && (
                    <button
                      type="button"
                      disabled={busy || deleteBackupBusy}
                      onClick={() => {
                        if (deleteBackupBusy || deleteBackupDone) return;
                        setDeleteBackupBusy(true);
                        setDeleteBackupError(null);
                        void executeBackupDownloadGuard(onSaveGame).then((guard) => {
                          setDeleteBackupBusy(false);
                          if (guard.ok) {
                            setDeleteBackupDone(true);
                          } else {
                            setDeleteBackupError(guard.error ?? 'Backup download failed.');
                          }
                        });
                      }}
                      className="rounded border border-emerald-400/45 bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                    >
                      {deleteBackupBusy ? 'Downloading...' : 'Download Backup First'}
                    </button>
                  )}
                  {onSaveGame && deleteBackupDone && (
                    <span className="text-[11px] font-semibold text-emerald-300">Backup saved</span>
                  )}
                  <button
                    type="button"
                    disabled={busy || deleteBackupBusy || (Boolean(onSaveGame) && !deleteBackupDone)}
                    onClick={() => {
                      setConfirmDeleteMatch(false);
                      setDeleteBackupDone(false);
                      setDeleteBackupError(null);
                      void onDeleteMatch(fixture.id);
                    }}
                    className="rounded bg-red-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-400 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteMatch(false);
                      setDeleteBackupDone(false);
                      setDeleteBackupError(null);
                    }}
                    className="px-1.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                {deleteBackupError && (
                  <p className="text-[11px] font-medium text-red-300 max-w-xs text-right">
                    {deleteBackupError}
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmDeleteMatch(true);
                  setDeleteBackupDone(false);
                  setDeleteBackupError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Match</span>
              </button>
            )
          )}
          <button
            type="button"
            onClick={onBackToFixtures}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Fixtures
          </button>
          <button
            type="button"
            onClick={onOpenStandings}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-white/10 cursor-pointer"
          >
            <Trophy className="h-3.5 w-3.5" />
            Standings & Caps
          </button>
        </div>
      </header>

      {/* Main Live Scoreboard Banner */}
      <section
        className={`rounded-xl border p-6 space-y-5 ${
          isInSuperOver
            ? 'border-amber-400/50 bg-[#12101A]'
            : 'border-white/[0.08] bg-[#0B111E]'
        }`}
      >
        {isInSuperOver && activeSuperOverRound && superOverState && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/25 pb-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono font-extrabold tracking-widest text-amber-300">
                <Flame className="h-3.5 w-3.5" />
                SUPER OVER #{activeSuperOverRound.roundNumber} ·{' '}
                {innings.inningsNumber === 1 ? '1ST INNINGS' : '2ND INNINGS CHASE'}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-200 font-semibold">
                {innings.battingFranchise} batting vs {innings.bowlingFranchise} bowling
              </span>
            </div>
            <span className="font-mono text-slate-300 tabular-nums">
              Regulation Tied: {fixture.homeFranchise} {superOverState.regulationHomeScoreText} ·{' '}
              {fixture.awayFranchise} {superOverState.regulationAwayScoreText}
            </span>
          </div>
        )}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <FranchiseEmblem code={innings.battingFranchise} size="lg" />
            <div>
              <p className="text-xs font-semibold text-amber-400">
                {activeSuperOverRound
                  ? `SUPER OVER #${activeSuperOverRound.roundNumber} (${innings.inningsNumber === 1 ? '1ST INN' : 'CHASE'})`
                  : innings.inningsNumber === 1
                    ? '1ST INNINGS'
                    : '2ND INNINGS CHASE'}{' '}
                · {batTeam.name}
                {matchState.controlledFranchise === innings.battingFranchise && ' (YOU)'}
              </p>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="font-mono text-5xl font-extrabold text-white tabular-nums">
                  {innings.runs}/{innings.wickets}
                </span>
                <span className="font-mono text-lg text-slate-300 tabular-nums">
                  ({formatOversFromBalls(innings.legalBalls)} / {innings.maxBalls / 6} ov)
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                {isInSuperOver && wicketsRemainingInSO !== null ? (
                  <>
                    <strong className="text-white">{ballsRemaining}</strong> legal balls left ·{' '}
                    <strong className="text-amber-300">{wicketsRemainingInSO}</strong>{' '}
                    {wicketsRemainingInSO === 1 ? 'wicket' : 'wickets'} in hand (all out at 2)
                  </>
                ) : (
                  <>CRR {formatRate(innings.runs, innings.legalBalls)}</>
                )}
                {innings.inningsNumber === 2 && innings.target !== null && (
                  <>
                    {' '}
                    · Target <strong className="text-white">{innings.target}</strong> · Need{' '}
                    <strong className="text-amber-400">{runsNeeded}</strong> off{' '}
                    <strong className="text-white">{ballsRemaining}</strong> balls (RRR {requiredRate})
                  </>
                )}
              </p>
            </div>
          </div>

          {/* 1st Innings Summary / Partnership / Current Over Strip */}
          <div className="flex flex-col items-start lg:items-end gap-2.5 text-xs">
            {activeSuperOverRound && innings.inningsNumber === 2 && (
              <p className="font-mono text-slate-300 tabular-nums">
                SO #{activeSuperOverRound.roundNumber} 1st Inn ({activeSuperOverRound.innings[0].battingFranchise}):{' '}
                <strong className="text-white">
                  {activeSuperOverRound.innings[0].runs}/{activeSuperOverRound.innings[0].wickets}
                </strong>{' '}
                ({formatOversFromBalls(activeSuperOverRound.innings[0].legalBalls)} ov)
              </p>
            )}
            {!activeSuperOverRound && innings.inningsNumber === 2 && (
              <p className="font-mono text-slate-300 tabular-nums">
                {inn1.battingFranchise} 1st Innings: <strong className="text-white">{inn1.runs}/{inn1.wickets}</strong> ({formatOversFromBalls(inn1.legalBalls)} ov)
              </p>
            )}
            <p className="font-mono text-slate-400 tabular-nums">
              Current Partnership:{' '}
              <strong className="text-white">
                {innings.currentPartnershipRuns} runs ({innings.currentPartnershipBalls}b)
              </strong>
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-1">This Over:</span>
              {innings.currentOverEvents.length === 0 ? (
                <span className="text-[11px] text-slate-500">New over ready</span>
              ) : (
                innings.currentOverEvents.map((ev) => (
                  <span
                    key={ev.sequence}
                    className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-bold tabular-nums ${ballBubbleClass(ev.label)}`}
                  >
                    {ev.label}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Simulation Playback Controls */}
        {matchState.phase === 'LIVE' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStepMatch('BALL')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Next Ball</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStepMatch('OVER')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>Next Over</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStepMatch('FAST')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050811] px-4 py-2.5 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
              >
                <FastForward className="h-3.5 w-3.5 text-emerald-400" />
                <span>Fast Sim (Pause on Prompts)</span>
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void onFinishWithAI()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#050811] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50 cursor-pointer"
            >
              <Bot className="h-3.5 w-3.5 text-sky-400" />
              <span>Auto-Complete Match with AI</span>
            </button>
          </div>
        )}

        {/* Persistent On-Demand Impact Player Action Bar for Manual Control */}
        {manualImpactControlActive && controlledCode && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3.5 text-xs">
            <div className="text-slate-300">
              {usedManualImpact ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-purple-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {controlledCode} Impact Player Used: {usedManualImpact.subInPlayerName} replaced{' '}
                    {usedManualImpact.replacedPlayerName} ({usedManualImpact.overText} ov)
                  </span>
                </span>
              ) : persistentImpactOpts?.canUse ? (
                <span>
                  <strong className="text-purple-300">Impact Player Ready ({controlledCode}):</strong>{' '}
                  Available anytime in 1st or 2nd innings ({persistentImpactOpts.currentOverseasCount}/
                  {persistentImpactOpts.maxOverseasInXI} overseas in XI).
                </span>
              ) : (
                <span className="text-slate-400">
                  Impact Player unavailable for {controlledCode} right now (no eligible bench/XI swap).
                </span>
              )}
            </div>

            {!usedManualImpact && persistentImpactOpts?.canUse && (
              <button
                type="button"
                disabled={matchState.phase === 'WAITING_IMPACT_PLAYER' || queuedImpactPending}
                onClick={() => void onOpenImpactWindow()}
                className="inline-flex items-center gap-2 rounded-lg border border-purple-400/50 bg-purple-500/20 px-4 py-2 text-xs font-extrabold text-purple-100 hover:bg-purple-500/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-purple-300" />
                <span>
                  {queuedImpactPending
                    ? 'Impact Window Queued (After Ball)...'
                    : 'USE IMPACT PLAYER'}
                </span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* ==================== MANDATORY INTERACTIVE DECISION / STATUS BANNERS ==================== */}

      {matchState.phase === 'COMPLETED' && matchState.result && (
        <section className="rounded-xl border border-emerald-400/40 bg-emerald-500/[0.08] p-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-widest text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              FINAL MATCH RESULT · PERSISTED TO TOURNAMENT RECORD
            </p>
            <h2 className="font-display text-3xl font-extrabold text-white">
              {matchState.result.marginText}
            </h2>
            <p className="font-mono text-xs text-slate-300 tabular-nums">
              Regulation: {fixture.homeFranchise} {matchState.result.homeScoreText} ·{' '}
              {fixture.awayFranchise} {matchState.result.awayScoreText}
              {matchState.result.playerOfTheMatchName && (
                <span className="text-amber-300 font-semibold">
                  {' '}
                  · Player of the Match: {matchState.result.playerOfTheMatchName}
                </span>
              )}
            </p>
            {matchState.result.superOverPlayed && matchState.result.superOverSummaryText && (
              <p className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
                Super Over Result: {matchState.result.superOverSummaryText}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenStandings}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 cursor-pointer"
            >
              <Trophy className="h-4 w-4" />
              <span>View Standings & Caps</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      )}

      {matchState.phase === 'INNINGS_BREAK' && (
        <section className="rounded-xl border border-amber-400/40 bg-amber-500/[0.08] p-6 space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-xs font-bold tracking-widest text-amber-300">
                INNINGS BREAK
              </p>
              <h2 className="mt-1 font-display text-3xl font-extrabold text-white">
                {inn1.battingFranchise} posted {inn1.runs}/{inn1.wickets} ({formatOversFromBalls(inn1.legalBalls)} ov)
              </h2>
              <p className="mt-1 text-xs text-slate-200">
                {inn1.bowlingFranchise} require <strong className="text-amber-300">{inn1.runs + 1}</strong> runs to win at{' '}
                <span className="font-mono">
                  {((inn1.runs + 1) / (inn1.maxBalls / 6)).toFixed(2)} RPO
                </span>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {manualImpactControlActive && !usedManualImpact && persistentImpactOpts?.canUse && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onOpenImpactWindow()}
                  className="inline-flex items-center gap-2 rounded-lg border border-purple-400/50 bg-purple-500/20 px-4 py-3 text-xs font-extrabold text-purple-100 hover:bg-purple-500/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4 text-purple-300" />
                  <span>Use Impact Player</span>
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSubmitDecision({ type: 'START_SECOND_INNINGS' })}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Start 2nd Innings Chase</span>
              </button>
            </div>
          </div>

          {manualImpactControlActive && !usedManualImpact && manualImpactRec && (
            <div className="border-t border-white/[0.1] pt-3.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-purple-300">
                  Recommended Strategy · {controlledCode} ({manualImpactRec.nextInningsRole === 'BAT' ? 'Batting 2nd' : 'Bowling 2nd'})
                </p>
                {manualImpactRec.usedPrimaryImpactPlayer && (
                  <span className="text-[11px] font-medium text-amber-300">
                    Primary Impact Player
                  </span>
                )}
              </div>
              <p className="text-slate-200">
                <span className="text-slate-400">Incoming:</span>{' '}
                <strong className="text-white">{manualImpactRec.subIn.name}</strong> ({manualImpactRec.subIn.role})
                <span className="mx-2 text-slate-600">·</span>
                <span className="text-slate-400">Outgoing:</span>{' '}
                <strong className="text-white">{manualImpactRec.replace.name}</strong> ({manualImpactRec.replace.role})
              </p>
              <p className="text-slate-400">{manualImpactRec.reason}</p>
            </div>
          )}
        </section>
      )}

      {matchState.phase === 'SUPER_OVER_BREAK' && activeSuperOverRound && superOverState && (
        <section className="rounded-xl border border-amber-400/50 bg-amber-500/[0.1] p-6 space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-widest text-amber-300">
                <Flame className="h-4 w-4" />
                {activeSuperOverRound.innings[0].isCompleted
                  ? `SUPER OVER #${activeSuperOverRound.roundNumber} INNINGS BREAK`
                  : activeSuperOverRound.roundNumber > 1
                    ? `SUPER OVER #${activeSuperOverRound.roundNumber - 1} TIED — NEXT SUPER OVER`
                    : 'MATCH TIED — SUPER OVER REQUIRED'}
              </p>
              <h2 className="font-display text-3xl font-extrabold text-white">
                {activeSuperOverRound.innings[0].isCompleted
                  ? `${activeSuperOverRound.secondBattingFranchise} need ${activeSuperOverRound.innings[0].runs + 1} from 6 balls`
                  : `Super Over #${activeSuperOverRound.roundNumber}: ${activeSuperOverRound.firstBattingFranchise} bat first`}
              </h2>
              <p className="font-mono text-xs text-slate-200 tabular-nums">
                Regulation: {fixture.homeFranchise} {superOverState.regulationHomeScoreText} ·{' '}
                {fixture.awayFranchise} {superOverState.regulationAwayScoreText} · Max 6 legal balls · 3 batters · 2 wickets all out
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSubmitDecision({ type: 'START_SECOND_INNINGS' })}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {activeSuperOverRound.innings[0].isCompleted
                  ? `Start SO #${activeSuperOverRound.roundNumber} Chase`
                  : `Start Super Over #${activeSuperOverRound.roundNumber}`}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* MANUAL BOWLER SELECTION BEFORE OVER */}
      {matchState.phase === 'WAITING_BOWLER' && pd?.type === 'SELECT_BOWLER' && (
        <section className="rounded-xl border border-sky-400/45 bg-[#0B1424] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs font-bold tracking-widest text-sky-400">
                {pd.isSuperOver
                  ? `SUPER OVER #${pd.superOverNumber ?? 1} · MANUAL BOWLER DECISION · ${pd.teamCode}`
                  : `MANUAL BOWLING DECISION REQUIRED · ${pd.teamCode}`}
              </p>
              <h2 className="mt-0.5 font-display text-2xl font-extrabold text-white">
                {pd.promptTitle}
              </h2>
              <p className="text-xs text-slate-300">{pd.promptDescription}</p>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {pd.isSuperOver
                ? '1 over max (6 legal balls)'
                : `Max ${season.tournamentConfig.maxOversPerBowler} overs / bowler`}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {pd.eligiblePlayerIds.map((pid) => {
              const p = findBowlPlayer(pid);
              if (!p) return null;
              const bw = innings.bowlingCard.find((b) => b.playerId === pid);
              const isSpin = isSpinBowlerProfile(p);

              return (
                <button
                  key={pid}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onSubmitDecision({ type: 'SELECT_BOWLER', playerId: pid })
                  }
                  className="rounded-lg border border-sky-400/25 bg-[#050811] p-3.5 text-left hover:border-sky-400 hover:bg-sky-500/10 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white truncate">{p.name}</span>
                    <span className="font-mono text-[11px] font-bold text-sky-300 shrink-0">
                      Bowl {getPlayerBowlingRating(p)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {isSpin ? 'Spin' : 'Pace'} · {p.bowlingStyle}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-300 tabular-nums">
                    Today: {bw ? `${formatOversFromBalls(bw.legalBalls)}-${bw.runsConceded}-${bw.wickets}` : '0.0-0-0'} / {season.tournamentConfig.maxOversPerBowler}.0 ov
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* MANUAL NEXT BATTER SELECTION AFTER WICKET */}
      {matchState.phase === 'WAITING_NEXT_BATTER' && pd?.type === 'SELECT_NEXT_BATTER' && (
        <section className="rounded-xl border border-amber-400/45 bg-[#13120B] p-6 space-y-4">
          <div>
              <p className="font-mono text-xs font-bold tracking-widest text-amber-400">
                {pd.isSuperOver
                  ? `SUPER OVER #${pd.superOverNumber ?? 1} · NOMINATE BATTER (MAX 3) · ${pd.teamCode}`
                  : `WICKET FALLEN · MANUAL BATTING ORDER DECISION (${pd.teamCode})`}
              </p>
              <h2 className="mt-0.5 font-display text-2xl font-extrabold text-white">
                {pd.promptTitle}
              </h2>
              <p className="text-xs text-slate-300">{pd.promptDescription}</p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {pd.eligiblePlayerIds.map((pid) => {
              const p = findBatPlayer(pid);
              if (!p) return null;
              return (
                <button
                  key={pid}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onSubmitDecision({ type: 'SELECT_NEXT_BATTER', playerId: pid })
                  }
                  className="rounded-lg border border-amber-400/25 bg-[#050811] p-3.5 text-left hover:border-amber-400 hover:bg-amber-500/10 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white truncate">
                      {p.name}
                      {p.isOverseas ? ' (OS)' : ''}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-amber-300 shrink-0">
                      Bat {getPlayerBattingRating(p)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {p.role} · {p.battingStyle}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-300 tabular-nums">
                    Season {p.seasonStats.runs}R · Power {p.attributes.powerHitting} · Finish {p.attributes.finishing}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* MANUAL IMPACT PLAYER SUBSTITUTION WINDOW */}
      {matchState.phase === 'WAITING_IMPACT_PLAYER' &&
        pd?.type === 'IMPACT_PLAYER_DECISION' &&
        impactOpts && (
          <section className="rounded-xl border border-purple-400/45 bg-[#120D1F] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-bold tracking-widest text-purple-300">
                  IMPACT PLAYER WINDOW · {pd.teamCode}
                </p>
                <h2 className="mt-0.5 font-display text-2xl font-extrabold text-white">
                  {pd.promptTitle}
                </h2>
                <p className="text-xs text-slate-300">{pd.promptDescription}</p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onSubmitDecision({ type: 'IMPACT_PLAYER_DECISION', skipImpact: true })
                }
                className="rounded-lg border border-white/20 bg-[#050811] px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                Cancel & Resume Match
              </button>
            </div>

            {pendingImpactRec && (
              <div className="border-y border-white/[0.1] py-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-amber-300">
                    Recommended Impact Strategy ({pendingImpactRec.nextInningsRole === 'BAT' ? 'Batting' : 'Bowling'})
                    {pendingImpactRec.usedPrimaryImpactPlayer ? ' · Primary Impact Player' : ''}
                  </p>
                  <p className="text-slate-200">
                    <span className="text-slate-400">Incoming:</span>{' '}
                    <strong className="text-white">{pendingImpactRec.subIn.name}</strong> ({pendingImpactRec.subIn.role})
                    <span className="mx-2 text-slate-600">·</span>
                    <span className="text-slate-400">Outgoing:</span>{' '}
                    <strong className="text-white">{pendingImpactRec.replace.name}</strong> ({pendingImpactRec.replace.role})
                  </p>
                  <p className="text-slate-400">{pendingImpactRec.reason}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelectedImpactSubId(pendingImpactRec.subIn.playerId);
                    setSelectedReplaceId(pendingImpactRec.replace.playerId);
                    setImpactConfirmStep(true);
                  }}
                  className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Select Recommended Swap
                </button>
              </div>
            )}

            {!impactConfirmStep || !activeSubObj || !activeRepObj ? (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                  <div className="space-y-2">
                    <p className="font-semibold text-purple-200">
                      1. Choose Eligible Substitute from Nominated Bench
                    </p>
                    <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                      {impactOpts.eligibleSubs.map((sub: TournamentPlayerRecord) => (
                        <button
                          key={sub.playerId}
                          type="button"
                          onClick={() => {
                            setSelectedImpactSubId(sub.playerId);
                            setSelectedReplaceId('');
                            setImpactConfirmStep(false);
                          }}
                          className={`w-full rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                            selectedImpactSubId === sub.playerId
                              ? 'border-purple-400 bg-purple-500/20 text-white'
                              : 'border-white/10 bg-[#050811] text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {sub.name} {sub.isOverseas ? '(OS)' : '(IND)'}
                            </span>
                            <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                              Bat {getPlayerBattingRating(sub)} / Bowl {getPlayerBowlingRating(sub)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{sub.role}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-purple-200">
                      2. Choose Playing XI Player to Replace
                    </p>
                    <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                      {validReplacePlayers.map((rep: TournamentPlayerRecord) => (
                        <button
                          key={rep.playerId}
                          type="button"
                          disabled={!selectedImpactSubId}
                          onClick={() => setSelectedReplaceId(rep.playerId)}
                          className={`w-full rounded-lg border p-2.5 text-left transition-colors disabled:opacity-45 cursor-pointer ${
                            selectedReplaceId === rep.playerId
                              ? 'border-emerald-400 bg-emerald-500/20 text-white'
                              : 'border-white/10 bg-[#050811] text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {rep.name} {rep.isOverseas ? '(OS)' : '(IND)'}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              Bat {getPlayerBattingRating(rep)} / Bowl {getPlayerBowlingRating(rep)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{rep.role}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy || !selectedImpactSubId || !selectedReplaceId}
                    onClick={() => setImpactConfirmStep(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-purple-400 to-purple-500 px-6 py-2.5 text-xs font-extrabold text-slate-950 disabled:opacity-40 cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Review Substitution</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-purple-400/40 bg-[#050811] p-5 space-y-4">
                <p className="font-mono text-xs font-bold tracking-wider text-purple-300">
                  CONFIRM IMPACT PLAYER SUBSTITUTION
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-emerald-400/35 bg-emerald-500/[0.08] p-3.5">
                    <p className="text-[10px] font-bold tracking-wider text-emerald-300">
                      INCOMING IMPACT PLAYER
                    </p>
                    <p className="mt-1 text-base font-extrabold text-white">
                      {activeSubObj.name} ({activeSubObj.isOverseas ? 'OS' : 'IND'})
                    </p>
                    <p className="mt-0.5 text-slate-300">{activeSubObj.role}</p>
                  </div>
                  <div className="rounded-lg border border-red-400/35 bg-red-500/[0.08] p-3.5">
                    <p className="text-[10px] font-bold tracking-wider text-red-300">
                      REPLACING PLAYING XI PLAYER (OUT FOR MATCH)
                    </p>
                    <p className="mt-1 text-base font-extrabold text-white">
                      {activeRepObj.name} ({activeRepObj.isOverseas ? 'OS' : 'IND'})
                    </p>
                    <p className="mt-0.5 text-slate-300">{activeRepObj.role}</p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                  Projected Overseas Count in XI:{' '}
                  {impactOpts.currentOverseasCount -
                    (activeRepObj.isOverseas ? 1 : 0) +
                    (activeSubObj.isOverseas ? 1 : 0)}{' '}
                  / {impactOpts.maxOverseasInXI}. Once confirmed, {activeRepObj.name} cannot re-enter this match.
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setImpactConfirmStep(false)}
                    className="rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                  >
                    Back to Selection
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void onSubmitDecision({
                        type: 'IMPACT_PLAYER_DECISION',
                        playerId: activeSubObj.playerId,
                        replacePlayerId: activeRepObj.playerId
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-purple-400 to-purple-500 px-6 py-2.5 text-xs font-extrabold text-slate-950 hover:from-purple-300 hover:to-purple-400 disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Confirm Impact Substitution</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

      {/* Crease & Bowler Duel Strip */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-amber-400">Batters at the Crease</span>
            <span className="text-slate-400">{innings.battingFranchise}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { label: 'STRIKER', entry: strikerEntry, player: findBatPlayer(innings.strikerId) },
              {
                label: 'NON-STRIKER',
                entry: nonStrikerEntry,
                player: findBatPlayer(innings.nonStrikerId)
              }
            ].map(({ label, entry, player }) => (
              <div
                key={label}
                className={`rounded-lg border p-3.5 ${
                  label === 'STRIKER'
                    ? 'border-amber-400/35 bg-amber-500/[0.05]'
                    : 'border-white/[0.08] bg-[#050811]'
                }`}
              >
                <p className="text-[10px] font-bold tracking-wider text-slate-400">{label}</p>
                {entry ? (
                  <>
                    <p className="mt-0.5 font-semibold text-white">
                      {entry.name}
                      {label === 'STRIKER' && <span className="ml-1 text-amber-400">*</span>}
                    </p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-amber-400 tabular-nums">
                      {entry.runs}{' '}
                      <span className="text-xs font-normal text-slate-300">
                        ({entry.balls}b · {entry.fours}×4 · {entry.sixes}×6 · SR{' '}
                        {entry.balls > 0 ? ((entry.runs / entry.balls) * 100).toFixed(1) : '0.0'})
                      </span>
                    </p>
                    {player && (
                      <p className="text-[10px] text-slate-400 mt-0.5">{player.battingStyle}</p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">Awaiting next batter...</p>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-sky-400">Current Bowler</span>
            <span className="text-slate-400">{innings.bowlingFranchise}</span>
          </div>
          <div className="rounded-lg border border-sky-400/25 bg-[#050811] p-3.5">
            {bowlerEntry ? (
              <>
                <p className="font-semibold text-white">{bowlerEntry.name}</p>
                <p className="mt-1 font-mono text-lg font-extrabold text-sky-300 tabular-nums">
                  {bowlerEntry.wickets}-{bowlerEntry.runsConceded}{' '}
                  <span className="text-xs font-normal text-slate-300">
                    ({formatOversFromBalls(bowlerEntry.legalBalls)} ov · {bowlerEntry.maidens}M · Econ{' '}
                    {formatRate(bowlerEntry.runsConceded, bowlerEntry.legalBalls)})
                  </span>
                </p>
                {(() => {
                  const bp = findBowlPlayer(bowlerEntry.playerId);
                  return bp ? (
                    <p className="text-[10px] text-slate-400 mt-0.5">{bp.bowlingStyle}</p>
                  ) : null;
                })()}
              </>
            ) : (
              <p className="text-xs text-slate-400">Awaiting bowler selection for the next over.</p>
            )}
          </div>
          {activeImpactRecords.length > 0 && (
            <div className="text-[11px] text-purple-300 space-y-1">
              {activeImpactRecords.map((rec) => (
                <p key={rec.franchiseCode}>
                  <Flame className="inline h-3 w-3 mr-1" />
                  {rec.franchiseCode} Impact Sub: {rec.subInPlayerName} (for {rec.replacedPlayerName})
                </p>
              ))}
            </div>
          )}
        </div>
      </section>

      {activeImpactRecords.length > 0 && (
        <section
          aria-label="Impact Player Substitutions"
          className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-3"
        >
          <div className="flex items-center justify-between text-xs border-b border-white/[0.08] pb-3">
            <span className="font-semibold text-purple-300">Impact Player Substitutions</span>
            <span className="text-slate-400 font-mono tabular-nums">
              {activeImpactRecords.length} activated
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:divide-x divide-white/[0.08] text-xs">
            {activeImpactRecords.map((rec, idx) => {
              const incomingRole =
                rec.subInRole ?? resolveSquadPlayerRole(rec.franchiseCode, rec.subInPlayerId);
              const outgoingRole =
                rec.replacedRole ?? resolveSquadPlayerRole(rec.franchiseCode, rec.replacedPlayerId);
              return (
                <div
                  key={rec.franchiseCode}
                  className={`space-y-2 ${idx > 0 ? 'md:pl-4 pt-3 md:pt-0 border-t md:border-t-0 border-white/[0.08]' : ''}`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-semibold text-white">{rec.franchiseCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rec.inningsNumber === 2 ? '2nd Innings' : '1st Innings'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Over {rec.overText}</span>
                    {rec.usedPrimaryImpactPlayer && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300 font-medium">Primary Impact Player</span>
                      </>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <p className="text-[11px] text-emerald-400">Incoming Player</p>
                      <p className="font-semibold text-white">{rec.subInPlayerName}</p>
                      <p className="text-[11px] text-slate-400">{incomingRole}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-red-300">Outgoing Player</p>
                      <p className="font-semibold text-white">{rec.replacedPlayerName}</p>
                      <p className="text-[11px] text-slate-400">{outgoingRole}</p>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-300">{rec.reason}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tabs: Live Commentary / Full Scorecards / Match Intel */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0B111E] p-1 w-fit">
          {(
            [
              ['COMMENTARY', `Live Commentary (${matchState.commentary.length})`],
              ['SCORECARD', 'Full Batting & Bowling Scorecards'],
              ['CONDITIONS', 'Venue & Match Conditions']
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-md px-4 py-2 text-xs font-bold cursor-pointer transition-colors ${
                tab === key ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'COMMENTARY' && (
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] divide-y divide-white/[0.06] max-h-[520px] overflow-y-auto">
            {[...matchState.commentary].reverse().map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-4 px-5 py-3 text-xs">
                <div className="flex items-start gap-3">
                  <span className="font-mono text-[11px] font-bold text-amber-400 tabular-nums w-10 shrink-0 pt-0.5">
                    {c.overText}
                  </span>
                  <p
                    className={
                      c.eventType === 'WICKET'
                        ? 'font-bold text-red-300'
                        : c.eventType === 'SIX'
                          ? 'font-bold text-amber-300'
                          : c.eventType === 'FOUR'
                            ? 'font-semibold text-emerald-300'
                            : c.eventType === 'MILESTONE' || c.eventType === 'RESULT'
                              ? 'font-bold text-white'
                              : c.eventType === 'OVER_END'
                                ? 'font-semibold text-sky-300'
                                : 'text-slate-300'
                    }
                  >
                    {c.text}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                  {c.scoreText}
                </span>
              </div>
            ))}
          </section>
        )}

        {tab === 'SCORECARD' && (
          <div className="space-y-6">
            {superOverState && superOverState.rounds.length > 0 && (
              <div className="space-y-4">
                <p className="font-mono text-xs font-bold tracking-widest text-amber-300">
                  SUPER OVER SCORECARDS (SEPARATE FROM REGULATION STATS & NRR)
                </p>
                {[...superOverState.rounds].reverse().map((round) => (
                  <div key={round.roundNumber} className="space-y-4">
                    {round.innings[1] && (
                      <InningsCardSection
                        innings={round.innings[1]}
                        season={season}
                        titleOverride={`SO #${round.roundNumber} · ${season.franchises[round.innings[1].battingFranchise].name} (2nd Innings)`}
                      />
                    )}
                    <InningsCardSection
                      innings={round.innings[0]}
                      season={season}
                      titleOverride={`SO #${round.roundNumber} · ${season.franchises[round.innings[0].battingFranchise].name} (1st Innings)`}
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-4">
              {superOverState && superOverState.rounds.length > 0 && (
                <p className="font-mono text-xs font-bold tracking-widest text-slate-400">
                  REGULATION INNINGS SCORECARDS
                </p>
              )}
              {inn2 && <InningsCardSection innings={inn2} season={season} />}
              <InningsCardSection innings={inn1} season={season} />
            </div>
          </div>
        )}

        {tab === 'CONDITIONS' && (
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-2 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-amber-400">
                <Shield className="h-4 w-4" />
                Venue Pitch Intel
              </p>
              <p className="font-display text-2xl font-bold text-white">
                {venue.name}, {venue.city}
              </p>
              <p className="text-slate-300">{venue.pitchBehaviour}</p>
              <p className="font-mono text-slate-400 tabular-nums pt-1">
                Batting {venue.battingFriendliness}/100 · Spin {venue.spinAssistance}/100 · Pace{' '}
                {venue.paceAssistance}/100 · Boundary {venue.boundarySize}
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-2 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-sky-400">
                <Thermometer className="h-4 w-4" />
                Weather & Dew Profile
              </p>
              {conditions.enabled ? (
                <>
                  <p className="text-white font-semibold">
                    Dew Factor: {conditions.dewFactor} · Cloud Cover {conditions.cloudCoverPct}%
                  </p>
                  <p className="font-mono text-slate-300 tabular-nums">
                    Temp {conditions.temperatureC}°C · Humidity {conditions.humidityPct}% · Wind{' '}
                    {conditions.windKph} km/h
                  </p>
                </>
              ) : (
                <p className="text-slate-300">
                  Standard evening floodlight IPL conditions applied ({venue.historicalPattern}).
                </p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
