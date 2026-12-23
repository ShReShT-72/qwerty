import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
  configureMatchControlForSeason,
  ensureSeasonSchedule,
  evaluateSeasonCompliance,
  prepareMatchForSeason
} from '../src/engine/seasonManager.ts';
import { analyzeSquad, getSquadRoleCounts } from '../src/engine/squadOptimizer.ts';
import { validateImportedSeasonPayload } from '../src/server/persistence.ts';
import { FRANCHISES } from '../src/data/franchises.ts';
import type { FranchiseCode, SeasonSnapshot } from '../src/shared/types.ts';

function isAllRounder(role: string): boolean {
  return role === 'Batting All-rounder' || role === 'Bowling All-rounder';
}

function buildCompliantSeason(userFranchise: FranchiseCode, seed = 6161): SeasonSnapshot {
  const auc = createInitialAuctionState(
    { ...getDefaultAuctionConfig('MEGA_AUCTION', userFranchise), speed: 'FAST', poolPreset: 'FULL' },
    { seed }
  );
  accelerateAuctionWithAI(auc, true);
  const season = buildSeasonSnapshotFromAuction(auc);
  autoResolveSeasonCompliance(season);
  return season;
}

/**
 * Adjusts a team's squad to have exactly 4 all-rounders (keeping >= minSquadSize via batters if needed)
 * and moves removed all-rounders into unsoldPoolIds so Auto-Resolve would be able to buy them if it tried.
 */
function forceFourAllRounders(season: SeasonSnapshot, code: FranchiseCode): number {
  const team = season.franchises[code];
  const allRounders = team.squad.filter((p) => isAllRounder(p.role));
  assert.ok(allRounders.length >= 4, `${code} must start with >= 4 all-rounders (got ${allRounders.length})`);

  const toRemove = allRounders.slice(4);
  const removeIds = new Set(toRemove.map((p) => p.playerId));
  team.squad = team.squad.filter((p) => !removeIds.has(p.playerId));
  team.purseRemainingLakhs += toRemove.reduce((s, p) => s + p.purchasePriceLakhs, 0);
  season.unsoldPoolIds.push(...removeIds);

  // Top up with existing non-AR batters from unsoldPoolIds only if needed to stay >= minSquadSize
  while (team.squad.length < season.auctionConfig.minSquadSize) {
    const idx = season.unsoldPoolIds.findIndex((pid) => {
      // keep removed all-rounders in unsold pool
      if (removeIds.has(pid)) return false;
      const inOther = Object.values(season.franchises).some((f) =>
        f.squad.some((p) => p.playerId === pid)
      );
      return !inOther;
    });
    if (idx === -1) break;
    const fillerId = season.unsoldPoolIds.splice(idx, 1)[0]!;
    team.squad.push({
      ...toRemove[0]!,
      playerId: fillerId,
      name: `Filler_${fillerId}`,
      role: 'Batter',
      isOverseas: false,
      purchasePriceLakhs: 30
    });
  }

  team.totalSpentLakhs = team.initialPurseLakhs - team.purseRemainingLakhs;
  team.analysis = analyzeSquad(team.squad, code, season.auctionConfig);
  const counts = getSquadRoleCounts(team.squad);
  assert.equal(counts.allRounders, 4, `${code} should now have exactly 4 all-rounders`);
  return team.squad.length;
}

async function waitForHealth(baseUrl: string, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time');
}

