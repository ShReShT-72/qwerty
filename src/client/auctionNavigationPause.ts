import type { AuctionLifecyclePhase, AuctionState } from '../shared/types.ts';

export function isAuctionPausablePhase(phase: AuctionLifecyclePhase): boolean {
  return phase !== 'PAUSED' && phase !== 'SET_TRANSITION' && phase !== 'COMPLETED';
}

export interface NavigationPauseOutcome {
  attempted: boolean;
  deduplicated: boolean;
  pausedState: AuctionState | null;
  error: string | null;
}

export interface NavigationPauseCoordinator {
  pauseIfActive: (
    auction: AuctionState | null,
    pauseRequest: (auctionId: string) => Promise<{ state: AuctionState }>
  ) => Promise<NavigationPauseOutcome>;
  waitForPendingPause: (auctionId: string) => Promise<AuctionState | null>;
  hasPendingPause: (auctionId: string) => boolean;
}

export function createNavigationPauseCoordinator(): NavigationPauseCoordinator {
  const inFlightByAuctionId = new Map<string, Promise<NavigationPauseOutcome>>();

  return {
    async pauseIfActive(auction, pauseRequest) {
      if (!auction || !isAuctionPausablePhase(auction.phase)) {
        return {
          attempted: false,
          deduplicated: false,
          pausedState: null,
          error: null
        };
      }

      const existing = inFlightByAuctionId.get(auction.id);
      if (existing) {
        const outcome = await existing;
        return {
          ...outcome,
          deduplicated: true
        };
      }

      const runPause = async (): Promise<NavigationPauseOutcome> => {
        try {
          const res = await pauseRequest(auction.id);
          return {
            attempted: true,
            deduplicated: false,
            pausedState: res.state,
            error: null
          };
        } catch (err) {
          return {
            attempted: true,
            deduplicated: false,
            pausedState: null,
            error: err instanceof Error ? err.message : 'Unable to pause live auction.'
          };
        }
      };

      const promise = runPause().finally(() => {
        if (inFlightByAuctionId.get(auction.id) === promise) {
          inFlightByAuctionId.delete(auction.id);
        }
      });

      inFlightByAuctionId.set(auction.id, promise);
      return promise;
    },

    async waitForPendingPause(auctionId) {
      const existing = inFlightByAuctionId.get(auctionId);
      if (!existing) return null;
      const outcome = await existing;
      return outcome.pausedState;
    },

    hasPendingPause(auctionId) {
      return inFlightByAuctionId.has(auctionId);
    }
  };
}
