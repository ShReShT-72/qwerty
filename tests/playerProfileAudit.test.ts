import assert from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PLAYER_BY_ID,
  PLAYER_PROFILES,
  SEASON_ELIGIBILITY_TABLE,
  SET_ORDER,
  normalizePlayerName
} from '../src/data/players.ts';
import {
  isEligibleBowler,
  isEligibleWicketkeeper,
  isSpinBowlerProfile,
  selectDefaultWicketkeeper
} from '../src/engine/matchPrepEngine.ts';
import {
  computeFairMarketValueLakhs,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs
} from '../src/engine/valuation.ts';
import { hydrateSeasonCareerEnrichment } from '../src/server/persistence.ts';
import {
  calculateAgeFromDob,
  formatDateOfBirth,
  formatSeasonRanges,
  getSummaryFormatStats
} from '../src/shared/playerProfileUtils.ts';
import type { PlayerProfile, SeasonEligibility, SeasonSnapshot, TournamentPlayerRecord } from '../src/shared/types.ts';

function toTournamentRecord(profile: PlayerProfile): TournamentPlayerRecord {
  return {
    playerId: profile.id,
    name: profile.name,
    nationality: profile.nationality,
    isOverseas: profile.isOverseas,
    role: profile.role,
    tacticalTags: profile.tacticalTags,
    cappedStatus: 'Capped',
    dataOrigin: profile.dataOrigin,
    basePriceLakhs: profile.defaultBasePriceLakhs,
    purchasePriceLakhs: profile.defaultBasePriceLakhs,
    fairMarketValueLakhs: profile.defaultBasePriceLakhs,
    acquiredAtLot: 1,
    auctionSet: 'Marquee Set 1',
    battingStyle: profile.battingStyle,
    bowlingStyle: profile.bowlingStyle,
    dateOfBirth: profile.dateOfBirth,
    age: profile.age,
    iplFranchiseHistory: profile.iplFranchiseHistory,
    iplFranchiseStints: profile.iplFranchiseStints,
    isAvailable: true,
    attributes: profile.attributes,
    careerStats: profile.stats,
    formatStats: profile.formatStats,
    profileAuditStatus: profile.profileAuditStatus,
    seasonStats: {
      matches: 0,
      inningsBatted: 0,
      runs: 0,
      ballsFaced: 0,
      notOuts: 0,
      highestScore: 0,
      fours: 0,
      sixes: 0,
      fifties: 0,
      hundreds: 0,
      inningsBowled: 0,
      oversBowledBalls: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      bestBowlingWickets: 0,
      bestBowlingRuns: 0,
      catches: 0,
      runOuts: 0,
      stumpings: 0,
      playerOfTheMatchAwards: 0
    }
  };
}