async function runTests() {
  // Base reusable compliant season with CSK as human franchise
  const baseCskSeason = buildCompliantSeason('CSK', 7001);

  // 1. Human-controlled CSK with 4/5 all-rounders -> NO blocking ROLE_IMBALANCE issue
  {
    const s = structuredClone(baseCskSeason);
    assert.equal(s.franchises.CSK.isHuman, true);
    forceFourAllRounders(s, 'CSK');
    s.complianceIssues = evaluateSeasonCompliance(
      s.franchises,
      s.auctionConfig.minSquadSize,
      s.auctionConfig.maxOverseas,
      s.auctionConfig.maxSquadSize
    );
    assert.equal(
      s.complianceIssues.some((i) => i.franchiseCode === 'CSK' && i.code === 'ROLE_IMBALANCE'),
      false,
      'Human-controlled CSK with 4/5 all-rounders must NOT have ROLE_IMBALANCE issue'
    );
    assert.equal(
      s.complianceIssues.some((i) => i.franchiseCode === 'CSK' && i.severity === 'ERROR'),
      false,
      'Human-controlled CSK with 4/5 all-rounders must have no blocking compliance error'
    );
    const { season: scheduled } = ensureSeasonSchedule(s, true);
    assert.ok(scheduled.fixtures.length > 0, 'Tournament setup must allow starting with human CSK 4/5 AR');
    console.log('[PASS] 1. Human-controlled CSK with 4/5 all-rounders is exempt from role-mix blocking');
  }

  // 2. AI-controlled MI with 4/5 all-rounders -> existing compliance issue remains
  {
    const s = structuredClone(baseCskSeason);
    assert.equal(s.franchises.MI.isHuman, false);
    forceFourAllRounders(s, 'MI');
    s.complianceIssues = evaluateSeasonCompliance(
      s.franchises,
      s.auctionConfig.minSquadSize,
      s.auctionConfig.maxOverseas,
      s.auctionConfig.maxSquadSize
    );
    const miIssue = s.complianceIssues.find(
      (i) => i.franchiseCode === 'MI' && i.code === 'ROLE_IMBALANCE'
    );
    assert.ok(miIssue && miIssue.severity === 'ERROR', 'AI-controlled MI must still receive ROLE_IMBALANCE ERROR');
    assert.match(miIssue.message, /4\/5 all-rounders/);
    assert.throws(
      () => ensureSeasonSchedule(s, true),
      /compliance errors/i,
      'Schedule generation must still block when AI-controlled MI fails role-mix'
    );
    console.log('[PASS] 2. AI-controlled MI with 4/5 all-rounders still triggers blocking ROLE_IMBALANCE');
  }

  // 3. Human-controlled franchise OTHER than CSK (RCB human, CSK AI) -> follows isHuman, not franchise name
  {
    const s = structuredClone(baseCskSeason);
    s.userFranchise = 'RCB';
    s.franchises.CSK.isHuman = false;
    s.franchises.RCB.isHuman = true;
    forceFourAllRounders(s, 'RCB');
    forceFourAllRounders(s, 'CSK');
    s.complianceIssues = evaluateSeasonCompliance(
      s.franchises,
      s.auctionConfig.minSquadSize,
      s.auctionConfig.maxOverseas,
      s.auctionConfig.maxSquadSize
    );
    assert.equal(
      s.complianceIssues.some((i) => i.franchiseCode === 'RCB' && i.code === 'ROLE_IMBALANCE'),
      false,
      'Human-controlled RCB must be exempt from role-mix compliance'
    );
    const cskIssue = s.complianceIssues.find(
      (i) => i.franchiseCode === 'CSK' && i.code === 'ROLE_IMBALANCE'
    );
    assert.ok(
      cskIssue && cskIssue.severity === 'ERROR',
      'AI-controlled CSK must NOT be exempted by hardcoded franchise name'
    );
    console.log('[PASS] 3. Exemption follows authoritative team.isHuman (RCB exempt, AI CSK enforced)');
  }

  // 4. All AI-controlled franchises -> existing compliance enforcement remains unchanged
  {
    const s = structuredClone(baseCskSeason);
    for (const f of FRANCHISES) {
      s.franchises[f.code].isHuman = false;
    }
    forceFourAllRounders(s, 'CSK');
    forceFourAllRounders(s, 'MI');
    s.complianceIssues = evaluateSeasonCompliance(
      s.franchises,
      s.auctionConfig.minSquadSize,
      s.auctionConfig.maxOverseas,
      s.auctionConfig.maxSquadSize
    );
    assert.ok(
      s.complianceIssues.some((i) => i.franchiseCode === 'CSK' && i.code === 'ROLE_IMBALANCE'),
      'AI CSK must be checked'
    );
    assert.ok(
      s.complianceIssues.some((i) => i.franchiseCode === 'MI' && i.code === 'ROLE_IMBALANCE'),
      'AI MI must be checked'
    );
    // Also verify specialist bowling role-mix still applies to AI teams
    const srh = s.franchises.SRH;
    const pureSpin = srh.squad.filter((p) => p.role === 'Spin Bowler');
    if (pureSpin.length > 0) {
      srh.squad = srh.squad.filter((p) => p.playerId !== pureSpin[0]!.playerId);
      srh.analysis = analyzeSquad(srh.squad, 'SRH', s.auctionConfig);
      const issues2 = evaluateSeasonCompliance(
        s.franchises,
        s.auctionConfig.minSquadSize,
        s.auctionConfig.maxOverseas,
        s.auctionConfig.maxSquadSize
      );
      const srhCount = getSquadRoleCounts(srh.squad).pureSpinBowlers;
      if (srhCount < 2) {
        assert.ok(
          issues2.some((i) => i.franchiseCode === 'SRH' && i.code === 'LOW_BOWLERS'),
          'AI SRH must still enforce specialist bowling minimums'
        );
      }
    }
    console.log('[PASS] 4. All AI-controlled franchises preserve full role-mix compliance enforcement');
  }

  // 5. Auto-Resolve does NOT buy extra players for human team to fix role-mix, while still fixing AI teams
  {
    const s = structuredClone(baseCskSeason);
    const humanSquadCountBefore = forceFourAllRounders(s, 'CSK');
    const humanPurseBefore = s.franchises.CSK.purseRemainingLakhs;
    forceFourAllRounders(s, 'MI');

    // League-wide auto-resolve
    autoResolveSeasonCompliance(s);
    assert.equal(
      s.franchises.CSK.squad.length,
      humanSquadCountBefore,
      'League-wide Auto-Resolve must NOT buy extra players for human CSK role-mix shortfall'
    );
    assert.equal(
      s.franchises.CSK.purseRemainingLakhs,
      humanPurseBefore,
      'League-wide Auto-Resolve must NOT spend human CSK purse on role-mix shortfall'
    );
    assert.ok(
      getSquadRoleCounts(s.franchises.MI.squad).allRounders >= 5,
      'League-wide Auto-Resolve must still fix AI MI all-rounder shortfall'
    );

    // Explicit targeted auto-resolve on human team with only role-mix shortfall
    autoResolveSeasonCompliance(s, 'CSK');
    assert.equal(
      s.franchises.CSK.squad.length,
      humanSquadCountBefore,
      'Targeted Auto-Resolve must NOT buy players for human CSK role-mix shortfall'
    );
    console.log('[PASS] 5. Auto-Resolve skips human role-mix purchases while still resolving AI shortfalls');
  }

  // 6. Mandatory rules & integrity constraints remain enforced even for human-controlled teams
  {
    // 6a. Overseas quota exceeded
    const sOs = structuredClone(baseCskSeason);
    const osExtras = Object.values(sOs.franchises.MI.squad).filter((p) => p.isOverseas);
    sOs.franchises.CSK.squad.push(...osExtras.slice(0, 2));
    sOs.franchises.CSK.analysis = analyzeSquad(sOs.franchises.CSK.squad, 'CSK', sOs.auctionConfig);
    const osIssues = evaluateSeasonCompliance(
      sOs.franchises,
      sOs.auctionConfig.minSquadSize,
      sOs.auctionConfig.maxOverseas,
      sOs.auctionConfig.maxSquadSize
    );
    assert.ok(
      osIssues.some((i) => i.franchiseCode === 'CSK' && i.code === 'OVERSEAS_EXCEEDED'),
      'Human team exceeding overseas cap must still fail compliance'
    );

    // 6b. Min squad size shortfall
    const sShort = structuredClone(baseCskSeason);
    sShort.franchises.CSK.squad = sShort.franchises.CSK.squad.slice(0, sShort.auctionConfig.minSquadSize - 1);
    sShort.franchises.CSK.analysis = analyzeSquad(sShort.franchises.CSK.squad, 'CSK', sShort.auctionConfig);
    const shortIssues = evaluateSeasonCompliance(
      sShort.franchises,
      sShort.auctionConfig.minSquadSize,
      sShort.auctionConfig.maxOverseas,
      sShort.auctionConfig.maxSquadSize
    );
    assert.ok(
      shortIssues.some((i) => i.franchiseCode === 'CSK' && i.code === 'MIN_SQUAD_SHORT'),
      'Human team below minSquadSize must still fail compliance'
    );

    // 6c. Bare minimum 5 bowling options still required for human team
    const sNoBowl = structuredClone(baseCskSeason);
    sNoBowl.franchises.CSK.squad = sNoBowl.franchises.CSK.squad.filter(
      (p) => p.role === 'Batter' || p.role === 'Wicketkeeper Batter'
    );
    sNoBowl.franchises.CSK.analysis = analyzeSquad(sNoBowl.franchises.CSK.squad, 'CSK', sNoBowl.auctionConfig);
    const noBowlIssues = evaluateSeasonCompliance(
      sNoBowl.franchises,
      sNoBowl.auctionConfig.minSquadSize,
      sNoBowl.auctionConfig.maxOverseas,
      sNoBowl.auctionConfig.maxSquadSize
    );
    assert.ok(
      noBowlIssues.some((i) => i.franchiseCode === 'CSK' && i.code === 'LOW_BOWLERS'),
      'Human team with <5 bowling options must still be flagged'
    );

    // 6d. Duplicate player ownership rejected by import validator
    const sDup = structuredClone(baseCskSeason);
    const sharedPlayer = structuredClone(sDup.franchises.CSK.squad[0]!);
    sDup.franchises.MI.squad.push(sharedPlayer);
    assert.throws(
      () => validateImportedSeasonPayload(sDup),
      /duplicate|already owned|multiple/i,
      'Duplicate player ownership must still be rejected'
    );

    // 6e. Invalid player reference rejected by import validator
    const sBadRef = structuredClone(baseCskSeason);
    sBadRef.franchises.CSK.squad[0]!.playerId = 'nonexistent-player-id-999999';
    assert.throws(
      () => validateImportedSeasonPayload(sBadRef),
      /unknown|invalid|catalog/i,
      'Invalid player reference must still be rejected'
    );

    // 6f. Mandatory 3-WK check remains enforced on human CSK & autoResolve still restores WKs
    const sWk = structuredClone(baseCskSeason);
    const removedWks = sWk.franchises.CSK.squad
      .filter((p) => p.role === 'Wicketkeeper Batter')
      .slice(0, 2);
    assert.equal(removedWks.length, 2);
    const wkIds = new Set(removedWks.map((p) => p.playerId));
    sWk.franchises.CSK.squad = sWk.franchises.CSK.squad.filter((p) => !wkIds.has(p.playerId));
    sWk.franchises.CSK.purseRemainingLakhs += removedWks.reduce((sum, p) => sum + p.purchasePriceLakhs, 0);
    sWk.franchises.CSK.analysis = analyzeSquad(sWk.franchises.CSK.squad, 'CSK', sWk.auctionConfig);
    sWk.unsoldPoolIds.push(...wkIds);
    const wkIssues = evaluateSeasonCompliance(
      sWk.franchises,
      sWk.auctionConfig.minSquadSize,
      sWk.auctionConfig.maxOverseas,
      sWk.auctionConfig.maxSquadSize
    );
    assert.ok(
      wkIssues.some((i) => i.franchiseCode === 'CSK' && i.code === 'NO_WICKETKEEPER'),
      'Mandatory <3 WK check must remain enforced even for human-controlled CSK'
    );
    autoResolveSeasonCompliance(sWk, 'CSK');
    assert.ok(sWk.franchises.CSK.analysis.wicketkeepers >= 3);

    // 6g. Temporary fixture-level control of an AI team does NOT exempt it from tournament-setup compliance
    const sTmp = structuredClone(baseCskSeason);
    ensureSeasonSchedule(sTmp, true);
    const miFixture = sTmp.fixtures.find(
      (fx) => fx.homeFranchise === 'MI' || fx.awayFranchise === 'MI'
    )!;
    prepareMatchForSeason(sTmp, miFixture.id);
    configureMatchControlForSeason(sTmp, miFixture.id, {
      controlMode: 'MANUAL_SINGLE_TEAM',
      controlledFranchise: 'MI'
    });
    forceFourAllRounders(sTmp, 'MI');
    const tmpIssues = evaluateSeasonCompliance(
      sTmp.franchises,
      sTmp.auctionConfig.minSquadSize,
      sTmp.auctionConfig.maxOverseas,
      sTmp.auctionConfig.maxSquadSize
    );
    assert.ok(
      tmpIssues.some((i) => i.franchiseCode === 'MI' && i.code === 'ROLE_IMBALANCE'),
      'Fixture-level temporary human control must NOT exempt AI MI from tournament-setup role-mix compliance'
    );
    console.log('[PASS] 6. Mandatory squad size, overseas cap, <5 bowling options, <3 WKs, duplicate ownership, invalid refs & non-fixture-control verified');
  }

  // 7. Refresh/restart persistence clears stale pre-fix human role-mix issue & respects non-CSK primary franchise
  {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipl-human-role-mix-'));
    const port = 3211;
    const baseUrl = `http://127.0.0.1:${port}`;
    let child: ReturnType<typeof spawn> | null = null;
    try {
      const staleSeason = structuredClone(baseCskSeason);
      staleSeason.userFranchise = 'SRH';
      staleSeason.franchises.CSK.isHuman = false;
      staleSeason.franchises.SRH.isHuman = true;
      forceFourAllRounders(staleSeason, 'SRH');
      // Inject a stale pre-fix ROLE_IMBALANCE issue as if loaded from an older save on disk
      staleSeason.complianceIssues = [
        {
          franchiseCode: 'SRH',
          severity: 'ERROR',
          code: 'ROLE_IMBALANCE',
          message: 'SRH squad role mix shortfall (4/5 all-rounders).'
        }
      ];

      await fs.mkdir(path.join(dataDir, 'seasons'), { recursive: true });
      await fs.writeFile(
        path.join(dataDir, 'seasons', `${staleSeason.id}.json`),
        JSON.stringify(staleSeason),
        'utf8'
      );
      await fs.writeFile(
        path.join(dataDir, 'seasons', `${staleSeason.id}.meta.json`),
        JSON.stringify({
          id: staleSeason.id,
          sourceAuctionId: staleSeason.sourceAuctionId,
          tournamentName: staleSeason.tournamentConfig.tournamentName,
          userFranchise: staleSeason.userFranchise,
          status: staleSeason.status,
          tournamentStage: staleSeason.tournamentStage,
          completedMatches: 0,
          totalMatches: 0,
          champion: null,
          updatedAt: staleSeason.updatedAt,
          createdAt: staleSeason.createdAt
        }),
        'utf8'
      );

      child = spawn(process.execPath, ['server.ts'], {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          NODE_ENV: 'production',
          PORT: String(port),
          IPL_DATA_DIR: dataDir
        },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      await waitForHealth(baseUrl);

      // GET /api/seasons/:id must clear stale human SRH ROLE_IMBALANCE after restart
      const getRes = await fetch(`${baseUrl}/api/seasons/${staleSeason.id}`);
      assert.equal(getRes.status, 200);
      const getBody = (await getRes.json()) as { season: SeasonSnapshot };
      assert.equal(
        getBody.season.complianceIssues.some(
          (i) => i.franchiseCode === 'SRH' && i.code === 'ROLE_IMBALANCE'
        ),
        false,
        'Stale human SRH ROLE_IMBALANCE must clear on reload/restart'
      );

      // Backend tournament start (generate-fixtures) must succeed
      const startRes = await fetch(`${baseUrl}/api/seasons/${staleSeason.id}/generate-fixtures`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceReset: false })
      });
      assert.equal(startRes.status, 200);
      const startBody = (await startRes.json()) as { season: SeasonSnapshot };
      assert.ok(startBody.season.fixtures.length > 0);
      console.log('[PASS] 7. Restart reload cleared stale human SRH role-mix issue and allowed schedule start');
    } finally {
      if (child) {
        child.kill('SIGTERM');
        await new Promise((r) => child!.once('exit', r));
      }
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  }

  console.log('\nPASS: All 7 Human Role-Mix Compliance Exemption tests passed!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
