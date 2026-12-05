import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuctionConfig,
  AuctionResultsReport,
  AuctionState,
  ControlSettings,
  FranchiseCode,
  SavedAuctionMeta,
  SavedSeasonMeta,
  SeasonSnapshot,
  TeamMatchSelection,
  TossDecision,
  TournamentSetupConfig
} from './shared/types.ts';
import { api } from './client/api.ts';
import { AuctionRoomView } from './client/components/AuctionRoomView.tsx';
import { FixtureCalendarView } from './client/components/FixtureCalendarView.tsx';
import { HomeView } from './client/components/HomeView.tsx';
import { LiveMatchCentreView } from './client/components/LiveMatchCentreView.tsx';
import { MatchControlModal } from './client/components/MatchControlModal.tsx';
import { MatchReadyView } from './client/components/MatchReadyView.tsx';
import { MyFranchiseView } from './client/components/MyFranchiseView.tsx';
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

export default function App() {
  const [route, setRoute] = useState<AppRoute>('HOME');
  const [savedAuctions, setSavedAuctions] = useState<SavedAuctionMeta[]>([]);
  const [savedSeasons, setSavedSeasons] = useState<SavedSeasonMeta[]>([]);
  const [loadingSaves, setLoadingSaves] = useState(true);
  const [activeAuction, setActiveAuction] = useState<AuctionState | null>(null);
  const [activeResults, setActiveResults] = useState<AuctionResultsReport | null>(null);
  const [activeSeason, setActiveSeason] = useState<SeasonSnapshot | null>(null);
  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(null);
  const [matchControlFixtureId, setMatchControlFixtureId] = useState<string | null>(null);
  const [previousSelectionAvailable, setPreviousSelectionAvailable] = useState(false);
  const [fixtureFranchiseFilter, setFixtureFranchiseFilter] = useState<FranchiseCode | 'ALL'>('ALL');
  const [creating, setCreating] = useState(false);
  const [busySeason, setBusySeason] = useState(false);
  const [queuedImpactPending, setQueuedImpactPending] = useState(false);
  const stepInFlightRef = useRef(false);
  const queuedImpactRequestRef = useRef<{ seasonId: string; fixtureId: string } | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [simNotice, setSimNotice] = useState<{ fixtureId: string; summary: string } | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const refreshSavedData = useCallback(async () => {
    setLoadingSaves(true);
    try {
      const [auctionRes, seasonRes] = await Promise.all([
        api.listSavedAuctions(),
        api.listSavedSeasons()
      ]);
      setSavedAuctions(auctionRes.auctions);
      setSavedSeasons(seasonRes.seasons);
    } catch {
      // Non-fatal
    } finally {
      setLoadingSaves(false);
    }
  }, []);

  // Restore exact active auction / season / route across browser refreshes
  useEffect(() => {
    let active = true;

    async function hydrate() {
      await refreshSavedData();
      const ptr = readStoredSession();
      if (!ptr || !active) {
        if (active) setHydrated(true);
        return;
      }

      let restoredAuction: AuctionState | null = null;
      let restoredSeason: SeasonSnapshot | null = null;

      if (ptr.auctionId) {
        try {
          const res = await api.getAuction(ptr.auctionId);
          restoredAuction = res.state;
        } catch {
          // Auction may have been deleted
        }
      }

      if (ptr.seasonId) {
        try {
          const res = await api.getSeason(ptr.seasonId);
          restoredSeason = res.season;
        } catch {
          // Season may have been deleted
        }
      }

      if (!active) return;

      if (restoredAuction) {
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

      // Navigate back to stored route if supporting entities exist
      if (ptr.route === 'AUCTION' && restoredAuction) {
        setRoute(restoredAuction.phase === 'COMPLETED' && restoredSeason ? 'SQUAD_READY' : 'AUCTION');
      } else if (ptr.route === 'SQUAD_READY' && restoredSeason) {
        setRoute('SQUAD_READY');
      } else if (ptr.route === 'STANDINGS' && restoredSeason) {
        setRoute('STANDINGS');
      } else if (ptr.route === 'FIXTURES' && restoredSeason) {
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

  // Persist route & active entity IDs on any change
  useEffect(() => {
    if (!hydrated) return;
    writeStoredSession({
      route,
      auctionId: activeAuction?.id ?? null,
      seasonId: activeSeason?.id ?? null,
      fixtureId: activeFixtureId
    });
  }, [hydrated, route, activeAuction?.id, activeSeason?.id, activeFixtureId]);

  const handleStartAuction = async (config: AuctionConfig) => {
    setCreating(true);
    setGlobalError(null);
    try {
      const res = await api.createAuction(config);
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
    setBusySeason(true);
    try {
      const [auctionRes, seasonRes] = await Promise.all([
        api.getAuction(auctionId),
        api.createSeasonFromAuction(auctionId)
      ]);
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
      const res = await api.getAuction(id);
      setActiveAuction(res.state);
      if (res.state.phase === 'COMPLETED') {
        await handleOpenSquadReadyFromAuctionId(id);
      } else {
        setActiveResults(null);
        setRoute('AUCTION');
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not resume saved auction.');
    }
  };

  const handleOpenSeason = async (seasonId: string, targetRoute: AppRoute = 'TOURNAMENT') => {
    setGlobalError(null);
    try {
      const res = await api.getSeason(seasonId);
      setActiveSeason(res.season);
      setActiveFixtureId(null);
      setPreviousSelectionAvailable(false);
      // Also attach source auction if present on disk
      try {
        const auc = await api.getAuction(res.season.sourceAuctionId);
        setActiveAuction(auc.state);
      } catch {
        // Season snapshot stands cleanly on its own even if source auction was cleaned up
      }
      setRoute(targetRoute);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not load saved season.');
    }
  };

  const handleDeleteSavedAuction = async (id: string) => {
    try {
      await api.deleteAuction(id);
      if (activeAuction?.id === id) {
        setActiveAuction(null);
        setActiveResults(null);
        if (route === 'AUCTION' || route === 'RESULTS') {
          setRoute('HOME');
        }
      }
      await refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete saved auction.');
    }
  };

  const handleDeleteSavedSeason = async (id: string) => {
    try {
      await api.deleteSeason(id);
      if (activeSeason?.id === id) {
        setActiveSeason(null);
        setActiveFixtureId(null);
        setMatchControlFixtureId(null);
        setPreviousSelectionAvailable(false);
        if (
          route === 'SQUAD_READY' ||
          route === 'TOURNAMENT' ||
          route === 'TOURNAMENT_SETUP' ||
          route === 'FIXTURES' ||
          route === 'MATCH_PREP' ||
          route === 'MATCH_TOSS' ||
          route === 'MATCH_READY' ||
          route === 'LIVE_MATCH' ||
          route === 'STANDINGS'
        ) {
          setRoute('HOME');
        }
      }
      await refreshSavedData();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete season snapshot.');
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
    setFixtureFranchiseFilter(franchise);
    setRoute('FIXTURES');
  };

  // ==================== PHASE 3 & 4 MATCH CONTROL & LIVE SIMULATION ====================

  const handlePlayMatchRequest = (fixtureId: string) => {
    if (!activeSeason) return;
    setGlobalError(null);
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
    confirm: boolean
  ) => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.saveMatchSelection(activeSeason.id, activeFixtureId, {
        selection,
        confirm
      });
      setActiveSeason(res.season);
      if (confirm && res.fixture.preparation?.stage === 'TOSS') {
        setRoute('MATCH_TOSS');
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to save Playing XI selection.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleReusePreviousSelection = async () => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.saveMatchSelection(activeSeason.id, activeFixtureId, {
        copyFromPrevious: true
      });
      setActiveSeason(res.season);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to reuse previous match XI.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleAutoSuggestSelection = async () => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.saveMatchSelection(activeSeason.id, activeFixtureId, {
        autoSuggest: true
      });
      setActiveSeason(res.season);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to auto-suggest Playing XI.');
    } finally {
      setBusySeason(false);
    }
  };

  const handleEditPlayingXI = async () => {
    if (!activeSeason || !activeFixtureId) return;
    setBusySeason(true);
    setGlobalError(null);
    try {
      const res = await api.reopenMatchSelection(activeSeason.id, activeFixtureId);
      setActiveSeason(res.season);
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

  const handleContinueLatest = () => {
    if (activeSeason) {
      if (activeSeason.fixtures.length > 0) {
        setRoute('TOURNAMENT');
      } else {
        setRoute(activeSeason.status === 'TOURNAMENT_SETUP_READY' ? 'TOURNAMENT_SETUP' : 'SQUAD_READY');
      }
      return;
    }
    if (activeAuction) {
      if (activeAuction.phase === 'COMPLETED') {
        void handleOpenSquadReadyFromAuctionId(activeAuction.id);
      } else {
        setRoute('AUCTION');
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
    if (nextRoute === 'HOME' || nextRoute === 'SAVED_GAMES') {
      void refreshSavedData();
    }
    if (nextRoute === 'SETUP' && activeAuction && activeAuction.phase !== 'COMPLETED') {
      setRoute('AUCTION');
      return;
    }
    setRoute(nextRoute);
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
        openFixturesView('ALL');
      } else {
        setRoute('TOURNAMENT_SETUP');
      }
    } else if (activeAuction) {
      if (activeAuction.phase === 'COMPLETED') {
        void handleOpenSquadReadyFromAuctionId(activeAuction.id);
      } else {
        setRoute('AUCTION');
      }
    } else {
      setRoute('SETUP');
    }
  };

  const completedAuctions = savedAuctions.filter((a) => a.phase === 'COMPLETED');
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
          <div className="flex items-center justify-between rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="font-semibold text-white hover:underline cursor-pointer"
            >
              Dismiss
            </button>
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

      <div className="flex-1">
        {route === 'HOME' && (
          <HomeView
            savedAuctions={savedAuctions}
            savedSeasons={savedSeasons}
            loadingSaves={loadingSaves}
            onStartNew={() => setRoute('SETUP')}
            onContinueLatest={handleContinueLatest}
            onOpenMyFranchise={() => setRoute('MY_FRANCHISE')}
            onOpenTournament={() => setRoute('TOURNAMENT')}
            onOpenSavedGames={() => setRoute('SAVED_GAMES')}
            onOpenPlayerPool={() => setRoute('PLAYERS')}
            onOpenVenues={() => setRoute('VENUES')}
            onOpenSimulator={() => setRoute('SIMULATOR')}
            onDeleteAuction={(id) => void handleDeleteSavedAuction(id)}
            onDeleteSeason={(id) => void handleDeleteSavedSeason(id)}
            onResumeAuction={(id) => void handleResumeAuction(id)}
            onOpenSeason={(id) => void handleOpenSeason(id, 'TOURNAMENT')}
            onCreateSeasonFromAuction={(id) => void handleOpenSquadReadyFromAuctionId(id)}
          />
        )}

        {route === 'SETUP' && (
          <SetupView onStartAuction={handleStartAuction} isSubmitting={creating} />
        )}

        {route === 'AUCTION' && activeAuction && (
          <AuctionRoomView
            auctionState={activeAuction}
            onStateChange={setActiveAuction}
            onViewResults={() => void handleViewResults()}
            onContinueToSquadReview={() => void handleOpenSquadReadyFromAuctionId(activeAuction.id)}
            onDeleteAuction={() => void handleDeleteSavedAuction(activeAuction.id)}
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

        {route === 'MATCH_PREP' && activeSeason && activeFixture && (
          <PlayingXISelectionView
            season={activeSeason}
            fixture={activeFixture}
            previousSelectionAvailable={previousSelectionAvailable}
            busy={busySeason}
            onSaveDraft={(sel) => handleSaveMatchSelection(sel, false)}
            onConfirmSelection={(sel) => handleSaveMatchSelection(sel, true)}
            onReusePrevious={handleReusePreviousSelection}
            onAutoSuggest={handleAutoSuggestSelection}
            onBackToCalendar={() => openFixturesView('ALL')}
            onProceedToToss={() => setRoute('MATCH_TOSS')}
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
          />
        )}

        {route === 'MY_FRANCHISE' && (
          <MyFranchiseView
            season={activeSeason}
            auctionState={activeAuction}
            busy={busySeason}
            onStartNewAuction={() => setRoute('SETUP')}
            onOpenSavedGames={() => setRoute('SAVED_GAMES')}
            onResumeAuctionRoom={() => setRoute('AUCTION')}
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
            onDeleteAuction={(id) => void handleDeleteSavedAuction(id)}
            onOpenSeason={(id) => void handleOpenSeason(id, 'TOURNAMENT')}
            onDeleteSeason={(id) => void handleDeleteSavedSeason(id)}
            onCreateSeasonFromAuction={(id) => void handleOpenSquadReadyFromAuctionId(id)}
          />
        )}

        {route === 'SETTINGS' && (
          <SettingsView
            season={activeSeason}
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
                setRoute('AUCTION');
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
    </div>
  );
}
