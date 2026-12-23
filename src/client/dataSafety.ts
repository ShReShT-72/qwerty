import type { AuctionState, SeasonSnapshot } from '../shared/types.ts';
import type { AppRoute } from './components/TopNav.tsx';

export interface UnsavedMilestoneReminder {
  milestoneKey: string;
  message: string;
  severity: 'info' | 'warn';
}

export interface UnsavedMilestoneInput {
  auction: AuctionState | null;
  season: SeasonSnapshot | null;
  isDirtySinceLastSave: boolean;
  lastSavedAt: string | null;
  lastSavedCompletedMatches: number | null;
  route: AppRoute;
  matchMilestoneInterval?: number;
}

/**
 * Computes a non-blocking backup reminder only at meaningful milestones when
 * there are unexported changes. Never interrupts active live matches or
 * active auction bidding/decisions.
 */
export function evaluateUnsavedMilestoneReminder(
  input: UnsavedMilestoneInput
): UnsavedMilestoneReminder | null {
  const { auction, season, isDirtySinceLastSave, lastSavedAt, lastSavedCompletedMatches, route } =
    input;
  const interval = Math.max(1, input.matchMilestoneInterval ?? 10);

  if (!auction && !season) return null;

  // Never interrupt live matches or active auction bidding
  if (route === 'LIVE_MATCH') return null;
  if (route === 'AUCTION' && auction && auction.phase !== 'COMPLETED') return null;

  // If the current game matches the last exported snapshot, never show a misleading reminder
  if (lastSavedAt !== null && !isDirtySinceLastSave) {
    return null;
  }

  if (season) {
    const fixtures = season.fixtures ?? [];
    const completedMatches = fixtures.filter((f) => f.status === 'COMPLETED').length;
    const leagueFixtures = fixtures.filter((f) => (f.matchType ?? 'LEAGUE') === 'LEAGUE');
    const leagueCompletedCount = leagueFixtures.filter((f) => f.status === 'COMPLETED').length;
    const allLeagueDone =
      leagueFixtures.length > 0 && leagueCompletedCount === leagueFixtures.length;
    const playoffCompletedCount = fixtures.filter(
      (f) => (f.matchType ?? 'LEAGUE') !== 'LEAGUE' && f.status === 'COMPLETED'
    ).length;

    if (season.tournamentStage === 'COMPLETED') {
      return {
        milestoneKey: `season:${season.id}:completed`,
        message:
          'Tournament completed — download a portable .iplgame.json backup to archive your champion season.',
        severity: 'warn'
      };
    }

    if (
      (season.tournamentStage === 'PLAYOFFS' && playoffCompletedCount === 0) ||
      (allLeagueDone && playoffCompletedCount === 0)
    ) {
      return {
        milestoneKey: `season:${season.id}:pre_playoffs`,
        message:
          'League stage completed — download a portable .iplgame.json backup before entering the Playoffs.',
        severity: 'warn'
      };
    }

    if (completedMatches > 0) {
      const baseline = lastSavedAt === null ? 0 : (lastSavedCompletedMatches ?? 0);
      const matchesSinceExport = completedMatches - baseline;
      const hitInterval = matchesSinceExport >= interval;
      const hitInitial = lastSavedAt === null && completedMatches >= Math.min(5, interval);
      if (hitInterval || hitInitial) {
        return {
          milestoneKey: `season:${season.id}:matches:${Math.floor(completedMatches / Math.min(5, interval))}`,
          message:
            lastSavedAt === null
              ? `${completedMatches} match(es) completed with no .iplgame.json backup exported in this session.`
              : `${matchesSinceExport} match(es) completed since your last .iplgame.json export (${completedMatches} total).`,
          severity: 'info'
        };
      }
    }
  }

  if (auction && auction.phase === 'COMPLETED') {
    const seasonStarted = Boolean(season && season.fixtures.some((f) => f.status === 'COMPLETED'));
    if (!seasonStarted) {
      return {
        milestoneKey: `auction:${auction.id}:completed`,
        message:
          'Mega Auction completed — export a portable .iplgame.json backup to keep all 10 franchise squads safe.',
        severity: 'warn'
      };
    }
  }

  return null;
}

export interface BackupGuardResult {
  ok: boolean;
  error?: string;
}

/**
 * Runs a portable backup download callback and confirms success before allowing
 * a destructive action to proceed. Returns { ok: false } when export fails or
 * reports that no download was initiated.
 */
export async function executeBackupDownloadGuard(
  triggerBackup: () => Promise<boolean | void> | boolean | void
): Promise<BackupGuardResult> {
  try {
    const outcome = await triggerBackup();
    if (outcome === false) {
      return {
        ok: false,
        error:
          'Backup download did not complete. Destructive action remains blocked until a backup is saved.'
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Backup failed (${err.message}). Destructive action remains blocked.`
          : 'Backup failed. Destructive action remains blocked.'
    };
  }
}

export const SERVER_DELETE_LOCAL_BACKUP_NOTE =
  'Deletes the saved game from server storage only. Any .iplgame.json backup already downloaded to your device will NOT be deleted.';
