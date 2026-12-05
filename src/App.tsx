import { useCallback, useEffect, useState } from 'react';
import type {
  AuctionConfig,
  AuctionResultsReport,
  AuctionState,
  SavedAuctionMeta
} from './shared/types.ts';
import { api } from './client/api.ts';
import { AuctionRoomView } from './client/components/AuctionRoomView.tsx';
import { HomeView } from './client/components/HomeView.tsx';
import { PlayerDatabaseView } from './client/components/PlayerDatabaseView.tsx';
import { ResultsView } from './client/components/ResultsView.tsx';
import { SetupView } from './client/components/SetupView.tsx';
import { SimulatorView } from './client/components/SimulatorView.tsx';
import { TopNav, type AppRoute } from './client/components/TopNav.tsx';
import { VenueIntelView } from './client/components/VenueIntelView.tsx';

export default function App() {
  const [route, setRoute] = useState<AppRoute>('HOME');
  const [savedAuctions, setSavedAuctions] = useState<SavedAuctionMeta[]>([]);
  const [loadingSaves, setLoadingSaves] = useState(true);
  const [activeAuction, setActiveAuction] = useState<AuctionState | null>(null);
  const [activeResults, setActiveResults] = useState<AuctionResultsReport | null>(null);
  const [creating, setCreating] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const refreshSavedAuctions = useCallback(async () => {
    setLoadingSaves(true);
    try {
      const res = await api.listSavedAuctions();
      setSavedAuctions(res.auctions);
    } catch {
      // Non-fatal
    } finally {
      setLoadingSaves(false);
    }
  }, []);

  useEffect(() => {
    void refreshSavedAuctions();
  }, [refreshSavedAuctions]);

  const handleStartAuction = async (config: AuctionConfig) => {
    setCreating(true);
    setGlobalError(null);
    try {
      const res = await api.createAuction(config);
      setActiveAuction(res.state);
      setActiveResults(null);
      setRoute('AUCTION');
      void refreshSavedAuctions();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to start auction.');
    } finally {
      setCreating(false);
    }
  };

  const handleResumeAuction = async (id: string) => {
    setGlobalError(null);
    try {
      const res = await api.getAuction(id);
      setActiveAuction(res.state);
      if (res.state.phase === 'COMPLETED') {
        const rep = await api.getResults(id);
        setActiveResults(rep.report);
        setRoute('RESULTS');
      } else {
        setActiveResults(null);
        setRoute('AUCTION');
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not resume saved auction.');
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await api.deleteAuction(id);
      if (activeAuction?.id === id) {
        setActiveAuction(null);
        setActiveResults(null);
        if (route === 'AUCTION' || route === 'RESULTS') {
          setRoute('HOME');
        }
      }
      await refreshSavedAuctions();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete saved game.');
    }
  };

  const handleViewResults = async () => {
    if (!activeAuction) return;
    try {
      const rep = await api.getResults(activeAuction.id);
      setActiveResults(rep.report);
      setRoute('RESULTS');
      void refreshSavedAuctions();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to load auction results.');
    }
  };

  const handleNavigate = (nextRoute: AppRoute) => {
    setGlobalError(null);
    if (nextRoute === 'HOME') {
      void refreshSavedAuctions();
    }
    setRoute(nextRoute);
  };

  return (
    <div className="min-h-screen bg-[#050811] broadcast-stage-glow text-slate-100 flex flex-col">
      <TopNav
        activeRoute={route}
        onNavigate={handleNavigate}
        hasActiveAuction={Boolean(activeAuction)}
        onPrimaryCta={() => {
          if (activeAuction) {
            setRoute(activeAuction.phase === 'COMPLETED' && activeResults ? 'RESULTS' : 'AUCTION');
          } else {
            setRoute('SETUP');
          }
        }}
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

      <div className="flex-1">
        {route === 'HOME' && (
          <HomeView
            savedAuctions={savedAuctions}
            loadingSaves={loadingSaves}
            onStartNew={() => setRoute('SETUP')}
            onResumeAuction={(id) => void handleResumeAuction(id)}
            onDeleteSaved={(id) => void handleDeleteSaved(id)}
            onOpenSimulator={() => setRoute('SIMULATOR')}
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
            onDeleteAuction={() => void handleDeleteSaved(activeAuction.id)}
          />
        )}

        {route === 'RESULTS' && activeResults && (
          <ResultsView
            report={activeResults}
            userFranchise={activeAuction?.config.userFranchise}
            onStartNew={() => setRoute('SETUP')}
          />
        )}

        {route === 'PLAYERS' && <PlayerDatabaseView />}
        {route === 'VENUES' && <VenueIntelView />}
        {route === 'SIMULATOR' && <SimulatorView />}
      </div>
    </div>
  );
}
