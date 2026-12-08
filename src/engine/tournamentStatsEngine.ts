import { FRANCHISES } from '../data/franchises.ts';
import { VENUE_BY_ID } from '../data/venues.ts';
import type {
  FranchiseCode,
  InningsScorecard,
  SeasonSnapshot,
  StandingsRow,
  TournamentFixture,
  TournamentLeaderEntry,
  TournamentPlayerRecord
} from '../shared/types.ts';
import { formatOversFromBalls } from './cricketMatchEngine.ts';

function addDaysIso(startIso: string, addDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startIso);
  if (!m) return startIso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + addDays);
  const y = dt.getUTCFullYear();
  const mon = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mon}-${d}`;
}

export function computeStandingsTable(season: SeasonSnapshot): StandingsRow[] {
  const rowsByCode = new Map<FranchiseCode, StandingsRow>();

  for (const f of FRANCHISES) {
    const team = season.franchises[f.code];
    rowsByCode.set(f.code, {
      position: 0,
      franchiseCode: f.code,
      franchiseName: team?.name ?? f.name,
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      noResult: 0,
      points: 0,
      runsFor: 0,
      ballsFaced: 0,
      runsAgainst: 0,
      ballsBowled: 0,
      netRunRate: 0,
      qualified: false,
      recentForm: []
    });
  }

  const leagueCompleted = (season.fixtures ?? [])
    .filter(
      (f) =>
        (!f.matchType || f.matchType === 'LEAGUE') &&
        f.status === 'COMPLETED' &&
        f.result !== null
    )
    .sort((a, b) => a.matchNumber - b.matchNumber);

  const nrrBallsForInnings = (inn: InningsScorecard): number => {
    // Official IPL / T20 NRR rule: an all-out team is treated as facing full allocated overs
    if (inn.completionReason === 'ALL_OUT' || inn.wickets >= 10) {
      return inn.maxBalls;
    }
    return inn.legalBalls;
  };

  for (const fixture of leagueCompleted) {
    const res = fixture.result!;
    const homeRow = rowsByCode.get(fixture.homeFranchise);
    const awayRow = rowsByCode.get(fixture.awayFranchise);
    if (!homeRow || !awayRow) continue;

    homeRow.played += 1;
    awayRow.played += 1;

    if (res.isNoResult) {
      homeRow.noResult += 1;
      awayRow.noResult += 1;
      homeRow.points += season.tournamentConfig.pointsPerNoResult;
      awayRow.points += season.tournamentConfig.pointsPerNoResult;
      homeRow.recentForm.push('NR');
      awayRow.recentForm.push('NR');
    } else if (res.isTie || !res.winner) {
      homeRow.tied += 1;
      awayRow.tied += 1;
      homeRow.points += season.tournamentConfig.pointsPerNoResult;
      awayRow.points += season.tournamentConfig.pointsPerNoResult;
      homeRow.recentForm.push('T');
      awayRow.recentForm.push('T');
    } else if (res.winner === fixture.homeFranchise) {
      homeRow.won += 1;
      homeRow.points += season.tournamentConfig.pointsPerWin;
      awayRow.lost += 1;
      homeRow.recentForm.push('W');
      awayRow.recentForm.push('L');
    } else {
      awayRow.won += 1;
      awayRow.points += season.tournamentConfig.pointsPerWin;
      homeRow.lost += 1;
      awayRow.recentForm.push('W');
      homeRow.recentForm.push('L');
    }

    if (fixture.matchState && !res.isNoResult) {
      const inn1 = fixture.matchState.innings[0];
      const inn2 = fixture.matchState.innings[1];
      if (inn1 && inn2) {
        const bat1 = rowsByCode.get(inn1.battingFranchise);
        const bat2 = rowsByCode.get(inn2.battingFranchise);
        const b1Balls = nrrBallsForInnings(inn1);
        const b2Balls = nrrBallsForInnings(inn2);

        if (bat1 && bat2) {
          bat1.runsFor += inn1.runs;
          bat1.ballsFaced += b1Balls;
          bat1.runsAgainst += inn2.runs;
          bat1.ballsBowled += b2Balls;

          bat2.runsFor += inn2.runs;
          bat2.ballsFaced += b2Balls;
          bat2.runsAgainst += inn1.runs;
          bat2.ballsBowled += b1Balls;
        }
      }
    }
  }

  const rows = Array.from(rowsByCode.values()).map((row) => {
    const forRate = row.ballsFaced > 0 ? row.runsFor / (row.ballsFaced / 6) : 0;
    const againstRate = row.ballsBowled > 0 ? row.runsAgainst / (row.ballsBowled / 6) : 0;
    const nrr =
      row.ballsFaced > 0 || row.ballsBowled > 0
        ? Math.round((forRate - againstRate) * 1000) / 1000
        : 0;
    return {
      ...row,
      netRunRate: nrr,
      recentForm: row.recentForm.slice(-5)
    };
  });

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.won !== a.won) return b.won - a.won;
    if (Math.abs(b.netRunRate - a.netRunRate) > 0.0001) return b.netRunRate - a.netRunRate;
    if (b.runsFor !== a.runsFor) return b.runsFor - a.runsFor;
    return a.franchiseCode.localeCompare(b.franchiseCode);
  });

  rows.forEach((row, index) => {
    row.position = index + 1;
    row.qualified = index < (season.tournamentConfig.playoffQualifiers || 4);
  });

  return rows;
}

export function computeTournamentLeaders(season: SeasonSnapshot): {
  topBatters: TournamentLeaderEntry[];
  topBowlers: TournamentLeaderEntry[];
  topSixHitters: TournamentLeaderEntry[];
  mvpLeaders: Array<TournamentLeaderEntry & { mvpPoints: number }>;
} {
  const entries: Array<TournamentLeaderEntry & { mvpPoints: number }> = [];

  for (const f of FRANCHISES) {
    const team = season.franchises[f.code];
    if (!team) continue;

    for (const p of team.squad) {
      const s = p.seasonStats;
      if (s.matches === 0) continue;

      const dismissals = Math.max(0, s.inningsBatted - s.notOuts);
      const battingAverage =
        dismissals > 0
          ? Math.round((s.runs / dismissals) * 100) / 100
          : s.runs;
      const strikeRate =
        s.ballsFaced > 0
          ? Math.round(((s.runs / s.ballsFaced) * 100) * 100) / 100
          : 0;
      const bowlingAverage =
        s.wickets > 0 ? Math.round((s.runsConceded / s.wickets) * 100) / 100 : 0;
      const economy =
        s.oversBowledBalls > 0
          ? Math.round((s.runsConceded / (s.oversBowledBalls / 6)) * 100) / 100
          : 0;
      const bowlingStrikeRate =
        s.wickets > 0
          ? Math.round((s.oversBowledBalls / s.wickets) * 10) / 10
          : 0;
      const bestBowlingText =
        s.bestBowlingWickets > 0 || s.bestBowlingRuns > 0
          ? `${s.bestBowlingWickets}/${s.bestBowlingRuns}`
          : '—';

      const mvpPoints =
        s.runs * 1 +
        s.fours * 2.5 +
        s.sixes * 3.5 +
        s.wickets * 12 +
        s.maidens * 5 +
        (s.catches + s.runOuts + s.stumpings) * 2.5 +
        s.playerOfTheMatchAwards * 15;

      entries.push({
        playerId: p.playerId,
        playerName: p.name,
        franchiseCode: f.code,
        role: p.role,
        isOverseas: p.isOverseas,
        matches: s.matches,
        innings: s.inningsBatted,
        runs: s.runs,
        highestScore: s.highestScore,
        battingAverage,
        strikeRate,
        fours: s.fours,
        sixes: s.sixes,
        fifties: s.fifties,
        hundreds: s.hundreds,
        wickets: s.wickets,
        oversText: formatOversFromBalls(s.oversBowledBalls),
        runsConceded: s.runsConceded,
        bowlingAverage,
        economy,
        bowlingStrikeRate,
        bestBowlingText,
        mvpPoints
      });
    }
  }

  const topBatters = entries
    .filter((e) => e.innings > 0 || e.runs > 0)
    .sort((a, b) => {
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (b.battingAverage !== a.battingAverage) return b.battingAverage - a.battingAverage;
      return b.strikeRate - a.strikeRate;
    });

  const topBowlers = entries
    .filter((e) => e.wickets > 0 || e.oversText !== '0.0')
    .sort((a, b) => {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      if (a.economy !== b.economy) return a.economy - b.economy;
      return a.runsConceded - b.runsConceded;
    });

  const topSixHitters = [...topBatters].sort((a, b) => {
    if (b.sixes !== a.sixes) return b.sixes - a.sixes;
    return b.runs - a.runs;
  });

  const mvpLeaders = [...entries].sort((a, b) => b.mvpPoints - a.mvpPoints);

  return { topBatters, topBowlers, topSixHitters, mvpLeaders };
}

export function applyCompletedMatchToSeasonStats(
  season: SeasonSnapshot,
  fixture: TournamentFixture
): boolean {
  if (fixture.statsApplied || fixture.status !== 'COMPLETED' || !fixture.matchState) {
    return false;
  }

  const ms = fixture.matchState;
  const inn1 = ms.innings[0];
  const inn2 = ms.innings[1];
  if (!inn1 || !inn2) return false;

  const playerLookup = new Map<string, TournamentPlayerRecord>();
  for (const code of [fixture.homeFranchise, fixture.awayFranchise]) {
    const team = season.franchises[code];
    for (const p of team?.squad ?? []) {
      playerLookup.set(p.playerId, p);
    }
  }

  // Track unique participants who actually appeared in match XI / Impact sub
  const participants = new Set<string>([
    ...inn1.activeXIIds,
    ...inn2.activeXIIds,
    ...(fixture.preparation?.homeSelection.playingXIIds ?? []),
    ...(fixture.preparation?.awaySelection.playingXIIds ?? [])
  ]);
  if (ms.impactSubUsed.home) participants.add(ms.impactSubUsed.home.subInPlayerId);
  if (ms.impactSubUsed.away) participants.add(ms.impactSubUsed.away.subInPlayerId);

  for (const pid of participants) {
    const rec = playerLookup.get(pid);
    if (rec) rec.seasonStats.matches += 1;
  }

  const processInnings = (inn: InningsScorecard) => {
    for (const b of inn.battingCard) {
      const rec = playerLookup.get(b.playerId);
      if (!rec) continue;
      const reachedCrease =
        b.balls > 0 || b.isOut || b.playerId === inn.strikerId || b.playerId === inn.nonStrikerId;
      if (!reachedCrease) continue;

      const st = rec.seasonStats;
      st.inningsBatted += 1;
      st.runs += b.runs;
      st.ballsFaced += b.balls;
      st.fours += b.fours;
      st.sixes += b.sixes;
      if (!b.isOut) st.notOuts += 1;
      if (b.runs > st.highestScore) st.highestScore = b.runs;
      if (b.runs >= 100) st.hundreds += 1;
      else if (b.runs >= 50) st.fifties += 1;
    }

    for (const bw of inn.bowlingCard) {
      if (bw.legalBalls === 0 && bw.wides === 0 && bw.noBalls === 0) continue;
      const rec = playerLookup.get(bw.playerId);
      if (!rec) continue;

      const st = rec.seasonStats;
      st.inningsBowled += 1;
      st.oversBowledBalls += bw.legalBalls;
      st.runsConceded += bw.runsConceded;
      st.wickets += bw.wickets;
      st.maidens += bw.maidens;

      if (
        bw.wickets > st.bestBowlingWickets ||
        (bw.wickets === st.bestBowlingWickets &&
          (st.bestBowlingRuns === 0 || bw.runsConceded < st.bestBowlingRuns))
      ) {
        st.bestBowlingWickets = bw.wickets;
        st.bestBowlingRuns = bw.runsConceded;
      }
    }

    if (inn.deliveries.length > 0) {
      for (const ev of inn.deliveries) {
        if (!ev.isWicket || !ev.fielderId) continue;
        const fielder = playerLookup.get(ev.fielderId);
        if (!fielder) continue;
        if (ev.dismissalKind === 'CAUGHT') fielder.seasonStats.catches += 1;
        else if (ev.dismissalKind === 'RUN_OUT') fielder.seasonStats.runOuts += 1;
        else if (ev.dismissalKind === 'STUMPED') fielder.seasonStats.stumpings += 1;
      }
    } else {
      for (const b of inn.battingCard) {
        if (!b.isOut || !b.fielderId) continue;
        const fielder = playerLookup.get(b.fielderId);
        if (!fielder) continue;
        if (b.dismissalKind === 'CAUGHT') fielder.seasonStats.catches += 1;
        else if (b.dismissalKind === 'RUN_OUT') fielder.seasonStats.runOuts += 1;
        else if (b.dismissalKind === 'STUMPED') fielder.seasonStats.stumpings += 1;
      }
    }
  };

  processInnings(inn1);
  processInnings(inn2);

  if (fixture.result?.playerOfTheMatchId) {
    const potm = playerLookup.get(fixture.result.playerOfTheMatchId);
    if (potm) potm.seasonStats.playerOfTheMatchAwards += 1;
  }

  fixture.statsApplied = true;
  return true;
}

function compactCompletedFixtureTelemetry(fixture: TournamentFixture): boolean {
  if (fixture.status !== 'COMPLETED' || !fixture.matchState || fixture.matchState.phase !== 'COMPLETED') {
    return false;
  }
  let compacted = false;
  for (const inn of fixture.matchState.innings) {
    if (inn && inn.deliveries.length > 0) {
      inn.deliveries = [];
      compacted = true;
    }
  }
  if (fixture.matchState.impactPreviousState !== null && fixture.matchState.impactPreviousState !== undefined) {
    fixture.matchState.impactPreviousState = null;
    compacted = true;
  }
  return compacted;
}

function createPlayoffFixture(
  season: SeasonSnapshot,
  matchNumber: number,
  matchday: number,
  daysOffset: number,
  home: FranchiseCode,
  away: FranchiseCode,
  matchType: 'QUALIFIER_1' | 'ELIMINATOR' | 'QUALIFIER_2' | 'FINAL',
  playoffLabel: string,
  preferredVenueId: string
): TournamentFixture {
  const venue =
    VENUE_BY_ID[preferredVenueId] ??
    VENUE_BY_ID[season.franchises[home]?.homeVenueId ?? 'wankhede'] ??
    Object.values(VENUE_BY_ID)[0];
  const lastDate =
    season.fixtures[season.fixtures.length - 1]?.scheduledDate ?? season.tournamentConfig.startDate;

  return {
    id: `m_${String(matchNumber).padStart(2, '0')}_${matchType.toLowerCase()}_${home}_${away}`,
    matchNumber,
    matchday,
    scheduledDate: addDaysIso(lastDate, daysOffset),
    homeFranchise: home,
    awayFranchise: away,
    venueId: venue.id,
    venueName: venue.name,
    venueCity: venue.city,
    pairType: 'SINGLE_CROSS',
    matchType,
    playoffLabel,
    status: 'UPCOMING',
    result: null,
    preparation: null,
    matchState: null,
    statsApplied: false
  };
}

export function checkAndAdvancePlayoffs(season: SeasonSnapshot): boolean {
  let changed = false;
  const leagueFixtures = season.fixtures.filter((f) => !f.matchType || f.matchType === 'LEAGUE');
  if (leagueFixtures.length === 0) return false;

  const allLeagueDone = leagueFixtures.every((f) => f.status === 'COMPLETED');
  if (!allLeagueDone) return false;

  const byType = new Map<string, TournamentFixture>();
  for (const f of season.fixtures) {
    if (f.matchType && f.matchType !== 'LEAGUE') {
      byType.set(f.matchType, f);
    }
  }

  const maxMatchday = season.fixtures.reduce((m, f) => Math.max(m, f.matchday), 0);

  // 1. Unlock Qualifier 1 (1 vs 2) and Eliminator (3 vs 4)
  if (!byType.has('QUALIFIER_1') && !byType.has('ELIMINATOR')) {
    const standings = computeStandingsTable(season);
    if (standings.length >= 4) {
      const t1 = standings[0].franchiseCode;
      const t2 = standings[1].franchiseCode;
      const t3 = standings[2].franchiseCode;
      const t4 = standings[3].franchiseCode;

      const q1 = createPlayoffFixture(
        season,
        season.fixtures.length + 1,
        maxMatchday + 1,
        2,
        t1,
        t2,
        'QUALIFIER_1',
        'Qualifier 1 (1st vs 2nd)',
        'wankhede'
      );
      const el = createPlayoffFixture(
        season,
        season.fixtures.length + 2,
        maxMatchday + 2,
        3,
        t3,
        t4,
        'ELIMINATOR',
        'Eliminator (3rd vs 4th)',
        'chepauk'
      );
      season.fixtures.push(q1, el);
      season.tournamentStage = 'PLAYOFFS';
      byType.set('QUALIFIER_1', q1);
      byType.set('ELIMINATOR', el);
      changed = true;
    }
  }

  // 2. Unlock Qualifier 2 (Loser of Q1 vs Winner of Eliminator)
  const q1 = byType.get('QUALIFIER_1');
  const el = byType.get('ELIMINATOR');
  if (
    q1?.status === 'COMPLETED' &&
    el?.status === 'COMPLETED' &&
    q1.result?.loser &&
    el.result?.winner &&
    !byType.has('QUALIFIER_2')
  ) {
    const q2 = createPlayoffFixture(
      season,
      season.fixtures.length + 1,
      Math.max(maxMatchday, q1.matchday, el.matchday) + 1,
      2,
      q1.result.loser,
      el.result.winner,
      'QUALIFIER_2',
      'Qualifier 2 (Q1 Loser vs Eliminator Winner)',
      'eden'
    );
    season.fixtures.push(q2);
    season.tournamentStage = 'PLAYOFFS';
    byType.set('QUALIFIER_2', q2);
    changed = true;
  }

  // 3. Unlock Final (Winner of Q1 vs Winner of Q2)
  const q2 = byType.get('QUALIFIER_2');
  if (
    q1?.status === 'COMPLETED' &&
    q2?.status === 'COMPLETED' &&
    q1.result?.winner &&
    q2.result?.winner &&
    !byType.has('FINAL')
  ) {
    const finalMatch = createPlayoffFixture(
      season,
      season.fixtures.length + 1,
      Math.max(maxMatchday, q2.matchday) + 1,
      2,
      q1.result.winner,
      q2.result.winner,
      'FINAL',
      'IPL Grand Final',
      'narendra_modi'
    );
    season.fixtures.push(finalMatch);
    season.tournamentStage = 'PLAYOFFS';
    byType.set('FINAL', finalMatch);
    changed = true;
  }

  // 4. Mark Champion when Final finishes
  const finalMatch = byType.get('FINAL');
  if (
    finalMatch?.status === 'COMPLETED' &&
    finalMatch.result?.winner &&
    season.tournamentStage !== 'COMPLETED'
  ) {
    season.champion = finalMatch.result.winner;
    season.runnerUp = finalMatch.result.loser ?? null;
    season.tournamentStage = 'COMPLETED';
    changed = true;
  }

  return changed;
}

export function recalculateAllSeasonStatsFromCompletedFixtures(season: SeasonSnapshot): void {
  for (const team of Object.values(season.franchises)) {
    if (!team) continue;
    for (const player of team.squad) {
      player.seasonStats = {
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
      };
    }
  }

  for (const fixture of season.fixtures) {
    fixture.statsApplied = false;
  }

  const ordered = [...season.fixtures].sort((a, b) => a.matchNumber - b.matchNumber);
  for (const fixture of ordered) {
    if (fixture.status === 'COMPLETED' && fixture.matchState) {
      applyCompletedMatchToSeasonStats(season, fixture);
    }
  }

  checkAndAdvancePlayoffs(season);
  season.updatedAt = new Date().toISOString();
}

export function reconcileSeasonProgress(season: SeasonSnapshot): boolean {
  let changed = false;
  for (const fixture of season.fixtures) {
    if (fixture.status === 'COMPLETED' && !fixture.statsApplied && fixture.matchState) {
      if (applyCompletedMatchToSeasonStats(season, fixture)) {
        changed = true;
      }
    }
    if (fixture.status === 'COMPLETED' && fixture.statsApplied) {
      if (compactCompletedFixtureTelemetry(fixture)) {
        changed = true;
      }
    }
  }
  if (checkAndAdvancePlayoffs(season)) {
    changed = true;
  }
  if (changed) {
    season.updatedAt = new Date().toISOString();
  }
  return changed;
}
