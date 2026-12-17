import { Database, MapPin, Shield, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ControlSettings, SeasonSnapshot } from '../../shared/types.ts';
import { getDefaultControlSettings } from '../../engine/rules.ts';
import { soundFX } from '../soundEffects.ts';

import type { CatalogSummary } from '../api.ts';

interface SettingsViewProps {
  season: SeasonSnapshot | null;
  catalogSummary?: CatalogSummary | null;
  onUpdateControlSettings: (settings: ControlSettings) => Promise<void>;
  onOpenPlayerPool: () => void;
  onOpenVenues: () => void;
  onOpenSimulator: () => void;
}

const LOCAL_PREFS_KEY = 'ipl_manager_control_prefs_v1';

function loadLocalControlSettings(): ControlSettings {
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return getDefaultControlSettings();
    return { ...getDefaultControlSettings(), ...(JSON.parse(raw) as Partial<ControlSettings>) };
  } catch {
    return getDefaultControlSettings();
  }
}

export function SettingsView({
  season,
  catalogSummary,
  onUpdateControlSettings,
  onOpenPlayerPool,
  onOpenVenues,
  onOpenSimulator
}: SettingsViewProps) {
  const [controls, setControls] = useState<ControlSettings>(
    () => season?.tournamentConfig.controlSettings ?? loadLocalControlSettings()
  );
  const [soundEnabled, setSoundEnabled] = useState(() => soundFX.isEnabled());
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (season) {
      setControls({ ...season.tournamentConfig.controlSettings });
    }
  }, [season?.id, season?.updatedAt]);

  const persistControls = async (next: ControlSettings) => {
    setControls(next);
    try {
      window.localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
    if (season) {
      setSaving(true);
      try {
        await onUpdateControlSettings(next);
        setStatusMsg('Saved to active Season Snapshot.');
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : 'Failed to persist settings.');
      } finally {
        setSaving(false);
      }
    } else {
      setStatusMsg('Default control preferences saved.');
    }
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    soundFX.setEnabled(next);
    setSoundEnabled(next);
  };

  const setManualDefault = () => {
    void persistControls(getDefaultControlSettings());
  };

  const setFullAuto = () => {
    void persistControls({
      manualControl: false,
      autoPlayingXI: true,
      autoBattingOrder: true,
      autoBowlingChanges: true,
      autoImpactPlayer: true,
      fullAutoMatch: true
    });
  };

  const toggleSubSetting = (key: keyof Omit<ControlSettings, 'manualControl' | 'fullAutoMatch'>) => {
    const updated: ControlSettings = {
      ...controls,
      [key]: !controls[key]
    };
    const anyAuto =
      updated.autoPlayingXI ||
      updated.autoBattingOrder ||
      updated.autoBowlingChanges ||
      updated.autoImpactPlayer;
    const allAuto =
      updated.autoPlayingXI &&
      updated.autoBattingOrder &&
      updated.autoBowlingChanges &&
      updated.autoImpactPlayer;

    updated.fullAutoMatch = allAuto;
    updated.manualControl = !anyAuto;
    void persistControls(updated);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      <header className="border-b border-white/[0.08] pb-6">
        <p className="text-xs font-semibold tracking-widest text-amber-400">
          Franchise Control & Broadcast Preferences
        </p>
        <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
          Game Settings & Tools
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Configure Manual Control vs. Optional Auto Mode for your franchise and access league scouting tools.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Franchise Control Mode Settings */}
        <section className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-amber-400" />
              <h2 className="font-display text-2xl font-bold text-white">
                Franchise Decision Control Mode
              </h2>
            </div>
            <span className="text-xs font-semibold text-emerald-400">
              {controls.fullAutoMatch
                ? 'Full Auto Mode'
                : controls.manualControl
                  ? 'Manual Control (Default)'
                  : 'Custom Hybrid Control'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={saving}
              onClick={setManualDefault}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                controls.manualControl && !controls.fullAutoMatch
                  ? 'border-amber-400 bg-[#101829]'
                  : 'border-white/[0.08] bg-[#050811] hover:border-white/25'
              }`}
            >
              <p className="text-sm font-bold text-white">Manual Control (Default)</p>
              <p className="mt-1 text-xs text-slate-400">
                You choose every Playing XI, toss call, batting order, next batter on wickets, every bowling over, and Impact Player swap.
              </p>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={setFullAuto}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                controls.fullAutoMatch
                  ? 'border-amber-400 bg-[#101829]'
                  : 'border-white/[0.08] bg-[#050811] hover:border-white/25'
              }`}
            >
              <p className="text-sm font-bold text-white">Full Auto Mode (Optional)</p>
              <p className="mt-1 text-xs text-slate-400">
                Your assistant coach manages matchday selections and simulates matches without pausing for tactical prompts.
              </p>
            </button>
          </div>

          <div className="space-y-2.5 border-t border-white/[0.08] pt-4 text-xs">
            <p className="font-semibold text-white">Granular Optional Auto Overrides</p>
            {(
              [
                ['autoPlayingXI', 'Auto Playing XI Selection (Let AI pick your starting XI)'],
                ['autoBattingOrder', 'Auto Batting Order & Next Batter on Dismissal'],
                ['autoBowlingChanges', 'Auto Bowling Changes Between Overs'],
                ['autoImpactPlayer', 'Auto Impact Player Substitutions']
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#050811] px-4 py-3 text-slate-200 cursor-pointer"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={controls[key]}
                  disabled={saving}
                  onChange={() => toggleSubSetting(key)}
                  className="accent-amber-500"
                />
              </label>
            ))}
          </div>

          {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}
        </section>

        {/* Audio & Scouting Utilities */}
        <section className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">Audio & Broadcast</h2>
            <button
              type="button"
              onClick={toggleSound}
              className="w-full flex items-center justify-between rounded-lg border border-white/[0.1] bg-[#050811] px-4 py-3 text-xs font-semibold text-white hover:bg-white/5 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                {soundEnabled ? (
                  <Volume2 className="h-4 w-4 text-amber-400" />
                ) : (
                  <VolumeX className="h-4 w-4 text-slate-400" />
                )}
                Auction Gavel & Bid Audio Cues
              </span>
              <span className={soundEnabled ? 'text-emerald-400' : 'text-slate-400'}>
                {soundEnabled ? 'Enabled' : 'Muted'}
              </span>
            </button>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-6 space-y-3">
            <h2 className="font-display text-2xl font-bold text-white">League Reference Tools</h2>
            <p className="text-xs text-slate-400">
              {catalogSummary
                ? `Inspect the ${catalogSummary.totalPlayers}-player Mega Auction registry across ${catalogSummary.totalSets} sets, 10 IPL stadium pitch profiles, or run 10-AI auction tests.`
                : 'Inspect the Mega Auction player registry, 10 IPL stadium pitch profiles, or run 10-AI auction tests.'}
            </p>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={onOpenPlayerPool}
                className="w-full flex items-center justify-between rounded-lg border border-white/15 bg-[#050811] px-4 py-3 text-xs font-semibold text-white hover:bg-white/5 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Database className="h-4 w-4 text-amber-400" />
                  {catalogSummary
                    ? `Player Pool & Career Registry (${catalogSummary.totalPlayers} Players)`
                    : 'Player Pool & Career Registry'}
                </span>
                <span className="text-amber-400">Open</span>
              </button>

              <button
                type="button"
                onClick={onOpenVenues}
                className="w-full flex items-center justify-between rounded-lg border border-white/15 bg-[#050811] px-4 py-3 text-xs font-semibold text-white hover:bg-white/5 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-amber-400" />
                  10 Stadiums & Simulated Pitch Conditions
                </span>
                <span className="text-amber-400">Open</span>
              </button>

              <button
                type="button"
                onClick={onOpenSimulator}
                className="w-full flex items-center justify-between rounded-lg border border-white/15 bg-[#050811] px-4 py-3 text-xs font-semibold text-white hover:bg-white/5 cursor-pointer"
              >
                <span>10-AI Mega Auction Simulator Lab</span>
                <span className="text-amber-400">Open</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
