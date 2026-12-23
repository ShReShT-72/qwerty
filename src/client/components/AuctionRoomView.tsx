import {
  ArrowRight,
  FastForward,
  Info,
  Loader2,
  Pause,
  Play,
  Save,
  SkipForward,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuctionSimulationMode, AuctionState, FranchiseCode } from '../../shared/types.ts';
import { FRANCHISES, FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { VENUE_BY_ID } from '../../data/venues.ts';
import {
  canFranchiseBid,
  formatLakhs,
  getBidIncrementLakhs,
  getNextBidAmountLakhs
} from '../../engine/rules.ts';
import { getMandatoryRoleGaps } from '../../engine/squadOptimizer.ts';
import { api } from '../api.ts';
import { soundFX } from '../soundEffects.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { PlayerDetailModal } from './PlayerDetailModal.tsx';
import { getDynamicPlayerAge, getSummaryFormatStats } from '../../shared/playerProfileUtils.ts';
import { SquadDrawerModal } from './SquadDrawerModal.tsx';
import { AuctionPlayerPoolView } from './AuctionPlayerPoolView.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface AuctionRoomViewProps {
  auctionState: AuctionState;
  onStateChange: (next: AuctionState) => void;
  onViewResults: () => void;
  onContinueToSquadReview?: () => void;
  onDeleteAuction: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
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
  onDeleteAuction,
  onSaveGame,
  savingPortable = false
}: AuctionRoomViewProps) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(() => soundFX.isEnabled());
  const [showPlayerModal, setShowPlayerModal] = useState(false);
  const [showPlayerPoolModal, setShowPlayerPoolModal] = useState(false);
  const [squadModalTeam, setSquadModalTeam] = useState<FranchiseCode | null>(null);
  const [showSimModal, setShowSimModal] = useState(false);
  const [simulatingMode, setSimulatingMode] = useState<AuctionSimulationMode | null>(null);
  const [simModalError, setSimModalError] = useState<string | null>(null);

  const stateRef = useRef(auctionState);
  stateRef.current = auctionState;
  const continueInFlightRef = useRef(false);
  const simInFlightRef = useRef(false);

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
    if (
      auctionState.phase === 'PAUSED' ||
      auctionState.phase === 'SET_TRANSITION' ||
      auctionState.phase === 'COMPLETED'
    ) {
      return;
    }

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
      if (cancelled || inFlight || simInFlightRef.current) return;
      if (
        current.phase === 'PAUSED' ||
        current.phase === 'SET_TRANSITION' ||
        current.phase === 'COMPLETED'
      ) {
        return;
      }

      inFlight = true;
      try {
        if (current.phase === 'SOLD' || current.phase === 'UNSOLD') {
          return;
        }
        const res = await api.tickAuction(current.id);
        if (!cancelled && !simInFlightRef.current) {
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
    auctionState.phase,
    auctionState.config.speed,
    auctionState.lotNumber,
    auctionState.currentBidLakhs,
    auctionState.hasActiveBid,
    applyAuthoritativeState
  ]);

  // Auto-advance after SOLD / UNSOLD announcement
  useEffect(() => {
    if (auctionState.phase !== 'SOLD' && auctionState.phase !== 'UNSOLD') return;
    let cancelled = false;
    const delay = auctionState.config.speed === 'FAST' ? 1200 : 2100;
    const timeout = window.setTimeout(async () => {
      if (simInFlightRef.current) return;
      try {
        const res = await api.nextLot(auctionState.id);
        if (!cancelled && !simInFlightRef.current) {
          applyAuthoritativeState(res.state);
        }
      } catch {
        // User can also click Next manually
      }
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [auctionState.phase, auctionState.lotNumber, auctionState.id, auctionState.config.speed, applyAuthoritativeState]);

  const userFranchise = auctionState.franchises[auctionState.config.userFranchise];
  const userInfo = FRANCHISE_BY_CODE[auctionState.config.userFranchise];
  const userRoleGaps = getMandatoryRoleGaps(
    userInfo.code,
    userFranchise.squad,
    auctionState.config
  );
  const slotsLeftInMax = Math.max(0, auctionState.config.maxSquadSize - userFranchise.squad.length);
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

  const handleContinueSet = async (postFinalTarget?: 'SQUAD_REVIEW' | 'RESULTS') => {
    if (continueInFlightRef.current || busy) return;
    continueInFlightRef.current = true;
    setErrorMsg(null);
    setBusy(true);
    try {
      const expectedSet = auctionState.setTransition?.completedSetNumber;
      const res = await api.continueSet(auctionState.id, expectedSet);
      applyAuthoritativeState(res.state);
      if (res.state.phase === 'COMPLETED') {
        if (postFinalTarget === 'SQUAD_REVIEW' && onContinueToSquadReview) {
          onContinueToSquadReview();
        } else if (postFinalTarget === 'RESULTS') {
          onViewResults();
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message} Please click Continue to retry.`
          : 'Unable to continue to the next set. Please retry.'
      );
    } finally {
      continueInFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleTogglePause = async () => {
    if (busy) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.togglePause(auctionState.id);
      applyAuthoritativeState(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to change auction pause state.');
    } finally {
      setBusy(false);
    }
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

  const openSimConfirmation = () => {
    if (busy || simInFlightRef.current || simulatingMode !== null) return;
    setSimModalError(null);
    setShowSimModal(true);
  };

  const closeSimConfirmation = useCallback(() => {
    if (simInFlightRef.current || simulatingMode !== null) return;
    setShowSimModal(false);
    setSimModalError(null);
  }, [simulatingMode]);

  useEffect(() => {
    if (!showSimModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSimConfirmation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSimModal, closeSimConfirmation]);

  const handleRunSimulation = async (mode: AuctionSimulationMode) => {
    if (busy || simInFlightRef.current || simulatingMode !== null) return;
    simInFlightRef.current = true;
    setSimulatingMode(mode);
    setSimModalError(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      const requestKey = `${auctionState.id}-${auctionState.stateVersion ?? 0}-${mode}-${Date.now()}`;
      const res = await api.accelerateAuction(auctionState.id, mode, requestKey);
      applyAuthoritativeState(res.state);
      setShowSimModal(false);
      if (mode === 'REST_OF_AUCTION' && res.state.phase === 'COMPLETED') {
        if (onContinueToSquadReview) {
          onContinueToSquadReview();
        } else {
          onViewResults();
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Auction simulation failed.';
      setSimModalError(msg);
      setErrorMsg(msg);
    } finally {
      simInFlightRef.current = false;
      setSimulatingMode(null);
      setBusy(false);
    }
  };

  const activeSetLabelForSim =
    auctionState.phase === 'SET_TRANSITION' && auctionState.setTransition?.nextSetName
      ? auctionState.setTransition.nextSetName
      : player?.eligibility.auctionSet ?? 'Current Set';

  const renderSimConfirmationModal = () => {
    if (!showSimModal) return null;
    const isSimulating = simulatingMode !== null;
    const isAtTransition =
      auctionState.phase === 'SET_TRANSITION' && Boolean(auctionState.setTransition?.nextSetName);

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto"
        onClick={closeSimConfirmation}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sim-modal-title"
          data-testid="sim-confirmation-modal"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#0B111E] shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-4 sm:px-6">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                AI Auction Simulation
              </p>
              <h2
                id="sim-modal-title"
                className="mt-0.5 font-display text-xl sm:text-2xl font-extrabold text-white"
              >
                Choose Simulation Scope
              </h2>
            </div>
            <button
              type="button"
              disabled={isSimulating}
              onClick={closeSimConfirmation}
              aria-label="Close simulation options"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-4 sm:p-6 space-y-3">
            {simModalError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {simModalError}
              </div>
            )}

            <button
              type="button"
              data-testid="sim-current-set-option"
              disabled={isSimulating || busy}
              onClick={() => void handleRunSimulation('CURRENT_SET')}
              className="w-full rounded-xl border border-amber-400/35 bg-[#101829] p-4 text-left hover:border-amber-400/70 hover:bg-amber-500/10 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm sm:text-base font-bold text-white">
                  {simulatingMode === 'CURRENT_SET'
                    ? 'Simulating This Set...'
                    : 'Simulate This Set Alone'}
                </span>
                {simulatingMode === 'CURRENT_SET' ? (
                  <Loader2 className="h-4 w-4 animate-spin text-amber-400 shrink-0" />
                ) : (
                  <SkipForward className="h-4 w-4 text-amber-400 shrink-0" />
                )}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                {isAtTransition
                  ? `Automatically simulates only the upcoming set (${activeSetLabelForSim}) using the other 9 AI franchises (${userInfo.code} excluded), then stops at the next set-transition screen so you can review and continue manually.`
                  : `Automatically completes only the remaining players in ${activeSetLabelForSim} using the other 9 AI franchises (${userInfo.code} excluded), then stops at the set-transition screen before the next set begins.`}
              </p>
            </button>

            <button
              type="button"
              data-testid="sim-rest-auction-option"
              disabled={isSimulating || busy}
              onClick={() => void handleRunSimulation('REST_OF_AUCTION')}
              className="w-full rounded-xl border border-white/15 bg-[#101829] p-4 text-left hover:border-amber-400/60 hover:bg-white/[0.06] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm sm:text-base font-bold text-white">
                  {simulatingMode === 'REST_OF_AUCTION'
                    ? 'Simulating Rest of Auction...'
                    : 'Simulate Rest of the Auction'}
                </span>
                {simulatingMode === 'REST_OF_AUCTION' ? (
                  <Loader2 className="h-4 w-4 animate-spin text-amber-400 shrink-0" />
                ) : (
                  <FastForward className="h-4 w-4 text-amber-400 shrink-0" />
                )}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                Automatically simulates the current set and every remaining auction set until all players are processed and the Mega Auction is fully completed, respecting all purses, squad caps, and overseas limits.
              </p>
            </button>

            {isSimulating && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-amber-400" />
                <span>
                  {simulatingMode === 'CURRENT_SET'
                    ? `Running AI simulation for the current set (${userInfo.code} excluded). Please wait...`
                    : 'Simulating all remaining auction sets and finalizing squads. Please wait...'}
                </span>
              </div>
            )}
          </div>

          <div className="flex justify-end border-t border-white/[0.08] bg-[#070B14] px-4 py-3 sm:px-6 rounded-b-2xl">
            <button
              type="button"
              data-testid="sim-cancel-btn"
              disabled={isSimulating}
              onClick={closeSimConfirmation}
              className="min-h-[40px] rounded-lg border border-white/15 bg-[#101829] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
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

  if (auctionState.phase === 'SET_TRANSITION' && auctionState.setTransition) {
    const tr = auctionState.setTransition;
    const completedCode = String(tr.completedSetNumber).padStart(2, '0');
    const totalCode = String(tr.totalSets).padStart(2, '0');
    const nextCode = tr.nextSetNumber !== null ? String(tr.nextSetNumber).padStart(2, '0') : null;
    const isPartialSet = tr.playersProcessedCount < tr.playersTotalInSet;

    return (
      <div className="mx-auto max-w-[1160px] overflow-x-hidden px-3 py-4 pb-10 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
        {/* Top Context Strip */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B111E] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">
              {auctionState.config.auctionName} · Set {completedCode} of {totalCode}
            </p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-amber-400 tabular-nums">
              AUCTION PAUSED · TIMER & AI BIDDING SUSPENDED
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSaveGame ? (
              <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
            ) : (
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5 text-amber-400" />
                <span>{saveToast ?? 'SAVE GAME'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSquadModalTeam(userInfo.code)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="h-3.5 w-3.5 text-amber-400" />
              <span>Squads ({userFranchise.squad.length}/{auctionState.config.maxSquadSize})</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPlayerPoolModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" />
              <span>View Player Pool</span>
            </button>

            {!tr.isFinalSet && (
              <button
                type="button"
                data-testid="sim-rest-btn"
                disabled={busy || simulatingMode !== null}
                onClick={openSimConfirmation}
                title="Open simulation options for this set or the rest of the auction"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {simulatingMode ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FastForward className="h-3.5 w-3.5" />
                )}
                <span>{simulatingMode ? 'Simulating...' : 'Sim Rest'}</span>
              </button>
            )}
          </div>
        </section>

        {/* Main Set Completion Acknowledgement Screen */}
        <section
          data-testid="set-transition-screen"
          className="overflow-hidden rounded-xl border border-white/[0.10] bg-[#0B111E] divide-y divide-white/[0.08]"
        >
          {/* Set Completion Banner Header */}
          <div className="p-4 sm:p-7 space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
              <span className="font-semibold text-emerald-400">SET COMPLETED</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-200 tabular-nums">
                Set {completedCode} / {totalCode}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-white">{tr.completedSetName}</span>
              <span aria-hidden="true">·</span>
              <span>{tr.completedSetCategory}</span>
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.06] text-balance">
              SET {completedCode} COMPLETED
            </h1>

            {tr.isFinalSet ? (
              <p className="font-display text-lg sm:text-2xl font-bold text-emerald-400 tracking-wide">
                MEGA AUCTION COMPLETED
              </p>
            ) : (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="font-display text-lg sm:text-2xl font-bold text-amber-400 tracking-wide">
                  MOVING TO SET {nextCode}
                </p>
                <span className="text-xs font-medium text-slate-400">
                  MOVING TO THE NEXT AUCTION SET
                </span>
              </div>
            )}
          </div>

          {/* Completed Set Statistics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
            <div className="p-4 sm:px-6 sm:py-5">
              <p className="text-xs text-slate-400">Players Processed</p>
              <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                {tr.playersProcessedCount}
                {isPartialSet ? (
                  <span className="ml-1.5 text-sm font-semibold text-slate-400">
                    / {tr.playersTotalInSet}
                  </span>
                ) : null}
              </p>
            </div>

            <div className="p-4 sm:px-6 sm:py-5">
              <p className="text-xs text-slate-400">Players Sold</p>
              <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400 tabular-nums">
                {tr.playersSoldCount}
              </p>
            </div>

            <div className="p-4 sm:px-6 sm:py-5">
              <p className="text-xs text-slate-400">Players Unsold</p>
              <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-slate-200 tabular-nums">
                {tr.playersUnsoldCount}
              </p>
            </div>

            <div className="p-4 sm:px-6 sm:py-5">
              <p className="text-xs text-slate-400">Set Purse Spent</p>
              <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-amber-400 tabular-nums">
                {formatLakhs(tr.totalSpentLakhs)}
              </p>
            </div>
          </div>

          {/* Top Sale Highlight (if any player sold in completed set) */}
          {tr.highestSale && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#070B14]/70 px-4 py-3 sm:px-6 text-xs">
              <span className="text-slate-400">
                Top Signing in {tr.completedSetName}:{' '}
                <strong className="text-white font-semibold">{tr.highestSale.playerName}</strong>
              </span>
              <span className="font-mono font-bold text-emerald-400 tabular-nums">
                {tr.highestSale.franchiseCode} · {formatLakhs(tr.highestSale.priceLakhs)}
              </span>
            </div>
          )}

          {/* Lower Split: Next Set Preview / Final Summary + Resume Action */}
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
            <div className="lg:col-span-7 p-4 sm:p-6 space-y-4 min-w-0">
              {!tr.isFinalSet && nextCode !== null ? (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-amber-400">
                        Next Auction Set · Set {nextCode} of {totalCode}
                      </p>
                      <h2 className="mt-0.5 font-display text-2xl sm:text-3xl font-extrabold text-white">
                        {tr.nextSetName}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {tr.nextSetCategory} ·{' '}
                        <span className="font-mono text-slate-200 tabular-nums">
                          {tr.nextSetPlayerCount}
                        </span>{' '}
                        players scheduled
                      </p>
                    </div>
                  </div>

                  {tr.nextSetPreviewPlayers.length > 0 && (
                    <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#070B14] divide-y divide-white/[0.06]">
                      <div className="flex items-center justify-between px-3.5 py-2 text-[11px] font-semibold text-slate-400">
                        <span>Upcoming Players in {tr.nextSetName}</span>
                        <span>Base Price</span>
                      </div>
                      {tr.nextSetPreviewPlayers.map((p) => (
                        <div
                          key={p.playerId}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">{p.name}</p>
                            <p className="truncate text-[11px] text-slate-400">
                              {p.role} · {p.nationality}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-amber-300 tabular-nums shrink-0">
                            {formatLakhs(p.basePriceLakhs)}
                          </span>
                        </div>
                      ))}
                      {tr.nextSetPlayerCount > tr.nextSetPreviewPlayers.length && (
                        <div className="px-3.5 py-2 text-[11px] text-slate-400 font-mono tabular-nums">
                          +{tr.nextSetPlayerCount - tr.nextSetPreviewPlayers.length} more players in{' '}
                          {tr.nextSetName}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-emerald-400">
                      Final Set Acknowledgement
                    </p>
                    <h2 className="mt-0.5 font-display text-2xl sm:text-3xl font-extrabold text-white">
                      All Scheduled Sets Completed
                    </h2>
                    <p className="mt-1.5 text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {tr.completionReason === 'ALL_SQUADS_FULL'
                        ? `All ten franchises reached maximum squad capacity (${auctionState.config.maxSquadSize} players) during Set ${completedCode}.`
                        : `All ${tr.totalSets} sets of the Mega Auction have finished across all ten IPL franchises.`}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#070B14] text-xs">
                    <div className="p-3.5">
                      <p className="text-slate-400">Total Auctioned</p>
                      <p className="mt-0.5 font-mono text-xl font-bold text-white tabular-nums">
                        {auctionState.soldPlayers.length + auctionState.unsoldPlayerIds.length}
                      </p>
                    </div>
                    <div className="p-3.5">
                      <p className="text-slate-400">League Sold / Unsold</p>
                      <p className="mt-0.5 font-mono text-xl font-bold text-emerald-400 tabular-nums">
                        {auctionState.soldPlayers.length}{' '}
                        <span className="text-slate-400 text-sm">
                          / {auctionState.unsoldPlayerIds.length}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Zone: Franchise Readiness & Primary Continue Control */}
            <div className="lg:col-span-5 bg-[#070B14]/75 p-4 sm:p-6 flex flex-col justify-between gap-5 min-w-0">
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-white">
                    {userInfo.name} ({userInfo.code}) Status
                  </p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-amber-400 tabular-nums">
                    {formatLakhs(userFranchise.purseRemainingLakhs)} Remaining
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                    Squad {userFranchise.squad.length}/{auctionState.config.maxSquadSize} ·
                    Overseas {userFranchise.analysis.overseasCount}/{auctionState.config.maxOverseas}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-300 tabular-nums">
                    WK {userRoleGaps.counts.wicketkeepers}/{userRoleGaps.reqs.minWicketkeepers}+ ·
                    Bat {userRoleGaps.counts.batters}/{userRoleGaps.reqs.minBatters} ·
                    AR {userRoleGaps.counts.allRounders}/{userRoleGaps.reqs.minAllRounders} ·
                    Bowl {userRoleGaps.counts.specialistBowlers}/{userRoleGaps.reqs.minSpecialistBowlers}
                  </p>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed">
                  {tr.isFinalSet
                    ? 'Confirm completion to lock all ten squads and continue to squad verification and the tournament.'
                    : `No player will be nominated and no AI franchise can bid until you confirm Set ${nextCode}.`}
                </p>
              </div>

              <div className="space-y-2.5">
                {errorMsg && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {errorMsg}
                  </p>
                )}

                {!tr.isFinalSet ? (
                  <button
                    type="button"
                    data-testid="continue-to-next-set-btn"
                    disabled={busy}
                    onClick={() => void handleContinueSet()}
                    className="min-h-[52px] w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3.5 text-sm sm:text-base font-extrabold tracking-wide text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <span>{busy ? 'Starting Next Set...' : 'CONTINUE TO NEXT SET'}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      data-testid="continue-to-next-set-btn"
                      disabled={busy}
                      onClick={() =>
                        void handleContinueSet(onContinueToSquadReview ? 'SQUAD_REVIEW' : 'RESULTS')
                      }
                      className="min-h-[52px] w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3.5 text-sm sm:text-base font-extrabold tracking-wide text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <span>
                        {busy
                          ? 'Finalizing Mega Auction...'
                          : onContinueToSquadReview
                            ? 'FINISH AUCTION & REVIEW SQUADS'
                            : 'FINISH MEGA AUCTION'}
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleContinueSet('RESULTS')}
                      className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#101829] px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                    >
                      Finish & Open Auction Results
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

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
        {renderSimConfirmationModal()}
      </div>
    );
  }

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
          {onSaveGame && (
            <SaveGameButton
              onClick={onSaveGame}
              busy={savingPortable}
              variant="primary"
              label="SAVE GAME"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] overflow-x-hidden px-3 py-4 pb-8 sm:px-6 sm:py-5 space-y-4 sm:space-y-5">
      {/* TOP BROADCAST CONTROL STRIP */}
      <section className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#0B111E] px-4 py-3.5 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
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
          <h1 className="mt-0.5 font-display text-xl font-extrabold text-white sm:text-3xl break-words">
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

          {onSaveGame ? (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          ) : (
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101829] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5 text-amber-400" />
              <span>{saveToast ?? 'SAVE GAME'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="sim-rest-btn"
            disabled={busy || simulatingMode !== null}
            onClick={openSimConfirmation}
            title="Open simulation options for this set or the rest of the auction"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {simulatingMode ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FastForward className="h-3.5 w-3.5" />
            )}
            <span>{simulatingMode ? 'Simulating...' : 'Sim Rest'}</span>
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

      {/* MAIN BROADCAST DESK */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12 xl:grid-cols-[255px_minmax(0,1fr)_280px] 2xl:grid-cols-[270px_minmax(0,1fr)_300px] lg:items-start">
        {/* LEFT RAIL: All 10 Franchises Purse Table */}
        <aside className="order-3 lg:col-span-6 xl:order-1 xl:col-auto rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden min-w-0">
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

        {/* CENTER UNIFIED PLAYER AUCTION PANEL (Player Profile + Bidding Controls in ONE Card) */}
        <section className="order-1 lg:col-span-12 xl:order-2 xl:col-auto min-w-0">
          {player && (
            <div
              data-testid="unified-player-auction-panel"
              className="overflow-hidden rounded-xl border border-white/[0.12] bg-[#0B111E]"
            >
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

              {/* Unified Responsive Interior: Stacked on mobile, side-by-side on md+ desktop */}
              <div className="grid grid-cols-1 md:grid-cols-12 md:divide-x md:divide-white/[0.08]">
                {/* LEFT / TOP ZONE: PLAYER INFORMATION */}
                <div
                  data-testid="unified-player-info"
                  className="md:col-span-7 p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4 min-w-0"
                >
                  <div className="space-y-3.5">
                    {/* Player Spotlight Header */}
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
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
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-400">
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

                        <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-white sm:text-4xl leading-[1.08] break-words">
                          {player.name}
                        </h2>

                        {(() => {
                          const age = getDynamicPlayerAge(player);
                          return (
                            <p className="mt-1 text-xs sm:text-sm font-semibold text-slate-200">
                              {player.role} · {player.nationality}
                              {age !== null ? ` · Age ${age}` : ''}
                            </p>
                          );
                        })()}

                        <p className="mt-1 text-[11px] sm:text-xs text-slate-400 leading-relaxed break-words">
                          {player.battingStyle} · {player.bowlingStyle} · {player.nationalTeamStatus} · Last Yr{' '}
                          <span className="font-mono text-slate-200 tabular-nums">{player.lastYearForm}</span> · Recent{' '}
                          <span className="font-mono text-slate-200 tabular-nums">{player.attributes.recentForm}</span>
                        </p>

                        <p className="mt-1.5 text-[11px] sm:text-xs font-medium text-amber-200/80 break-words">
                          {player.tacticalTags.join(' · ')}
                        </p>
                      </div>
                    </div>

                    {/* 4-Metric Hairline Stat Strip */}
                    {(() => {
                      const summary = getSummaryFormatStats(player.stats, player.formatStats);
                      const formatTag =
                        summary.sourceFormat === 'IPL'
                          ? 'IPL'
                          : summary.sourceFormat === 'T20'
                            ? 'T20I'
                            : null;
                      return (
                        <div className="grid grid-cols-2 divide-y divide-white/[0.08] border-y border-white/[0.08] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                          <div className="py-2 pr-2 sm:py-2.5 sm:pr-3">
                            <p className="text-[11px] text-slate-400">
                              {formatTag ? `${formatTag} Matches` : 'Matches'}
                            </p>
                            <p className="mt-0.5 font-mono text-base sm:text-lg font-bold text-white tabular-nums">
                              {summary.matches ?? 'Unavailable'}
                            </p>
                          </div>
                          {player.role === 'Fast Bowler' || player.role === 'Spin Bowler' ? (
                            <>
                              <div className="py-2 pl-2 sm:py-2.5 sm:px-3">
                                <p className="text-[11px] text-slate-400">
                                  {formatTag ? `${formatTag} Wickets` : 'Wickets'}
                                </p>
                                <p className="mt-0.5 font-mono text-base sm:text-lg font-bold text-white tabular-nums">
                                  {summary.wickets ?? 'Unavailable'}
                                </p>
                              </div>
                              <div className="py-2 pr-2 sm:py-2.5 sm:px-3">
                                <p className="text-[11px] text-slate-400">Economy</p>
                                <p className="mt-0.5 font-mono text-base sm:text-lg font-bold text-white tabular-nums">
                                  {summary.economy !== null ? summary.economy.toFixed(2) : 'Unavailable'}
                                </p>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="py-2 pl-2 sm:py-2.5 sm:px-3">
                                <p className="text-[11px] text-slate-400">
                                  {formatTag ? `${formatTag} Runs` : 'Runs'}
                                </p>
                                <p className="mt-0.5 font-mono text-base sm:text-lg font-bold text-white tabular-nums">
                                  {summary.runs ?? 'Unavailable'}
                                </p>
                              </div>
                              <div className="py-2 pr-2 sm:py-2.5 sm:px-3">
                                <p className="text-[11px] text-slate-400">Strike Rate</p>
                                <p className="mt-0.5 font-mono text-base sm:text-lg font-bold text-white tabular-nums">
                                  {summary.strikeRate !== null ? summary.strikeRate.toFixed(1) : 'Unavailable'}
                                </p>
                              </div>
                            </>
                          )}
                          <div className="py-2 pl-2 sm:py-2.5 sm:pl-3">
                            <p className="text-[11px] text-slate-400">Est. Fair Value</p>
                            <p className="mt-0.5 font-mono text-base sm:text-lg font-bold text-emerald-400 tabular-nums">
                              {formatLakhs(player.fairMarketValueLakhs)}
                            </p>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Base Price & Scouting Report Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="text-xs text-slate-400">
                      Base Price:{' '}
                      <strong className="font-mono text-sm text-white tabular-nums">
                        {formatLakhs(player.eligibility.basePriceLakhs)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPlayerModal(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#050811] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Info className="h-3.5 w-3.5 text-amber-400" />
                      Scouting Report
                    </button>
                  </div>
                </div>

                {/* RIGHT / BOTTOM ZONE: BIDDING CONTROLS */}
                <div
                  data-testid="unified-bid-controls"
                  className="md:col-span-5 border-t border-white/[0.08] md:border-t-0 bg-[#070B14]/75 p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 min-w-0"
                >
                  {/* Timer + Controlling Purse Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 text-xs">
                      <p className="text-slate-400">
                        Controlling <strong className="text-white">{userInfo.code}</strong>
                      </p>
                      <p className="font-mono text-slate-300 tabular-nums">
                        Purse:{' '}
                        <strong className="text-amber-400">
                          {formatLakhs(userFranchise.purseRemainingLakhs)}
                        </strong>
                      </p>
                    </div>

                    <div
                      data-testid="panel-countdown-timer"
                      className="flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#050811] px-3 py-1.5 shrink-0"
                    >
                      <span className="text-[11px] font-medium text-slate-400">Timer</span>
                      <span
                        className={`font-mono text-lg font-extrabold tabular-nums ${
                          auctionState.phase === 'SOLD'
                            ? 'text-emerald-400'
                            : auctionState.phase === 'UNSOLD'
                              ? 'text-red-400'
                              : auctionState.countdownSeconds <= 2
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
                  </div>

                  {/* Live Bid Readout */}
                  <div className="rounded-lg border border-amber-500/25 bg-[#050811] overflow-hidden">
                    <div className="flex items-center justify-between gap-3 bg-amber-500/[0.05] p-3.5 sm:p-4">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-amber-300">
                          {auctionState.hasActiveBid ? 'Current Highest Bid' : 'Opening Bid Required'}
                        </p>
                        <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-amber-400 tabular-nums">
                          {formatLakhs(auctionState.currentBidLakhs)}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[11px] text-slate-400">Highest Bidder</p>
                        {auctionState.highestBidder ? (
                          <div className="mt-1 flex items-center justify-end gap-2">
                            <span
                              className="h-3 w-3 rounded-xs shrink-0"
                              style={{
                                backgroundColor:
                                  FRANCHISE_BY_CODE[auctionState.highestBidder].primaryColor
                              }}
                            />
                            <span className="font-display text-2xl font-extrabold text-white">
                              {auctionState.highestBidder}
                            </span>
                          </div>
                        ) : (
                          <p className="mt-1.5 text-xs font-medium text-slate-500">None yet</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Hammer Announcements (Going Once / Going Twice / Sold / Unsold) */}
                  {(auctionState.phase === 'SOLD' || auctionState.phase === 'UNSOLD') && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-lg border p-3 ${
                        auctionState.phase === 'SOLD'
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100'
                          : 'border-red-400/40 bg-red-500/10 text-red-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-display text-lg sm:text-xl font-extrabold leading-tight">
                          {auctionState.phase === 'SOLD'
                            ? `SOLD TO ${auctionState.highestBidder} FOR ${formatLakhs(auctionState.currentBidLakhs)}`
                            : `UNSOLD — ${player.name}`}
                        </p>
                        <p className="text-[11px] opacity-85">Advancing to next lot...</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleNextLot}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-slate-200 shrink-0 cursor-pointer"
                      >
                        <span>Next Player</span>
                        <SkipForward className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {(auctionState.phase === 'GOING_ONCE' || auctionState.phase === 'GOING_TWICE') && (
                    <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-center text-xs font-bold tracking-wide text-amber-300">
                      {auctionState.phase === 'GOING_ONCE'
                        ? 'GOING ONCE... Place a bid before the hammer falls'
                        : 'GOING TWICE... Final call!'}
                    </div>
                  )}

                  {/* Bidding Actions & Validation Feedback */}
                  <div className="space-y-2.5">
                    {errorMsg && (
                      <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                        {errorMsg}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={!isBiddingStage || !bidCheck.allowed || busy}
                      onClick={handlePlaceBid}
                      className="min-h-[48px] w-full rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-3 text-sm sm:text-base font-extrabold tracking-wide text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:cursor-not-allowed disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 transition-all cursor-pointer"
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

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!isBiddingStage || auctionState.highestBidder === userInfo.code || busy}
                        onClick={() => handlePassWithdraw('PASS')}
                        className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#101829] px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                      >
                        Pass
                      </button>
                      <button
                        type="button"
                        disabled={!isBiddingStage || auctionState.highestBidder === userInfo.code || busy}
                        onClick={() => handlePassWithdraw('WITHDRAW')}
                        className="min-h-[44px] w-full rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
                      >
                        Withdraw
                      </button>
                      {(userFranchise.passedCurrentLot || userFranchise.withdrawnCurrentLot) &&
                        isBiddingStage && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleResolveLot}
                            className="col-span-2 min-h-[44px] w-full rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                          >
                            Fast-Resolve Lot
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live AI Table Reasoning Strip inside Unified Panel */}
              <div className="border-t border-white/[0.08] bg-[#080D18]/70 px-3.5 py-3 sm:px-5">
                <p className="text-xs font-semibold text-white">AI Franchise Reasoning (Live Lot)</p>
                <div className="mt-2 grid grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-3 text-xs">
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
          )}
        </section>

        {/* RIGHT RAIL: Your Franchise Summary + Live Activity Tape */}
        <aside className="order-2 lg:col-span-6 xl:order-3 xl:col-auto space-y-4 min-w-0">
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
                <span>Keepers</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    userRoleGaps.wkGap === 0 ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {userRoleGaps.counts.wicketkeepers}/{userRoleGaps.reqs.minWicketkeepers}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Batters</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    userRoleGaps.batGap === 0 ? 'text-emerald-400' : 'text-white'
                  }`}
                >
                  {userRoleGaps.counts.batters}/{userRoleGaps.reqs.minBatters}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>All-Rounders</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    userRoleGaps.arGap === 0 ? 'text-emerald-400' : 'text-white'
                  }`}
                >
                  {userRoleGaps.counts.allRounders}/{userRoleGaps.reqs.minAllRounders}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Pace</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    userRoleGaps.paceGap === 0 ? 'text-emerald-400' : 'text-white'
                  }`}
                >
                  {userRoleGaps.counts.purePaceBowlers}/{userRoleGaps.reqs.minPaceBowlers}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Spinners</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    userRoleGaps.spinGap === 0 ? 'text-emerald-400' : 'text-white'
                  }`}
                >
                  {userRoleGaps.counts.pureSpinBowlers}/{userRoleGaps.reqs.minSpinBowlers}+
                </span>
              </div>
              <div className="flex justify-between">
                <span>Openers</span>
                <span className="font-mono text-white tabular-nums">{userFranchise.analysis.openers}</span>
              </div>
              <div className="flex justify-between">
                <span>Mid / Fin</span>
                <span className="font-mono text-white tabular-nums">
                  {userFranchise.analysis.middleOrder} / {userFranchise.analysis.finishers}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Death</span>
                <span className="font-mono text-white tabular-nums">
                  {userFranchise.analysis.deathBowlers}
                </span>
              </div>
            </div>

            {!userFranchise.isHuman &&
              userRoleGaps.totalMandatoryGaps > 0 &&
              slotsLeftInMax <= userRoleGaps.totalMandatoryGaps + 1 && (
              <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 leading-snug">
                <strong className="font-semibold text-amber-300">Slot Lock Active:</strong>{' '}
                {userRoleGaps.totalMandatoryGaps} of {slotsLeftInMax} remaining slot
                {slotsLeftInMax === 1 ? '' : 's'} reserved for {userRoleGaps.missingRoleLabels.join(', ')}.
              </div>
            )}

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
      {renderSimConfirmationModal()}
    </div>
  );
}
