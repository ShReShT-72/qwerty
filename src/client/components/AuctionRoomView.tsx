import {
  FastForward,
  Info,
  Pause,
  Play,
  Save,
  SkipForward,
  Users,
  Volume2,
  VolumeX
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuctionState, FranchiseCode } from '../../shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { VENUE_BY_ID } from '../../data/venues.ts';
import {
  canFranchiseBid,
  formatLakhs,
  getBidIncrementLakhs,
  getNextBidAmountLakhs
} from '../../engine/rules.ts';
import { api } from '../api.ts';
import { soundFX } from '../soundEffects.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { PlayerDetailModal } from './PlayerDetailModal.tsx';
import { SquadDrawerModal } from './SquadDrawerModal.tsx';
import { AuctionPlayerPoolView } from './AuctionPlayerPoolView.tsx';

interface AuctionRoomViewProps {
  auctionState: AuctionState;
  onStateChange: (next: AuctionState) => void;
  onViewResults: () => void;
  onContinueToSquadReview?: () => void;
  onDeleteAuction: () => void;
}

function formatCountdownSeconds(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds * 10) / 10);
  return Number.isInteger(clamped) ? String(clamped) : clamped.toFixed(1);
}

export function AuctionRoomView({
  auctionState,
  onStateChange,
  onViewResults,
  onContinueToSquadReview,
  onDeleteAuction
}: AuctionRoomViewProps) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(() => soundFX.isEnabled());
  const [showPlayerModal, setShowPlayerModal] = useState(false);
  const [showPlayerPoolModal, setShowPlayerPoolModal] = useState(false);
  const [squadModalTeam, setSquadModalTeam] = useState<FranchiseCode | null>(null);

  const stateRef = useRef(auctionState);
  stateRef.current = auctionState;

  const applyAuthoritativeState = useCallback(
    (next: AuctionState) => {
      const current = stateRef.current;
      if (next.id === current.id) {
        const nextVer = next.stateVersion ?? 0;
        const currVer = current.stateVersion ?? 0;
        if (nextVer > 0 && currVer > 0) {
          if (nextVer < currVer) {
            return;
          }
        } else if (
          new Date(next.updatedAt).getTime() < new Date(current.updatedAt).getTime()
        ) {
          return;
        }
      }
      stateRef.current = next;
      onStateChange(next);
    },
    [onStateChange]
  );

  const prevBidRef = useRef({
    lot: auctionState.lotNumber,
    bid: auctionState.currentBidLakhs,
    hasBid: auctionState.hasActiveBid,
    phase: auctionState.phase
  });

  // Play audio cues on state transitions
  useEffect(() => {
    const prev = prevBidRef.current;
    if (
      auctionState.lotNumber === prev.lot &&
      auctionState.hasActiveBid &&
      (auctionState.currentBidLakhs > prev.bid || !prev.hasBid)
    ) {
      soundFX.bidPlaced(auctionState.highestBidder === auctionState.config.userFranchise);
    }
    if (auctionState.phase === 'SOLD' && prev.phase !== 'SOLD') {
      soundFX.gavelSold();
    } else if (auctionState.phase === 'UNSOLD' && prev.phase !== 'UNSOLD') {
      soundFX.gavelUnsold();
    }
    prevBidRef.current = {
      lot: auctionState.lotNumber,
      bid: auctionState.currentBidLakhs,
      hasBid: auctionState.hasActiveBid,
      phase: auctionState.phase
    };
  }, [auctionState]);

  // Automatic server-authoritative auction tick loop
  useEffect(() => {
    const speedMs =
      auctionState.config.speed === 'FAST'
        ? 600
        : auctionState.config.speed === 'RELAXED'
          ? 1250
          : 900;

    let cancelled = false;
    let inFlight = false;

    const timer = window.setInterval(async () => {
      const current = stateRef.current;
      if (cancelled || inFlight) return;
      if (current.phase === 'PAUSED' || current.phase === 'COMPLETED') return;

      inFlight = true;
      try {
        if (current.phase === 'SOLD' || current.phase === 'UNSOLD') {
          return;
        }
        const res = await api.tickAuction(current.id);
        if (!cancelled) {
          applyAuthoritativeState(res.state);
        }
      } catch {
        // Ignore transient network errors during background tick
      } finally {
        inFlight = false;
      }
    }, speedMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    auctionState.id,
    auctionState.config.speed,
    auctionState.lotNumber,
    auctionState.currentBidLakhs,
    auctionState.hasActiveBid,
    applyAuthoritativeState
  ]);

  // Auto-advance after SOLD / UNSOLD announcement
  useEffect(() => {
    if (auctionState.phase !== 'SOLD' && auctionState.phase !== 'UNSOLD') return;
    const delay = auctionState.config.speed === 'FAST' ? 1200 : 2100;
    const timeout = window.setTimeout(async () => {
      try {
        const res = await api.nextLot(auctionState.id);
        applyAuthoritativeState(res.state);
      } catch {
        // User can also click Next manually
      }
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [auctionState.phase, auctionState.lotNumber, auctionState.id, auctionState.config.speed, applyAuthoritativeState]);

  const userFranchise = auctionState.franchises[auctionState.config.userFranchise];
  const userInfo = FRANCHISE_BY_CODE[auctionState.config.userFranchise];
  const player = auctionState.currentPlayer;
  const activeVenue = VENUE_BY_ID[auctionState.config.activeVenueId];

  const nextBidLakhs = player
    ? getNextBidAmountLakhs(
        auctionState.currentBidLakhs,
        player.eligibility.basePriceLakhs,
        auctionState.hasActiveBid
      )
    : 0;

  const incrementLakhs = player
    ? auctionState.hasActiveBid
      ? getBidIncrementLakhs(auctionState.currentBidLakhs)
      : 0
    : 0;

  const bidCheck =
    player && userFranchise
      ? canFranchiseBid(
          userFranchise,
          nextBidLakhs,
          player,
          auctionState.config,
          auctionState.highestBidder
        )
      : { allowed: false, reason: 'No active player.' };

  const isBiddingStage =
    auctionState.phase === 'INTRO' ||
    auctionState.phase === 'BIDDING' ||
    auctionState.phase === 'GOING_ONCE' ||
    auctionState.phase === 'GOING_TWICE';

  const handlePlaceBid = async () => {
    if (busy || !player) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.placeBid(auctionState.id, {
        expectedLotNumber: auctionState.lotNumber,
        expectedPlayerId: player.id,
        bidAmountLakhs: nextBidLakhs
      });
      applyAuthoritativeState(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bid rejected.');
    } finally {
      setBusy(false);
    }
  };

  const handlePassWithdraw = async (mode: 'PASS' | 'WITHDRAW') => {
    if (busy) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.passOrWithdraw(auctionState.id, mode);
      applyAuthoritativeState(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveLot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.resolveLot(auctionState.id);
      applyAuthoritativeState(res.state);
    } finally {
      setBusy(false);
    }
  };

  const handleNextLot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.nextLot(auctionState.id);
      applyAuthoritativeState(res.state);
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async () => {
    const res = await api.togglePause(auctionState.id);
    applyAuthoritativeState(res.state);
  };

  const handleSave = async () => {
    try {
      const res = await api.saveAuction(auctionState.id);
      applyAuthoritativeState(res.state);
      setSaveToast('Saved');
      setTimeout(() => setSaveToast(null), 2200);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleAccelerate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.accelerateAuction(auctionState.id);
      applyAuthoritativeState(res.state);
      if (onContinueToSquadReview) {
        onContinueToSquadReview();
      } else {
        onViewResults();
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    soundFX.setEnabled(next);
    setSoundOn(next);
  };

  const remainingPlayersCount = Math.max(
    0,
    auctionState.queuePlayerIds.length - auctionState.currentPlayerIndex - (player ? 0 : 1)
  );

  const countdownPct =
    auctionState.maxCountdownSeconds > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round((auctionState.countdownSeconds / auctionState.maxCountdownSeconds) * 100)
          )
        )
      : 0;

  if (auctionState.phase === 'COMPLETED') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <p className="text-xs font-semibold tracking-widest text-emerald-400">
          Mega Auction Complete
        </p>
        <h1 className="mt-2 font-display text-5xl font-extrabold text-white">
          All Ten Franchise Squads Complete
        </h1>
        <p className="mt-3 text-sm text-slate-300">
          All auction sets have concluded. Review all ten squads, verify rule readiness, and carry your exact teams directly into the IPL Tournament.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {onContinueToSquadReview && (
            <button
              type="button"
              onClick={onContinueToSquadReview}
              className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-7 py-3.5 text-sm font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 cursor-pointer"
            >
              Review Squads & Start Tournament
            </button>
          )}
          <button
            type="button"
            onClick={onViewResults}
            className="rounded-lg border border-white/20 bg-[#0B111E] px-6 py-3.5 text-sm font-semibold text-white hover:bg-white/10 cursor-pointer"
          >
            Open Auction Results Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-5 pb-24 sm:px-6 lg:pb-8 space-y-5">
      {/* TOP BROADCAST CONTROL STRIP */}
      <section className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#0B111E] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-amber-400">
              {player ? `${player.eligibility.auctionSet} Set` : 'Finalizing'}
            </span>
            <span>·</span>
            <span className="tabular-nums">
              Lot <span className="font-mono font-semibold text-white">{auctionState.lotNumber}</span> /{' '}
              <span className="font-mono">{auctionState.queuePlayerIds.length}</span>
            </span>
            <span>·</span>
            <span className="tabular-nums">
              Remaining <span className="font-mono font-semibold text-white">{remainingPlayersCount}</span>
            </span>
            {activeVenue && (
              <>
                <span>·</span>
                <span className="hidden sm:inline">{activeVenue.city}</span>
              </>
            )}
          </div>
          <h1 className="mt-0.5 font-display text-2xl font-extrabold text-white sm:text-3xl">
            {auctionState.config.auctionName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2.5 rounded-lg border border-white/[0.1] bg-[#050811] px-3.5 py-2 text-xs">
            <span className="text-slate-400">Hammer Clock</span>
            <span
              className={`font-mono text-base font-extrabold tabular-nums ${
                auctionState.countdownSeconds <= 2
                  ? 'text-red-400'
                  : auctionState.countdownSeconds <= 4
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              {auctionState.phase === 'PAUSED'
                ? 'PAUSED'
                : auctionState.phase === 'SOLD'
                  ? 'SOLD'
                  : auctionState.phase === 'UNSOLD'
                    ? 'UNSOLD'
                    : `${formatCountdownSeconds(auctionState.countdownSeconds)}s`}
            </span>
          </div>

          <button
            type="button"
            onClick={handleTogglePause}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {auctionState.phase === 'PAUSED' ? (
              <>
                <Play className="h-3.5 w-3.5 text-emerald-400" />
                Resume
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5 text-amber-400" />
                Pause
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundOn ? 'Mute sound effects' : 'Enable sound effects'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {soundOn ? <Volume2 className="h-3.5 w-3.5 text-amber-400" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{soundOn ? 'Audio' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5 text-amber-400" />
            <span>{saveToast ?? 'Save'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleAccelerate}
            title="Auto-complete remaining lots with AI"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FastForward className="h-3.5 w-3.5" />
            <span>Sim Rest</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPlayerPoolModal(true)}
            title="Browse complete auction player pool and live statuses"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Users className="h-3.5 w-3.5" />
            <span>View Player Pool</span>
          </button>
        </div>
      </section>

      {/* MAIN 3-COLUMN BROADCAST DESK */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* LEFT RAIL: All 10 Franchises Purse Table */}
        <aside className="order-3 lg:order-1 lg:col-span-3 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
            <h2 className="text-xs font-semibold text-white">League Purses</h2>
            <span className="text-[11px] text-slate-400">Select to inspect squad</span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {FRANCHISES.map((info) => {
              const f = auctionState.franchises[info.code];
              const isLeading = auctionState.highestBidder === info.code;
              const aiEval = auctionState.aiEvaluationsForLot[info.code];
              return (
                <button
                  key={info.code}
                  type="button"
                  onClick={() => setSquadModalTeam(info.code)}
                  className={`w-full px-4 py-2.5 text-left transition-colors cursor-pointer ${
                    isLeading
                      ? 'bg-emerald-500/12'
                      : f.isHuman
                        ? 'bg-amber-500/[0.06] hover:bg-amber-500/12'
                        : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-3 w-1 rounded-xs shrink-0"
                        style={{ backgroundColor: info.primaryColor }}
                      />
                      <span className="font-display text-base font-bold text-white">
                        {info.code}
                      </span>
                      {f.isHuman && (
                        <span className="text-[10px] font-bold text-amber-400">YOU</span>
                      )}
                      {isLeading && (
                        <span className="text-[10px] font-bold text-emerald-400">LEADING</span>
                      )}
                      {!isLeading && f.withdrawnCurrentLot && (
                        <span className="text-[10px] text-slate-500">Out</span>
                      )}
                    </div>
                    <span className="font-mono text-xs font-bold text-white tabular-nums">
                      {formatLakhs(f.purseRemainingLakhs)}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>
                      {f.squad.length}/{auctionState.config.maxSquadSize} Squad · {f.analysis.overseasCount}/{auctionState.config.maxOverseas} OS
                    </span>
                    <span className="truncate max-w-[100px] text-right text-slate-500">
                      {!f.isHuman && aiEval ? aiEval.action : f.isHuman ? 'Controlled' : ''}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* CENTER BROADCAST PODIUM: Spotlight + Live Bid Board + Primary Bid Controls */}
        <section className="order-1 lg:order-2 lg:col-span-6 space-y-4">
          {player && (
            <div className="overflow-hidden rounded-xl border border-white/[0.12] bg-[#0B111E]">
              {/* Top Hammer Countdown Line */}
              <div className="h-1.5 w-full bg-[#050811]">
                <div
                  className={`h-full transition-all duration-300 ${
                    auctionState.phase === 'SOLD'
                      ? 'bg-emerald-400'
                      : auctionState.phase === 'UNSOLD'
                        ? 'bg-red-500'
                        : auctionState.countdownSeconds <= 2
                          ? 'bg-red-400'
                          : 'bg-amber-400'
                  }`}
                  style={{
                    width:
                      auctionState.phase === 'SOLD' || auctionState.phase === 'UNSOLD'
                        ? '100%'
                        : `${countdownPct}%`
                  }}
                />
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                {/* Player Spotlight Header */}
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  <PlayerAvatar
                    name={player.name}
                    role={player.role}
                    nationality={player.nationality}
                    isOverseas={player.isOverseas}
                    dataOrigin={player.dataOrigin}
                    priorFranchise={player.eligibility.priorFranchise}
                    size="lg"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-amber-400">
                        {player.dataOrigin === 'VERIFIED_PROFILE'
                          ? 'Verified Profile'
                          : player.dataOrigin === 'CATALOG_ENTRY'
                            ? 'Auction Pool Entry'
                            : 'Demo Prospect'}
                      </span>
                      <span>·</span>
                      <span>{player.eligibility.cappedStatus}</span>
                      <span>·</span>
                      <span>{player.isOverseas ? 'Overseas' : 'Indian'}</span>
                      <span>·</span>
                      <span className="text-slate-300">
                        Cap <span className="font-mono tabular-nums">{formatLakhs(player.salaryCapLakhs)}</span>
                      </span>
                      {player.iccT20Rank !== null && (
                        <>
                          <span>·</span>
                          <span className="text-emerald-300 font-semibold">
                            ICC #{player.iccT20Rank} {player.iccT20Category}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-1.5 font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                      {player.name}
                    </h2>

                    <p className="mt-1.5 text-sm font-semibold text-slate-200">
                      {player.role} · {player.nationality}
                    </p>

                    <p className="mt-1 text-xs text-slate-400">
                      {player.battingStyle} · {player.bowlingStyle} · {player.nationalTeamStatus} · Last Yr{' '}
                      <span className="font-mono text-slate-200 tabular-nums">{player.lastYearForm}</span> · Recent{' '}
                      <span className="font-mono text-slate-200 tabular-nums">{player.attributes.recentForm}</span>
                    </p>

                    <p className="mt-2.5 text-xs font-medium text-amber-200/80">
                      {player.tacticalTags.join(' · ')}
                    </p>
                  </div>
                </div>

                {/* 4-Metric Hairline Stat Strip */}
                <div className="grid grid-cols-2 divide-y divide-white/[0.08] border-y border-white/[0.08] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  <div className="py-3 sm:pr-4">
                    <p className="text-[11px] text-slate-400">Matches</p>
                    <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                      {player.stats.matches ?? 'Unavailable'}
                    </p>
                  </div>
                  {player.role === 'Fast Bowler' || player.role === 'Spin Bowler' ? (
                    <>
                      <div className="py-3 sm:px-4">
                        <p className="text-[11px] text-slate-400">Wickets</p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                          {player.stats.wickets ?? 'Unavailable'}
                        </p>
                      </div>
                      <div className="py-3 sm:px-4">
                        <p className="text-[11px] text-slate-400">Economy</p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                          {player.stats.economy ?? 'Unavailable'}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="py-3 sm:px-4">
                        <p className="text-[11px] text-slate-400">Runs</p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                          {player.stats.runs ?? 'Unavailable'}
                        </p>
                      </div>
                      <div className="py-3 sm:px-4">
                        <p className="text-[11px] text-slate-400">Strike Rate</p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                          {player.stats.strikeRate ?? 'Unavailable'}
                        </p>
                      </div>
                    </>
                  )}
                  <div className="py-3 sm:pl-4">
                    <p className="text-[11px] text-slate-400">Est. Fair Value</p>
                    <p className="mt-0.5 font-mono text-lg font-bold text-emerald-400 tabular-nums">
                      {formatLakhs(player.fairMarketValueLakhs)}
                    </p>
                  </div>
                </div>

                {/* GRAND LIVE BID BOARD */}
                <div className="grid grid-cols-1 divide-y divide-white/[0.08] rounded-xl border border-amber-500/25 bg-[#050811] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                  <div className="p-4">
                    <p className="text-xs text-slate-400">Base Price</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                      {formatLakhs(player.eligibility.basePriceLakhs)}
                    </p>
                  </div>

                  <div className="bg-amber-500/[0.06] p-4">
                    <p className="text-xs font-semibold text-amber-300">
                      {auctionState.hasActiveBid ? 'Current Highest Bid' : 'Opening Bid Required'}
                    </p>
                    <p className="mt-1 font-mono text-3xl font-extrabold text-amber-400 sm:text-4xl tabular-nums">
                      {formatLakhs(auctionState.currentBidLakhs)}
                    </p>
                  </div>

                  <div className="p-4">
                    <p className="text-xs text-slate-400">Leading Franchise</p>
                    {auctionState.highestBidder ? (
                      <div className="mt-1.5 flex items-center gap-2.5">
                        <span
                          className="h-3.5 w-3.5 rounded-xs shrink-0"
                          style={{
                            backgroundColor:
                              FRANCHISE_BY_CODE[auctionState.highestBidder].primaryColor
                          }}
                        />
                        <span className="font-display text-3xl font-extrabold text-white">
                          {auctionState.highestBidder}
                        </span>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm font-medium text-slate-500">Awaiting opening bid</p>
                    )}
                  </div>
                </div>

                {/* Hammer Announcements */}
                {(auctionState.phase === 'SOLD' || auctionState.phase === 'UNSOLD') && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                      auctionState.phase === 'SOLD'
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100'
                        : 'border-red-400/40 bg-red-500/10 text-red-100'
                    }`}
                  >
                    <div>
                      <p className="font-display text-2xl font-extrabold">
                        {auctionState.phase === 'SOLD'
                          ? `SOLD TO ${auctionState.highestBidder} FOR ${formatLakhs(auctionState.currentBidLakhs)}`
                          : `UNSOLD — ${player.name}`}
                      </p>
                      <p className="text-xs opacity-85">Advancing to next player lot automatically...</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleNextLot}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-bold text-slate-950 hover:bg-slate-200 cursor-pointer"
                    >
                      <span>Next Player</span>
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {(auctionState.phase === 'GOING_ONCE' || auctionState.phase === 'GOING_TWICE') && (
                  <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-center text-xs font-bold tracking-wide text-amber-300">
                    {auctionState.phase === 'GOING_ONCE'
                      ? 'GOING ONCE... Place a bid before the hammer falls'
                      : 'GOING TWICE... Final call!'}
                  </div>
                )}

                {/* PRIMARY BIDDING COMMAND DOCK (Centered right beneath Bid Board) */}
                <div className="space-y-3 border-t border-white/[0.08] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-300">
                      Controlling <strong className="text-white">{userInfo.name} ({userInfo.code})</strong>
                    </span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      Purse Available:{' '}
                      <strong className="text-amber-400">
                        {formatLakhs(userFranchise.purseRemainingLakhs)}
                      </strong>
                    </span>
                  </div>

                  {errorMsg && (
                    <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={!isBiddingStage || !bidCheck.allowed || busy}
                    onClick={handlePlaceBid}
                    className="w-full rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-4 text-base font-extrabold tracking-wide text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:cursor-not-allowed disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 transition-all cursor-pointer"
                  >
                    {auctionState.highestBidder === userInfo.code
                      ? 'Holding Highest Bid'
                      : !bidCheck.allowed
                        ? 'Cannot Bid on Current Lot'
                        : auctionState.hasActiveBid
                          ? `Place Bid ${formatLakhs(nextBidLakhs)} (+${formatLakhs(incrementLakhs)})`
                          : `Open Bid at ${formatLakhs(nextBidLakhs)}`}
                  </button>

                  {!bidCheck.allowed && isBiddingStage && auctionState.highestBidder !== userInfo.code && (
                    <p className="text-[11px] text-slate-400">{bidCheck.reason}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={!isBiddingStage || auctionState.highestBidder === userInfo.code || busy}
                      onClick={() => handlePassWithdraw('PASS')}
                      className="flex-1 min-w-[90px] rounded-lg border border-white/15 bg-[#101829] px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                    >
                      Pass
                    </button>
                    <button
                      type="button"
                      disabled={!isBiddingStage || auctionState.highestBidder === userInfo.code || busy}
                      onClick={() => handlePassWithdraw('WITHDRAW')}
                      className="flex-1 min-w-[90px] rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
                    >
                      Withdraw
                    </button>
                    {(userFranchise.passedCurrentLot || userFranchise.withdrawnCurrentLot) &&
                      isBiddingStage && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleResolveLot}
                          className="flex-1 min-w-[130px] rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                        >
                          Fast-Resolve Lot
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => setShowPlayerModal(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#050811] px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Info className="h-3.5 w-3.5 text-amber-400" />
                      Scouting Report
                    </button>
                  </div>
                </div>

                {/* Live AI Table Reasoning */}
                <div className="border-t border-white/[0.08] pt-4">
                  <p className="text-xs font-semibold text-white">AI Franchise Reasoning (Live Lot)</p>
                  <div className="mt-2.5 grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2 text-xs">
                    {FRANCHISES.filter((f) => !auctionState.franchises[f.code].isHuman)
                      .slice(0, 6)
                      .map((f) => {
                        const ev = auctionState.aiEvaluationsForLot[f.code];
                        return (
                          <div key={f.code} className="truncate text-slate-300">
                            <span className="font-semibold text-white">{f.code}:</span>{' '}
                            <span className="text-slate-400">
                              {ev ? ev.reason : 'Evaluating player profile...'}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT RAIL: Your Franchise Summary + Live Activity Tape */}
        <aside className="order-2 lg:order-3 lg:col-span-3 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
              <div>
                <p className="text-xs text-slate-400">Your War Room</p>
                <p className="font-display text-2xl font-extrabold text-white">
                  {userInfo.name}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-400">Balance</p>
                <p className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {userFranchise.analysis.balanceScore}/100
                </p>
              </div>
            </div>

            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">Available Purse</span>
              <span className="font-mono text-2xl font-extrabold text-amber-400 tabular-nums">
                {formatLakhs(userFranchise.purseRemainingLakhs)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-white/[0.08] py-3.5 text-xs text-slate-300">
              <div className="flex justify-between">
                <span>Squad</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {userFranchise.squad.length}/{auctionState.config.maxSquadSize}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Overseas</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {userFranchise.analysis.overseasCount}/{auctionState.config.maxOverseas}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Openers</span>
                <span className="font-mono text-white tabular-nums">{userFranchise.analysis.openers}</span>
              </div>
              <div className="flex justify-between">
                <span>Middle</span>
                <span className="font-mono text-white tabular-nums">{userFranchise.analysis.middleOrder}</span>
              </div>
              <div className="flex justify-between">
                <span>Finishers</span>
                <span className="font-mono text-white tabular-nums">{userFranchise.analysis.finishers}</span>
              </div>
              <div className="flex justify-between">
                <span>Keepers</span>
                <span className="font-mono text-white tabular-nums">{userFranchise.analysis.wicketkeepers}</span>
              </div>
              <div className="flex justify-between">
                <span>Pace / Death</span>
                <span className="font-mono text-white tabular-nums">
                  {userFranchise.analysis.paceBowlers} / {userFranchise.analysis.deathBowlers}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Spinners</span>
                <span className="font-mono text-white tabular-nums">{userFranchise.analysis.spinBowlers}</span>
              </div>
            </div>

            {userFranchise.analysis.weaknesses.length > 0 && (
              <div className="text-xs">
                <p className="font-semibold text-amber-400">Priority Squad Needs</p>
                <ul className="mt-1 space-y-1 text-slate-400">
                  {userFranchise.analysis.weaknesses.slice(0, 3).map((w) => (
                    <li key={w}>· {w}</li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={() => setSquadModalTeam(userInfo.code)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#101829] px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              <Users className="h-3.5 w-3.5 text-amber-400" />
              View Full Squad ({userFranchise.squad.length})
            </button>
          </div>

          {/* Live Activity Feed */}
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <h2 className="text-xs font-semibold text-white">Live Auction Feed</h2>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {auctionState.soldPlayers.length} Sold · {auctionState.unsoldPlayerIds.length} Unsold
              </span>
            </div>

            <div className="max-h-72 divide-y divide-white/[0.05] overflow-y-auto text-xs">
              {auctionState.activityFeed.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start justify-between gap-2.5 px-4 py-2.5"
                >
                  <span
                    className={`leading-snug font-medium ${
                      entry.type === 'SOLD'
                        ? 'text-emerald-400'
                        : entry.type === 'UNSOLD'
                          ? 'text-red-400'
                          : entry.type === 'BID'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                    }`}
                  >
                    {entry.message}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0 tabular-nums">
                    #{entry.lotNumber}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Compact Thumb-Friendly Bid Bar (<= 15% mobile viewport height) */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-2 border-t border-white/15 bg-[#050811]/95 px-3 py-2.5 backdrop-blur-md lg:hidden">
        <button
          type="button"
          disabled={!isBiddingStage || auctionState.highestBidder === userInfo.code || busy}
          onClick={() => handlePassWithdraw('PASS')}
          className="rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2.5 text-xs font-semibold text-slate-200 disabled:opacity-40"
        >
          Pass
        </button>

        <button
          type="button"
          disabled={!isBiddingStage || !bidCheck.allowed || busy}
          onClick={handlePlaceBid}
          className="flex-1 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500"
        >
          {auctionState.highestBidder === userInfo.code
            ? 'Highest Bid'
            : !bidCheck.allowed
              ? 'Bid Locked'
              : `Bid ${formatLakhs(nextBidLakhs)}`}
        </button>

        <button
          type="button"
          onClick={() => setSquadModalTeam(userInfo.code)}
          className="rounded-lg border border-white/15 bg-[#101829] px-3 py-2.5 text-xs font-semibold text-white"
        >
          Squad ({userFranchise.squad.length})
        </button>
      </div>

      {/* Modals */}
      {showPlayerModal && (
        <PlayerDetailModal player={player} onClose={() => setShowPlayerModal(false)} />
      )}
      {squadModalTeam && (
        <SquadDrawerModal
          state={auctionState}
          initialFranchise={squadModalTeam}
          onClose={() => setSquadModalTeam(null)}
        />
      )}
      {showPlayerPoolModal && (
        <div className="fixed inset-0 z-50 bg-[#050811]/95 overflow-y-auto">
          <AuctionPlayerPoolView
            auctionState={auctionState}
            onBack={() => setShowPlayerPoolModal(false)}
          />
        </div>
      )}
    </div>
  );
}
