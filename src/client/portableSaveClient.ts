import type {
  AuctionState,
  PortableGameSaveFile,
  PortableSaveSessionHistoryEntry,
  SeasonSnapshot
} from '../shared/types.ts';
import type { AppRoute } from './components/TopNav.tsx';

export const PORTABLE_SAVE_MAX_BYTES = 30 * 1024 * 1024; // 30 MiB (31,457,280 bytes)

export function triggerPortableSaveFileDownload(
  filename: string,
  save: PortableGameSaveFile
): boolean {
  if (!filename || !save || !save.metadata || (!save.auction && !save.season)) {
    throw new Error('Cannot generate save download: incomplete save snapshot.');
  }
  const serialized = JSON.stringify(save);
  if (serialized.length < 64) {
    throw new Error('Cannot generate save download: serialized save file appears empty.');
  }
  const blob = new Blob([serialized], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
  return true;
}

export function computeGameStateFingerprint(
  auction: AuctionState | null,
  season: SeasonSnapshot | null,
  activeFixtureId: string | null
): string {
  const auctionPart = auction
    ? [
        auction.id,
        auction.stateVersion ?? 0,
        auction.phase,
        auction.lotNumber,
        auction.currentBidLakhs,
        auction.updatedAt
      ].join(':')
    : 'none';

  let seasonPart = 'none';
  if (season) {
    const completed = season.fixtures.filter((f) => f.status === 'COMPLETED').length;
    const activeFx = activeFixtureId
      ? season.fixtures.find((f) => f.id === activeFixtureId)
      : season.fixtures.find((f) => f.status === 'IN_PROGRESS');
    const livePart = activeFx?.matchState
      ? `${activeFx.id}:${activeFx.matchState.phase}:${activeFx.matchState.deliveryCounter}:${activeFx.matchState.updatedAt}`
      : activeFx?.preparation
        ? `${activeFx.id}:prep:${activeFx.preparation.stage}`
        : 'idle';
    seasonPart = [
      season.id,
      season.status,
      season.tournamentStage,
      season.fixtures.length,
      completed,
      season.updatedAt,
      livePart
    ].join(':');
  }

  return `${auctionPart}|${seasonPart}`;
}

export function addSessionSaveHistoryEntry(
  existing: PortableSaveSessionHistoryEntry[],
  entry: PortableSaveSessionHistoryEntry,
  maxEntries = 8
): PortableSaveSessionHistoryEntry[] {
  const deduped = existing.filter((item) => item.saveId !== entry.saveId);
  return [entry, ...deduped].slice(0, maxEntries);
}

const VALID_ROUTES = new Set<AppRoute>([
  'HOME',
  'SETUP',
  'AUCTION',
  'RESULTS',
  'SQUAD_READY',
  'TOURNAMENT_SETUP',
  'TOURNAMENT',
  'FIXTURES',
  'MATCH_PREP',
  'MATCH_TOSS',
  'MATCH_READY',
  'LIVE_MATCH',
  'STANDINGS',
  'MY_FRANCHISE',
  'SAVED_GAMES',
  'SETTINGS',
  'PLAYERS',
  'VENUES',
  'SIMULATOR'
]);

export function mapPortableRouteString(routeStr: string): AppRoute {
  if (VALID_ROUTES.has(routeStr as AppRoute)) {
    return routeStr as AppRoute;
  }
  return 'HOME';
}

export function formatRelativeSaveTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}
