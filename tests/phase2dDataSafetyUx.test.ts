import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  buildSeasonSnapshotFromAuction,
  conductMatchTossForSeason,
  ensureSeasonSchedule,
  prepareMatchForSeason,
  startOrSimulateLiveMatchForSeason,
  submitHumanTossDecisionForSeason,
  updateMatchSelectionForSeason
} from '../src/engine/seasonManager.ts';
import {
  buildPortableSavePreview,
  buildPortableSaveSnapshot,
  parseAndMigratePortableSave
} from '../src/server/portableSave.ts';
import {
  SERVER_DELETE_LOCAL_BACKUP_NOTE,
  evaluateUnsavedMilestoneReminder,
  executeBackupDownloadGuard
} from '../src/client/dataSafety.ts';
import { RestoreVerificationChecklist } from '../src/client/components/PortableSaveModals.tsx';
import { SavedGamesView } from '../src/client/components/SavedGamesView.tsx';
import { TournamentSetupView } from '../src/client/components/TournamentSetupView.tsx';
import type { AuctionState, SeasonSnapshot } from '../src/shared/types.ts';

function buildCompletedAuction(): AuctionState {
  const cfg = getDefaultAuctionConfig();
  cfg.auctionName = 'Phase 2D Data Safety Test';
  cfg.userFranchise = 'MI';
  const state = createInitialAuctionState(cfg);
  return accelerateAuctionWithAI(state);
}

function buildSeasonWithMatches(auction: AuctionState): SeasonSnapshot {
  const season = buildSeasonSnapshotFromAuction(auction);
  ensureSeasonSchedule(season, true);
  // Simulate the first 2 league matches through real match engines
  for (let i = 0; i < 2; i++) {
    const fx = season.fixtures[i]!;
    prepareMatchForSeason(season, fx.id);
    updateMatchSelectionForSeason(season, fx.id, {
      franchiseCode: fx.homeFranchise,
      autoSuggest: true,
      confirm: true
    });
    updateMatchSelectionForSeason(season, fx.id, {
      franchiseCode: fx.awayFranchise,
      autoSuggest: true,
      confirm: true
    });
    const tossed = conductMatchTossForSeason(season, fx.id, (i % 2) as 0 | 1);
    if (tossed.preparation?.stage === 'TOSS') {
      submitHumanTossDecisionForSeason(season, fx.id, 'BAT');
    }
    startOrSimulateLiveMatchForSeason(season, fx.id, { simulateImmediately: true });
  }
  return season;
}

