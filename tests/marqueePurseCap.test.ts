import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { FRANCHISES } from '../src/data/franchises.ts';
import { createInitialAuctionState, resolveLotInstantAI } from '../src/engine/auctionEngine.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import { runAllAISimulation } from '../src/engine/simulator.ts';
import {
  computeFranchiseWillingness,
  getFranchiseMarqueeRemainingCapLakhs,
  getFranchiseMarqueeSpendLakhs
} from '../src/engine/valuation.ts';
import type { AcquiredPlayer, AuctionPlayer } from '../src/shared/types.ts';

function makeMarqueeSquadEntry(id: string, priceLakhs: number): AcquiredPlayer {
  return {
    playerId: id,
    name: `Marquee ${id}`,
    nationality: 'India',
    isOverseas: false,
    role: 'Batter',
    tacticalTags: ['Top Order'],
    cappedStatus: 'Capped',
    dataOrigin: 'VERIFIED_PROFILE',
    basePriceLakhs: 200,
    purchasePriceLakhs: priceLakhs,
    fairMarketValueLakhs: 1400,
    acquiredAtLot: 1,
    auctionSet: 'Marquee Set 1'
  };
}

function listClientSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listClientSourceFiles(full));
    } else if (/\.(ts|tsx|html|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

async function main(): Promise<void> {
  console.log('Running Marquee Set 66% purse discipline tests...');

  // 1. Direct willingness ceiling check in Marquee Set 1 vs Set 1
  {
    const config = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const state = createInitialAuctionState(config, { seed: 4242, allAI: true });
    const mi = state.franchises.MI;

    // Simulate MI having spent ₹65.00 Cr (6500L) in Marquee Set 1 -> ₹14.20 Cr (1420L) remaining under 66% (7920L)
    mi.squad.push(
      makeMarqueeSquadEntry('m1', 2200),
      makeMarqueeSquadEntry('m2', 2300),
      makeMarqueeSquadEntry('m3', 2000)
    );
    mi.purseRemainingLakhs = 12000 - 6500;

    assert.strictEqual(getFranchiseMarqueeSpendLakhs(mi), 6500);
    assert.strictEqual(getFranchiseMarqueeRemainingCapLakhs(mi), 1420);

    const highValueMarqueePlayer: AuctionPlayer = {
      ...state.currentPlayer!,
      id: 'test_marq_star',
      name: 'Test Marquee Star',
      isPremiumMarqueeTier: true,
      salaryCapLakhs: 2400,
      urgentSalaryCapLakhs: 2500,
      fairMarketValueLakhs: 2100,
      eligibility: {
        ...state.currentPlayer!.eligibility,
        auctionSet: 'Marquee Set 1',
        basePriceLakhs: 200
      }
    };

    const resAt6500 = computeFranchiseWillingness(
      mi,
      highValueMarqueePlayer,
      state.franchises,
      [],
      config,
      4242
    );
    assert.ok(
      resAt6500.willingnessLakhs > 0 && resAt6500.willingnessLakhs <= 1420,
      `Willingness (${resAt6500.willingnessLakhs}) must be capped at remaining marquee budget 1420L`
    );

    // Push spend to ₹78.00 Cr (7800L) -> only 120L left under 66% (< 200L base price)
    mi.squad.push(makeMarqueeSquadEntry('m4', 1300));
    mi.purseRemainingLakhs = 12000 - 7800;

    assert.strictEqual(getFranchiseMarqueeRemainingCapLakhs(mi), 120);
    const resAt7800 = computeFranchiseWillingness(
      mi,
      highValueMarqueePlayer,
      state.franchises,
      [],
      config,
      4242
    );
    assert.strictEqual(
      resAt7800.willingnessLakhs,
      0,
      'Must refuse Marquee Set 1 lot when remaining marquee cap is below base price'
    );
    for (const reason of resAt7800.fitReasons) {
      assert.ok(
        !/66|marquee|unofficial/i.test(reason),
        `Reason leaked internal rule hint: ${reason}`
      );
    }

    // Once auction moves to Set 1, remaining ₹42.00 Cr is freely usable
    const set1Player: AuctionPlayer = {
      ...highValueMarqueePlayer,
      id: 'test_set1_star',
      name: 'Test Set 1 Star',
      eligibility: {
        ...highValueMarqueePlayer.eligibility,
        auctionSet: 'Set 1',
        basePriceLakhs: 200
      }
    };
    const resSet1 = computeFranchiseWillingness(
      mi,
      set1Player,
      state.franchises,
      [],
      config,
      4242
    );
    assert.ok(
      resSet1.willingnessLakhs >= 200,
      `Set 1 player must not be blocked by Marquee cap (got ${resSet1.willingnessLakhs})`
    );
  }

  // 2. Single-lot AI resolution never pushes a team over 66% in Marquee Set 1
  {
    const config = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const state = createInitialAuctionState(config, { seed: 777, allAI: true });
    for (const f of FRANCHISES) {
      if (f.code !== 'RCB') {
        state.franchises[f.code].squad.push(makeMarqueeSquadEntry(`fill_${f.code}`, 7800));
        state.franchises[f.code].purseRemainingLakhs = 4200;
      }
    }
    resolveLotInstantAI(state);
    for (const f of FRANCHISES) {
      const mSpend = getFranchiseMarqueeSpendLakhs(state.franchises[f.code]);
      assert.ok(
        mSpend <= Math.floor(12000 * 0.66),
        `${f.code} exceeded 66% cap in live lot resolution (${mSpend}L)`
      );
      const evalReason = state.aiEvaluationsForLot[f.code]?.reason ?? '';
      assert.ok(
        !/66|marquee|unofficial/i.test(evalReason),
        `Live evaluation reason leaked internal rule hint: ${evalReason}`
      );
    }
  }

  // 3. Full auction simulations across multiple seeds and custom starting purses obey <= 66% in Marquee Set 1
  for (const [seed, startingPurseLakhs] of [
    [1, 12000],
    [42, 12000],
    [2025, 12000],
    [99999, 12000],
    [5150, 10000]
  ] as const) {
    const rep = runAllAISimulation({
      mode: 'MEGA_AUCTION',
      seed,
      startingPurseLakhs
    });
    const maxAllowed = Math.floor(startingPurseLakhs * 0.66);
    for (const summary of rep.franchiseSummaries) {
      const marqueeSpend = summary.squad
        .filter((p) => p.auctionSet === 'Marquee Set 1')
        .reduce((sum, p) => sum + p.purchasePriceLakhs, 0);
      assert.ok(
        marqueeSpend <= maxAllowed,
        `Seed ${seed} (${startingPurseLakhs}L): ${summary.code} spent ${marqueeSpend}L (> ${maxAllowed}L) in Marquee Set 1`
      );
    }
  }

  // 4. Verify nothing on the website frontend mentions 66% or marquee spending limit
  const clientFiles = [
    ...listClientSourceFiles(path.resolve('src/client')),
    path.resolve('index.html')
  ];
  for (const file of clientFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/66%|0\.66|marquee.*cap|marquee.*limit|unofficial\s+rule/i.test(text),
      `Website file ${file} must not mention the 66% marquee rule`
    );
  }

  console.log('All Marquee Set 66% purse discipline tests passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
