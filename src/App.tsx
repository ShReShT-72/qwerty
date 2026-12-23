import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuctionConfig,
  AuctionResultsReport,
  AuctionState,
  ControlSettings,
  FranchiseCode,
  PortableGameSaveFile,
  PortableSaveRestoreMode,
  PortableSaveSessionHistoryEntry,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot,
  TeamMatchSelection,
  TossDecision,
  TournamentSetupConfig
} from './shared/types.ts';
import { ApiError, api, type CatalogSummary } from './client/api.ts';
import {
  createNavigationPauseCoordinator,
  isAuctionPausablePhase
} from './client/auctionNavigationPause.ts';
import {
  addSessionSaveHistoryEntry,
  computeGameStateFingerprint,
  mapPortableRouteString,
  triggerPortableSaveFileDownload
} from './client/portableSaveClient.ts';
import { evaluateUnsavedMilestoneReminder } from './client/dataSafety.ts';
import { AuctionRoomView } from './client/components/AuctionRoomView.tsx';
import { FixtureCalendarView } from './client/components/FixtureCalendarView.tsx';
import { HomeView } from './client/components/HomeView.tsx';
import { LiveMatchCentreView } from './client/components/LiveMatchCentreView.tsx';
import { MatchControlModal } from './client/components/MatchControlModal.tsx';
import { MatchReadyView } from './client/components/MatchReadyView.tsx';
import { MyFranchiseView } from './client/components/MyFranchiseView.tsx';
import {
  NewGameModal,
  RestoreGameModal,
  SaveGameButton,
  SaveHistoryModal
} from './client/components/PortableSaveModals.tsx';
import { PlayerDatabaseView } from './client/components/PlayerDatabaseView.tsx';
import { AuctionPlayerPoolView } from './client/components/AuctionPlayerPoolView.tsx';
import { PlayingXISelectionView } from './client/components/PlayingXISelectionView.tsx';
import { ResultsView } from './client/components/ResultsView.tsx';
import { SavedGamesView } from './client/components/SavedGamesView.tsx';
import { SettingsView } from './client/components/SettingsView.tsx';
import { SetupView } from './client/components/SetupView.tsx';
import { SimulatorView } from './client/components/SimulatorView.tsx';
import { SquadReadyView } from './client/components/SquadReadyView.tsx';
import { StandingsAndPlayoffsView } from './client/components/StandingsAndPlayoffsView.tsx';
import { TopNav, type AppRoute } from './client/components/TopNav.tsx';
import { TossSimulatorView } from './client/components/TossSimulatorView.tsx';
import { TournamentDashboardView } from './client/components/TournamentDashboardView.tsx';
import { TournamentSetupView } from './client/components/TournamentSetupView.tsx';
import { VenueIntelView } from './client/components/VenueIntelView.tsx';

const SESSION_STORAGE_KEY = 'ipl_franchise_active_session_v1';

interface StoredSessionPointer {
  route: AppRoute;
  auctionId: string | null;
  seasonId: string | null;
  fixtureId?: string | null;
}

function readStoredSession(): StoredSessionPointer | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredSessionPointer;
  } catch {
    return null;
  }
}

function writeStoredSession(pointer: StoredSessionPointer): void {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(pointer));
  } catch {
    // Non-fatal
  }
}