async function runTests() {
  let passed = 0;

  // 1. executeBackupDownloadGuard: allows only when download succeeds
  {
    const okTrue = await executeBackupDownloadGuard(async () => true);
    assert.equal(okTrue.ok, true);
    assert.equal(okTrue.error, undefined);

    const okVoid = await executeBackupDownloadGuard(async () => {});
    assert.equal(okVoid.ok, true);

    const blockedFalse = await executeBackupDownloadGuard(async () => false);
    assert.equal(blockedFalse.ok, false);
    assert.match(blockedFalse.error ?? '', /blocked/i);

    const blockedThrow = await executeBackupDownloadGuard(async () => {
      throw new Error('Disk export HTTP 500');
    });
    assert.equal(blockedThrow.ok, false);
    assert.match(blockedThrow.error ?? '', /Disk export HTTP 500/);
    assert.match(blockedThrow.error ?? '', /blocked/i);
    passed++;
  }

  // 2. SERVER_DELETE_LOCAL_BACKUP_NOTE clearly distinguishes server vs local .iplgame.json
  {
    assert.match(SERVER_DELETE_LOCAL_BACKUP_NOTE, /server storage only/i);
    assert.match(SERVER_DELETE_LOCAL_BACKUP_NOTE, /\.iplgame\.json/);
    assert.match(SERVER_DELETE_LOCAL_BACKUP_NOTE, /NOT be deleted/i);
    passed++;
  }

  // 3. Build real completed auction and season snapshot once for downstream tests
  const auction = buildCompletedAuction();
  const inProgressAuction: AuctionState = { ...auction, phase: 'BIDDING' };
  const season = buildSeasonWithMatches(auction);

  // 4. evaluateUnsavedMilestoneReminder: never interrupts LIVE_MATCH or active AUCTION
  {
    assert.equal(
      evaluateUnsavedMilestoneReminder({
        auction,
        season,
        isDirtySinceLastSave: true,
        lastSavedAt: null,
        lastSavedCompletedMatches: null,
        route: 'LIVE_MATCH'
      }),
      null
    );

    assert.equal(
      evaluateUnsavedMilestoneReminder({
        auction: inProgressAuction,
        season: null,
        isDirtySinceLastSave: true,
        lastSavedAt: null,
        lastSavedCompletedMatches: null,
        route: 'AUCTION'
      }),
      null
    );
    passed++;
  }

  // 5. evaluateUnsavedMilestoneReminder: clean state never shows misleading reminders
  {
    assert.equal(
      evaluateUnsavedMilestoneReminder({
        auction,
        season,
        isDirtySinceLastSave: false,
        lastSavedAt: new Date().toISOString(),
        lastSavedCompletedMatches: 2,
        route: 'FIXTURES'
      }),
      null
    );
    passed++;
  }

  // 6. evaluateUnsavedMilestoneReminder: Mega Auction completion milestone
  {
    const reminder = evaluateUnsavedMilestoneReminder({
      auction,
      season: null,
      isDirtySinceLastSave: false,
      lastSavedAt: null,
      lastSavedCompletedMatches: null,
      route: 'RESULTS'
    });
    assert.ok(reminder);
    assert.equal(reminder.severity, 'warn');
    assert.match(reminder.message, /Mega Auction completed/i);

    // Disappears cleanly after export
    assert.equal(
      evaluateUnsavedMilestoneReminder({
        auction,
        season: null,
        isDirtySinceLastSave: false,
        lastSavedAt: new Date().toISOString(),
        lastSavedCompletedMatches: null,
        route: 'RESULTS'
      }),
      null
    );
    passed++;
  }

  // 7. evaluateUnsavedMilestoneReminder: match milestones, pre-playoffs, tournament completed
  {
    const cloneWithCompleted = (
      completedCount: number,
      stage: SeasonSnapshot['tournamentStage']
    ): SeasonSnapshot => {
      const fixtures = season.fixtures.map((f, idx) => ({
        ...f,
        status: idx < completedCount ? ('COMPLETED' as const) : ('UPCOMING' as const)
      }));
      return { ...season, fixtures, tournamentStage: stage };
    };

    // Initial 5 completed matches with no backup in session
    const s5 = cloneWithCompleted(5, 'LEAGUE_STAGE');
    const r5 = evaluateUnsavedMilestoneReminder({
      auction,
      season: s5,
      isDirtySinceLastSave: false,
      lastSavedAt: null,
      lastSavedCompletedMatches: null,
      route: 'TOURNAMENT'
    });
    assert.ok(r5);
    assert.match(r5.message, /5 match\(es\) completed/i);

    // 2 matches since last export should stay quiet
    const s7 = cloneWithCompleted(7, 'LEAGUE_STAGE');
    assert.equal(
      evaluateUnsavedMilestoneReminder({
        auction,
        season: s7,
        isDirtySinceLastSave: true,
        lastSavedAt: new Date().toISOString(),
        lastSavedCompletedMatches: 5,
        route: 'TOURNAMENT'
      }),
      null
    );

    // 10 matches since last export triggers interval milestone
    const s15 = cloneWithCompleted(15, 'LEAGUE_STAGE');
    const r15 = evaluateUnsavedMilestoneReminder({
      auction,
      season: s15,
      isDirtySinceLastSave: true,
      lastSavedAt: new Date().toISOString(),
      lastSavedCompletedMatches: 5,
      route: 'TOURNAMENT'
    });
    assert.ok(r15);
    assert.match(r15.message, /10 match\(es\) completed since your last/i);

    // Pre-playoffs milestone (all league fixtures done)
    const leagueCount = season.fixtures.filter((f) => (f.matchType ?? 'LEAGUE') === 'LEAGUE').length;
    const sPrePlayoffs = cloneWithCompleted(leagueCount, 'PLAYOFFS');
    const rPlayoffs = evaluateUnsavedMilestoneReminder({
      auction,
      season: sPrePlayoffs,
      isDirtySinceLastSave: true,
      lastSavedAt: new Date().toISOString(),
      lastSavedCompletedMatches: leagueCount - 1,
      route: 'STANDINGS'
    });
    assert.ok(rPlayoffs);
    assert.equal(rPlayoffs.severity, 'warn');
    assert.match(rPlayoffs.message, /League stage completed/i);

    // Tournament completed milestone
    const sDone = cloneWithCompleted(season.fixtures.length, 'COMPLETED');
    const rDone = evaluateUnsavedMilestoneReminder({
      auction,
      season: sDone,
      isDirtySinceLastSave: true,
      lastSavedAt: new Date().toISOString(),
      lastSavedCompletedMatches: season.fixtures.length - 1,
      route: 'STANDINGS'
    });
    assert.ok(rDone);
    assert.equal(rDone.severity, 'warn');
    assert.match(rDone.message, /Tournament completed/i);
    passed++;
  }

  // 8. Portable save schema unchanged + exact verificationSummary in preview
  {
    const saveFile = buildPortableSaveSnapshot({
      auction,
      season,
      activeRouteHint: 'STANDINGS'
    });

    // Save envelope format/schema preserved without injecting verificationSummary
    assert.equal(saveFile.metadata.format, 'ipl-franchise-portable-save');
    assert.equal(saveFile.metadata.schemaVersion, 2);
    assert.equal('verificationSummary' in saveFile, false);
    assert.equal('verificationSummary' in saveFile.metadata, false);

    const rawJson = JSON.stringify(saveFile);
    const parsed = parseAndMigratePortableSave(JSON.parse(rawJson));
    const preview = buildPortableSavePreview(parsed, {
      existingAuction: null,
      existingSeason: null
    });

    const vs = preview.verificationSummary;
    assert.ok(vs, 'preview.verificationSummary should be populated');
    assert.equal(vs.auctionCompleted, true);
    assert.equal(vs.soldPlayersCount, auction.soldPlayers.length);
    assert.equal(vs.franchiseSquadCounts.length, 10);

    const expectedTotalOwned = Object.values(season.franchises).reduce(
      (sum, f) => sum + f.squad.length,
      0
    );
    assert.equal(vs.totalOwnedPlayersCount, expectedTotalOwned);
    assert.ok(vs.standingsSummary && vs.standingsSummary.length === 10);
    assert.ok(vs.orangeCap && vs.orangeCap.runs > 0);
    assert.ok(vs.purpleCap && vs.purpleCap.wickets > 0);
    assert.equal(vs.pendingDecisionType, null);

    // SSR: RestoreVerificationChecklist renders exact snapshot data
    const checklistHtml = renderToStaticMarkup(
      React.createElement(RestoreVerificationChecklist, { preview })
    );
    assert.match(checklistHtml, /Restore Verification Checklist/);
    assert.match(checklistHtml, new RegExp(`Completed \\(${auction.soldPlayers.length} sold\\)`));
    assert.match(checklistHtml, new RegExp(`${expectedTotalOwned} across 10 teams`));
    assert.match(checklistHtml, new RegExp(`2/${season.fixtures.length}`));
    assert.match(checklistHtml, /Orange Cap/);
    assert.match(checklistHtml, /Purple Cap/);
    assert.match(checklistHtml, new RegExp(vs.orangeCap.playerName));
    assert.match(checklistHtml, new RegExp(vs.purpleCap.playerName));
    assert.match(checklistHtml, /NRR/);
    assert.doesNotMatch(checklistHtml, /Pending decision/i);
    passed++;
  }

  // 9. Auction-only preview checklist never invents season standings/caps
  {
    const auctionOnlySave = buildPortableSaveSnapshot({
      auction,
      season: null,
      activeRouteHint: 'RESULTS'
    });
    const parsed = parseAndMigratePortableSave(JSON.parse(JSON.stringify(auctionOnlySave)));
    const preview = buildPortableSavePreview(parsed, {
      existingAuction: null,
      existingSeason: null
    });

    assert.equal(preview.verificationSummary?.standingsSummary, null);
    assert.equal(preview.verificationSummary?.orangeCap, null);
    assert.equal(preview.verificationSummary?.purpleCap, null);

    const html = renderToStaticMarkup(
      React.createElement(RestoreVerificationChecklist, { preview })
    );
    assert.match(html, /Restore Verification Checklist/);
    assert.doesNotMatch(html, /Completed Matches/);
    assert.doesNotMatch(html, /Standings &amp; NRR/);
    passed++;
  }

  // 10. Pending live-match decision surfaces cleanly in verificationSummary + checklist
  {
    const liveFx = season.fixtures[2]!;
    prepareMatchForSeason(season, liveFx.id);
    updateMatchSelectionForSeason(season, liveFx.id, {
      franchiseCode: liveFx.homeFranchise,
      autoSuggest: true,
      confirm: true
    });
    updateMatchSelectionForSeason(season, liveFx.id, {
      franchiseCode: liveFx.awayFranchise,
      autoSuggest: true,
      confirm: true
    });
    const tossed = conductMatchTossForSeason(season, liveFx.id, 0);
    if (tossed.preparation?.stage === 'TOSS') {
      submitHumanTossDecisionForSeason(season, liveFx.id, 'BAT');
    }
    startOrSimulateLiveMatchForSeason(season, liveFx.id, { simulateImmediately: false });
    const fixtureWithPending = season.fixtures.find((f) => f.id === liveFx.id)!;
    assert.ok(fixtureWithPending.matchState);
    fixtureWithPending.matchState.pendingDecision = {
      type: 'SELECT_BOWLER',
      teamCode: liveFx.homeFranchise,
      promptTitle: 'Select Next Bowler',
      promptDescription: 'Choose bowler for over 2',
      eligiblePlayerIds: []
    };

    const liveSave = buildPortableSaveSnapshot({
      auction,
      season,
      activeFixtureId: liveFx.id,
      activeRouteHint: 'LIVE_MATCH'
    });
    const parsed = parseAndMigratePortableSave(JSON.parse(JSON.stringify(liveSave)));
    const preview = buildPortableSavePreview(parsed, {
      existingAuction: null,
      existingSeason: null
    });

    assert.equal(preview.verificationSummary?.pendingDecisionType, 'SELECT_BOWLER');
    assert.equal(preview.verificationSummary?.pendingDecisionTeam, liveFx.homeFranchise);
    const html = renderToStaticMarkup(
      React.createElement(RestoreVerificationChecklist, { preview })
    );
    assert.match(html, /SELECT_BOWLER/);
    passed++;
  }

  // 11. SSR smoke check for SavedGamesView & TournamentSetupView
  {
    const userTeam = auction.franchises[auction.config.userFranchise]!;
    const savedHtml = renderToStaticMarkup(
      React.createElement(SavedGamesView, {
        savedAuctions: [
          {
            id: auction.id,
            auctionName: auction.config.auctionName,
            mode: auction.config.mode,
            userFranchise: auction.config.userFranchise,
            phase: auction.phase,
            lotNumber: auction.lotNumber,
            totalLots: auction.queuePlayerIds.length,
            userPurseRemainingLakhs: userTeam.purseRemainingLakhs,
            userSquadCount: userTeam.squad.length,
            updatedAt: auction.updatedAt,
            createdAt: auction.createdAt
          }
        ],
        savedSeasons: [],
        loading: false,
        onStartNewAuction: () => {},
        onResumeAuction: () => {},
        onDeleteAuction: () => {},
        onOpenSeason: () => {},
        onDeleteSeason: () => {},
        onCreateSeasonFromAuction: () => {},
        onExportAuction: async () => true,
        onExportSeason: async () => true,
        onSaveGame: async () => true,
        canSaveActiveGame: true,
        savingPortable: false,
        onSavePortableEntry: async () => true,
        onOpenRestoreModal: () => {},
        onOpenSaveHistory: () => {},
        onImportBackup: async () => ({ ok: true, message: 'ok' })
      })
    );
    assert.match(savedHtml, /Phase 2D Data Safety Test/);
    assert.match(savedHtml, /Delete/);

    const setupHtml = renderToStaticMarkup(
      React.createElement(TournamentSetupView, {
        season,
        completedAuctions: [],
        onFinalizeFromAuction: async () => {},
        onSaveTournamentSetup: async () => {},
        onGenerateSchedule: async () => {},
        onOpenDashboard: () => {},
        onOpenFixtures: () => {},
        onBackToSquadReview: () => {},
        onStartNewAuction: () => {},
        busy: false,
        onSaveGame: async () => true,
        savingPortable: false
      })
    );
    assert.match(setupHtml, /Reset &amp; Regenerate Schedule/);
    passed++;
  }

  console.log(`phase2dDataSafetyUx: ${passed}/${passed} test groups passed`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
