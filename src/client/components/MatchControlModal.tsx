import { Bot, Play, Shield, UserCheck, X } from 'lucide-react';
import { useState } from 'react';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import type {
  ControlSettings,
  FranchiseCode,
  SeasonSnapshot,
  TournamentFixture
} from '../../shared/types.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';

interface MatchControlModalProps {
  season: SeasonSnapshot;
  fixture: TournamentFixture;
  busy: boolean;
  onClose: () => void;
  onConfirmManualControl: (
    controlledFranchise: FranchiseCode,
    controlSettingsOverride: ControlSettings | null
  ) => Promise<void>;
  onSimulateBothAI: () => Promise<void>;
}

type PresetChoice = 'DEFAULT' | 'MANUAL' | 'FULL_AUTO';

export function MatchControlModal({
  season,
  fixture,
  busy,
  onClose,
  onConfirmManualControl,
  onSimulateBothAI
}: MatchControlModalProps) {
  const savedControlled = fixture.preparation?.controlledFranchise;
  const defaultTeam: FranchiseCode =
    savedControlled === fixture.homeFranchise || savedControlled === fixture.awayFranchise
      ? savedControlled
      : fixture.awayFranchise === season.userFranchise &&
          fixture.homeFranchise !== season.userFranchise
        ? fixture.awayFranchise
        : fixture.homeFranchise;

  const savedOverride = fixture.preparation?.controlSettingsOverride;
  const defaultPreset: PresetChoice = !savedOverride
    ? 'DEFAULT'
    : savedOverride.fullAutoMatch
      ? 'FULL_AUTO'
      : 'MANUAL';

  const [selectedTeam, setSelectedTeam] = useState<FranchiseCode>(defaultTeam);
  const [preset, setPreset] = useState<PresetChoice>(defaultPreset);

  const homeTeam = season.franchises[fixture.homeFranchise];
  const awayTeam = season.franchises[fixture.awayFranchise];
  const homeInfo = FRANCHISE_BY_CODE[fixture.homeFranchise];
  const awayInfo = FRANCHISE_BY_CODE[fixture.awayFranchise];

  const buildOverride = (): ControlSettings | null => {
    if (preset === 'DEFAULT') return null;
    if (preset === 'MANUAL') {
      return {
        manualControl: true,
        autoPlayingXI: false,
        autoBattingOrder: false,
        autoBowlingChanges: false,
        autoImpactPlayer: false,
        fullAutoMatch: false
      };
    }
    return {
      manualControl: false,
      autoPlayingXI: true,
      autoBattingOrder: true,
      autoBowlingChanges: true,
      autoImpactPlayer: true,
      fullAutoMatch: true
    };
  };

  return (
    <div
      data-testid="match-control-backdrop"
      className="fixed inset-0 z-50 overflow-y-auto overflow-x-hidden overscroll-contain bg-black/80 backdrop-blur-sm touch-pan-y [-webkit-overflow-scrolling:touch]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-control-title"
    >
      <div className="flex min-h-full items-center justify-center p-3 sm:p-4">
        <div
          data-testid="match-control-dialog"
          className="w-full max-w-2xl min-w-0 rounded-xl border border-white/15 bg-[#0B111E] shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 sm:gap-4 rounded-t-xl border-b border-white/[0.08] px-4 py-4 sm:px-6 sm:py-5">
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold tracking-widest text-amber-400 break-words">
                {fixture.playoffLabel ?? `MATCH #${fixture.matchNumber}`} · {fixture.scheduledDate} · {fixture.venueName}
              </p>
              <h2 id="match-control-title" className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-white">
                Which team would you like to control for this match?
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Your franchise selection applies only to Match #{fixture.matchNumber}. The opposing team is managed independently by AI, and your Season franchise ({season.userFranchise}) remains unchanged.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close team control dialog"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Team Picker */}
          <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2">
              {[
                { team: homeTeam, info: homeInfo, sideLabel: 'Home Franchise' },
                { team: awayTeam, info: awayInfo, sideLabel: 'Away Franchise' }
              ].map(({ team, info, sideLabel }) => {
                const active = selectedTeam === team.code;
                const isSeasonUser = team.code === season.userFranchise;

                return (
                  <button
                    key={team.code}
                    type="button"
                    onClick={() => setSelectedTeam(team.code)}
                    className={`min-w-0 rounded-xl border p-4 sm:p-5 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-amber-500/[0.1] ring-1 ring-amber-400/50'
                        : 'border-white/10 bg-[#050811] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseEmblem code={team.code} size="md" />
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-slate-400">
                            {sideLabel}
                            {isSeasonUser && (
                              <span className="ml-1.5 text-amber-400 font-bold">· YOUR FRANCHISE</span>
                            )}
                          </p>
                          <p className="font-display text-2xl font-extrabold text-white">
                            {info.code}
                          </p>
                        </div>
                      </div>
                      {active && <UserCheck className="h-5 w-5 text-amber-400 shrink-0" />}
                    </div>

                    <p className="mt-2.5 text-xs font-medium text-slate-200">{info.name}</p>
                    <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                      Squad {team.squad.length} · Balance {team.analysis.balanceScore}/100 · {info.strategy.philosophyTitle}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Match-only Control Mode Override */}
            <div className="rounded-xl border border-white/[0.08] bg-[#050811] p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <Shield className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  Tactical Control for {selectedTeam} (This Match Only)
                </span>
                <span className="text-[11px] text-slate-400">Does not overwrite global Settings</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    [
                      'DEFAULT',
                      'Season Default',
                      season.tournamentConfig.controlSettings.fullAutoMatch
                        ? 'Auto Match'
                        : season.tournamentConfig.controlSettings.manualControl
                          ? 'Manual Prompts'
                          : 'Custom Mix'
                    ],
                    ['MANUAL', 'Full Manual Control', 'Pick XI, toss, batters & bowlers'],
                    ['FULL_AUTO', 'Full Auto for Team', 'AI assists XI & match calls']
                  ] as const
                ).map(([key, title, sub]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreset(key)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                      preset === key
                        ? 'border-emerald-400/60 bg-emerald-500/15 text-white'
                        : 'border-white/10 bg-[#0B111E] text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <p className="font-semibold">{title}</p>
                    <p className="text-[10px] text-slate-400">{sub}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 rounded-b-xl border-t border-white/[0.08] bg-[#050811] px-4 py-4 sm:px-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSimulateBothAI()}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              <Bot className="h-4 w-4 text-sky-400" />
              <span>Simulate Both Teams (AI)</span>
            </button>

            <div className="flex flex-wrap items-center justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-lg px-4 py-2.5 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onConfirmManualControl(selectedTeam, buildOverride())}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 sm:px-6 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current shrink-0" />
                <span>
                  {busy
                    ? 'Preparing Match...'
                    : `Control ${selectedTeam} & Open Match Prep`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