async function fetchWithTransientRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
        throw err;
      }
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>('HOME');
  const [savedAuctions, setSavedAuctions] = useState<SavedAuctionMeta[]>([]);
  const [savedSeasons, setSavedSeasons] = useState<SavedSeasonMeta[]>([]);
  const [loadingSaves, setLoadingSaves] = useState(true);
  const [activeAuction, setActiveAuction] = useState<AuctionState | null>(null);
  const [activeResults, setActiveResults] = useState<AuctionResultsReport | null>(null);
  const [activeSeason, setActiveSeason] = useState<SeasonSnapshot | null>(null);
  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(null);
  const [editingXITargetFranchise, setEditingXITargetFranchise] = useState<FranchiseCode | null>(null);
  const [matchControlFixtureId, setMatchControlFixtureId] = useState<string | null>(null);
  const [previousSelectionAvailable, setPreviousSelectionAvailable] = useState(false);
  const [fixtureFranchiseFilter, setFixtureFranchiseFilter] = useState<FranchiseCode | 'ALL'>('ALL');
  const [creating, setCreating] = useState(false);
  const [busySeason, setBusySeason] = useState(false);
  const [queuedImpactPending, setQueuedImpactPending] = useState(false);
  const stepInFlightRef = useRef(false);
  const queuedImpactRequestRef = useRef<{ seasonId: string; fixtureId: string } | null>(null);
  const preservedAuctionIdRef = useRef<string | null>(null);
  const preservedSeasonIdRef = useRef<string | null>(null);
  const [recoveryAuctionId, setRecoveryAuctionId] = useState<string | null>(null);
  const [recoverySeasonId, setRecoverySeasonId] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [simNotice, setSimNotice] = useState<{ fixtureId: string; summary: string } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [catalogSummary, setCatalogSummary] = useState<CatalogSummary | null>(null);

  // Portable Save File, Restore & New Game Management state
  const [savingPortable, setSavingPortable] = useState(false);
  const [restoringPortable, setRestoringPortable] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [showNewGameModal, setShowNewGameModal] = useState(false);
  const [showSaveHistoryModal, setShowSaveHistoryModal] = useState(false);
  const [portableSaveNotice, setPortableSaveNotice] = useState<{
    filename: string;
    gameName: string;
    stageLabel: string;
    savedAt: string;
  } | null>(null);
  const [sessionSaveHistory, setSessionSaveHistory] = useState<PortableSaveSessionHistoryEntry[]>(
    []
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [lastSavedFilename, setLastSavedFilename] = useState<string | null>(null);
  const [lastSavedFingerprint, setLastSavedFingerprint] = useState<string | null>(null);
  const [lastSavedCompletedMatches, setLastSavedCompletedMatches] = useState<number | null>(null);
  const [dismissedMilestoneKey, setDismissedMilestoneKey] = useState<string | null>(null);

  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const activeAuctionRef = useRef<AuctionState | null>(activeAuction);
  activeAuctionRef.current = activeAuction;
  const pauseCoordinatorRef = useRef(createNavigationPauseCoordinator());
  const refreshSeqRef = useRef(0);
  const deletedAuctionIdsRef = useRef<Set<string>>(new Set());
  const deletedSeasonIdsRef = useRef<Set<string>>(new Set());

  const applyPausedAuctionIfCurrent = useCallback((pausedState: AuctionState) => {
    if (deletedAuctionIdsRef.current.has(pausedState.id)) return;
    setActiveAuction((curr) => {
      if (!curr || curr.id !== pausedState.id) return curr;
      const nextVer = pausedState.stateVersion ?? 0;
      const currVer = curr.stateVersion ?? 0;
      if (nextVer > 0 && currVer > 0 && nextVer < currVer) {
        return curr;
      }
      return pausedState;
    });
  }, []);

  const refreshSavedData = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    setLoadingSaves(true);
    try {
      const [auctionRes, seasonRes] = await Promise.all([
        fetchWithTransientRetry(() => api.listSavedAuctions(), 2),
        fetchWithTransientRetry(() => api.listSavedSeasons(), 2)
      ]);
      // Ignore stale responses superseded by a newer refresh (e.g. triggered right after deletion)
      if (seq !== refreshSeqRef.current) {
        return null;
      }
      const nextAuctions = auctionRes.auctions.filter(
        (a) => !deletedAuctionIdsRef.current.has(a.id)
      );
      const nextSeasons = seasonRes.seasons.filter(
        (s) => !deletedSeasonIdsRef.current.has(s.id)
      );
      setSavedAuctions(nextAuctions);
      setSavedSeasons(nextSeasons);
      return { auctions: nextAuctions, seasons: nextSeasons };
    } catch {
      // Non-fatal
      return null;
    } finally {
      if (seq === refreshSeqRef.current) {
        setLoadingSaves(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchWithTransientRetry(() => api.getCatalog('MEGA_AUCTION'), 2)
      .then((res) => {
        if (!active) return;
        if (res.catalogSummary) {
          setCatalogSummary(res.catalogSummary);
        } else {
          const setCount = new Set(res.players.map((p) => p.eligibility.auctionSet)).size;
          setCatalogSummary({
            totalPlayers: res.players.length,
            totalSets: setCount,
            presetCounts: {
              FULL: res.players.length,
              STARTERS: res.players.length,
              COMPACT: res.players.length
            }
          });
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  // Restore exact active auction / season / route across browser refreshes
  useEffect(() => {
    let active = true;

    async function hydrate() {
      const ptr = readStoredSession();
      if (!ptr || !active) {
        await refreshSavedData();
        if (active) setHydrated(true);
        return;
      }

      if (ptr.auctionId) preservedAuctionIdRef.current = ptr.auctionId;
      if (ptr.seasonId) preservedSeasonIdRef.current = ptr.seasonId;

      const [savedResult, auctionRestore, seasonRestore] = await Promise.all([
        refreshSavedData(),
        ptr.auctionId
          ? fetchWithTransientRetry(() => api.getAuction(ptr.auctionId!), 3)
              .then((res) => ({ state: res.state, err: null as unknown }))
              .catch((err) => ({ state: null as AuctionState | null, err }))
          : Promise.resolve({ state: null as AuctionState | null, err: null as unknown }),
        ptr.seasonId
          ? fetchWithTransientRetry(() => api.getSeason(ptr.seasonId!), 3)
              .then((res) => ({ season: res.season, err: null as unknown }))
              .catch((err) => ({ season: null as SeasonSnapshot | null, err }))
          : Promise.resolve({ season: null as SeasonSnapshot | null, err: null as unknown })
      ]);

      if (!active) return;

      let restoredAuction = auctionRestore.state;
      let restoredSeason = seasonRestore.season;

      if (ptr.auctionId && !restoredAuction) {
        if (auctionRestore.err instanceof ApiError && auctionRestore.err.status === 404) {
          preservedAuctionIdRef.current = null;
          setRecoveryAuctionId(null);
        } else {
          // Transient / server restart / timeout error: NEVER wipe localStorage auctionId
          setRecoveryAuctionId(ptr.auctionId);
          setGlobalError(
            'Unable to load your active auction right now. Your saved auction pointer has been preserved — click Retry Restore or open Saved Games.'
          );
        }
      }

      if (ptr.seasonId && !restoredSeason) {
        const isNotFound = seasonRestore.err instanceof ApiError && seasonRestore.err.status === 404;
        if (isNotFound) {
          // If original season ID was missing/404, check if a season exists for the same auction before clearing
          const matchingByAuction =
            ptr.auctionId && savedResult?.seasons.find((s) => s.sourceAuctionId === ptr.auctionId);
          if (matchingByAuction) {
            try {
              const fallbackRes = await api.getSeason(matchingByAuction.id);
              restoredSeason = fallbackRes.season;
              preservedSeasonIdRef.current = fallbackRes.season.id;
            } catch {
              preservedSeasonIdRef.current = null;
            }
          } else {
            preservedSeasonIdRef.current = null;
          }
        } else {
          // Transient / server restart / timeout error: NEVER wipe localStorage seasonId
          setRecoverySeasonId(ptr.seasonId);
          setGlobalError(
            'Unable to load your active tournament season right now. Your saved progress has been preserved — click Retry Restore or open Saved Games.'
          );
        }
      }

      if (!active) return;

      // Ensure an active auction reloaded after a browser refresh enters PAUSED state until user explicitly resumes
      if (
        ptr.route === 'AUCTION' &&
        restoredAuction &&
        isAuctionPausablePhase(restoredAuction.phase)
      ) {
        const pauseOutcome = await pauseCoordinatorRef.current.pauseIfActive(
          restoredAuction,
          (id) => api.pauseAuction(id)
        );
        if (!active) return;
        if (pauseOutcome.pausedState) {
          restoredAuction = pauseOutcome.pausedState;
        } else if (pauseOutcome.error) {
          setGlobalError(
            `Unable to pause the active auction automatically after refresh (${pauseOutcome.error}).`
          );
        }
      }

      if (restoredAuction) {
        preservedAuctionIdRef.current = restoredAuction.id;
        setActiveAuction(restoredAuction);
        if (restoredAuction.phase === 'COMPLETED') {
          try {
            const rep = await api.getResults(restoredAuction.id);
            if (active) setActiveResults(rep.report);
          } catch {
            // Ignore
          }
        }
      }

      if (restoredSeason) {
        preservedSeasonIdRef.current = restoredSeason.id;
        setRecoverySeasonId(null);
        setActiveSeason(restoredSeason);
      }

      if (ptr.route === 'LIVE_MATCH' && restoredSeason && ptr.fixtureId) {
        const matched = restoredSeason.fixtures.find((f) => f.id === ptr.fixtureId);
        if (matched?.matchState) {
          setActiveFixtureId(matched.id);
          setRoute('LIVE_MATCH');
          setHydrated(true);
          return;
        }
      }

      if (
        (ptr.route === 'MATCH_PREP' ||
          ptr.route === 'MATCH_TOSS' ||
          ptr.route === 'MATCH_READY') &&
        restoredSeason &&
        ptr.fixtureId
      ) {
        const matched = restoredSeason.fixtures.find((f) => f.id === ptr.fixtureId);
        if (matched) {
          if (matched.matchState) {
            setActiveFixtureId(matched.id);
            setRoute('LIVE_MATCH');
            setHydrated(true);
            return;
          }
          try {
            const prepRes = await api.initMatchPrep(restoredSeason.id, matched.id);
            if (!active) return;
            setActiveSeason(prepRes.season);
            setActiveFixtureId(prepRes.fixture.id);
            setPreviousSelectionAvailable(prepRes.previousSelectionAvailable);
            const stage = prepRes.fixture.preparation?.stage;
            if (stage === 'MATCH_READY') setRoute('MATCH_READY');
            else if (stage === 'TOSS') setRoute('MATCH_TOSS');
            else setRoute('MATCH_PREP');
          } catch {
            setRoute('TOURNAMENT');
          }
          setHydrated(true);
          return;
        }
      }

      // Navigate back to stored route if supporting entities exist (or preserve route during transient recovery)
      const hasPendingSeasonRecovery = Boolean(ptr.seasonId && !restoredSeason && preservedSeasonIdRef.current);
      if (ptr.route === 'AUCTION' && restoredAuction) {
        setRoute(restoredAuction.phase === 'COMPLETED' && restoredSeason ? 'SQUAD_READY' : 'AUCTION');
      } else if (ptr.route === 'SQUAD_READY' && (restoredSeason || hasPendingSeasonRecovery)) {
        setRoute('SQUAD_READY');
      } else if (ptr.route === 'STANDINGS' && (restoredSeason || hasPendingSeasonRecovery)) {
        setRoute('STANDINGS');
      } else if (ptr.route === 'FIXTURES' && (restoredSeason || hasPendingSeasonRecovery)) {
        setRoute('FIXTURES');
      } else if (ptr.route === 'TOURNAMENT_SETUP') {
        setRoute('TOURNAMENT_SETUP');
      } else if (ptr.route === 'TOURNAMENT') {
        setRoute('TOURNAMENT');
      } else if (ptr.route === 'RESULTS' && restoredAuction) {
        setRoute('RESULTS');
      } else if (
        ptr.route === 'MY_FRANCHISE' ||
        ptr.route === 'SAVED_GAMES' ||
        ptr.route === 'SETTINGS' ||
        ptr.route === 'PLAYERS' ||
        ptr.route === 'VENUES' ||
        ptr.route === 'SIMULATOR' ||
        ptr.route === 'SETUP'
      ) {
        setRoute(ptr.route);
      }

      setHydrated(true);
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, [refreshSavedData]);

  // Persist route & active entity IDs on any change without wiping preserved pointers on transient failures
  useEffect(() => {
    if (!hydrated) return;
    writeStoredSession({
      route,
      auctionId: activeAuction?.id ?? preservedAuctionIdRef.current ?? null,
      seasonId: activeSeason?.id ?? preservedSeasonIdRef.current ?? null,
      fixtureId: activeFixtureId
    });
  }, [hydrated, route, activeAuction?.id, activeSeason?.id, activeFixtureId]);

  // Trigger keepalive backend pause when unloading, refreshing, or hiding the tab while on an active Live Auction
  useEffect(() => {
    const triggerLifecyclePause = (useKeepaliveOnly: boolean) => {
      if (routeRef.current !== 'AUCTION') return;
      const current = activeAuctionRef.current;
      if (!current || !isAuctionPausablePhase(current.phase)) return;

      void (async () => {
        const outcome = await pauseCoordinatorRef.current.pauseIfActive(current, async (id) => {
          const res = await fetch(`/api/auctions/${encodeURIComponent(id)}/pause`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'PAUSE' }),
            keepalive: true
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.state) {
            throw new Error(
              typeof data?.error === 'string' ? data.error : `Pause failed (${res.status})`
            );
          }
          return data as { state: AuctionState };
        });

        if (!useKeepaliveOnly) {
          if (outcome.pausedState) {
            applyPausedAuctionIfCurrent(outcome.pausedState);
          } else if (outcome.error) {
            setGlobalError(
              `Unable to pause live auction automatically (${outcome.error}). Auction state was not marked as paused.`
            );
          }
        }
      })();
    };

    const handlePageHide = () => {
      triggerLifecyclePause(true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        triggerLifecyclePause(false);
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [applyPausedAuctionIfCurrent]);

  const handleStartAuction = async (config: AuctionConfig) => {
    setCreating(true);
    setGlobalError(null);
    setRecoverySeasonId(null);
    try {
      const res = await api.createAuction(config);
      preservedAuctionIdRef.current = res.state.id;
      preservedSeasonIdRef.current = null;
      setActiveAuction(res.state);
      setActiveResults(null);
      setActiveSeason(null);
      setRoute('AUCTION');
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to start auction.');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenSquadReadyFromAuctionId = async (auctionId: string) => {
    setGlobalError(null);
    setRecoverySeasonId(null);
    setBusySeason(true);
    try {
      const [auctionRes, seasonRes] = await Promise.all([
        api.getAuction(auctionId),
        api.createSeasonFromAuction(auctionId)
      ]);
      preservedAuctionIdRef.current = auctionRes.state.id;
      preservedSeasonIdRef.current = seasonRes.season.id;
      setActiveAuction(auctionRes.state);
      setActiveSeason(seasonRes.season);
      const rep = await api.getResults(auctionId);
      setActiveResults(rep.report);
      setRoute('SQUAD_READY');
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to finalize auction squads.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleResumeAuction = async (id: string) => {
    setGlobalError(null);
    try {
      await pauseCoordinatorRef.current.waitForPendingPause(id);
      const res = await fetchWithTransientRetry(() => api.getAuction(id), 2);
      preservedAuctionIdRef.current = res.state.id;
      setRecoveryAuctionId(null);
      setActiveAuction(res.state);
      if (res.state.phase === 'COMPLETED') {
        await handleOpenSquadReadyFromAuctionId(id);
      } else {
        if (activeSeason && activeSeason.sourceAuctionId !== res.state.id) {
          preservedSeasonIdRef.current = null;
          setActiveSeason(null);
          setActiveFixtureId(null);
          setMatchControlFixtureId(null);
        }
        setActiveResults(null);
        setRoute('AUCTION');
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not resume saved auction.');
    }
  };

  const handleOpenSeason = async (seasonId: string, targetRoute: AppRoute = 'TOURNAMENT') => {
    setGlobalError(null);
    setBusySeason(true);
    try {
      const res = await fetchWithTransientRetry(() => api.getSeason(seasonId), 2);
      preservedSeasonIdRef.current = res.season.id;
      setRecoverySeasonId(null);
      setActiveSeason(res.season);
      setActiveFixtureId(null);
      setEditingXITargetFranchise(null);
      setPreviousSelectionAvailable(false);
      // Also attach source auction if present on disk
      try {
        const auc = await api.getAuction(res.season.sourceAuctionId);
        preservedAuctionIdRef.current = auc.state.id;
        setActiveAuction(auc.state);
      } catch {
        // Season snapshot stands cleanly on its own even if source auction was cleaned up
      }
      setRoute(targetRoute);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && preservedSeasonIdRef.current === seasonId) {
        preservedSeasonIdRef.current = null;
        setRecoverySeasonId(null);
      }
      setGlobalError(err instanceof Error ? err.message : 'Could not load saved season.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleDeleteSavedAuction = async (id: string): Promise<boolean> => {
    setGlobalError(null);
    try {
      // Wait for any in-flight navigation pause on this auction before issuing delete
      if (pauseCoordinatorRef.current.hasPendingPause(id)) {
        await pauseCoordinatorRef.current.waitForPendingPause(id).catch(() => {});
      }
      await api.deleteAuction(id);
      deletedAuctionIdsRef.current.add(id);
      if (preservedAuctionIdRef.current === id) {
        preservedAuctionIdRef.current = null;
      }
      if (recoveryAuctionId === id) {
        setRecoveryAuctionId(null);
      }
      const stored = readStoredSession();
      if (stored && stored.auctionId === id) {
        const nextRoute =
          stored.route === 'AUCTION' || stored.route === 'RESULTS' ? 'HOME' : stored.route;
        writeStoredSession({
          ...stored,
          route: nextRoute,
          auctionId: null
        });
      }
      if (activeAuctionRef.current?.id === id) {
        setActiveAuction(null);
        setActiveResults(null);
        if (!activeSeason) {
          setLastSavedFingerprint(null);
          setLastSavedCompletedMatches(null);
          setDismissedMilestoneKey(null);
        }
        if (routeRef.current === 'AUCTION' || routeRef.current === 'RESULTS') {
          setRoute('HOME');
        }
      }
      setSavedAuctions((prev) => prev.filter((a) => a.id !== id));
      await refreshSavedData();
      return true;
    } catch (err) {
      deletedAuctionIdsRef.current.delete(id);
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete saved auction.');
      return false;
    }
  };

  const handleDeleteSavedSeason = async (id: string): Promise<boolean> => {
    setGlobalError(null);
    try {
      await api.deleteSeason(id);
      deletedSeasonIdsRef.current.add(id);
      if (preservedSeasonIdRef.current === id) {
        preservedSeasonIdRef.current = null;
      }
      if (recoverySeasonId === id) {
        setRecoverySeasonId(null);
      }
      const stored = readStoredSession();
      if (stored && stored.seasonId === id) {
        const seasonRoutes: AppRoute[] = [
          'SQUAD_READY',
          'TOURNAMENT',
          'TOURNAMENT_SETUP',
          'FIXTURES',
          'MATCH_PREP',
          'MATCH_TOSS',
          'MATCH_READY',
          'LIVE_MATCH',
          'STANDINGS'
        ];
        writeStoredSession({
          ...stored,
          route: seasonRoutes.includes(stored.route) ? 'HOME' : stored.route,
          seasonId: null,
          fixtureId: null
        });
      }
      if (queuedImpactRequestRef.current?.seasonId === id) {
        queuedImpactRequestRef.current = null;
        setQueuedImpactPending(false);
      }
      if (activeSeason?.id === id) {
        if (simNotice && activeSeason.fixtures.some((f) => f.id === simNotice.fixtureId)) {
          setSimNotice(null);
        }
        setActiveSeason(null);
        setActiveFixtureId(null);
        setEditingXITargetFranchise(null);
        setMatchControlFixtureId(null);
        setPreviousSelectionAvailable(false);
        setLastSavedFingerprint(null);
        setLastSavedCompletedMatches(null);
        setDismissedMilestoneKey(null);
        if (
          routeRef.current === 'SQUAD_READY' ||
          routeRef.current === 'TOURNAMENT' ||
          routeRef.current === 'TOURNAMENT_SETUP' ||
          routeRef.current === 'FIXTURES' ||
          routeRef.current === 'MATCH_PREP' ||
          routeRef.current === 'MATCH_TOSS' ||
          routeRef.current === 'MATCH_READY' ||
          routeRef.current === 'LIVE_MATCH' ||
          routeRef.current === 'STANDINGS'
        ) {
          setRoute('HOME');
        }
      }
      setSavedSeasons((prev) => prev.filter((s) => s.id !== id));
      await refreshSavedData();
      return true;
    } catch (err) {
      deletedSeasonIdsRef.current.delete(id);
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete season snapshot.');
      return false;
    }
  };

  const handleViewResults = async () => {
    if (!activeAuction) return;
    try {
      const rep = await api.getResults(activeAuction.id);
      setActiveResults(rep.report);
      setRoute('RESULTS');
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to load auction results.');
    }
  };

  const handleResolveCompliance = async (franchiseCode?: FranchiseCode) => {
    if (!activeSeason) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.resolveSeasonCompliance(activeSeason.id, {
        mode: 'AUTO_RESOLVE',
        franchiseCode
      });
      setActiveSeason(res.season);
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to resolve squad rules.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleSaveTournamentSetup = async (
    tournamentConfig: Partial<TournamentSetupConfig>,
    finalize: boolean
  ) => {
    if (!activeSeason) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.updateSeasonConfig(activeSeason.id, tournamentConfig, finalize);
      setActiveSeason(res.season);
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to save tournament configuration.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleUpdateControlSettings = async (controlSettings: ControlSettings) => {
    if (!activeSeason) return;
    const res = await api.updateSeasonConfig(activeSeason.id, { controlSettings }, false);
    setActiveSeason(res.season);
    void refreshSavedData();
  };

  const handleGenerateSchedule = async (
    forceReset = false,
    configOverride?: Partial<TournamentSetupConfig>
  ) => {
    if (!activeSeason) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      if (configOverride) {
        await api.updateSeasonConfig(activeSeason.id, configOverride, true);
      }
      const res = await api.generateSeasonFixtures(activeSeason.id, forceReset);
      setActiveSeason(res.season);
      setFixtureFranchiseFilter('ALL');
      setRoute('TOURNAMENT');
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to generate fixture schedule.');
    } finally {
      setBusySeason(false);
    }
  };

  const openFixturesView = (franchise: FranchiseCode | 'ALL' = 'ALL') => {
    setEditingXITargetFranchise(null);
    setFixtureFranchiseFilter(franchise);
    setRoute('FIXTURES');
  };

  // ==================== PHASE 3 & 4 MATCH CONTROL & LIVE SIMULATION ====================

  const handlePlayMatchRequest = (fixtureId: string) => {
    if (!activeSeason) return;
    setGlobalError(null);
    setEditingXITargetFranchise(null);
    const fixture = activeSeason.fixtures.find((f) => f.id === fixtureId);
    if (!fixture) return;

    if (fixture.matchState || fixture.status === 'IN_PROGRESS' || fixture.status === 'COMPLETED') {
      setActiveFixtureId(fixture.id);
      setRoute('LIVE_MATCH');
      return;
    }

    setMatchControlFixtureId(fixture.id);
  };

  const handleOpenLiveMatch = (fixtureId: string) => {
    if (!activeSeason) return;
    setGlobalError(null);
    setEditingXITargetFranchise(null);
    const fixture = activeSeason.fixtures.find((f) => f.id === fixtureId);
    if (!fixture) return;
    if (fixture.matchState) {
      setActiveFixtureId(fixture.id);
      setRoute('LIVE_MATCH');
    } else {
      handlePlayMatchRequest(fixtureId);
    }
  };

  const handleConfirmMatchControl = async (
    controlledFranchise: FranchiseCode,
    controlSettingsOverride: ControlSettings | null
  ) => {
    if (!activeSeason || !matchControlFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    setSimNotice(null);
    try {
      const res = await api.setupMatchControl(activeSeason.id, matchControlFixtureId, {
        controlMode: 'MANUAL_SINGLE_TEAM',
        controlledFranchise,
        controlSettingsOverride
      });
      setActiveSeason(res.season);
      setActiveFixtureId(res.fixture.id);
      setEditingXITargetFranchise(null);
      setPreviousSelectionAvailable(res.previousSelectionAvailable);
      setMatchControlFixtureId(null);

      if (res.fixture.matchState) {
        setRoute('LIVE_MATCH');
        return;
      }

      const stage = res.fixture.preparation?.stage;
      if (stage === 'MATCH_READY') setRoute('MATCH_READY');
      else if (stage === 'TOSS') setRoute('MATCH_TOSS');
      else setRoute('MATCH_PREP');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to initialize match control.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleSimulateMatch = async (fixtureId: string, openAfterSim = false) => {
    if (!activeSeason) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.startOrSimulateMatch(activeSeason.id, fixtureId, true);
      setActiveSeason(res.season);
      setMatchControlFixtureId(null);
      const summary =
        res.fixture.result?.marginText ??
        `${res.fixture.homeFranchise} vs ${res.fixture.awayFranchise} simulated.`;
      setSimNotice({ fixtureId: res.fixture.id, summary });
      if (openAfterSim) {
        setActiveFixtureId(res.fixture.id);
        setRoute('LIVE_MATCH');
      }
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to simulate match.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleStartLiveMatchFromReady = async () => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    setSimNotice(null);
    try {
      const res = await api.startOrSimulateMatch(activeSeason.id, activeFixtureId, false);
      setActiveSeason(res.season);
      setRoute('LIVE_MATCH');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to start live match.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleStepLiveMatch = async (mode: 'BALL' | 'OVER' | 'FAST') => {
    if (!activeSeason || !activeFixtureId) return;
    stepInFlightRef.current = true;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.stepLiveMatch(activeSeason.id, activeFixtureId, mode);
      let latestSeason = res.season;
      setActiveSeason(latestSeason);

      const queued = queuedImpactRequestRef.current;
      if (queued && res.fixture.status !== 'COMPLETED') {
        queuedImpactRequestRef.current = null;
        setQueuedImpactPending(false);
        try {
          const impRes = await api.openImpactWindow(queued.seasonId, queued.fixtureId);
          latestSeason = impRes.season;
          setActiveSeason(latestSeason);
        } catch (impErr) {
          setGlobalError(
            impErr instanceof Error ? impErr.message : 'Unable to open Impact Player window.'
          );
        }
      } else if (queued) {
        queuedImpactRequestRef.current = null;
        setQueuedImpactPending(false);
      }

      if (res.fixture.status === 'COMPLETED') {
        void refreshSavedData();
      }
    } catch (err) {
      queuedImpactRequestRef.current = null;
      setQueuedImpactPending(false);
      setGlobalError(err instanceof Error ? err.message : 'Failed to advance live match.');
    } finally {
      stepInFlightRef.current = false;
      setBusySeason(false);
    }
  };

  const handleOpenImpactWindow = async () => {
    if (!activeSeason || !activeFixtureId) return;
    setGlobalError(null);
    // If a delivery step is currently in-flight, queue opening immediately at the next ball boundary
    if (stepInFlightRef.current) {
      queuedImpactRequestRef.current = { seasonId: activeSeason.id, fixtureId: activeFixtureId };
      setQueuedImpactPending(true);
      return;
    }

    setBusySeason(true);
    try {
      const res = await api.openImpactWindow(activeSeason.id, activeFixtureId);
      setActiveSeason(res.season);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to open Impact Player window.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleDeletePlayedMatch = async (fixtureId: string) => {
    if (!activeSeason) return;
    setBusySeason(true);
    setGlobalError(null);
    setSimNotice(null);
    try {
      const res = await api.deletePlayedMatch(activeSeason.id, fixtureId);
      setActiveSeason(res.season);
      if (activeFixtureId === fixtureId) {
        setActiveFixtureId(null);
        setEditingXITargetFranchise(null);
        if (
          route === 'LIVE_MATCH' ||
          route === 'MATCH_PREP' ||
          route === 'MATCH_TOSS' ||
          route === 'MATCH_READY'
        ) {
          setRoute('FIXTURES');
        }
      }
      void refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete played match.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleSubmitLiveMatchDecision = async (payload: {
    type:
      | 'SELECT_NEXT_BATTER'
      | 'SELECT_BOWLER'
      | 'IMPACT_PLAYER_DECISION'
      | 'START_SECOND_INNINGS';
    playerId?: string;
    replacePlayerId?: string;
    skipImpact?: boolean;
  }) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.submitLiveMatchDecision(activeSeason.id, activeFixtureId, payload);
      setActiveSeason(res.season);
      if (res.fixture.status === 'COMPLETED') {
        void refreshSavedData();
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to apply match decision.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleFinishLiveMatchWithAI = async () => {
    if (!activeSeason || !activeFixtureId) return;
    await handleSimulateMatch(activeFixtureId, true);
  };

  const handleSaveMatchSelection = async (
    selection: TeamMatchSelection,
    confirm: boolean,
    franchiseCode?: FranchiseCode
  ) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    const targetCode = franchiseCode ?? editingXITargetFranchise ?? selection.franchiseCode;
    try {
      const res = await api.saveMatchSelection(activeSeason.id, activeFixtureId, {
        franchiseCode: targetCode,
        selection,
        confirm
      });
      setActiveSeason(res.season);
      if (confirm && res.fixture.preparation?.stage === 'TOSS') {
        setEditingXITargetFranchise(null);
        setRoute('MATCH_TOSS');
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to save Playing XI selection.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleReusePreviousSelection = async (franchiseCode?: FranchiseCode) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    const targetCode = franchiseCode ?? editingXITargetFranchise ?? undefined;
    try {
      const res = await api.saveMatchSelection(activeSeason.id, activeFixtureId, {
        franchiseCode: targetCode,
        copyFromPrevious: true
      });
      setActiveSeason(res.season);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to reuse previous match XI.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleAutoSuggestSelection = async (franchiseCode?: FranchiseCode) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    const targetCode = franchiseCode ?? editingXITargetFranchise ?? undefined;
    try {
      const res = await api.saveMatchSelection(activeSeason.id, activeFixtureId, {
        franchiseCode: targetCode,
        autoSuggest: true
      });
      setActiveSeason(res.season);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to auto-suggest Playing XI.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleEditPlayingXI = async (targetFranchiseCode?: FranchiseCode) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.reopenMatchSelection(
        activeSeason.id,
        activeFixtureId,
        targetFranchiseCode
      );
      setActiveSeason(res.season);
      setEditingXITargetFranchise(targetFranchiseCode ?? null);
      setRoute('MATCH_PREP');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to reopen Playing XI.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleConductMatchToss = async () => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.conductMatchToss(activeSeason.id, activeFixtureId);
      setActiveSeason(res.season);
      if (res.fixture.preparation?.stage === 'MATCH_READY') {
        setRoute('MATCH_READY');
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to conduct toss.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleSubmitTossDecision = async (decision: TossDecision) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.submitTossDecision(activeSeason.id, activeFixtureId, decision);
      setActiveSeason(res.season);
      setRoute('MATCH_READY');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to record toss decision.');
    } finally {
      setBusySeason(false);
    }
  };

  const openActiveAuctionRoom = (auction: AuctionState) => {
    void (async () => {
      try {
        const pendingPaused = await pauseCoordinatorRef.current.waitForPendingPause(auction.id);
        if (pendingPaused) {
          applyPausedAuctionIfCurrent(pendingPaused);
        }
        const fresh = await fetchWithTransientRetry(() => api.getAuction(auction.id), 2);
        preservedAuctionIdRef.current = fresh.state.id;
        setRecoveryAuctionId(null);
        setActiveAuction(fresh.state);
      } catch {
        // Fall back to existing client state if server fetch fails transiently
      }
      setRoute('AUCTION');
    })();
  };

  const handleContinueLatest = () => {
    if (activeSeason) {
      if (activeSeason.fixtures.length > 0) {
        setRoute('TOURNAMENT');
      } else {
        setRoute(activeSeason.status === 'TOURNAMENT_SETUP_READY' ? 'TOURNAMENT_SETUP' : 'SQUAD_READY');
      }
      return;
    }
    if (recoverySeasonId) {
      void handleOpenSeason(recoverySeasonId, 'TOURNAMENT');
      return;
    }
    if (activeAuction) {
      if (activeAuction.phase === 'COMPLETED') {
        void handleOpenSquadReadyFromAuctionId(activeAuction.id);
      } else {
        openActiveAuctionRoom(activeAuction);
      }
      return;
    }
    if (savedSeasons[0]) {
      void handleOpenSeason(savedSeasons[0].id, 'TOURNAMENT');
      return;
    }
    if (savedAuctions[0]) {
      void handleResumeAuction(savedAuctions[0].id);
      return;
    }
    setRoute('SAVED_GAMES');
  };

  const handleNavigate = (nextRoute: AppRoute) => {
    setGlobalError(null);
    const currentRoute = routeRef.current;
    const currentAuction = activeAuctionRef.current;
    const targetRoute: AppRoute =
      nextRoute === 'SETUP' && currentAuction && currentAuction.phase !== 'COMPLETED'
        ? 'AUCTION'
        : nextRoute;

    if (targetRoute === 'AUCTION') {
      if (currentAuction) {
        openActiveAuctionRoom(currentAuction);
      } else {
        setRoute('AUCTION');
      }
      return;
    }

    const leavingActiveAuction =
      currentRoute === 'AUCTION' &&
      currentAuction !== null &&
      isAuctionPausablePhase(currentAuction.phase);

    setRoute(targetRoute);

    if (leavingActiveAuction && currentAuction) {
      void (async () => {
        const outcome = await pauseCoordinatorRef.current.pauseIfActive(currentAuction, (id) =>
          api.pauseAuction(id)
        );
        if (outcome.pausedState) {
          applyPausedAuctionIfCurrent(outcome.pausedState);
        } else if (outcome.error) {
          setGlobalError(
            `Unable to pause live auction on the server (${outcome.error}). Auction state was not marked as paused.`
          );
        }
        if (targetRoute === 'HOME' || targetRoute === 'SAVED_GAMES') {
          void refreshSavedData();
        }
      })();
      return;
    }

    if (targetRoute === 'HOME' || targetRoute === 'SAVED_GAMES') {
      void refreshSavedData();
    }
  };

  const primaryCtaLabel = activeSeason
    ? activeSeason.fixtures.length > 0
      ? `Fixtures (${activeSeason.fixtures.length})`
      : 'Tournament Setup'
    : activeAuction
      ? activeAuction.phase === 'COMPLETED'
        ? 'Review Squads'
        : 'Live Auction Room'
      : 'Start Mega Auction';

  const handlePrimaryCta = () => {
    if (activeSeason) {
      if (activeSeason.fixtures.length > 0) {
        setFixtureFranchiseFilter('ALL');
        handleNavigate('FIXTURES');
      } else {
        handleNavigate('TOURNAMENT_SETUP');
      }
    } else if (activeAuction) {
      if (activeAuction.phase === 'COMPLETED') {
        void handleOpenSquadReadyFromAuctionId(activeAuction.id);
      } else {
        openActiveAuctionRoom(activeAuction);
      }
    } else {
      handleNavigate('SETUP');
    }
  };

  const triggerJsonDownload = (filename: string, payload: unknown) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportAuction = async (id: string, name: string): Promise<boolean> => {
    setGlobalError(null);
    try {
      const data = await api.exportAuction(id);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'auction';
      triggerJsonDownload(`ipl-${slug}-auction-backup.json`, data);
      return true;
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to export auction backup.');
      return false;
    }
  };

  const handleExportSeason = async (id: string, name: string): Promise<boolean> => {
    setGlobalError(null);
    try {
      const data = await api.exportSeason(id);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'season';
      triggerJsonDownload(`ipl-${slug}-season-backup.json`, data);
      return true;
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to export season backup.');
      return false;
    }
  };

  const handleImportBackup = async (
    payload: unknown,
    overwrite = false
  ): Promise<{ ok: boolean; conflict?: boolean; message: string }> => {
    const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const isSeason =
      obj?.kind === 'SEASON' ||
      (obj !== null && 'fixtures' in obj && 'tournamentConfig' in obj && 'sourceAuctionId' in obj);
    try {
      if (isSeason) {
        const res = await api.importSeason(payload, overwrite);
        deletedSeasonIdsRef.current.delete(res.season.id);
        await refreshSavedData();
        return {
          ok: true,
          message: `Imported season "${res.season.tournamentConfig.tournamentName}" (${res.season.fixtures.length} fixtures).`
        };
      }
      const res = await api.importAuction(payload, overwrite);
      deletedAuctionIdsRef.current.delete(res.state.id);
      await refreshSavedData();
      return {
        ok: true,
        message: `Imported auction "${res.state.config.auctionName}" (Lot ${res.state.lotNumber}/${res.state.queuePlayerIds.length}).`
      };
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        return { ok: false, conflict: true, message: err.message };
      }
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to import JSON backup.'
      };
    }
  };

  const completedAuctions = savedAuctions.filter((a) => a.phase === 'COMPLETED');
  const currentFingerprint = computeGameStateFingerprint(
    activeAuction,
    activeSeason,
    activeFixtureId
  );
  const isDirtySinceLastSave = Boolean(
    (activeAuction || activeSeason) &&
      lastSavedFingerprint !== null &&
      currentFingerprint !== lastSavedFingerprint
  );
  const canSavePortableGame = Boolean(
    activeSeason || activeAuction || savedSeasons.length > 0 || savedAuctions.length > 0
  );

  const milestoneReminder = evaluateUnsavedMilestoneReminder({
    auction: activeAuction,
    season: activeSeason,
    isDirtySinceLastSave,
    lastSavedAt,
    lastSavedCompletedMatches,
    route
  });

  const handleSavePortableGame = async (overrideIds?: {
    auctionId?: string;
    seasonId?: string;
  }): Promise<boolean> => {
    setGlobalError(null);
    setSavingPortable(true);
    try {
      const hasExplicitOverride = Boolean(overrideIds?.auctionId || overrideIds?.seasonId);
      const targetSeasonId = hasExplicitOverride
        ? (overrideIds?.seasonId ?? null)
        : (activeSeason?.id ?? savedSeasons[0]?.id ?? null);
      const targetAuctionId = hasExplicitOverride
        ? (overrideIds?.auctionId ?? null)
        : (activeAuction?.id ?? (!targetSeasonId ? (savedAuctions[0]?.id ?? null) : null));
      const targetFixtureId = hasExplicitOverride
        ? (targetSeasonId ? saveFallbackFixtureId(activeSeason, targetSeasonId) : null)
        : (activeFixtureId ?? saveFallbackFixtureId(activeSeason));

      const { filename, save } = await api.exportPortableSave({
        auctionId: targetAuctionId,
        seasonId: targetSeasonId,
        activeFixtureId: targetFixtureId,
        activeRouteHint: hasExplicitOverride ? undefined : route
      });

      const generated = triggerPortableSaveFileDownload(filename, save);
      if (!generated) {
        setGlobalError('Portable save file download could not be initiated.');
        return false;
      }

      setPortableSaveNotice({
        filename,
        gameName: save.metadata.gameName,
        stageLabel: save.metadata.stageLabel,
        savedAt: save.metadata.savedAt
      });
      setLastSavedAt(save.metadata.savedAt);
      setLastSavedFilename(filename);
      const exportedCurrentGame =
        !hasExplicitOverride ||
        Boolean(targetSeasonId && targetSeasonId === activeSeason?.id) ||
        Boolean(targetAuctionId && targetAuctionId === activeAuction?.id);
      if (exportedCurrentGame) {
        setLastSavedFingerprint(currentFingerprint);
        setLastSavedCompletedMatches(
          activeSeason
            ? activeSeason.fixtures.filter((f) => f.status === 'COMPLETED').length
            : null
        );
        setDismissedMilestoneKey(null);
      }
      setSessionSaveHistory((prev) =>
        addSessionSaveHistoryEntry(prev, {
          saveId: save.metadata.saveId,
          filename,
          gameName: save.metadata.gameName,
          savedAt: save.metadata.savedAt,
          stageLabel: save.metadata.stageLabel,
          auctionId: save.auction?.id ?? null,
          seasonId: save.season?.id ?? null,
          activeFixtureId: save.metadata.activeFixtureId ?? null,
          snapshot: save
        })
      );
      return true;
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to generate portable game save file.'
      );
      return false;
    } finally {
      setSavingPortable(false);
    }
  };

  const handleConfirmRestorePortableSave = async (payload: {
    rawJson: string;
    savedAt?: string;
    mode: PortableSaveRestoreMode;
    confirmReplace: boolean;
  }) => {
    setGlobalError(null);
    setRestoringPortable(true);
    try {
      const res = await api.restorePortableSave({
        rawJson: payload.rawJson,
        mode: payload.mode,
        confirmReplace: payload.confirmReplace
      });
      if (res.auction?.id) deletedAuctionIdsRef.current.delete(res.auction.id);
      if (res.season?.id) deletedSeasonIdsRef.current.delete(res.season.id);
      preservedAuctionIdRef.current = res.auction?.id ?? null;
      preservedSeasonIdRef.current = res.season?.id ?? null;
      setRecoveryAuctionId(null);
      setRecoverySeasonId(null);
      setSimNotice(null);
      setMatchControlFixtureId(null);
      setActiveResults(null);
      setActiveAuction(res.auction ?? null);
      setActiveSeason(res.season ?? null);
      setActiveFixtureId(res.activeFixtureId ?? null);
      setPreviousSelectionAvailable(false);

      const restoredFingerprint = computeGameStateFingerprint(
        res.auction ?? null,
        res.season ?? null,
        res.activeFixtureId ?? null
      );
      setLastSavedFingerprint(restoredFingerprint);
      setLastSavedCompletedMatches(
        res.season ? res.season.fixtures.filter((f) => f.status === 'COMPLETED').length : null
      );
      setDismissedMilestoneKey(null);
      setLastSavedAt(payload.savedAt ?? res.season?.updatedAt ?? res.auction?.updatedAt ?? null);

      setShowRestoreModal(false);
      setRoute(mapPortableRouteString(res.recommendedRoute));
      void refreshSavedData();
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Unable to restore portable game save file.'
      );
      throw err;
    } finally {
      setRestoringPortable(false);
    }
  };
  const activeFixture =
    activeSeason && activeFixtureId
      ? activeSeason.fixtures.find((f) => f.id === activeFixtureId) ?? null
      : null;
  const matchControlFixture =
    activeSeason && matchControlFixtureId
      ? activeSeason.fixtures.find((f) => f.id === matchControlFixtureId) ?? null
      : null;

  return (
    <div className="min-h-screen bg-[#050811] broadcast-stage-glow text-slate-100 flex flex-col">
      <TopNav
        activeRoute={route}
        onNavigate={handleNavigate}
        ctaLabel={primaryCtaLabel}
        onPrimaryCta={handlePrimaryCta}
      />

      {globalError && (
        <div className="mx-auto mt-4 w-full max-w-[1440px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            <span>{globalError}</span>
            <div className="flex items-center gap-3">
              {recoveryAuctionId && (
                <button
                  type="button"
                  onClick={() => void handleResumeAuction(recoveryAuctionId)}
                  className="rounded bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  Retry Restore Auction
                </button>
              )}
              {recoverySeasonId && (
                <button
                  type="button"
                  disabled={busySeason}
                  onClick={() => void handleOpenSeason(recoverySeasonId, route)}
                  className="rounded bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {busySeason ? 'Restoring...' : 'Retry Restore'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="font-semibold text-white hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {simNotice && route !== 'LIVE_MATCH' && (
        <div className="mx-auto mt-4 w-full max-w-[1440px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-100">
            <span>
              <strong className="text-emerald-300">Match Completed:</strong> {simNotice.summary}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSimNotice(null);
                  handleOpenLiveMatch(simNotice.fixtureId);
                }}
                className="rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                Open Scorecard
              </button>
              <button
                type="button"
                onClick={() => setSimNotice(null)}
                className="font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {portableSaveNotice && (
        <div
          data-testid="portable-save-toast"
          className="mx-auto mt-4 w-full max-w-[1440px] px-4 sm:px-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-400/45 bg-emerald-500/12 px-4 py-2.5 text-xs text-emerald-100">
            <span>
              <strong className="text-emerald-300">Game Saved Successfully:</strong>{' '}
              <span className="font-mono text-white">{portableSaveNotice.filename}</span> ·{' '}
              {portableSaveNotice.stageLabel}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowSaveHistoryModal(true)}
                className="font-semibold text-emerald-300 hover:underline cursor-pointer"
              >
                Save History ({sessionSaveHistory.length})
              </button>
              <button
                type="button"
                onClick={() => setPortableSaveNotice(null)}
                className="font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {milestoneReminder &&
        !portableSaveNotice &&
        dismissedMilestoneKey !== milestoneReminder.milestoneKey && (
          <div
            data-testid="milestone-backup-reminder"
            className="mx-auto mt-4 w-full max-w-[1440px] px-4 sm:px-6"
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2 text-xs ${
                milestoneReminder.severity === 'warn'
                  ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
                  : 'border-sky-400/35 bg-sky-500/10 text-sky-100'
              }`}
            >
              <span>{milestoneReminder.message}</span>
              <div className="flex flex-wrap items-center gap-3">
                <SaveGameButton
                  onClick={() => void handleSavePortableGame()}
                  busy={savingPortable}
                  variant="compact"
                  label="SAVE GAME"
                />
                <button
                  type="button"
                  onClick={() => setShowSaveHistoryModal(true)}
                  className="font-semibold text-slate-200 hover:text-white hover:underline cursor-pointer"
                >
                  Save History{sessionSaveHistory.length > 0 ? ` (${sessionSaveHistory.length})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedMilestoneKey(milestoneReminder.milestoneKey)}
                  className="font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

      <div className="flex-1">
        {route === 'HOME' && (
          <HomeView
            savedAuctions={savedAuctions}
            savedSeasons={savedSeasons}
            loadingSaves={loadingSaves}
            catalogSummary={catalogSummary}
            onStartNew={() => setRoute('SETUP')}
            onOpenNewGameModal={() => setShowNewGameModal(true)}
            onOpenRestoreModal={() => setShowRestoreModal(true)}
            onSaveGame={() => handleSavePortableGame()}
            canSaveGame={canSavePortableGame}
            savingPortable={savingPortable}
            isDirtySinceLastSave={isDirtySinceLastSave}
            lastSavedAt={lastSavedAt}
            onOpenSaveHistory={() => setShowSaveHistoryModal(true)}
            onContinueLatest={handleContinueLatest}
            onOpenMyFranchise={() => setRoute('MY_FRANCHISE')}
            onOpenTournament={() => setRoute('TOURNAMENT')}
            onOpenSavedGames={() => setRoute('SAVED_GAMES')}
            onOpenPlayerPool={() => setRoute('PLAYERS')}
            onOpenVenues={() => setRoute('VENUES')}
            onOpenSimulator={() => setRoute('SIMULATOR')}
            onDeleteAuction={handleDeleteSavedAuction}
            onDeleteSeason={handleDeleteSavedSeason}
            onResumeAuction={(id) => void handleResumeAuction(id)}
            onOpenSeason={(id) => void handleOpenSeason(id, 'TOURNAMENT')}
            onCreateSeasonFromAuction={(id) => void handleOpenSquadReadyFromAuctionId(id)}
          />
        )}

        {route === 'SETUP' && (
          <SetupView
            onStartAuction={handleStartAuction}
            isSubmitting={creating}
            catalogSummary={catalogSummary}
          />
        )}

        {route === 'AUCTION' && activeAuction && (
          <AuctionRoomView
            auctionState={activeAuction}
            onStateChange={setActiveAuction}
            onViewResults={() => void handleViewResults()}
            onContinueToSquadReview={() => void handleOpenSquadReadyFromAuctionId(activeAuction.id)}
            onDeleteAuction={() => void handleDeleteSavedAuction(activeAuction.id)}
            onSaveGame={() => handleSavePortableGame({ auctionId: activeAuction.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'SQUAD_READY' && activeSeason && (
          <SquadReadyView
            season={activeSeason}
            onSeasonChange={setActiveSeason}
            onResolveCompliance={handleResolveCompliance}
            onStartTournament={() =>
              setRoute(activeSeason.fixtures.length > 0 ? 'TOURNAMENT' : 'TOURNAMENT_SETUP')
            }
            onViewDetailedResults={() => void handleViewResults()}
            resolvingCompliance={busySeason}
            onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'RESULTS' && activeResults && (
          <ResultsView
            report={activeResults}
            userFranchise={activeAuction?.config.userFranchise}
            onStartNew={() => setRoute('SETUP')}
            onContinueToSquadReview={
              activeAuction && activeAuction.phase === 'COMPLETED'
                ? () => void handleOpenSquadReadyFromAuctionId(activeAuction.id)
                : undefined
            }
          />
        )}

        {recoverySeasonId &&
        !activeSeason &&
        (route === 'TOURNAMENT' ||
          route === 'TOURNAMENT_SETUP' ||
          route === 'FIXTURES' ||
          route === 'STANDINGS' ||
          route === 'SQUAD_READY') ? (
          <div className="mx-auto max-w-2xl px-4 py-14 text-center space-y-5">
            <p className="text-xs font-semibold tracking-widest text-amber-400">
              Session Recovery
            </p>
            <h1 className="font-display text-3xl font-extrabold text-white">
              Reconnect to Your Saved Tournament Season
            </h1>
            <p className="text-sm text-slate-300">
              The server was temporarily unreachable while restoring your active season. Your season pointer has been preserved safely.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                disabled={busySeason}
                onClick={() => void handleOpenSeason(recoverySeasonId, route)}
                className="rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
              >
                {busySeason ? 'Restoring Season...' : 'Retry Restoring Season'}
              </button>
              <button
                type="button"
                onClick={() => setRoute('SAVED_GAMES')}
                className="rounded-lg border border-white/15 bg-[#0B111E] px-5 py-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                Browse Saved Games
              </button>
            </div>
          </div>
        ) : (
          <>
            {route === 'TOURNAMENT' && activeSeason && activeSeason.fixtures.length > 0 && (
              <TournamentDashboardView
                season={activeSeason}
                busy={busySeason}
                onGenerateSchedule={(forceReset) => handleGenerateSchedule(Boolean(forceReset))}
                onOpenFixtures={(franchise) => openFixturesView(franchise ?? 'ALL')}
                onPlayMatch={handlePlayMatchRequest}
                onSimulateMatch={(fid) => handleSimulateMatch(fid, false)}
                onOpenLiveMatch={handleOpenLiveMatch}
                onDeleteMatch={handleDeletePlayedMatch}
                onOpenStandings={() => setRoute('STANDINGS')}
                onOpenSetup={() => setRoute('TOURNAMENT_SETUP')}
                onOpenSquadReview={() => setRoute('SQUAD_READY')}
                onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
                savingPortable={savingPortable}
              />
            )}

            {((route === 'TOURNAMENT' && (!activeSeason || activeSeason.fixtures.length === 0)) ||
              route === 'TOURNAMENT_SETUP') && (
              <TournamentSetupView
                season={activeSeason}
                completedAuctions={completedAuctions}
                onFinalizeFromAuction={handleOpenSquadReadyFromAuctionId}
                onSaveTournamentSetup={handleSaveTournamentSetup}
                onGenerateSchedule={(cfg, forceReset) => handleGenerateSchedule(forceReset, cfg)}
                onOpenDashboard={() => setRoute('TOURNAMENT')}
                onOpenFixtures={() => openFixturesView('ALL')}
                onBackToSquadReview={() => setRoute('SQUAD_READY')}
                onStartNewAuction={() => setRoute('SETUP')}
                busy={busySeason}
                onSaveGame={
                  activeSeason
                    ? () => handleSavePortableGame({ seasonId: activeSeason.id })
                    : undefined
                }
                savingPortable={savingPortable}
              />
            )}

            {route === 'FIXTURES' && activeSeason && (
              <FixtureCalendarView
                season={activeSeason}
                busy={busySeason}
                initialFranchiseFilter={fixtureFranchiseFilter}
                onBackToDashboard={() => setRoute('TOURNAMENT')}
                onOpenSetup={() => setRoute('TOURNAMENT_SETUP')}
                onOpenStandings={() => setRoute('STANDINGS')}
                onPlayMatch={handlePlayMatchRequest}
                onSimulateMatch={(fid) => handleSimulateMatch(fid, false)}
                onOpenLiveMatch={handleOpenLiveMatch}
                onDeleteMatch={handleDeletePlayedMatch}
                onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
                savingPortable={savingPortable}
              />
            )}

            {route === 'FIXTURES' && !activeSeason && (
              <TournamentSetupView
                season={null}
                completedAuctions={completedAuctions}
                onFinalizeFromAuction={handleOpenSquadReadyFromAuctionId}
                onSaveTournamentSetup={handleSaveTournamentSetup}
                onGenerateSchedule={(cfg, forceReset) => handleGenerateSchedule(forceReset, cfg)}
                onOpenDashboard={() => setRoute('TOURNAMENT')}
                onOpenFixtures={() => openFixturesView('ALL')}
                onBackToSquadReview={() => setRoute('SQUAD_READY')}
                onStartNewAuction={() => setRoute('SETUP')}
                busy={busySeason}
              />
            )}
          </>
        )}

        {route === 'MATCH_PREP' && activeSeason && activeFixture && (
          <PlayingXISelectionView
            season={activeSeason}
            fixture={activeFixture}
            editingFranchiseCode={editingXITargetFranchise}
            previousSelectionAvailable={previousSelectionAvailable}
            busy={busySeason}
            onSaveDraft={(sel, code) => handleSaveMatchSelection(sel, false, code)}
            onConfirmSelection={(sel, code) => handleSaveMatchSelection(sel, true, code)}
            onReusePrevious={(code) => handleReusePreviousSelection(code)}
            onAutoSuggest={(code) => handleAutoSuggestSelection(code)}
            onBackToCalendar={() => openFixturesView('ALL')}
            onProceedToToss={() => setRoute('MATCH_TOSS')}
            onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'MATCH_TOSS' && activeSeason && activeFixture && (
          <TossSimulatorView
            season={activeSeason}
            fixture={activeFixture}
            busy={busySeason}
            onConductToss={handleConductMatchToss}
            onSubmitTossDecision={handleSubmitTossDecision}
            onEditPlayingXI={handleEditPlayingXI}
            onProceedToMatchReady={() => setRoute('MATCH_READY')}
            onBackToDashboard={() => setRoute('TOURNAMENT')}
            onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'MATCH_READY' && activeSeason && activeFixture && (
          <MatchReadyView
            season={activeSeason}
            fixture={activeFixture}
            busy={busySeason}
            onStartMatch={handleStartLiveMatchFromReady}
            onEditPlayingXI={handleEditPlayingXI}
            onBackToFixtures={() => openFixturesView('ALL')}
            onBackToDashboard={() => setRoute('TOURNAMENT')}
            onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'LIVE_MATCH' && activeSeason && activeFixture && (
          <LiveMatchCentreView
            season={activeSeason}
            fixture={activeFixture}
            busy={busySeason}
            queuedImpactPending={queuedImpactPending}
            onStepMatch={handleStepLiveMatch}
            onOpenImpactWindow={handleOpenImpactWindow}
            onSubmitDecision={handleSubmitLiveMatchDecision}
            onFinishWithAI={handleFinishLiveMatchWithAI}
            onDeleteMatch={handleDeletePlayedMatch}
            onBackToFixtures={() => openFixturesView('ALL')}
            onOpenStandings={() => setRoute('STANDINGS')}
            onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'STANDINGS' && activeSeason && (
          <StandingsAndPlayoffsView
            season={activeSeason}
            busy={busySeason}
            onPlayMatch={handlePlayMatchRequest}
            onSimulateMatch={(fid) => handleSimulateMatch(fid, false)}
            onOpenLiveMatch={handleOpenLiveMatch}
            onDeleteMatch={handleDeletePlayedMatch}
            onBackToDashboard={() => setRoute('TOURNAMENT')}
            onSaveGame={() => handleSavePortableGame({ seasonId: activeSeason.id })}
            savingPortable={savingPortable}
          />
        )}

        {route === 'MY_FRANCHISE' && (
          <MyFranchiseView
            season={activeSeason}
            auctionState={activeAuction}
            busy={busySeason}
            onStartNewAuction={() => setRoute('SETUP')}
            onOpenSavedGames={() => setRoute('SAVED_GAMES')}
            onResumeAuctionRoom={() => {
              if (activeAuction) {
                openActiveAuctionRoom(activeAuction);
              } else {
                setRoute('AUCTION');
              }
            }}
            onOpenSquadReady={() => {
              if (activeSeason) setRoute('SQUAD_READY');
              else if (activeAuction) void handleOpenSquadReadyFromAuctionId(activeAuction.id);
            }}
            onOpenTournamentSetup={() =>
              setRoute(activeSeason && activeSeason.fixtures.length > 0 ? 'TOURNAMENT' : 'TOURNAMENT_SETUP')
            }
            onOpenMyFixtures={() => {
              if (activeSeason) openFixturesView(activeSeason.userFranchise);
            }}
            onOpenStandings={() => setRoute('STANDINGS')}
            onPlayMatch={handlePlayMatchRequest}
            onSimulateMatch={(fid) => handleSimulateMatch(fid, false)}
            onOpenLiveMatch={handleOpenLiveMatch}
          />
        )}

        {route === 'SAVED_GAMES' && (
          <SavedGamesView
            savedAuctions={savedAuctions}
            savedSeasons={savedSeasons}
            loading={loadingSaves}
            onStartNewAuction={() => setRoute('SETUP')}
            onResumeAuction={(id) => void handleResumeAuction(id)}
            onDeleteAuction={handleDeleteSavedAuction}
            onOpenSeason={(id) => void handleOpenSeason(id, 'TOURNAMENT')}
            onDeleteSeason={handleDeleteSavedSeason}
            onCreateSeasonFromAuction={(id) => void handleOpenSquadReadyFromAuctionId(id)}
            onExportAuction={handleExportAuction}
            onExportSeason={handleExportSeason}
            onSaveGame={() => handleSavePortableGame()}
            canSaveActiveGame={canSavePortableGame}
            savingPortable={savingPortable}
            onSavePortableEntry={(ids) => handleSavePortableGame(ids)}
            onOpenRestoreModal={() => setShowRestoreModal(true)}
            onOpenSaveHistory={() => setShowSaveHistoryModal(true)}
            onImportBackup={handleImportBackup}
          />
        )}

        {route === 'SETTINGS' && (
          <SettingsView
            season={activeSeason}
            catalogSummary={catalogSummary}
            onUpdateControlSettings={handleUpdateControlSettings}
            onOpenPlayerPool={() => setRoute('PLAYERS')}
            onOpenVenues={() => setRoute('VENUES')}
            onOpenSimulator={() => setRoute('SIMULATOR')}
          />
        )}

        {route === 'PLAYERS' && (
          <AuctionPlayerPoolView
            auctionState={activeAuction}
            onBack={() => {
              if (activeAuction && activeAuction.phase !== 'COMPLETED') {
                openActiveAuctionRoom(activeAuction);
              } else {
                setRoute('HOME');
              }
            }}
          />
        )}
        {route === 'VENUES' && <VenueIntelView />}
        {route === 'SIMULATOR' && <SimulatorView />}
      </div>

      {matchControlFixture && activeSeason && (
        <MatchControlModal
          season={activeSeason}
          fixture={matchControlFixture}
          busy={busySeason}
          onClose={() => setMatchControlFixtureId(null)}
          onConfirmManualControl={handleConfirmMatchControl}
          onSimulateBothAI={() => handleSimulateMatch(matchControlFixture.id, true)}
        />
      )}

      <RestoreGameModal
        isOpen={showRestoreModal}
        busy={restoringPortable}
        onClose={() => setShowRestoreModal(false)}
        onPreviewFile={(rawJson) =>
          api.previewPortableSave(undefined, { rawJson, includeSave: false })
        }
        onConfirmRestore={handleConfirmRestorePortableSave}
      />

      <NewGameModal
        isOpen={showNewGameModal}
        savedAuctions={savedAuctions}
        savedSeasons={savedSeasons}
        onClose={() => setShowNewGameModal(false)}
        onStartFresh={() => setRoute('SETUP')}
        onOpenRestoreModal={() => setShowRestoreModal(true)}
        onDeleteAuction={handleDeleteSavedAuction}
        onDeleteSeason={handleDeleteSavedSeason}
      />

      <SaveHistoryModal
        isOpen={showSaveHistoryModal}
        history={sessionSaveHistory}
        hasActiveGame={canSavePortableGame}
        isDirtySinceLastSave={isDirtySinceLastSave}
        lastSavedAt={lastSavedAt}
        lastSavedFilename={lastSavedFilename}
        onClose={() => setShowSaveHistoryModal(false)}
        onTriggerSaveNow={() => handleSavePortableGame()}
        onRedownloadEntry={(entry) => {
          triggerPortableSaveFileDownload(entry.filename, entry.snapshot);
          setPortableSaveNotice({
            filename: entry.filename,
            gameName: entry.gameName,
            stageLabel: entry.stageLabel,
            savedAt: entry.savedAt
          });
        }}
      />
    </div>
  );
}

function saveFallbackFixtureId(
  activeSeason: SeasonSnapshot | null,
  overrideSeasonId?: string
): string | null {
  if (!activeSeason || (overrideSeasonId && overrideSeasonId !== activeSeason.id)) {
    return null;
  }
  const active = activeSeason.fixtures.find(
    (f) => f.status === 'IN_PROGRESS' || f.preparation !== null
  );
  return active?.id ?? null;
}
