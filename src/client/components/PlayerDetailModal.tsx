import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AuctionPlayer,
  CareerFormatStatsSet,
  FormatCareerRecord
} from '../../shared/types.ts';
import {
  formatDateOfBirth,
  formatSeasonRanges,
  getDynamicPlayerAge,
  summarizeIplStintsText
} from '../../shared/playerProfileUtils.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';

interface PlayerDetailModalProps {
  player: AuctionPlayer | null;
  onClose: () => void;
}

type FormatTabKey = 'ipl' | 't20' | 'odi' | 'test';

const FORMAT_TABS: ReadonlyArray<{ key: FormatTabKey; label: string; fullName: string }> = [
  { key: 'ipl', label: 'IPL', fullName: 'Indian Premier League' },
  { key: 't20', label: 'T20I', fullName: 'International T20' },
  { key: 'odi', label: 'ODI', fullName: 'One Day Internationals' },
  { key: 'test', label: 'Test', fullName: 'Test Matches' }
];

function getInitialFormatTab(formatStats: CareerFormatStatsSet | null | undefined): FormatTabKey {
  if (!formatStats) return 'ipl';
  if (formatStats.ipl) return 'ipl';
  if (formatStats.t20) return 't20';
  if (formatStats.odi) return 'odi';
  if (formatStats.test) return 'test';
  return 'ipl';
}

function statText(val: number | string | null | undefined, emptyText = '—'): string {
  if (val === null || val === undefined || val === '') return emptyText;
  return String(val);
}

function decimalText(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined) return '—';
  return Number.isInteger(val) ? val.toFixed(decimals) : val.toFixed(decimals);
}

