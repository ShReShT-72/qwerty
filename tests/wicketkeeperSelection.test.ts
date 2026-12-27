import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { IPL_VENUES } from '../src/data/venues.ts';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import {
  cloneSelectionForNewMatch,
  initializeFixturePreparation,
  isEligibleWicketkeeper,
  isPureBatter,
  isSpecialistWicketkeeper,
  selectAIPlayingXI,
  selectDefaultWicketkeeper,
  validateTeamMatchSelection
} from '../src/engine/matchPrepEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  ensureSeasonSchedule
} from '../src/engine/seasonManager.ts';
import type {
  PlayingRole,
  SeasonFranchiseSnapshot,
  SeasonSnapshot,
  TeamMatchSelection,
  TournamentFixture,
  TournamentPlayerRecord
} from '../src/shared/types.ts';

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
        console.log('WK_TEST_SERVER_READY:' + a.port);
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
      reject(new Error(`Timed out starting server. stdout=${stdout} stderr=${stderr}`));
    }, 15000);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
      const match = /WK_TEST_SERVER_READY:(\d+)/.exec(stdout);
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
      reject(new Error(`Subprocess exited early (${code}). stderr=${stderr}`));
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

function makeSyntheticPlayer(
  template: TournamentPlayerRecord,
  id: string,
  name: string,
  role: PlayingRole,
  options?: {
    isOverseas?: boolean;
    isAvailable?: boolean;
    battingBoost?: number;
    bowlingBoost?: number;
  }
): TournamentPlayerRecord {
  const bat = options?.battingBoost ?? 72;
  const bowl = options?.bowlingBoost ?? 72;
  return {
    ...template,
    playerId: id,
    name,
    role,
    isOverseas: options?.isOverseas ?? false,
    isAvailable: options?.isAvailable ?? true,
    tacticalTags: role === 'Batter' || role === 'Wicketkeeper Batter' ? ['Top Order'] : [],
    bowlingStyle:
      role === 'Batter' || role === 'Wicketkeeper Batter'
        ? 'Does not bowl'
        : 'Right-arm fast-medium',
    attributes: {
      ...template.attributes,
      powerHitting: bat,
      anchoring: bat,
      finishing: bat,
      recentForm: bat,
      consistency: bat,
      fielding: bat,
      paceBowling: role === 'Batter' || role === 'Wicketkeeper Batter' ? 10 : bowl,
      spinBowling: 10,
      deathBowling: role === 'Batter' || role === 'Wicketkeeper Batter' ? 10 : bowl
    }
  };
}

function makeSyntheticSquad(
  template: TournamentPlayerRecord,
  roster: Array<{
    id: string;
    name: string;
    role: PlayingRole;
    isOverseas?: boolean;
    isAvailable?: boolean;
    bat?: number;
    bowl?: number;
  }>
): TournamentPlayerRecord[] {
  return roster.map((r) =>
    makeSyntheticPlayer(template, r.id, r.name, r.role, {
      isOverseas: r.isOverseas,
      isAvailable: r.isAvailable,
      battingBoost: r.bat,
      bowlingBoost: r.bowl
    })
  );
}

function buildValidBaseSelection(
  team: SeasonFranchiseSnapshot,
  xiPlayers: TournamentPlayerRecord[],
  wicketkeeperId: string
): TeamMatchSelection {
  const xiIds = xiPlayers.map((p) => p.playerId);
  const xiSet = new Set(xiIds);
  const benchIds = team.squad
    .filter((p) => p.isAvailable && !xiSet.has(p.playerId))
    .map((p) => p.playerId);
  const bowlers = xiPlayers
    .filter(
      (p) =>
        p.role === 'Fast Bowler' ||
        p.role === 'Spin Bowler' ||
        p.role === 'Bowling All-rounder' ||
        p.role === 'Batting All-rounder'
    )
    .map((p) => p.playerId);

  return {
    franchiseCode: team.code,
    isHuman: team.isHuman,
    playingXIIds: xiIds,
    captainId: xiIds[0]!,
    viceCaptainId: xiIds[1]!,
    wicketkeeperId,
    battingOrderIds: xiIds,
    preferredBowlerIds: bowlers,
    substituteBenchIds: benchIds,
    impactPlayerCandidateIds: benchIds.slice(0, 2),
    primaryImpactPlayerId: benchIds.find((id) => !team.squad.find((p) => p.playerId === id)?.isOverseas) ?? null,
    isConfirmed: true
  };
}

