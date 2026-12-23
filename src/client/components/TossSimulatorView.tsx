import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Coins,
  Edit3,
  ShieldCheck,
  Sparkles,
  Thermometer
} from 'lucide-react';
import { useState } from 'react';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../../data/venues.ts';
import type {
  FranchiseCode,
  SeasonSnapshot,
  TossDecision,
  TournamentFixture
} from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { EditPlayingXIPromptModal } from './MatchReadyView.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface TossSimulatorViewProps {
  season: SeasonSnapshot;
  fixture: TournamentFixture;
  busy: boolean;
  onConductToss: () => Promise<void>;
  onSubmitTossDecision: (decision: TossDecision) => Promise<void>;
  onEditPlayingXI: (franchiseCode?: FranchiseCode) => Promise<void>;
  onProceedToMatchReady: () => void;
  onBackToDashboard: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

export function TossSimulatorView({
  season,
  fixture,
  busy,
  onConductToss,
  onSubmitTossDecision,
  onEditPlayingXI,
  onProceedToMatchReady,
  onBackToDashboard,
  onSaveGame,
  savingPortable = false
}: TossSimulatorViewProps) {
  const [showEditPrompt, setShowEditPrompt] = useState(false);
  const prep = fixture.preparation;
  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const homeInfo = FRANCHISE_BY_CODE[fixture.homeFranchise];
  const awayInfo = FRANCHISE_BY_CODE[fixture.awayFranchise];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  const conditions = season.auctionConfig.simulatedConditions;

  const findCaptainName = (team: typeof homeTeam, capId?: string) =>
    team.squad.find((p) => p.playerId === capId)?.name ?? 'TBD Captain';

  const homeCaptain = findCaptainName(homeTeam, prep?.homeSelection.captainId);
  const awayCaptain = findCaptainName(awayTeam, prep?.awaySelection.captainId);

  const tossWinner = prep?.tossWinner ?? null;
  const tossDecision = prep?.tossDecision ?? null;
  const controlledCode =
    prep?.controlMode === 'AI_SIMULATE_BOTH'
      ? null
      : prep?.controlledFranchise ??
        (homeTeam.isHuman ? homeTeam.code : awayTeam.isHuman ? awayTeam.code : null);
  const effectiveSettings =
    prep?.controlSettingsOverride ?? season.tournamentConfig.controlSettings;
  const userIsWinner = Boolean(controlledCode && tossWinner === controlledCode);
  const waitingForHumanDecision =
    Boolean(tossWinner) &&
    userIsWinner &&
    !tossDecision &&
    !effectiveSettings.fullAutoMatch;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            MATCH #{fixture.matchNumber} · MATCHDAY {fixture.matchday} · OFFICIAL COIN TOSS
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Toss Simulator — {fixture.homeFranchise} vs {fixture.awayFranchise}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {venue.name}, {venue.city} · {fixture.scheduledDate}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowEditPrompt(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Playing XI
          </button>
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </button>
        </div>
      </header>

      {/* Captains Face-Off Card */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-6">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3 items-center">
          {/* Home Captain */}
          <div className="flex items-center gap-4">
            <FranchiseEmblem code={fixture.homeFranchise} size="lg" />
            <div>
              <p className="text-[11px] font-semibold text-slate-400">
                Home Franchise {controlledCode === fixture.homeFranchise && <span className="text-amber-400">· YOU</span>}
              </p>
              <p className="font-display text-2xl font-extrabold text-white">{homeInfo.name}</p>
              <p className="text-xs text-amber-300 font-medium">Captain: {homeCaptain}</p>
            </div>
          </div>

          {/* Center Coin Status */}
          <div className="flex flex-col items-center justify-center text-center py-2">
            <div
              className={`h-20 w-20 rounded-full border-2 flex flex-col items-center justify-center font-display font-extrabold shadow-lg ${
                tossWinner
                  ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                  : 'border-white/20 bg-[#050811] text-slate-300'
              }`}
            >
              <Coins className="h-6 w-6 mb-0.5 text-amber-400" />
              <span className="text-xs tracking-widest">
                {prep?.tossCoinFace ?? '50 / 50'}
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              {prep?.tossCaller
                ? `${prep.tossCaller} called · Fair cryptographic coin flip`
                : 'Confirmed XIs locked · Ready for official coin spin'}
            </p>
          </div>

          {/* Away Captain */}
          <div className="flex items-center justify-end gap-4 text-right">
            <div>
              <p className="text-[11px] font-semibold text-slate-400">
                Away Franchise {controlledCode === fixture.awayFranchise && <span className="text-amber-400">· YOU</span>}
              </p>
              <p className="font-display text-2xl font-extrabold text-white">{awayInfo.name}</p>
              <p className="text-xs text-amber-300 font-medium">Captain: {awayCaptain}</p>
            </div>
            <FranchiseEmblem code={fixture.awayFranchise} size="lg" />
          </div>
        </div>

        {/* Venue Pitch & Weather Strip */}
        <div className="grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-5 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-white/[0.06] bg-[#050811] p-4 space-y-1">
            <p className="font-semibold text-amber-400">Pitch & Ground Intel</p>
            <p className="text-slate-200">{venue.pitchBehaviour}</p>
            <p className="font-mono text-[11px] text-slate-400 tabular-nums pt-1">
              Avg 1st Inn {venue.avgFirstInningsScore} · Bat {venue.battingFriendliness}/100 · Spin{' '}
              {venue.spinAssistance}/100 · Pace {venue.paceAssistance}/100 · Boundary {venue.boundarySize}
            </p>
          </div>

          <div className="rounded-lg border border-white/[0.06] bg-[#050811] p-4 space-y-1">
            <p className="flex items-center gap-1.5 font-semibold text-sky-400">
              <Thermometer className="h-3.5 w-3.5" />
              Match Conditions
            </p>
            {conditions.enabled ? (
              <>
                <p className="text-slate-200">
                  Dew Factor: <strong className="text-white">{conditions.dewFactor}</strong> · Cloud Cover{' '}
                  <span className="font-mono tabular-nums">{conditions.cloudCoverPct}%</span>
                </p>
                <p className="font-mono text-[11px] text-slate-400 tabular-nums pt-1">
                  {conditions.temperatureC}°C · Humidity {conditions.humidityPct}% · Wind {conditions.windKph} km/h
                </p>
              </>
            ) : (
              <>
                <p className="text-slate-200">Standard evening floodlight IPL fixture conditions.</p>
                <p className="text-[11px] text-slate-400 pt-1">{venue.historicalPattern}</p>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Toss Execution / Decision Stage */}
      {!tossWinner && (
        <section className="rounded-xl border border-amber-400/25 bg-[#0B111E] p-8 text-center space-y-4">
          <Sparkles className="mx-auto h-7 w-7 text-amber-400" />
          <h2 className="font-display text-3xl font-extrabold text-white">
            Captains at the Pitch Center
          </h2>
          <p className="mx-auto max-w-xl text-sm text-slate-300">
            Both Playing XIs are verified. Conduct the unbiased 50/50 coin toss to determine which captain calls bat or bowl first.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConductToss()}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-8 py-3.5 text-sm font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
          >
            <Coins className="h-4 w-4" />
            <span>{busy ? 'Flipping Coin...' : 'Flip the Toss Coin'}</span>
          </button>
        </section>
      )}

      {waitingForHumanDecision && (
        <section className="rounded-xl border border-emerald-400/40 bg-emerald-500/[0.08] p-8 text-center space-y-5">
          <p className="font-mono text-xs font-bold tracking-widest text-emerald-300">
            COIN RESULT: {prep?.tossCoinFace} · {controlledCode} CALL CORRECT
          </p>
          <h2 className="font-display text-4xl font-extrabold text-white">
            YOU WON THE TOSS!
          </h2>
          <p className="mx-auto max-w-xl text-sm text-slate-200">
            Captain <strong>{tossWinner === fixture.homeFranchise ? homeCaptain : awayCaptain}</strong>,
            inspect the {venue.city} surface and choose whether {controlledCode ? FRANCHISE_BY_CODE[controlledCode].name : 'your team'} will bat or bowl first.
          </p>

          <div className="flex flex-wrap justify-center gap-4 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSubmitTossDecision('BAT')}
              className="min-w-[200px] rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-7 py-4 text-sm font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
            >
              1. BAT FIRST
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSubmitTossDecision('BOWL')}
              className="min-w-[200px] rounded-xl border border-emerald-400/50 bg-[#0B111E] px-7 py-4 text-sm font-extrabold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
            >
              2. BOWL FIRST
            </button>
          </div>
        </section>
      )}

      {tossWinner && tossDecision && (
        <section className="rounded-xl border border-emerald-400/35 bg-[#0B111E] p-7 space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <FranchiseEmblem code={tossWinner} size="md" />
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  Toss Completed · Coin: {prep?.tossCoinFace}
                </p>
                <h2 className="font-display text-3xl font-extrabold text-white">
                  {FRANCHISE_BY_CODE[tossWinner].name} Won the Toss & Elected to{' '}
                  <span className="text-amber-400">
                    {tossDecision === 'BAT' ? 'BAT FIRST' : 'BOWL FIRST'}
                  </span>
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onProceedToMatchReady}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap cursor-pointer"
            >
              <span>Open Match Ready Sheet</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {prep?.tossReasoning && (
            <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.08] bg-[#050811] p-4 text-xs text-slate-200">
              <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <p>{prep.tossReasoning}</p>
            </div>
          )}
        </section>
      )}

      <EditPlayingXIPromptModal
        open={showEditPrompt}
        season={season}
        fixture={fixture}
        busy={busy}
        onSelectFranchise={(code) => {
          setShowEditPrompt(false);
          void onEditPlayingXI(code);
        }}
        onClose={() => setShowEditPrompt(false)}
      />
    </div>
  );
}
