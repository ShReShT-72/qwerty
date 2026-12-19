import assert from 'node:assert';
import { runAllAISimulation } from '../src/engine/simulator.ts';

async function main(): Promise<void> {
  console.log('Running Custom Max Overseas Target Tests...');

  for (const customMaxOs of [4, 6, 10] as const) {
    const rep = runAllAISimulation({
      mode: 'MEGA_AUCTION',
      seed: 7,
      poolPreset: 'COMPACT',
      maxOverseas: customMaxOs
    });

    let totalOs = 0;
    for (const summary of rep.franchiseSummaries) {
      assert.ok(
        summary.squadCount >= 24 && summary.squadCount <= 25,
        `maxOverseas=${customMaxOs} ${summary.code}: invalid squad size ${summary.squadCount}`
      );
      assert.ok(
        summary.overseasCount <= customMaxOs,
        `maxOverseas=${customMaxOs} ${summary.code}: exceeded cap (${summary.overseasCount})`
      );
      totalOs += summary.overseasCount;
    }

    assert.ok(
      totalOs >= customMaxOs * 9,
      `maxOverseas=${customMaxOs}: expected league OS total >= ${customMaxOs * 9}, got ${totalOs}`
    );
    console.log(`  [OK] maxOverseas=${customMaxOs}: league drafted ${totalOs}/${customMaxOs * 10} OS slots cleanly`);
  }

  console.log('\nPASS: All Custom Max Overseas Target tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
