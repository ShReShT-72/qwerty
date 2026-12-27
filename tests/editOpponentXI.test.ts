import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  conductMatchTossForSeason,
  configureMatchControlForSeason,
  ensureSeasonSchedule,
  reopenMatchSelectionForSeason,
  submitHumanTossDecisionForSeason,
  updateMatchSelectionForSeason
} from '../src/engine/seasonManager.ts';
import type { SeasonSnapshot, TeamMatchSelection, TournamentFixture } from '../src/shared/types.ts';

interface HttpJsonResult<T = any> {
  status: number;
  ok: boolean;
  json: T;
  text: string;
}

async function reqJson<T = any>(
  baseUrl: string,
  route: string,
  init?: RequestInit
): Promise<HttpJsonResult<T>> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Connection: 'close',
      ...(init?.headers ?? {})
    }
  });
  const text = await res.text();
  return {
    status: res.status,
    ok: res.ok,
    json: text ? (JSON.parse(text) as T) : ({} as T),
    text
  };
}

interface SubprocessServer {
  baseUrl: string;
  stop: () => Promise<void>;
}

async function startSubprocessServer(dataDir: string): Promise<SubprocessServer> {
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const script = `
    const http = require('node:http');
    process.env.IPL_DISABLE_AUTO_LISTEN = '1';
    (async () => {
      const mod = await import('./server.ts');
      const srv = http.createServer(mod.app);
      srv.keepAliveTimeout = 65000;
      srv.listen(0, '127.0.0.1', () => {
        const a = srv.address();
        console.log('OPPONENT_XI_TEST_READY:' + a.port);
      });
      process.on('SIGTERM', () => srv.close(() => process.exit(0)));
    })();
  `;

  const child: ChildProcess = spawn(tsxBin, ['-e', script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      IPL_DATA_DIR: dataDir,
      IPL_DISABLE_AUTO_LISTEN: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const port = await new Promise<number>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out starting subprocess server. stdout=${stdout} stderr=${stderr}`));
    }, 15000);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
      const match = /OPPONENT_XI_TEST_READY:(\d+)/.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Subprocess exited early with code ${code}. stderr=${stderr}`));
    });
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    stop: async () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 4000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };
}

function buildCustomizedOpponentXI(
  season: SeasonSnapshot,
  selection: TeamMatchSelection
): TeamMatchSelection {
  const team = season.franchises[selection.franchiseCode];
  assert.ok(team, `Missing franchise ${selection.franchiseCode}`);
  const squad = team.squad;
  const currentXiSet = new Set(selection.playingXIIds);

  // Swap one bench player with matching overseas flag (avoiding WK) so XI stays valid
  const benchReplacement = squad.find((p) => {
    if (currentXiSet.has(p.playerId)) return false;
    return selection.playingXIIds.some((id) => {
      const existing = squad.find((sp) => sp.playerId === id);
      return (
        existing &&
        existing.isOverseas === p.isOverseas &&
        existing.playerId !== selection.wicketkeeperId
      );
    });
  });

  let nextXI = [...selection.playingXIIds];
  let swappedOutId: string | null = null;
  let swappedInId: string | null = null;

  if (benchReplacement) {
    const outId = nextXI.find((id) => {
      const existing = squad.find((sp) => sp.playerId === id);
      return (
        existing &&
        existing.isOverseas === benchReplacement.isOverseas &&
        existing.playerId !== selection.wicketkeeperId
      );
    });
    if (outId) {
      swappedOutId = outId;
      swappedInId = benchReplacement.playerId;
      nextXI = nextXI.map((id) => (id === outId ? benchReplacement.playerId : id));
    }
  }

  // Pick a distinct captain from the customized XI
  const nextCaptainId =
    nextXI.find((id) => id !== selection.captainId) ?? nextXI[0];
  const nextViceCaptainId =
    nextXI.find((id) => id !== nextCaptainId) ?? nextXI[1];

  // Swap batting order positions 1 and 2 to ensure custom batting order persists too
  const nextBattingOrder = [...nextXI];
  if (nextBattingOrder.length >= 2) {
    const first = nextBattingOrder[0];
    nextBattingOrder[0] = nextBattingOrder[1];
    nextBattingOrder[1] = first;
  }

  const nextXiSet = new Set(nextXI);
  const overseasInXI = nextXI.filter((id) => squad.find((sp) => sp.playerId === id)?.isOverseas).length;
  const nextSubBench = squad
    .filter((p) => !nextXiSet.has(p.playerId))
    .map((p) => p.playerId);
  const nextImpactPool = squad
    .filter((p) => !nextXiSet.has(p.playerId) && (overseasInXI < 4 || !p.isOverseas))
    .slice(0, 5)
    .map((p) => p.playerId);

  const bowlers = nextXI.filter((id) => {
    const p = squad.find((sp) => sp.playerId === id);
    return p && (p.role.includes('Bowler') || p.role.includes('All-rounder'));
  });
  const nextPreferredBowlers =
    bowlers.length >= 5 ? bowlers.slice(0, 6) : nextXI.slice(-6);

  return {
    ...selection,
    playingXIIds: nextXI,
    battingOrderIds: nextBattingOrder,
    preferredBowlerIds: nextPreferredBowlers,
    captainId: nextCaptainId,
    viceCaptainId: nextViceCaptainId,
    substituteBenchIds: nextSubBench,
    impactPlayerCandidateIds: nextImpactPool,
    primaryImpactPlayerId: nextImpactPool[0] ?? null,
    selectionReasoning:
      swappedInId && swappedOutId
        ? `Swapped ${swappedOutId} -> ${swappedInId}`
        : 'Custom test XI'
  };
}