async function runTests(): Promise<void> {
  console.log('Running Focused Wicketkeeper Selection Rules Test Suite...');

  // Bootstrap a real auction -> season to get authentic team structures & player template
  const initialAuction = createInitialAuctionState(
    { ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), speed: 'FAST', poolPreset: 'FULL' },
    { seed: 778899 }
  );
  accelerateAuctionWithAI(initialAuction);
  const season = buildSeasonSnapshotFromAuction(initialAuction, 'WK Rules Test Season');
  autoResolveSeasonCompliance(season);
  ensureSeasonSchedule(season, false);

  const fixture = season.fixtures.find(
    (f) => f.homeFranchise === season.userFranchise || f.awayFranchise === season.userFranchise
  )!;
  assert.ok(fixture, 'Expected at least one fixture involving user franchise');

  const userTeam = season.franchises[season.userFranchise];
  const oppCode =
    fixture.homeFranchise === season.userFranchise
      ? fixture.awayFranchise
      : fixture.homeFranchise;
  const oppTeam = season.franchises[oppCode];
  const venue = IPL_VENUES[0];
  const templatePlayer = userTeam.squad[0]!;

  // --------------------------------------------------------------------------
  // 1. Predicates & Default Selector Helper Tests
  // --------------------------------------------------------------------------
  const wkPrimary = makeSyntheticPlayer(templatePlayer, 'wk_1', 'Primary Keeper', 'Wicketkeeper Batter', { battingBoost: 92 });
  const wkBackup = makeSyntheticPlayer(templatePlayer, 'wk_2', 'Backup Keeper', 'Wicketkeeper Batter', { battingBoost: 78 });
  const pureBat1 = makeSyntheticPlayer(templatePlayer, 'bat_1', 'Star Pure Batter', 'Batter', { battingBoost: 96 });
  const batAllRounder = makeSyntheticPlayer(templatePlayer, 'ar_bat', 'Power Batting Allrounder', 'Batting All-rounder', { battingBoost: 99, bowlingBoost: 0 });
  const bowlAllRounder = makeSyntheticPlayer(templatePlayer, 'ar_bowl', 'Bowling Allrounder', 'Bowling All-rounder', { battingBoost: 95, bowlingBoost: 88 });
  const fastBowler = makeSyntheticPlayer(templatePlayer, 'bowl_1', 'Express Pacer', 'Fast Bowler', { battingBoost: 85, bowlingBoost: 90 });
  const spinBowler = makeSyntheticPlayer(templatePlayer, 'bowl_2', 'Wrist Spinner', 'Spin Bowler', { battingBoost: 80, bowlingBoost: 89 });

  assert.strictEqual(isSpecialistWicketkeeper(wkPrimary), true);
  assert.strictEqual(isPureBatter(pureBat1), true);
  assert.strictEqual(isEligibleWicketkeeper(wkPrimary), true);
  assert.strictEqual(isEligibleWicketkeeper(pureBat1), true);
  assert.strictEqual(isEligibleWicketkeeper(batAllRounder), false, 'Batting All-rounder must NEVER be WK-eligible');
  assert.strictEqual(isEligibleWicketkeeper(bowlAllRounder), false, 'Bowling All-rounder must NEVER be WK-eligible');
  assert.strictEqual(isEligibleWicketkeeper(fastBowler), false, 'Fast Bowler must NEVER be WK-eligible');
  assert.strictEqual(isEligibleWicketkeeper(spinBowler), false, 'Spin Bowler must NEVER be WK-eligible');

  assert.strictEqual(
    selectDefaultWicketkeeper([batAllRounder, pureBat1, wkPrimary, wkBackup])?.playerId,
    'wk_1',
    'Designated WK must be preferred over higher-rated Pure Batter and All-rounder'
  );
  assert.strictEqual(
    selectDefaultWicketkeeper([batAllRounder, pureBat1, bowlAllRounder])?.playerId,
    'bat_1',
    'Pure Batter must be selected as default fallback when no designated WK is present'
  );
  assert.strictEqual(
    selectDefaultWicketkeeper([batAllRounder, bowlAllRounder, fastBowler, spinBowler]),
    null,
    'All-rounders and bowlers must never be selected as fallback WK'
  );
  console.log('  [PASS] Helper predicates & selectDefaultWicketkeeper priority verified');

  // --------------------------------------------------------------------------
  // 2. Designated WK Auto-Preferred (AI + User + Multi-WK Priority)
  // --------------------------------------------------------------------------
  const multiWKSquad = makeSyntheticSquad(templatePlayer, [
    { id: 'wk_top', name: 'MS Dhoni Star', role: 'Wicketkeeper Batter', bat: 95 },
    { id: 'wk_second', name: 'Second Keeper', role: 'Wicketkeeper Batter', bat: 68 },
    { id: 'bat_a', name: 'Pure Bat A', role: 'Batter', bat: 99 },
    { id: 'bat_b', name: 'Pure Bat B', role: 'Batter', bat: 84 },
    { id: 'ar_1', name: 'Allrounder One', role: 'Batting All-rounder', bat: 99, bowl: 75 },
    { id: 'ar_2', name: 'Allrounder Two', role: 'Bowling All-rounder', bat: 70, bowl: 88 },
    { id: 'b_1', name: 'Bowler One', role: 'Fast Bowler', bowl: 90 },
    { id: 'b_2', name: 'Bowler Two', role: 'Fast Bowler', bowl: 86 },
    { id: 'b_3', name: 'Bowler Three', role: 'Spin Bowler', bowl: 85 },
    { id: 'b_4', name: 'Bowler Four', role: 'Fast Bowler', bowl: 82 },
    { id: 'b_5', name: 'Bowler Five', role: 'Spin Bowler', bowl: 80 },
    { id: 'bench_1', name: 'Bench Bat', role: 'Batter', bat: 60 }
  ]);
  const multiWkTeam: SeasonFranchiseSnapshot = {
    ...userTeam,
    isHuman: false,
    squad: multiWKSquad
  };

  const aiMultiWkSel = selectAIPlayingXI(
    multiWkTeam,
    oppTeam,
    venue,
    season.tournamentConfig,
    12345,
    true
  );
  assert.strictEqual(
    aiMultiWkSel.wicketkeeperId,
    'wk_top',
    'AI must auto-prefer designated WK and pick higher-priority WK when multiple designated WKs are available'
  );
  assert.strictEqual(
    validateTeamMatchSelection(aiMultiWkSel, multiWkTeam, season.tournamentConfig).valid,
    true
  );

  // User team with autoPlayingXI enabled gets exact same default WK priority via initializeFixturePreparation
  const userAutoSeasonConfig = {
    ...season.tournamentConfig,
    controlSettings: {
      ...season.tournamentConfig.controlSettings,
      autoPlayingXI: true
    }
  };
  const prepWithUserAuto = initializeFixturePreparation(
    fixture,
    fixture.homeFranchise === multiWkTeam.code
      ? { ...multiWkTeam, isHuman: true }
      : { ...oppTeam, isHuman: false },
    fixture.awayFranchise === multiWkTeam.code
      ? { ...multiWkTeam, isHuman: true }
      : { ...oppTeam, isHuman: false },
    venue,
    userAutoSeasonConfig,
    12345
  );
  const userPrepSel =
    fixture.homeFranchise === multiWkTeam.code
      ? prepWithUserAuto.homeSelection
      : prepWithUserAuto.awaySelection;
  assert.strictEqual(
    userPrepSel.wicketkeeperId,
    'wk_top',
    'User auto-suggested Playing XI must follow identical designated WK priority'
  );
  console.log('  [PASS] Multi-WK existing priority & auto-preference verified for AI and User teams');

  // --------------------------------------------------------------------------
  // 3. Pure Batter Manual Selection & All-Rounder Strict Rejection
  // --------------------------------------------------------------------------
  const xiWithAll = multiWKSquad.slice(0, 11);

  // Manual Pure Batter allowed even when designated WK exists in squad & XI
  const pureBatManualSel = buildValidBaseSelection(multiWkTeam, xiWithAll, 'bat_a');
  const pureBatValidation = validateTeamMatchSelection(
    pureBatManualSel,
    multiWkTeam,
    season.tournamentConfig
  );
  assert.strictEqual(
    pureBatValidation.valid,
    true,
    `Pure Batter must be manually selectable as WK even with designated WK present. Errors: ${pureBatValidation.errors.join('; ')}`
  );

  // Manual Batting All-rounder rejected even with 99 batting attributes
  const batArSel = buildValidBaseSelection(multiWkTeam, xiWithAll, 'ar_1');
  const batArVal = validateTeamMatchSelection(batArSel, multiWkTeam, season.tournamentConfig);
  assert.strictEqual(batArVal.valid, false, 'Batting All-rounder MUST be rejected as WK');
  assert.ok(
    batArVal.errors.some((e) => /All-rounder|not eligible/i.test(e)),
    `Expected explicit WK ineligibility error for Batting All-rounder, got: ${batArVal.errors.join('; ')}`
  );

  // Manual Bowling All-rounder rejected
  const bowlArSel = buildValidBaseSelection(multiWkTeam, xiWithAll, 'ar_2');
  const bowlArVal = validateTeamMatchSelection(bowlArSel, multiWkTeam, season.tournamentConfig);
  assert.strictEqual(bowlArVal.valid, false, 'Bowling All-rounder MUST be rejected as WK');

  // Manual Bowler rejected
  const bowlerWkSel = buildValidBaseSelection(multiWkTeam, xiWithAll, 'b_1');
  const bowlerWkVal = validateTeamMatchSelection(bowlerWkSel, multiWkTeam, season.tournamentConfig);
  assert.strictEqual(bowlerWkVal.valid, false, 'Specialist Bowler MUST be rejected as WK');
  console.log('  [PASS] Pure Batter accepted & All-rounders/Bowlers strictly rejected in validation');

  // --------------------------------------------------------------------------
  // 4. No Designated WK Available -> Pure Batter Fallback (AI + Clone + Validation)
  // --------------------------------------------------------------------------
  const noWkSquad = makeSyntheticSquad(templatePlayer, [
    { id: 'bat_star', name: 'Fallback Pure Batter', role: 'Batter', bat: 95 },
    { id: 'bat_two', name: 'Pure Batter Two', role: 'Batter', bat: 80 },
    { id: 'ar_1', name: 'High Bat Allrounder', role: 'Batting All-rounder', bat: 99, bowl: 70 },
    { id: 'ar_2', name: 'Bowling Allrounder', role: 'Bowling All-rounder', bat: 75, bowl: 86 },
    { id: 'b_1', name: 'Bowler 1', role: 'Fast Bowler', bowl: 89 },
    { id: 'b_2', name: 'Bowler 2', role: 'Fast Bowler', bowl: 87 },
    { id: 'b_3', name: 'Bowler 3', role: 'Spin Bowler', bowl: 86 },
    { id: 'b_4', name: 'Bowler 4', role: 'Fast Bowler', bowl: 84 },
    { id: 'b_5', name: 'Bowler 5', role: 'Spin Bowler', bowl: 83 },
    { id: 'b_6', name: 'Bowler 6', role: 'Fast Bowler', bowl: 81 },
    { id: 'b_7', name: 'Bowler 7', role: 'Spin Bowler', bowl: 79 },
    // Make an unavailable designated WK to verify unavailable keepers don't block Pure Batter fallback
    { id: 'wk_injured', name: 'Injured Keeper', role: 'Wicketkeeper Batter', isAvailable: false, bat: 99 }
  ]);
  const noWkAiTeam: SeasonFranchiseSnapshot = { ...oppTeam, isHuman: false, squad: noWkSquad };
  const noWkAiSel = selectAIPlayingXI(noWkAiTeam, multiWkTeam, venue, season.tournamentConfig, 999, true);
  assert.strictEqual(
    noWkAiSel.wicketkeeperId,
    'bat_star',
    'When no available designated WK exists, AI must fall back to Pure Batter rather than All-rounder'
  );
  assert.strictEqual(
    validateTeamMatchSelection(noWkAiSel, noWkAiTeam, season.tournamentConfig).valid,
    true,
    'Fallback Pure Batter AI selection must pass validation cleanly'
  );

  // Clone selection whose previous WK was corrupted to an All-rounder or injured WK -> defaults to Pure Batter fallback
  const clonedNoWk = cloneSelectionForNewMatch(
    { ...noWkAiSel, wicketkeeperId: 'ar_1' },
    noWkAiTeam,
    season.tournamentConfig
  );
  assert.strictEqual(
    clonedNoWk.wicketkeeperId,
    'bat_star',
    'cloneSelectionForNewMatch must reject ineligible WK and pick Pure Batter fallback'
  );

  // Extreme synthetic edge case: squad has ONLY All-rounders and Bowlers -> AI NEVER picks an All-rounder as WK
  const arOnlySquad = makeSyntheticSquad(templatePlayer, [
    { id: 'ar_1', name: 'AR 1', role: 'Batting All-rounder', bat: 95, bowl: 70 },
    { id: 'ar_2', name: 'AR 2', role: 'Batting All-rounder', bat: 90, bowl: 70 },
    { id: 'ar_3', name: 'AR 3', role: 'Bowling All-rounder', bat: 70, bowl: 88 },
    { id: 'b_1', name: 'B 1', role: 'Fast Bowler', bowl: 90 },
    { id: 'b_2', name: 'B 2', role: 'Fast Bowler', bowl: 88 },
    { id: 'b_3', name: 'B 3', role: 'Fast Bowler', bowl: 87 },
    { id: 'b_4', name: 'B 4', role: 'Fast Bowler', bowl: 86 },
    { id: 'b_5', name: 'B 5', role: 'Spin Bowler', bowl: 85 },
    { id: 'b_6', name: 'B 6', role: 'Spin Bowler', bowl: 84 },
    { id: 'b_7', name: 'B 7', role: 'Fast Bowler', bowl: 83 },
    { id: 'b_8', name: 'B 8', role: 'Spin Bowler', bowl: 82 }
  ]);
  const arOnlyTeam: SeasonFranchiseSnapshot = { ...oppTeam, isHuman: false, squad: arOnlySquad };
  const arOnlySel = selectAIPlayingXI(arOnlyTeam, multiWkTeam, venue, season.tournamentConfig, 555, true);
  assert.strictEqual(
    arOnlySel.wicketkeeperId,
    '',
    'AI must NEVER assign an All-rounder or Bowler as wicketkeeper even in a synthetic all-rounder/bowler-only squad'
  );
  assert.strictEqual(
    validateTeamMatchSelection(arOnlySel, arOnlyTeam, season.tournamentConfig).valid,
    false
  );
  console.log('  [PASS] Pure Batter fallback & zero-WK-eligibility safety verified');

  // --------------------------------------------------------------------------
  // 5. End-to-End HTTP Verification (Both User & Opponent XI + Toss + Match Start)
  // --------------------------------------------------------------------------
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-wk-rules-test-'));
  const server = await startSubprocessServer(tempDir);

  try {
    // Seed auction & create season over real HTTP endpoints
    const seededRes = await reqJson<{ state: { id: string } }>(
      server.baseUrl,
      '/api/auctions',
      {
        method: 'POST',
        body: JSON.stringify({
          config: { ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), speed: 'FAST', poolPreset: 'FULL' },
          seed: 334455
        })
      }
    );
    assert.strictEqual(seededRes.status, 201);
    const aucId = seededRes.json.state.id;

    const accelRes = await reqJson(server.baseUrl, `/api/auctions/${aucId}/accelerate`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'REST_OF_AUCTION' })
    });
    assert.strictEqual(accelRes.status, 200);

    const createSeasonRes = await reqJson<{ season: SeasonSnapshot }>(
      server.baseUrl,
      `/api/seasons/from-auction/${aucId}`,
      {
        method: 'POST',
        body: '{}'
      }
    );
    assert.ok(createSeasonRes.ok, `Expected 2xx creating season, got ${createSeasonRes.status}`);
    const createdSeasonId = createSeasonRes.json.season.id;

    const resolveRes = await reqJson(server.baseUrl, `/api/seasons/${createdSeasonId}/resolve-compliance`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'AUTO_RESOLVE' })
    });
    assert.strictEqual(resolveRes.status, 200);

    const genFixRes = await reqJson<{ season: SeasonSnapshot }>(
      server.baseUrl,
      `/api/seasons/${createdSeasonId}/generate-fixtures`,
      {
        method: 'POST',
        body: JSON.stringify({ forceReset: true })
      }
    );
    assert.strictEqual(genFixRes.status, 200);

    const httpSeason = genFixRes.json.season;
    const httpFixture = httpSeason.fixtures.find(
      (f) => f.homeFranchise === httpSeason.userFranchise || f.awayFranchise === httpSeason.userFranchise
    )!;
    const userCode = httpSeason.userFranchise;
    const opponentCode =
      httpFixture.homeFranchise === userCode
        ? httpFixture.awayFranchise
        : httpFixture.homeFranchise;

    const prepRes = await reqJson<{ fixture: TournamentFixture }>(
      server.baseUrl,
      `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/setup-control`,
      {
        method: 'POST',
        body: JSON.stringify({
          controlMode: 'MANUAL_SINGLE_TEAM',
          controlledFranchise: userCode
        })
      }
    );
    assert.strictEqual(prepRes.status, 200);

    // Trigger Auto-Suggest for user team & verify default WK is designated WK
    const userAutoRes = await reqJson<{ fixture: TournamentFixture }>(
      server.baseUrl,
      `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/selection`,
      {
        method: 'PUT',
        body: JSON.stringify({ franchiseCode: userCode, autoSuggest: true, confirm: false })
      }
    );
    assert.strictEqual(userAutoRes.status, 200);
    const userSel =
      httpFixture.homeFranchise === userCode
        ? userAutoRes.json.fixture.preparation!.homeSelection
        : userAutoRes.json.fixture.preparation!.awaySelection;
    const userAutoWk = httpSeason.franchises[userCode].squad.find(
      (p) => p.playerId === userSel.wicketkeeperId
    );
    assert.ok(userAutoWk, 'Expected user auto-suggest to assign a WK');
    assert.ok(isEligibleWicketkeeper(userAutoWk), 'User auto-suggested WK must be WK-eligible');
    if (httpSeason.franchises[userCode].squad.some((p) => p.isAvailable && isSpecialistWicketkeeper(p))) {
      assert.strictEqual(
        userAutoWk.role,
        'Wicketkeeper Batter',
        'User auto-suggest must prefer designated WK when available'
      );
    }

    // Also verify opponent AI selection uses valid eligible WK (designated WK preferred)
    const oppInitialSel =
      httpFixture.homeFranchise === opponentCode
        ? userAutoRes.json.fixture.preparation!.homeSelection
        : userAutoRes.json.fixture.preparation!.awaySelection;
    const oppAutoWk = httpSeason.franchises[opponentCode].squad.find(
      (p) => p.playerId === oppInitialSel.wicketkeeperId
    );
    assert.ok(oppAutoWk && isEligibleWicketkeeper(oppAutoWk));

    // Verify BOTH user and opponent reject All-rounders/Bowlers and accept Pure Batter manually
    for (const [code, currentSel] of [
      [userCode, userSel],
      [opponentCode, oppInitialSel]
    ] as const) {
      const teamSnap = httpSeason.franchises[code];
      const xiSet = new Set(currentSel.playingXIIds);
      const arInXI = teamSnap.squad.find(
        (p) =>
          xiSet.has(p.playerId) &&
          (p.role === 'Batting All-rounder' || p.role === 'Bowling All-rounder')
      );
      if (arInXI) {
        const rejectRes = await reqJson<{ error?: string }>(
          server.baseUrl,
          `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/selection`,
          {
            method: 'PUT',
            body: JSON.stringify({
              franchiseCode: code,
              selection: { ...currentSel, wicketkeeperId: arInXI.playerId },
              confirm: true
            })
          }
        );
        assert.strictEqual(
          rejectRes.status,
          400,
          `${code}: All-rounder (${arInXI.role}) must be rejected as WK`
        );
      }

      const batInXI = teamSnap.squad.find((p) => xiSet.has(p.playerId) && p.role === 'Batter');
      if (batInXI) {
        const acceptBatRes = await reqJson<{ fixture: TournamentFixture }>(
          server.baseUrl,
          `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/selection`,
          {
            method: 'PUT',
            body: JSON.stringify({
              franchiseCode: code,
              selection: { ...currentSel, wicketkeeperId: batInXI.playerId },
              confirm: true
            })
          }
        );
        assert.strictEqual(
          acceptBatRes.status,
          200,
          `${code}: Pure Batter must be allowed manually as WK`
        );
      } else {
        const confirmRes = await reqJson(
          server.baseUrl,
          `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/selection`,
          {
            method: 'PUT',
            body: JSON.stringify({
              franchiseCode: code,
              selection: currentSel,
              confirm: true
            })
          }
        );
        assert.strictEqual(confirmRes.status, 200);
      }
    }

    // Complete toss & start match cleanly with Pure Batter as WK
    const tossRes = await reqJson<{ fixture: TournamentFixture }>(
      server.baseUrl,
      `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/toss`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    assert.strictEqual(tossRes.status, 200);
    if (tossRes.json.fixture.preparation!.stage !== 'MATCH_READY') {
      const decRes = await reqJson(
        server.baseUrl,
        `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/toss-decision`,
        { method: 'POST', body: JSON.stringify({ decision: 'BAT' }) }
      );
      assert.strictEqual(decRes.status, 200);
    }

    const startRes = await reqJson(
      server.baseUrl,
      `/api/seasons/${httpSeason.id}/matches/${httpFixture.id}/start-match`,
      { method: 'POST', body: JSON.stringify({ simulateImmediately: false }) }
    );
    assert.strictEqual(startRes.status, 200, 'Match must start cleanly with valid WK rule selections');
    console.log('  [PASS] Live HTTP API: both User & Opponent WK rules + toss + start verified');
  } finally {
    await server.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  }

  console.log('\nALL WICKETKEEPER SELECTION TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('WK SELECTION TEST FAILED:', err);
  process.exit(1);
});