async function run() {
  console.log('1. Checking player catalogue structural invariants...');
  assert.strictEqual(PLAYER_PROFILES.length, 530, 'Active player count must be 530');
  assert.strictEqual(SET_ORDER.length, 47, 'Auction set count must be 47');
  const al2Idx = SET_ORDER.indexOf('AL2');
  assert.ok(al2Idx !== -1 && SET_ORDER[al2Idx + 1] === 'WK2', 'WK2 must be placed immediately below AL2');
  const wk2Players = PLAYER_PROFILES.filter(
    (p) => SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[p.id]?.auctionSet === 'WK2'
  );
  assert.deepStrictEqual(
    wk2Players.map((p) => p.name).sort(),
    ['Benjamin McDermott', 'Connor Esterhuizen', 'Devon Conway', 'Kusal Mendis', 'Kusal Perera', 'Matthew Breetzke']
  );
  const connor = wk2Players.find((p) => p.name === 'Connor Esterhuizen')!;
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[connor.id]?.cappedStatus, 'Capped');
  assert.strictEqual(connor.defaultBasePriceLakhs, 50);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[connor.id]?.basePriceLakhs, 50);
  const siddharthJoon = PLAYER_PROFILES.find((p) => p.name === 'Siddharth Joon')!;
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[siddharthJoon.id]?.auctionSet, 'Set 5');
  const tejasviDahiya = PLAYER_PROFILES.find((p) => p.name === 'Tejasvi Dahiya')!;
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[tejasviDahiya.id]?.auctionSet, 'Set 5');
  const salilArora = PLAYER_PROFILES.find((p) => p.name === 'Salil Arora')!;
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[salilArora.id]?.auctionSet, 'UWK1');
  const raviSingh = PLAYER_PROFILES.find((p) => p.name === 'Ravi Singh')!;
  assert.strictEqual(raviSingh.id, 'cat_314');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[raviSingh.id]?.auctionSet, 'UWK1');
  const sdnvPrasad = PLAYER_PROFILES.find((p) => p.name === 'SDNV Prasad')!;
  assert.ok(sdnvPrasad, 'SDNV Prasad must exist');
  assert.strictEqual(sdnvPrasad.role, 'Wicketkeeper Batter');
  assert.strictEqual(sdnvPrasad.battingStyle, 'Left-hand bat');
  assert.strictEqual(sdnvPrasad.bowlingStyle, 'Does not bowl');
  assert.strictEqual(sdnvPrasad.dateOfBirth, '2003-01-11');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[sdnvPrasad.id]?.auctionSet, 'UWK1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[sdnvPrasad.id]?.cappedStatus, 'Uncapped');

  const muzarabani = PLAYER_BY_ID['p_blessing_muzarabani'];
  assert.ok(muzarabani, 'Blessing Muzarabani must exist');
  assert.strictEqual(muzarabani.name, 'Blessing Muzarabani');
  assert.strictEqual(muzarabani.isOverseas, true);
  assert.strictEqual(muzarabani.role, 'Fast Bowler');
  assert.strictEqual(muzarabani.battingStyle, 'Right-hand bat');
  assert.strictEqual(muzarabani.bowlingStyle, 'Right-arm fast-medium');
  assert.strictEqual(muzarabani.dateOfBirth, '1996-10-02');
  assert.strictEqual(muzarabani.defaultBasePriceLakhs, 75);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[muzarabani.id]?.auctionSet, 'FA1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[muzarabani.id]?.cappedStatus, 'Capped');
  assert.deepStrictEqual(muzarabani.iplFranchiseHistory, ['KKR']);
  assert.strictEqual(muzarabani.formatStats?.ipl?.bowling.wickets, 4);
  assert.strictEqual(muzarabani.formatStats?.ipl?.batting.runs, null);

  const jamesColes = PLAYER_BY_ID['p_james_coles'];
  assert.ok(jamesColes, 'James Coles must exist');
  assert.strictEqual(jamesColes.name, 'James Coles');
  assert.strictEqual(jamesColes.isOverseas, true);
  assert.strictEqual(jamesColes.role, 'Batting All-rounder');
  assert.strictEqual(jamesColes.battingStyle, 'Right-hand bat');
  assert.strictEqual(jamesColes.bowlingStyle, 'Left-arm orthodox');
  assert.strictEqual(jamesColes.dateOfBirth, '2004-04-02');
  assert.strictEqual(jamesColes.defaultBasePriceLakhs, 75);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[jamesColes.id]?.auctionSet, 'AL2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[jamesColes.id]?.cappedStatus, 'Capped');
  assert.strictEqual(jamesColes.formatStats?.ipl, null);
  assert.strictEqual(jamesColes.formatStats?.t20?.batting.runs, 49);
  assert.strictEqual(jamesColes.formatStats?.t20?.bowling.wickets, 0);
  assert.strictEqual(jamesColes.formatStats?.t20?.bowling.bowlingAvg, null);

  const maharaj = PLAYER_BY_ID['p_keshav_maharaj'];
  assert.ok(maharaj, 'Keshav Maharaj must exist');
  assert.strictEqual(maharaj.name, 'Keshav Maharaj');
  assert.strictEqual(maharaj.isOverseas, true);
  assert.strictEqual(maharaj.role, 'Spin Bowler');
  assert.strictEqual(maharaj.battingStyle, 'Right-hand bat');
  assert.strictEqual(maharaj.bowlingStyle, 'Left-arm orthodox');
  assert.strictEqual(maharaj.dateOfBirth, '1990-02-07');
  assert.strictEqual(maharaj.defaultBasePriceLakhs, 100);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[maharaj.id]?.auctionSet, 'SP1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[maharaj.id]?.cappedStatus, 'Capped');
  assert.deepStrictEqual(maharaj.iplFranchiseHistory, ['RR']);
  assert.strictEqual(maharaj.formatStats?.ipl?.bowling.wickets, 2);
  assert.strictEqual(maharaj.formatStats?.test?.bowling.wickets, 220);

  const natarajan = PLAYER_BY_ID['p_natarajan'];
  assert.ok(natarajan, 'T. Natarajan must exist');
  assert.strictEqual(natarajan.defaultBasePriceLakhs, 100);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[natarajan.id]?.basePriceLakhs, 100);

  const akashDeep = PLAYER_BY_ID['p_akash_deep'];
  assert.ok(akashDeep, 'Akash Deep must exist');
  const akashElig = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[akashDeep.id];
  assert.strictEqual(computePlayerSalaryCapLakhs(akashDeep, akashElig), 800, 'Akash Deep normal max cap must be 800L (8 Cr)');
  assert.strictEqual(computePlayerUrgentSalaryCapLakhs(akashDeep, akashElig), 850, 'Akash Deep urgent max cap must be 850L (8.50 Cr)');
  const akashFmv = computeFairMarketValueLakhs(akashDeep, akashElig);
  assert.ok(akashFmv >= 500 && akashFmv <= 800, `Akash Deep FMV (${akashFmv}) must stay in 500..800L`);

  const ferreira = PLAYER_BY_ID['cat_107'];
  assert.strictEqual(ferreira.name, 'Donovan Ferreira');
  assert.strictEqual(ferreira.role, 'Batting All-rounder');
  assert.strictEqual(ferreira.battingStyle, 'Right-hand bat');
  assert.strictEqual(ferreira.bowlingStyle, 'Right-arm offbreak');

  const jayantYadav = PLAYER_BY_ID['cat_111'];
  assert.strictEqual(jayantYadav.name, 'Jayant Yadav');
  assert.strictEqual(jayantYadav.defaultBasePriceLakhs, 30);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[jayantYadav.id]?.auctionSet, 'USP4');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[jayantYadav.id]?.basePriceLakhs, 30);

  const jacobBethell = PLAYER_BY_ID['cat_075'];
  assert.strictEqual(jacobBethell.name, 'Jacob Bethell');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[jacobBethell.id]?.auctionSet, 'Set 4');

  const cooperConnolly = PLAYER_BY_ID['cat_106'];
  assert.strictEqual(cooperConnolly.name, 'Cooper Connolly');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[cooperConnolly.id]?.auctionSet, 'Set 2');

  const ashwinHebbar = PLAYER_BY_ID['cat_231'];
  assert.strictEqual(ashwinHebbar.name, 'Ashwin Hebbar');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[ashwinHebbar.id]?.auctionSet, 'Set 5');

  const tripuranaVijay = PLAYER_BY_ID['cat_170'];
  assert.strictEqual(tripuranaVijay.name, 'Tripurana Vijay');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[tripuranaVijay.id]?.auctionSet, 'UAL2');

  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_131']?.auctionSet, 'UAL3', 'Ajay Mandal must be in UAL3');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_159']?.auctionSet, 'UAL1', 'Raj Angad Bawa must be in UAL1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_238']?.auctionSet, 'Set 5', 'Mahipal Lomror must be in Set 5');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_239']?.auctionSet, 'Set 5', 'Prashant Veer must be in Set 5');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_234']?.auctionSet, 'UBA1', 'Uday Saharan must be in UBA1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_229']?.auctionSet, 'UAL4', 'Abhinav Tejrana must be in UAL4');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_325']?.auctionSet, 'Set 5', 'Bailapudi Yeswanth must be in Set 5');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_swapnil']?.auctionSet, 'USP2', 'Swapnil Singh must be in USP2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_236']?.auctionSet, 'UFA3', 'Edhen Tom must be in UFA3');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_129']?.auctionSet, 'UFA1', 'Abhinandan Singh must be in UFA1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_176']?.auctionSet, 'UFA1', 'Yudhvir Charak must be in UFA1');

  const paulWalter = PLAYER_BY_ID['p_paul_walter'];
  assert.ok(paulWalter, 'Paul Walter must exist');
  assert.strictEqual(paulWalter.isOverseas, true);
  assert.strictEqual(paulWalter.role, 'Batting All-rounder');
  assert.strictEqual(paulWalter.battingStyle, 'Left-hand bat');
  assert.strictEqual(paulWalter.bowlingStyle, 'Left-arm medium-fast');
  assert.strictEqual(paulWalter.dateOfBirth, '1994-05-28');
  assert.strictEqual(paulWalter.defaultBasePriceLakhs, 50);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_paul_walter']?.auctionSet, 'UAL1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_paul_walter']?.cappedStatus, 'Uncapped');

  const jjBasson = PLAYER_BY_ID['p_jj_basson'];
  assert.ok(jjBasson, 'JJ Basson must exist');
  assert.strictEqual(jjBasson.isOverseas, true);
  assert.strictEqual(jjBasson.role, 'Bowling All-rounder');
  assert.strictEqual(jjBasson.battingStyle, 'Left-hand bat');
  assert.strictEqual(jjBasson.bowlingStyle, 'Left-arm fast-medium');
  assert.strictEqual(jjBasson.dateOfBirth, '2008-04-07');
  assert.strictEqual(jjBasson.defaultBasePriceLakhs, 30);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_jj_basson']?.auctionSet, 'UAL2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_jj_basson']?.cappedStatus, 'Uncapped');

  const jakeemPollard = PLAYER_BY_ID['p_jakeem_pollard'];
  assert.ok(jakeemPollard, 'Jakeem Pollard must exist');
  assert.strictEqual(jakeemPollard.isOverseas, true);
  assert.strictEqual(jakeemPollard.role, 'Fast Bowler');
  assert.strictEqual(jakeemPollard.battingStyle, 'Left-hand bat');
  assert.strictEqual(jakeemPollard.bowlingStyle, 'Left-arm fast-medium');
  assert.strictEqual(jakeemPollard.dateOfBirth, '2008-02-26');
  assert.strictEqual(jakeemPollard.defaultBasePriceLakhs, 30);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_jakeem_pollard']?.auctionSet, 'UFA2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_jakeem_pollard']?.cappedStatus, 'Uncapped');

  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_384']?.auctionSet, 'USP1', 'Jhathavedh Subramanyan must be in USP1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_338']?.auctionSet, 'AL1', 'Tom Curran must be in AL1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_coetzee']?.auctionSet, 'FA4', 'Gerald Coetzee must be in FA4');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_lockie']?.auctionSet, 'FA4', 'Lockie Ferguson must be in FA4');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_215']?.auctionSet, 'FA4', 'Matt Henry must be in FA4');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_217']?.auctionSet, 'FA3', 'Shivam Mavi must be in FA3');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_344']?.auctionSet, 'FA1', 'Navdeep Saini must be in FA1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_473']?.auctionSet, 'UFA1', 'Brijesh Sharma must be in UFA1');

  const ottneilBaartman = PLAYER_BY_ID['p_ottneil_baartman'];
  assert.ok(ottneilBaartman, 'Ottneil Baartman must exist');
  assert.strictEqual(ottneilBaartman.isOverseas, true);
  assert.strictEqual(ottneilBaartman.role, 'Fast Bowler');
  assert.strictEqual(ottneilBaartman.battingStyle, 'Right-hand bat');
  assert.strictEqual(ottneilBaartman.bowlingStyle, 'Right-arm fast-medium');
  assert.strictEqual(ottneilBaartman.dateOfBirth, '1993-03-18');
  assert.strictEqual(ottneilBaartman.defaultBasePriceLakhs, 100);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_ottneil_baartman']?.auctionSet, 'FA1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_ottneil_baartman']?.cappedStatus, 'Capped');

  const benStokes = PLAYER_BY_ID['p_ben_stokes'];
  assert.ok(benStokes, 'Ben Stokes must exist');
  assert.strictEqual(benStokes.isOverseas, true);
  assert.strictEqual(benStokes.role, 'Batting All-rounder');
  assert.strictEqual(benStokes.battingStyle, 'Left-hand bat');
  assert.strictEqual(benStokes.bowlingStyle, 'Right-arm fast-medium');
  assert.strictEqual(benStokes.dateOfBirth, '1991-06-04');
  assert.strictEqual(benStokes.defaultBasePriceLakhs, 200);
  assert.ok(benStokes.tacticalTags.includes('Captaincy'), 'Ben Stokes must carry Captaincy tag');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_ben_stokes']?.auctionSet, 'Marquee Set 1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_ben_stokes']?.basePriceLakhs, 200);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_ben_stokes']?.cappedStatus, 'Capped');

  const mattShort = PLAYER_BY_ID['cat_275'];
  assert.ok(mattShort, 'Matthew Short must exist');
  assert.strictEqual(mattShort.role, 'Batting All-rounder');
  assert.strictEqual(mattShort.battingStyle, 'Right-hand bat');
  assert.strictEqual(mattShort.bowlingStyle, 'Right-arm offbreak');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(mattShort)), true);
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(mattShort)), true);

  const namanDhir = PLAYER_BY_ID['p_naman_dhir'];
  assert.ok(namanDhir, 'Naman Dhir must exist');
  assert.strictEqual(namanDhir.role, 'Batting All-rounder');
  assert.strictEqual(namanDhir.battingStyle, 'Right-hand bat');
  assert.strictEqual(namanDhir.bowlingStyle, 'Right-arm offbreak');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(namanDhir)), true);
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(namanDhir)), true);

  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_250']?.auctionSet, 'UWK2', 'Vansh Bedi must be in UWK2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_246']?.auctionSet, 'UWK2', 'Ruchit Ahir must be in UWK2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_315']?.auctionSet, 'UBA2', 'Ricky Bhui must be in UBA2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_313']?.auctionSet, 'UBA3', 'Rahul Buddhi must be in UBA3');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_146']?.auctionSet, 'UWK1', 'Kartik Sharma must be in UWK1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_anuj']?.auctionSet, 'UWK1', 'Anuj Rawat must be in UWK1');

  const babaIndrajith = PLAYER_BY_ID['p_baba_indrajith'];
  assert.ok(babaIndrajith, 'Baba Indrajith must exist');
  assert.strictEqual(babaIndrajith.isOverseas, false);
  assert.strictEqual(babaIndrajith.role, 'Wicketkeeper Batter');
  assert.strictEqual(babaIndrajith.battingStyle, 'Right-hand bat');
  assert.strictEqual(babaIndrajith.bowlingStyle, 'Right-arm legbreak');
  assert.strictEqual(babaIndrajith.dateOfBirth, '1994-07-08');
  assert.strictEqual(babaIndrajith.defaultBasePriceLakhs, 30);
  assert.strictEqual(isEligibleBowler(toTournamentRecord(babaIndrajith)), false);
  assert.strictEqual(isEligibleWicketkeeper(toTournamentRecord(babaIndrajith)), true);
  assert.deepStrictEqual(babaIndrajith.iplFranchiseHistory, ['KKR']);
  assert.strictEqual(babaIndrajith.formatStats?.ipl?.batting.matches, 3);
  assert.strictEqual(babaIndrajith.formatStats?.ipl?.batting.runs, 21);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_baba_indrajith']?.auctionSet, 'UWK2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_baba_indrajith']?.cappedStatus, 'Uncapped');

  const dineshBana = PLAYER_BY_ID['p_dinesh_bana'];
  assert.ok(dineshBana, 'Dinesh Bana must exist');
  assert.strictEqual(dineshBana.isOverseas, false);
  assert.strictEqual(dineshBana.role, 'Wicketkeeper Batter');
  assert.strictEqual(dineshBana.battingStyle, 'Right-hand bat');
  assert.strictEqual(dineshBana.bowlingStyle, 'Right-arm offbreak');
  assert.strictEqual(dineshBana.dateOfBirth, '2004-12-15');
  assert.strictEqual(dineshBana.defaultBasePriceLakhs, 30);
  assert.strictEqual(isEligibleBowler(toTournamentRecord(dineshBana)), false);
  assert.strictEqual(isEligibleWicketkeeper(toTournamentRecord(dineshBana)), true);
  assert.deepStrictEqual(dineshBana.iplFranchiseHistory, []);
  assert.strictEqual(dineshBana.formatStats, null);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_dinesh_bana']?.auctionSet, 'UWK2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_dinesh_bana']?.cappedStatus, 'Uncapped');

  const udaySaharan = PLAYER_BY_ID['cat_234'];
  assert.ok(udaySaharan, 'Uday Saharan must exist');
  assert.strictEqual(udaySaharan.role, 'Batter');
  assert.strictEqual(udaySaharan.battingStyle, 'Right-hand bat');
  assert.strictEqual(udaySaharan.bowlingStyle, 'Right-arm offbreak');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(udaySaharan)), false);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_234']?.auctionSet, 'UBA1');

  const omarzai = PLAYER_BY_ID['p_omarzai'];
  assert.ok(omarzai, 'Azmatullah Omarzai must exist');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_omarzai']?.auctionSet, 'Set 4');

  const deKock = PLAYER_BY_ID['p_de_kock'];
  const deKockElig = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_de_kock'];
  assert.ok(deKock && deKockElig, 'Quinton de Kock must exist');
  assert.strictEqual(computePlayerSalaryCapLakhs(deKock, deKockElig), 400, 'Quinton de Kock salary cap must be 400L (4 Cr)');
  assert.strictEqual(computePlayerUrgentSalaryCapLakhs(deKock, deKockElig), 450, 'Quinton de Kock urgent salary cap must be 450L (4.5 Cr)');

  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_090']?.auctionSet, 'FA1', 'Joshua Tongue must be in FA1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['cat_214']?.auctionSet, 'Set 3', 'Lungisani Ngidi must be in Set 3');

  const yashvardhan = PLAYER_BY_ID['cat_317'];
  assert.ok(yashvardhan, 'Yashvardhan Dalal must exist');
  assert.strictEqual(yashvardhan.role, 'Wicketkeeper Batter');
  assert.strictEqual(yashvardhan.battingStyle, 'Right-hand bat');
  assert.strictEqual(yashvardhan.bowlingStyle, 'Right-arm offbreak');
  assert.strictEqual(yashvardhan.dateOfBirth, '2005-07-20');
  assert.strictEqual(yashvardhan.profileAuditStatus, 'VERIFIED');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(yashvardhan)), false);
  assert.strictEqual(isEligibleWicketkeeper(toTournamentRecord(yashvardhan)), true);

  const basDeLeede = PLAYER_BY_ID['p_bas_de_leede'];
  assert.ok(basDeLeede, 'Bas de Leede must exist');
  assert.strictEqual(basDeLeede.isOverseas, true);
  assert.strictEqual(basDeLeede.role, 'Batting All-rounder');
  assert.strictEqual(basDeLeede.battingStyle, 'Right-hand bat');
  assert.strictEqual(basDeLeede.bowlingStyle, 'Right-arm fast-medium');
  assert.strictEqual(basDeLeede.dateOfBirth, '1999-11-15');
  assert.strictEqual(basDeLeede.defaultBasePriceLakhs, 50);
  assert.strictEqual(basDeLeede.formatStats?.t20?.batting.runs, 881);
  assert.strictEqual(basDeLeede.formatStats?.odi?.bowling.wickets, 48);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_bas_de_leede']?.auctionSet, 'AL1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_bas_de_leede']?.cappedStatus, 'Capped');

  const lorcanTucker = PLAYER_BY_ID['p_lorcan_tucker'];
  assert.ok(lorcanTucker, 'Lorcan Tucker must exist');
  assert.strictEqual(lorcanTucker.isOverseas, true);
  assert.strictEqual(lorcanTucker.role, 'Wicketkeeper Batter');
  assert.strictEqual(lorcanTucker.battingStyle, 'Right-hand bat');
  assert.strictEqual(lorcanTucker.bowlingStyle, 'Does not bowl');
  assert.strictEqual(lorcanTucker.dateOfBirth, '1996-09-10');
  assert.strictEqual(lorcanTucker.defaultBasePriceLakhs, 50);
  assert.strictEqual(isEligibleBowler(toTournamentRecord(lorcanTucker)), false);
  assert.strictEqual(isEligibleWicketkeeper(toTournamentRecord(lorcanTucker)), true);
  assert.strictEqual(lorcanTucker.formatStats?.t20?.batting.runs, 1795);
  assert.strictEqual(lorcanTucker.formatStats?.test?.batting.runs, 753);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_lorcan_tucker']?.auctionSet, 'WK1');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_lorcan_tucker']?.cappedStatus, 'Capped');

  const gerhardErasmus = PLAYER_BY_ID['p_gerhard_erasmus'];
  assert.ok(gerhardErasmus, 'Gerhard Erasmus must exist');
  assert.strictEqual(gerhardErasmus.isOverseas, true);
  assert.strictEqual(gerhardErasmus.role, 'Batting All-rounder');
  assert.strictEqual(gerhardErasmus.battingStyle, 'Right-hand bat');
  assert.strictEqual(gerhardErasmus.bowlingStyle, 'Right-arm offbreak');
  assert.strictEqual(gerhardErasmus.dateOfBirth, '1995-04-11');
  assert.strictEqual(gerhardErasmus.defaultBasePriceLakhs, 50);
  assert.strictEqual(isEligibleBowler(toTournamentRecord(gerhardErasmus)), true);
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(gerhardErasmus)), true);
  assert.strictEqual(gerhardErasmus.formatStats?.t20?.bowling.wickets, 70);
  assert.strictEqual(gerhardErasmus.formatStats?.odi?.batting.runs, 3033);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_gerhard_erasmus']?.auctionSet, 'AL2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_gerhard_erasmus']?.cappedStatus, 'Capped');

  const nathanSmith = PLAYER_PROFILES.find((p) => p.name === 'Nathan Smith')!;
  assert.ok(nathanSmith, 'Nathan Smith must exist');
  assert.strictEqual(nathanSmith.defaultBasePriceLakhs, 100);
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[nathanSmith.id]?.auctionSet, 'AL2');
  assert.strictEqual(SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[nathanSmith.id]?.basePriceLakhs, 100);

  const indianCount = PLAYER_PROFILES.filter((p) => !p.isOverseas).length;
  const overseasCount = PLAYER_PROFILES.filter((p) => p.isOverseas).length;
  assert.strictEqual(indianCount, 367, 'Indian player count must be 367');
  assert.strictEqual(overseasCount, 163, 'Overseas player count must be 163');

  const ids = new Set<string>();
  const names = new Set<string>();
  for (const p of PLAYER_PROFILES) {
    assert.ok(!ids.has(p.id), `Duplicate player id: ${p.id}`);
    ids.add(p.id);
    const norm = normalizePlayerName(p.name);
    assert.ok(!names.has(norm), `Duplicate player name: ${p.name}`);
    names.add(norm);
  }

  console.log('2. Verifying corrected cricket profiles (WK, batting/bowling styles, spin vs pace)...');
  const salt = PLAYER_BY_ID['p_salt'];
  assert.ok(salt, 'Phil Salt must exist');
  assert.strictEqual(salt.role, 'Wicketkeeper Batter');
  assert.strictEqual(salt.battingStyle, 'Right-hand bat');
  assert.strictEqual(salt.bowlingStyle, 'Right-arm offbreak');
  assert.ok(salt.attributes.paceBowling <= 15 && salt.attributes.spinBowling <= 15);
  assert.strictEqual(isEligibleBowler(toTournamentRecord(salt)), false, 'Phil Salt is not a bowler');

  const stubbs = PLAYER_BY_ID['p_stubbs'];
  assert.strictEqual(stubbs.role, 'Batter');
  assert.strictEqual(stubbs.battingStyle, 'Right-hand bat');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(stubbs)), false);

  const conway = PLAYER_BY_ID['p_conway'];
  assert.strictEqual(conway.role, 'Wicketkeeper Batter');
  assert.strictEqual(conway.battingStyle, 'Left-hand bat');

  const pretorious = PLAYER_BY_ID['cat_207'];
  assert.strictEqual(pretorious.role, 'Wicketkeeper Batter');
  assert.strictEqual(pretorious.battingStyle, 'Left-hand bat');

  const akashSingh = PLAYER_BY_ID['cat_132'];
  assert.strictEqual(akashSingh.name, 'Akash Singh');
  assert.strictEqual(akashSingh.role, 'Fast Bowler');
  assert.strictEqual(akashSingh.bowlingStyle, 'Left-arm fast-medium');

  const yashDayal = PLAYER_BY_ID['p_yash_dayal'];
  assert.strictEqual(yashDayal.battingStyle, 'Right-hand bat');
  assert.strictEqual(yashDayal.bowlingStyle, 'Left-arm fast-medium');

  const phillips = PLAYER_BY_ID['p_phillips'];
  assert.strictEqual(phillips.role, 'Batting All-rounder');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(phillips)), true);
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(phillips)), true);

  const badoni = PLAYER_BY_ID['p_badoni'];
  assert.strictEqual(badoni.role, 'Batting All-rounder');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(badoni)), true);
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(badoni)), true);

  const rizvi = PLAYER_BY_ID['p_rizvi'];
  assert.strictEqual(rizvi.role, 'Batter');
  assert.strictEqual(isEligibleBowler(toTournamentRecord(rizvi)), false);

  const vipraj = PLAYER_BY_ID['cat_173'];
  assert.strictEqual(vipraj.role, 'Bowling All-rounder');
  assert.strictEqual(vipraj.bowlingStyle, 'Right-arm legbreak');
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(vipraj)), true);
  assert.ok(vipraj.attributes.spinBowling > vipraj.attributes.paceBowling);

  const akeal = PLAYER_BY_ID['cat_085'];
  assert.strictEqual(akeal.name, 'Akeal Hosein');
  assert.strictEqual(akeal.role, 'Bowling All-rounder');
  assert.strictEqual(akeal.battingStyle, 'Left-hand bat');
  assert.strictEqual(akeal.bowlingStyle, 'Slow left-arm orthodox');
  assert.strictEqual(isSpinBowlerProfile(toTournamentRecord(akeal)), true);
  assert.ok(akeal.attributes.spinBowling > akeal.attributes.paceBowling);

  console.log('3. Auditing global role-attribute alignment across all 530 players...');
  for (const p of PLAYER_PROFILES) {
    const rec = toTournamentRecord(p);
    if (p.role === 'Spin Bowler') {
      assert.ok(
        p.attributes.spinBowling > p.attributes.paceBowling && p.attributes.spinBowling >= 60,
        `Spin Bowler ${p.name} must have primary spinBowling (${p.attributes.spinBowling} vs pace ${p.attributes.paceBowling})`
      );
      assert.ok(isSpinBowlerProfile(rec), `isSpinBowlerProfile must be true for ${p.name}`);
    } else if (p.role === 'Fast Bowler') {
      assert.ok(
        p.attributes.paceBowling > p.attributes.spinBowling && p.attributes.paceBowling >= 60,
        `Fast Bowler ${p.name} must have primary paceBowling (${p.attributes.paceBowling} vs spin ${p.attributes.spinBowling})`
      );
      assert.strictEqual(isSpinBowlerProfile(rec), false, `isSpinBowlerProfile must be false for ${p.name}`);
    }
    if (p.role === 'Batter' || p.role === 'Wicketkeeper Batter') {
      assert.ok(
        !isEligibleBowler(rec) || Math.max(p.attributes.paceBowling, p.attributes.spinBowling) >= 45,
        `Batter/WK ${p.name} eligibility mismatch`
      );
      assert.ok(isEligibleWicketkeeper(rec), `Batter/WK ${p.name} should remain WK-eligible`);
    } else {
      assert.strictEqual(
        isEligibleWicketkeeper(rec),
        false,
        `All-rounder/Bowler ${p.name} (${p.role}) must never be eligible as WK`
      );
    }
  }

  console.log('4. Verifying selectDefaultWicketkeeper prioritization with corrected profiles...');
  const wkTestGroup = [
    toTournamentRecord(PLAYER_BY_ID['p_phillips']),
    toTournamentRecord(PLAYER_BY_ID['p_kohli']),
    toTournamentRecord(PLAYER_BY_ID['p_salt'])
  ];
  const defaultWk = selectDefaultWicketkeeper(wkTestGroup);
  assert.strictEqual(defaultWk?.playerId, 'p_salt', 'Designated WK must be preferred over pure batter/all-rounder');

  console.log('5. Verifying multi-format career stats separation, dynamic DOB/age, and IPL history...');
  const auditCounts = { VERIFIED: 0, PARTIAL: 0, REVIEW_REQUIRED: 0 };
  for (const p of PLAYER_PROFILES) {
    assert.ok(p.profileAuditStatus, `Missing profileAuditStatus for ${p.id}`);
    auditCounts[p.profileAuditStatus]++;
    if (p.profileAuditStatus === 'REVIEW_REQUIRED') {
      assert.strictEqual(p.dateOfBirth, null, `Flagged player ${p.name} must not invent DOB`);
      assert.strictEqual(p.age, null, `Flagged player ${p.name} must not invent age`);
      assert.strictEqual(p.formatStats, null, `Flagged player ${p.name} must not invent stats`);
    }
  }
  assert.deepStrictEqual(auditCounts, { VERIFIED: 516, PARTIAL: 2, REVIEW_REQUIRED: 12 });

  // Dynamic DOB & Age precision check
  assert.strictEqual(calculateAgeFromDob('1988-11-05', new Date('2026-11-04T00:00:00Z')), 37);
  assert.strictEqual(calculateAgeFromDob('1988-11-05', new Date('2026-11-05T00:00:00Z')), 38);
  assert.strictEqual(formatDateOfBirth('1988-11-05'), '05 Nov 1988');

  // Format separation check: Virat Kohli (IPL vs T20I vs ODI vs Test strictly separate)
  const kohli = PLAYER_BY_ID['p_kohli'];
  assert.strictEqual(kohli.dateOfBirth, '1988-11-05');
  assert.ok(kohli.formatStats?.ipl && kohli.formatStats.t20 && kohli.formatStats.odi && kohli.formatStats.test);
  assert.notStrictEqual(kohli.formatStats.ipl.batting.runs, kohli.formatStats.t20.batting.runs);
  assert.strictEqual(kohli.formatStats.ipl.batting.matches, 283);
  assert.strictEqual(kohli.formatStats.t20.batting.matches, 125);
  assert.strictEqual(kohli.formatStats.test.bowling.wickets, 0);
  assert.strictEqual(kohli.formatStats.test.bowling.bowlingAvg, null);

  // Format separation check: Abhishek Sharma (IPL + T20I populated, ODI & Test null)
  const abhishek = PLAYER_BY_ID['p_abhishek'];
  assert.ok(abhishek.formatStats?.ipl && abhishek.formatStats.t20);
  assert.strictEqual(abhishek.formatStats.odi, null);
  assert.strictEqual(abhishek.formatStats.test, null);

  // Format separation check: Joshua Tongue (no IPL, T20I 0 batting innings -> batting stats null)
  const tongue = PLAYER_BY_ID['cat_090'];
  assert.strictEqual(tongue.formatStats?.ipl, null);
  assert.ok(tongue.formatStats?.t20);
  assert.strictEqual(tongue.formatStats.t20.batting.innings, 0);
  assert.strictEqual(tongue.formatStats.t20.batting.runs, null);
  assert.ok(tongue.formatStats.t20.bowling.wickets !== null && tongue.formatStats.t20.bowling.wickets > 0);
  assert.strictEqual(tongue.iplFranchiseStints?.length, 0);

  // Summary stats preference check (does not alter valuation)
  const tongueSummary = getSummaryFormatStats(tongue.stats, tongue.formatStats);
  assert.strictEqual(tongueSummary.sourceFormat, 'T20');
  assert.strictEqual(tongueSummary.matches, 5);
  assert.strictEqual(tongueSummary.wickets, 8);
  assert.strictEqual(tongue.stats.matches, null, 'Baseline valuation stats must remain untouched');

  // Valuation stability check: career format stats must not distort FMV computation
  const dummyElig: SeasonEligibility = {
    seasonId: 'MEGA_AUCTION',
    playerId: kohli.id,
    isEligible: true,
    cappedStatus: 'Capped',
    auctionSet: 'Marquee Set 1',
    basePriceLakhs: 200,
    priorFranchise: 'RCB',
    eligibilityNote: 'Test'
  };
  const fmvWithFormatStats = computeFairMarketValueLakhs(kohli, dummyElig);
  const fmvWithoutFormatStats = computeFairMarketValueLakhs({ ...kohli, formatStats: null }, dummyElig);
  assert.strictEqual(fmvWithFormatStats, fmvWithoutFormatStats, 'formatStats must not alter valuation FMV');

  // Chronological IPL Franchise Stints check
  const rohit = PLAYER_BY_ID['p_rohit'];
  assert.deepStrictEqual(
    rohit.iplFranchiseStints?.map((s) => s.franchiseCode),
    ['DCH', 'MI']
  );
  assert.strictEqual(formatSeasonRanges(rohit.iplFranchiseStints?.[0].seasons ?? []), '2008–2010');
  assert.strictEqual(formatSeasonRanges(rohit.iplFranchiseStints?.[1].seasons ?? []), '2011–2026');

  const klRahul = PLAYER_BY_ID['p_klrahul'];
  assert.deepStrictEqual(
    klRahul.iplFranchiseStints?.map((s) => s.franchiseCode),
    ['RCB', 'SRH', 'RCB', 'PBKS', 'LSG', 'DC']
  );

  const rinku = PLAYER_BY_ID['p_rinku'];
  assert.deepStrictEqual(rinku.iplFranchiseHistory, ['KKR']);
  assert.deepStrictEqual(
    rinku.iplFranchiseStints?.map((s) => s.franchiseCode),
    ['KKR']
  );

  // Legacy saved season hydration check
  const legacySquadRecord = toTournamentRecord(kohli);
  delete legacySquadRecord.dateOfBirth;
  delete legacySquadRecord.formatStats;
  delete legacySquadRecord.iplFranchiseStints;
  const mockSeason = {
    franchises: {
      RCB: { squad: [legacySquadRecord] }
    }
  } as unknown as SeasonSnapshot;
  hydrateSeasonCareerEnrichment(mockSeason);
  assert.strictEqual(mockSeason.franchises.RCB.squad[0].dateOfBirth, '1988-11-05');
  assert.strictEqual(mockSeason.franchises.RCB.squad[0].formatStats?.ipl?.batting.matches, 283);
  assert.strictEqual(mockSeason.franchises.RCB.squad[0].iplFranchiseStints?.[0].franchiseCode, 'RCB');

  console.log('6. Verifying client UI source contains no external attribution copy...');
  const clientFiles = await fs.readdir(path.resolve(process.cwd(), 'src/client/components'));
  for (const file of clientFiles) {
    if (!file.endsWith('.tsx')) continue;
    const src = await fs.readFile(path.resolve(process.cwd(), 'src/client/components', file), 'utf8');
    assert.ok(!/cricbuzz/i.test(src), `Client UI component ${file} must not contain external source branding`);
  }

  console.log('ALL playerProfileAudit checks passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