function advanceTossToMatchReadyEngine(season: SeasonSnapshot, fixtureId: string): TournamentFixture {
  let fx = conductMatchTossForSeason(season, fixtureId);
  if (fx.preparation?.stage === 'TOSS') {
    fx = submitHumanTossDecisionForSeason(season, fixtureId, 'BAT');
  }
  assert.strictEqual(fx.preparation?.stage, 'MATCH_READY', 'Fixture should reach MATCH_READY');
  return fx;
}

async function main(): Promise<void> {
  console.log('Running Edit Opponent XI tests...');

  // Part 1: Direct engine verification
  {
    const config = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    let auction = createInitialAuctionState(config, { seed: 7771, allAI: true });
    accelerateAuctionWithAI(auction, true);
    let season = buildSeasonSnapshotFromAuction(auction);
    season = autoResolveSeasonCompliance(season);
    ensureSeasonSchedule(season, true);

    const fixture = season.fixtures.find(
      (f) => f.homeFranchise === 'CSK' || f.awayFranchise === 'CSK'
    )!;
    assert.ok(fixture, 'Expected at least one CSK fixture');
    const myCode = 'CSK';
    const oppCode =
      fixture.homeFranchise === 'CSK' ? fixture.awayFranchise : fixture.homeFranchise;

    configureMatchControlForSeason(season, fixture.id, {
      controlMode: 'MANUAL_SINGLE_TEAM',
      controlledFranchise: myCode
    });

    // Auto-suggest then confirm user's XI -> should advance to TOSS (AI opponent already confirmed on init)
    updateMatchSelectionForSeason(season, fixture.id, {
      franchiseCode: myCode,
      autoSuggest: true
    });
    let prep = season.fixtures.find((f) => f.id === fixture.id)!.preparation!;
    const mySelectionBefore =
      fixture.homeFranchise === myCode ? prep.homeSelection : prep.awaySelection;
    const myConfirmRes = updateMatchSelectionForSeason(season, fixture.id, {
      franchiseCode: myCode,
      selection: mySelectionBefore,
      confirm: true
    });
    assert.strictEqual(myConfirmRes.accepted, true, `Expected valid user XI: ${myConfirmRes.validation.errors.join(', ')}`);

    advanceTossToMatchReadyEngine(season, fixture.id);

    // Reopen ONLY opponent XI
    reopenMatchSelectionForSeason(season, fixture.id, oppCode);
    prep = season.fixtures.find((f) => f.id === fixture.id)!.preparation!;
    assert.strictEqual(prep.stage, 'SELECTING_XI');
    assert.strictEqual(prep.tossWinner, null, 'Reopening XI should clear prior toss winner');
    assert.strictEqual(prep.tossDecision, null, 'Reopening XI should clear prior toss decision');

    const mySideAfterReopen =
      fixture.homeFranchise === myCode ? prep.homeSelection : prep.awaySelection;
    const oppSideAfterReopen =
      fixture.homeFranchise === oppCode ? prep.homeSelection : prep.awaySelection;

    assert.strictEqual(
      mySideAfterReopen.isConfirmed,
      true,
      'User XI must remain confirmed when reopening opponent XI'
    );
    assert.strictEqual(mySideAfterReopen.isHuman, true);
    assert.strictEqual(
      oppSideAfterReopen.isConfirmed,
      false,
      'Opponent XI must become unconfirmed when reopened'
    );
    assert.strictEqual(oppSideAfterReopen.isHuman, false);

    // Customize and confirm opponent XI
    const customOpp = buildCustomizedOpponentXI(season, oppSideAfterReopen);
    const oppConfirmRes = updateMatchSelectionForSeason(season, fixture.id, {
      franchiseCode: oppCode,
      selection: customOpp,
      confirm: true
    });
    assert.strictEqual(
      oppConfirmRes.accepted,
      true,
      `Expected valid custom opponent XI: ${oppConfirmRes.validation.errors.join(', ')}`
    );

    prep = season.fixtures.find((f) => f.id === fixture.id)!.preparation!;
    assert.strictEqual(
      prep.stage,
      'TOSS',
      'Confirming opponent XI while user XI is already confirmed must advance straight to TOSS'
    );

    const oppSideConfirmed =
      fixture.homeFranchise === oppCode ? prep.homeSelection : prep.awaySelection;
    assert.strictEqual(oppSideConfirmed.isConfirmed, true);
    assert.strictEqual(
      oppSideConfirmed.isHuman,
      false,
      'Edited opponent XI must retain isHuman=false so opponent remains AI-controlled during match'
    );
    assert.deepStrictEqual(
      oppSideConfirmed.playingXIIds,
      customOpp.playingXIIds,
      'Opponent XI players must reflect custom edits'
    );
    assert.strictEqual(
      oppSideConfirmed.captainId,
      customOpp.captainId,
      'Opponent captain must reflect custom edit'
    );
    assert.deepStrictEqual(
      oppSideConfirmed.battingOrderIds,
      customOpp.battingOrderIds,
      'Opponent batting order must reflect custom edit'
    );

    // Conduct toss -> MATCH_READY, then reopen USER XI and verify opponent's custom XI stays intact
    advanceTossToMatchReadyEngine(season, fixture.id);
    reopenMatchSelectionForSeason(season, fixture.id, myCode);
    prep = season.fixtures.find((f) => f.id === fixture.id)!.preparation!;
    const mySideAfterMyReopen =
      fixture.homeFranchise === myCode ? prep.homeSelection : prep.awaySelection;
    const oppSidePreserved =
      fixture.homeFranchise === oppCode ? prep.homeSelection : prep.awaySelection;
    assert.strictEqual(mySideAfterMyReopen.isConfirmed, false);
    assert.strictEqual(
      oppSidePreserved.isConfirmed,
      true,
      'Opponent XI must remain confirmed when reopening user XI'
    );
    assert.deepStrictEqual(
      oppSidePreserved.playingXIIds,
      customOpp.playingXIIds,
      'Custom opponent XI must be preserved when user edits their own XI'
    );
  }

  // Part 2: Full HTTP API end-to-end flow using isolated temp directory
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-opp-xi-'));
  let srv: SubprocessServer | null = null;
  try {
    srv = await startSubprocessServer(tmpDir);

    const createAuc = await reqJson<{ state: any }>(srv.baseUrl, '/api/auctions', {
      method: 'POST',
      body: JSON.stringify({
        auctionType: 'MEGA_AUCTION',
        userFranchise: 'MI',
        seed: 8882,
        allAI: true
      })
    });
    assert.ok(createAuc.ok, `Expected 2xx from /api/auctions, got ${createAuc.status}`);
    const aucId = createAuc.json.state.id;

    const simAuc = await reqJson<{ state: any }>(
      srv.baseUrl,
      `/api/auctions/${aucId}/accelerate`,
      { method: 'POST', body: JSON.stringify({ mode: 'REST_OF_AUCTION' }) }
    );
    assert.strictEqual(simAuc.status, 200);

    const createSeasonRes = await reqJson<{ season: SeasonSnapshot }>(
      srv.baseUrl,
      `/api/seasons/from-auction/${aucId}`,
      { method: 'POST', body: '{}' }
    );
    assert.ok(createSeasonRes.ok, `Expected 2xx from /api/seasons/from-auction, got ${createSeasonRes.status}`);
    const seasonId = createSeasonRes.json.season.id;

    const resolveRes = await reqJson(srv.baseUrl, `/api/seasons/${seasonId}/resolve-compliance`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
    });
    assert.strictEqual(resolveRes.status, 200);

    const genFixRes = await reqJson<{ season: SeasonSnapshot }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/generate-fixtures`,
      { method: 'POST', body: JSON.stringify({ forceReset: true }) }
    );
    assert.strictEqual(genFixRes.status, 200);

    const fixtures: TournamentFixture[] = genFixRes.json.season.fixtures;
    const miFixture = fixtures.find((f) => f.homeFranchise === 'MI' || f.awayFranchise === 'MI')!;
    const oppCode = miFixture.homeFranchise === 'MI' ? miFixture.awayFranchise : miFixture.homeFranchise;

    // 1) Setup match control (MI)
    const setupCtrlRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/setup-control`,
      {
        method: 'POST',
        body: JSON.stringify({
          controlMode: 'MANUAL_SINGLE_TEAM',
          controlledFranchise: 'MI'
        })
      }
    );
    assert.strictEqual(setupCtrlRes.status, 200);
    // 2) Auto-suggest and confirm MI's XI -> TOSS
    const autoMiRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({
          franchiseCode: 'MI',
          autoSuggest: true
        })
      }
    );
    assert.strictEqual(autoMiRes.status, 200);
    const autoMiPrep = autoMiRes.json.fixture.preparation!;
    const miSel =
      miFixture.homeFranchise === 'MI' ? autoMiPrep.homeSelection : autoMiPrep.awaySelection;

    const confirmMiRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({
          franchiseCode: 'MI',
          selection: miSel,
          confirm: true
        })
      }
    );
    assert.strictEqual(confirmMiRes.status, 200);
    assert.strictEqual(confirmMiRes.json.fixture.preparation!.stage, 'TOSS');

    // 3) Conduct toss (and submit decision if MI won toss) -> MATCH_READY
    const tossRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/toss`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(tossRes.status, 200);
    if (tossRes.json.fixture.preparation!.stage === 'TOSS') {
      const decRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}/matches/${miFixture.id}/toss-decision`,
        { method: 'POST', body: JSON.stringify({ decision: 'BAT' }) }
      );
      assert.strictEqual(decRes.status, 200);
      assert.strictEqual(decRes.json.fixture.preparation!.stage, 'MATCH_READY');
    }

    // 4) From MATCH_READY, user clicks Edit Playing XI -> chooses Opponent's XI
    const reopenOppRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({
          reopen: true,
          franchiseCode: oppCode
        })
      }
    );
    assert.strictEqual(reopenOppRes.status, 200);
    const reopenedPrep = reopenOppRes.json.fixture.preparation!;
    assert.strictEqual(reopenedPrep.stage, 'SELECTING_XI');
    const oppSelAfterReopen =
      miFixture.homeFranchise === oppCode ? reopenedPrep.homeSelection : reopenedPrep.awaySelection;
    const miSelAfterReopen =
      miFixture.homeFranchise === 'MI' ? reopenedPrep.homeSelection : reopenedPrep.awaySelection;
    assert.strictEqual(oppSelAfterReopen.isConfirmed, false);
    assert.strictEqual(miSelAfterReopen.isConfirmed, true);

    // 5) Test autoSuggest targeting opponent franchiseCode works cleanly
    const autoSuggestOppRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({
          franchiseCode: oppCode,
          autoSuggest: true
        })
      }
    );
    assert.strictEqual(autoSuggestOppRes.status, 200);
    const autoSuggestedOppPrep = autoSuggestOppRes.json.fixture.preparation!;
    const autoOppSel =
      miFixture.homeFranchise === oppCode
        ? autoSuggestedOppPrep.homeSelection
        : autoSuggestedOppPrep.awaySelection;
    assert.strictEqual(autoOppSel.isHuman, false);
    assert.strictEqual(autoOppSel.playingXIIds.length, 11);

    // 6) Customize and confirm Opponent XI via HTTP
    const customOpp = buildCustomizedOpponentXI(autoSuggestOppRes.json.season, autoOppSel);
    const confirmOppRes = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({
          franchiseCode: oppCode,
          selection: customOpp,
          confirm: true
        })
      }
    );
    assert.strictEqual(confirmOppRes.status, 200);
    assert.strictEqual(confirmOppRes.json.fixture.preparation!.stage, 'TOSS');

    // 7) Conduct toss -> MATCH_READY again, simulate match and verify custom opponent XI is used
    const toss2Res = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
      srv.baseUrl,
      `/api/seasons/${seasonId}/matches/${miFixture.id}/toss`,
      { method: 'POST', body: '{}' }
    );
    assert.strictEqual(toss2Res.status, 200);
    if (toss2Res.json.fixture.preparation!.stage === 'TOSS') {
      const dec2Res = await reqJson<{ season: SeasonSnapshot; fixture: TournamentFixture }>(
        srv.baseUrl,
        `/api/seasons/${seasonId}/matches/${miFixture.id}/toss-decision`,
        { method: 'POST', body: JSON.stringify({ decision: 'BOWL' }) }
      );
      assert.strictEqual(dec2Res.status, 200);
      assert.strictEqual(dec2Res.json.fixture.preparation!.stage, 'MATCH_READY');
    }

    const startLiveRes = await reqJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      liveMatchState: any;
    }>(srv.baseUrl, `/api/seasons/${seasonId}/matches/${miFixture.id}/start-match`, {
      method: 'POST',
      body: JSON.stringify({ simulateImmediately: false })
    });
    assert.strictEqual(startLiveRes.status, 200);
    const liveMatchState = startLiveRes.json.liveMatchState ?? startLiveRes.json.fixture.matchState;
    assert.ok(liveMatchState, 'Live matchState should exist after start-match');
    assert.strictEqual(liveMatchState.controlledFranchise, 'MI');
    assert.strictEqual(liveMatchState.opposingFranchise, oppCode);

    const oppPrepSel =
      miFixture.homeFranchise === oppCode
        ? startLiveRes.json.fixture.preparation!.homeSelection
        : startLiveRes.json.fixture.preparation!.awaySelection;
    assert.strictEqual(oppPrepSel.isHuman, false, 'Opponent must remain AI controlled');
    assert.strictEqual(oppPrepSel.captainId, customOpp.captainId);
    assert.deepStrictEqual(oppPrepSel.playingXIIds, customOpp.playingXIIds);

    const simEndRes = await reqJson<{
      season: SeasonSnapshot;
      fixture: TournamentFixture;
      liveMatchState: any;
    }>(srv.baseUrl, `/api/seasons/${seasonId}/matches/${miFixture.id}/start-match`, {
      method: 'POST',
      body: JSON.stringify({ simulateImmediately: true })
    });
    assert.strictEqual(simEndRes.status, 200);
    const completedState = simEndRes.json.liveMatchState ?? simEndRes.json.fixture.matchState;
    const oppInnings = [completedState.innings[0], completedState.innings[1]].find(
      (inn: any) => inn && inn.battingFranchise === oppCode
    );
    assert.ok(oppInnings, 'Opponent innings should exist in completed match');
    const oppImpSub =
      miFixture.homeFranchise === oppCode
        ? completedState.impactSubUsed?.home
        : completedState.impactSubUsed?.away;
    const subActiveInOppInnings =
      oppImpSub && (oppInnings.inningsNumber === 2 || oppImpSub.inningsNumber === 1);
    const actualOrderFiltered = subActiveInOppInnings
      ? oppInnings.battingOrderIds.filter((pid: string) => pid !== oppImpSub.subInPlayerId)
      : oppInnings.battingOrderIds;
    const expectedOrderFiltered = subActiveInOppInnings
      ? customOpp.battingOrderIds.filter((pid: string) => pid !== oppImpSub.replacedPlayerId)
      : customOpp.battingOrderIds;
    assert.deepStrictEqual(
      actualOrderFiltered,
      expectedOrderFiltered,
      'Match must preserve customized opponent batting order (accounting for any impact sub)'
    );
    for (const pid of oppInnings.activeXIIds) {
      const wasInCustomXI = customOpp.playingXIIds.includes(pid);
      const wasImpactCandidate = customOpp.impactPlayerCandidateIds.includes(pid);
      assert.ok(
        wasInCustomXI || wasImpactCandidate,
        `Opponent active player ${pid} must come from customized XI or impact bench`
      );
    }

    // 8) Verify UI modal and prompt wiring in components
    const matchReadySrc = await fs.readFile(
      path.join(process.cwd(), 'src/client/components/MatchReadyView.tsx'),
      'utf8'
    );
    const tossSrc = await fs.readFile(
      path.join(process.cwd(), 'src/client/components/TossSimulatorView.tsx'),
      'utf8'
    );
    const xiViewSrc = await fs.readFile(
      path.join(process.cwd(), 'src/client/components/PlayingXISelectionView.tsx'),
      'utf8'
    );
    assert.ok(matchReadySrc.includes('EditPlayingXIPromptModal'));
    assert.ok(matchReadySrc.includes('edit-my-xi-option'));
    assert.ok(matchReadySrc.includes('edit-opponent-xi-option'));
    assert.ok(tossSrc.includes('EditPlayingXIPromptModal'));
    assert.ok(xiViewSrc.includes('editingFranchiseCode'));
    assert.ok(
      xiViewSrc.includes("Opponent's Playing XI") || xiViewSrc.includes('Editing Opponent XI')
    );
  } finally {
    if (srv) await srv.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  console.log('All Edit Opponent XI tests PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
