import { X } from 'lucide-react';
import type { AuctionPlayer } from '../../shared/types.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';

interface PlayerDetailModalProps {
  player: AuctionPlayer | null;
  onClose: () => void;
}

function statText(val: number | null, suffix = ''): string {
  if (val === null || val === undefined) return 'Unavailable';
  return `${val}${suffix}`;
}

export function PlayerDetailModal({ player, onClose }: PlayerDetailModalProps) {
  if (!player) return null;

  const s = player.stats;
  const a = player.attributes;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-white/15 bg-[#0B111E] p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-4">
            <PlayerAvatar
              name={player.name}
              role={player.role}
              nationality={player.nationality}
              isOverseas={player.isOverseas}
              dataOrigin={player.dataOrigin}
              priorFranchise={player.eligibility.priorFranchise}
              size="md"
            />
            <div>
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
              <h2 className="mt-1 font-display text-3xl font-extrabold text-white">
                {player.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-300">
                {player.role} · {player.nationality} ({player.isOverseas ? 'Overseas' : 'Indian'})
                {player.age !== null ? ` · Age ${player.age}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close player details"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Profile & Eligibility Separation */}
        <div className="grid grid-cols-1 divide-y divide-white/[0.08] border-b border-white/[0.08] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <div className="py-5 sm:pr-5 text-xs space-y-2">
            <p className="font-semibold text-white">Permanent Player Profile</p>
            <p className="text-slate-400">
              Batting Style: <span className="text-slate-200">{player.battingStyle}</span>
            </p>
            <p className="text-slate-400">
              Bowling Style: <span className="text-slate-200">{player.bowlingStyle}</span>
            </p>
            <p className="text-slate-400">
              IPL History:{' '}
              <span className="text-slate-200">
                {player.iplFranchiseHistory.length > 0
                  ? player.iplFranchiseHistory.join(', ')
                  : 'No prior IPL franchise recorded'}
              </span>
            </p>
            <p className="text-slate-400">
              Tactical Roles:{' '}
              <span className="text-slate-200">{player.tacticalTags.join(' · ')}</span>
            </p>
          </div>

          <div className="py-5 sm:pl-5 text-xs space-y-2">
            <p className="font-semibold text-white">Season Eligibility & Valuation</p>
            <p className="text-slate-400">
              Season Pool:{' '}
              <span className="text-slate-200">
                {player.eligibility.seasonId === 'MOCK_2026' ? '2026 Mock Auction' : 'Mega Auction'}
              </span>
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

        {/* Career Statistics */}
        <div className="border-b border-white/[0.08] py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-white">Career IPL / T20 Statistics</h3>
            <span className="text-[11px] text-slate-400">{player.dataNote}</span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
            <div>
              <p className="text-slate-400">Matches</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.matches)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Runs</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.runs)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Bat Avg</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.battingAvg)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Strike Rate</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.strikeRate)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">100s / 50s</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {s.centuries === null && s.halfCenturies === null
                  ? 'Unavailable'
                  : `${s.centuries ?? 0} / ${s.halfCenturies ?? 0}`}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Wickets</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.wickets)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Bowl Avg</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.bowlingAvg)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Economy</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.economy)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Bowl SR</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {statText(s.bowlingStrikeRate)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Catches / St</p>
              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                {s.catches === null && s.stumpings === null
                  ? 'Unavailable'
                  : `${statText(s.catches)} / ${statText(s.stumpings)}`}
              </p>
            </div>
          </div>
        </div>

        {/* Scouting & Attributes */}
        <div className="pt-5">
          <p className="text-xs font-semibold text-white">Scouting & Performance Attributes</p>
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