export function PlayerDetailModal({ player, onClose }: PlayerDetailModalProps) {
  const [activeFormat, setActiveFormat] = useState<FormatTabKey>('ipl');

  useEffect(() => {
    if (player) {
      setActiveFormat(getInitialFormatTab(player.formatStats));
    }
  }, [player]);

  if (!player) return null;

  const s = player.stats;
  const a = player.attributes;
  const dynamicAge = getDynamicPlayerAge(player);
  const formattedDob = formatDateOfBirth(player.dateOfBirth);
  const stints = player.iplFranchiseStints ?? [];
  const formatStats = player.formatStats ?? null;
  const selectedFormatRecord: FormatCareerRecord | null = formatStats
    ? formatStats[activeFormat]
    : null;
  const selectedFormatMeta =
    FORMAT_TABS.find((t) => t.key === activeFormat) ?? FORMAT_TABS[0];

  const hasAnyFormatRecord = Boolean(
    formatStats && (formatStats.ipl || formatStats.t20 || formatStats.odi || formatStats.test)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${player.name} Scouting Report`}
    >
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto overscroll-contain rounded-xl border border-white/15 bg-[#0B111E] p-4 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            <PlayerAvatar
              name={player.name}
              role={player.role}
              nationality={player.nationality}
              isOverseas={player.isOverseas}
              dataOrigin={player.dataOrigin}
              priorFranchise={player.eligibility.priorFranchise}
              size="md"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-amber-400">
                {player.dataOrigin === 'VERIFIED_PROFILE'
                  ? 'Verified Cricketer Profile'
                  : player.dataOrigin === 'CATALOG_ENTRY'
                    ? 'Auction Pool Entry'
                    : 'Sample / Demo Prospect'}
                {' · '}
                {player.eligibility.cappedStatus}
                {' · '}
                {player.eligibility.auctionSet} Set
              </p>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-white break-words">
                {player.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-300 tabular-nums">
                {player.role} · {player.nationality}
                {dynamicAge !== null ? ` · Age ${dynamicAge}` : ' · Age Unavailable'}
                {formattedDob ? ` (Born ${formattedDob})` : ''}
              </p>
              {player.profileAuditStatus === 'REVIEW_REQUIRED' && (
                <p className="mt-1 text-[11px] font-medium text-amber-300/90">
                  Identity flagged for manual verification — unconfirmed DOB & career tables omitted.
                </p>
              )}
              {player.profileAuditStatus === 'PARTIAL' && !formattedDob && (
                <p className="mt-1 text-[11px] text-slate-400">
                  Date of birth unavailable in official record.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close player details"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Section 1: Player Information & Season Eligibility */}
        <div className="grid grid-cols-1 divide-y divide-white/[0.08] border-b border-white/[0.08] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <div className="py-5 sm:pr-5 text-xs space-y-2">
            <h3 className="font-semibold text-white">Player Information</h3>
            <p className="text-slate-400">
              Age & Date of Birth:{' '}
              <span className="text-slate-200 tabular-nums">
                {dynamicAge !== null
                  ? `${dynamicAge} yrs${formattedDob ? ` · ${formattedDob}` : ''}`
                  : formattedDob ?? 'Unavailable'}
              </span>
            </p>
            <p className="text-slate-400">
              Batting Style: <span className="text-slate-200">{player.battingStyle}</span>
            </p>
            <p className="text-slate-400">
              Wicketkeeping:{' '}
              <span className="text-slate-200">
                {player.role === 'Wicketkeeper Batter'
                  ? 'Designated Wicketkeeper'
                  : player.role === 'Batter'
                    ? 'Backup / Emergency Eligible'
                    : 'Not Wicketkeeper Eligible'}
              </span>
            </p>
            <p className="text-slate-400">
              Bowling Style: <span className="text-slate-200">{player.bowlingStyle}</span>
            </p>
            <p className="text-slate-400">
              Bowling Role:{' '}
              <span className="text-slate-200">
                {player.role === 'Fast Bowler' || player.role === 'Spin Bowler'
                  ? `Specialist ${player.role === 'Spin Bowler' ? 'Spin' : 'Pace'} Bowler`
                  : player.role === 'Bowling All-rounder'
                    ? 'Regular All-round Bowler'
                    : player.role === 'Batting All-rounder'
                      ? 'Secondary All-round Option'
                      : Math.max(a.paceBowling, a.spinBowling) >= 25 ||
                          player.tacticalTags.includes('Part-time Bowl')
                        ? 'Occasional Part-time Option'
                        : 'Non-bowling Batter'}
              </span>
            </p>
            <p className="text-slate-400">
              IPL Franchises:{' '}
              <span className="text-slate-200">
                {summarizeIplStintsText(stints, player.iplFranchiseHistory)}
              </span>
            </p>
            <p className="text-slate-400">
              Tactical Roles:{' '}
              <span className="text-slate-200">{player.tacticalTags.join(' · ')}</span>
            </p>
          </div>

          <div className="py-5 sm:pl-5 text-xs space-y-2">
            <h3 className="font-semibold text-white">Season Eligibility & Valuation</h3>
            <p className="text-slate-400">
              Season Pool: <span className="text-slate-200">Mega Auction</span>
            </p>
            <p className="text-slate-400">
              Base Auction Price:{' '}
              <span className="font-mono text-amber-400 tabular-nums">
                {formatLakhs(player.eligibility.basePriceLakhs)}
              </span>
            </p>
            <p className="text-slate-400">
              Estimated Fair Market Value:{' '}
              <span className="font-mono text-emerald-400 tabular-nums">
                {formatLakhs(player.fairMarketValueLakhs)}
              </span>
            </p>
            <p className="text-slate-400">
              National Team Availability:{' '}
              <span className="text-slate-200">{player.nationalTeamStatus}</span>
            </p>
            <p className="text-slate-400">
              ICC T20I Ranking:{' '}
              <span className="text-slate-200 tabular-nums">
                {player.iccT20Rank !== null
                  ? `#${player.iccT20Rank} (${player.iccT20Category})`
                  : 'Unranked'}
              </span>
            </p>
            <p className="text-slate-400">
              Form (Last Yr / Recent) & Salary Cap:{' '}
              <span className="font-mono text-slate-200 tabular-nums">
                {player.lastYearForm} / {player.attributes.recentForm}
              </span>
              {' · '}
              <span className="font-mono text-slate-300 tabular-nums">
                Cap {formatLakhs(player.salaryCapLakhs)}
              </span>
            </p>
            <p className="text-slate-400">{player.eligibility.eligibilityNote}</p>
          </div>
        </div>

        {/* Section 2: Career Statistics Across Formats */}
        <div className="border-b border-white/[0.08] py-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-xs font-semibold text-white">Career Statistics by Format</h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                IPL, International T20, ODI, and Test records kept strictly separate.
              </p>
            </div>

            {hasAnyFormatRecord && (
              <div
                className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#050811] p-1 w-fit"
                role="tablist"
                aria-label="Career statistics format selector"
              >
                {FORMAT_TABS.map((tab) => {
                  const rec = formatStats ? formatStats[tab.key] : null;
                  const isActive = activeFormat === tab.key;
                  const matches = rec ? (rec.batting.matches ?? rec.bowling.matches) : null;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveFormat(tab.key)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-amber-400 text-slate-950 font-bold'
                          : rec
                            ? 'text-slate-200 hover:bg-white/[0.06] hover:text-white'
                            : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {tab.label}
                      {matches !== null && (
                        <span
                          className={`ml-1.5 font-mono text-[11px] tabular-nums ${
                            isActive ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {matches}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!hasAnyFormatRecord ? (
            s.matches !== null ? (
              <div className="space-y-3">
                <p className="text-[11px] text-slate-400">
                  Showing baseline IPL statistics ({player.dataNote})
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                  <div>
                    <p className="text-slate-400">Matches</p>
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {statText(s.matches, 'Unavailable')}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Runs</p>
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {statText(s.runs, 'Unavailable')}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Bat Avg</p>
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {statText(s.battingAvg, 'Unavailable')}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Strike Rate</p>
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {statText(s.strikeRate, 'Unavailable')}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Wickets</p>
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {statText(s.wickets, 'Unavailable')}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-white/[0.06] bg-[#050811] px-4 py-3 text-xs text-slate-400">
                Career format statistics are unavailable for this player. Unrecorded stats are never fabricated.
              </div>
            )
          ) : !selectedFormatRecord ? (
            <div className="rounded-lg border border-white/[0.06] bg-[#050811] px-4 py-3 text-xs text-slate-400">
              No {selectedFormatMeta.fullName} appearances recorded for {player.name}.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Batting Sub-section */}
              <div className="rounded-lg border border-white/[0.08] bg-[#050811] p-3.5 sm:p-4">
                <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                  <p className="text-xs font-semibold text-amber-400">
                    {selectedFormatMeta.label} Batting
                  </p>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {selectedFormatRecord.batting.matches} Matches · {selectedFormatRecord.batting.innings} Innings
                  </span>
                </div>
                {selectedFormatRecord.batting.innings === 0 ? (
                  <p className="pt-3 text-xs text-slate-400">
                    Played {selectedFormatRecord.batting.matches}{' '}
                    {selectedFormatRecord.batting.matches === 1 ? 'match' : 'matches'} without batting innings recorded.
                  </p>
                ) : (
                  <div className="pt-3 grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                    <div>
                      <p className="text-slate-400">Matches</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {selectedFormatRecord.batting.matches}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Innings</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {selectedFormatRecord.batting.innings}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Runs</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.batting.runs)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Highest Score</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.batting.highestScore)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Average</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {decimalText(selectedFormatRecord.batting.battingAvg)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Strike Rate</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {decimalText(selectedFormatRecord.batting.strikeRate)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">100s</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.batting.centuries)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">50s</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.batting.halfCenturies)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Fours (4s)</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.batting.fours)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Sixes (6s)</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.batting.sixes)}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Bowling Sub-section */}
              <div className="rounded-lg border border-white/[0.08] bg-[#050811] p-3.5 sm:p-4">
                <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                  <p className="text-xs font-semibold text-emerald-400">
                    {selectedFormatMeta.label} Bowling
                  </p>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {selectedFormatRecord.bowling.matches} Matches · {selectedFormatRecord.bowling.innings} Innings
                  </span>
                </div>
                {selectedFormatRecord.bowling.innings === 0 ? (
                  <p className="pt-3 text-xs text-slate-400">
                    Played {selectedFormatRecord.bowling.matches}{' '}
                    {selectedFormatRecord.bowling.matches === 1 ? 'match' : 'matches'} without bowling innings recorded.
                  </p>
                ) : (
                  <div className="pt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                    <div>
                      <p className="text-slate-400">Matches</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {selectedFormatRecord.bowling.matches}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Innings</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {selectedFormatRecord.bowling.innings}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Wickets</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.bowling.wickets)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Best Bowling</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.bowling.bestBowling)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Bowling Avg</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {decimalText(selectedFormatRecord.bowling.bowlingAvg)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Economy</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {decimalText(selectedFormatRecord.bowling.economy)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Bowling SR</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {decimalText(selectedFormatRecord.bowling.bowlingStrikeRate)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">5-Wicket Hauls</p>
                      <p className="font-mono text-sm font-semibold text-white tabular-nums">
                        {statText(selectedFormatRecord.bowling.fiveWickets)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Section 3: IPL Franchise Participation History */}
        <div className="border-b border-white/[0.08] py-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-white">IPL Franchise History</h3>
            <span className="text-[11px] text-slate-400">
              Chronological match participation across IPL seasons (2008–2026)
            </span>
          </div>

          {stints.length === 0 ? (
            <div className="rounded-lg border border-white/[0.06] bg-[#050811] px-4 py-3 text-xs text-slate-400">
              {player.iplFranchiseHistory.length > 0
                ? `Prior franchises listed: ${player.iplFranchiseHistory.join(', ')}.`
                : 'No IPL appearances recorded.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#050811]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.06] text-slate-400">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Franchise</th>
                    <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Seasons Represented</th>
                    <th className="px-3.5 py-2.5 text-right font-medium whitespace-nowrap">Matches</th>
                    <th className="px-3.5 py-2.5 text-right font-medium whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {stints.map((stint, idx) => (
                    <tr key={`${stint.franchiseCode}-${stint.seasons[0] ?? idx}`}>
                      <td className="px-3.5 py-2.5 font-medium text-white whitespace-nowrap">
                        <span className="font-mono font-bold text-amber-400 mr-2">
                          {stint.franchiseCode}
                        </span>
                        <span className="text-slate-200">{stint.franchiseName}</span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {formatSeasonRanges(stint.seasons)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-white tabular-nums whitespace-nowrap">
                        {stint.matches}
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        {stint.isCurrent ? (
                          <span className="font-semibold text-emerald-400">Current (2026)</span>
                        ) : (
                          <span className="text-slate-400">Former</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Section 4: Scouting & Performance Attributes */}
        <div className="pt-5">
          <h3 className="text-xs font-semibold text-white">Scouting & Performance Attributes</h3>
          <p className="mt-1 text-xs text-slate-300">{player.recentPerformance}</p>
          <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-4 text-xs">
            {[
              ['Power Hitting', a.powerHitting],
              ['Anchoring', a.anchoring],
              ['Finishing', a.finishing],
              ['Pace Bowling', a.paceBowling],
              ['Spin Bowling', a.spinBowling],
              ['Death Bowling', a.deathBowling],
              ['Consistency', a.consistency],
              ['Recent Form', a.recentForm]
            ].map(([label, val]) => (
              <div key={String(label)}>
                <div className="flex justify-between text-slate-400">
                  <span>{label}</span>
                  <span className="font-mono text-white tabular-nums">{val}</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#050811]">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${Number(val)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
