import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileJson,
  FolderOpen,
  History,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  PortableGameSaveFile,
  PortableSavePreview,
  PortableSaveRestoreMode,
  PortableSaveSessionHistoryEntry,
  SavedAuctionMeta,
  SavedSeasonMeta
} from '../../shared/types.ts';
import { formatLakhs } from '../../engine/rules.ts';
import {
  PORTABLE_SAVE_MAX_BYTES,
  formatRelativeSaveTime
} from '../portableSaveClient.ts';

interface SaveGameButtonProps {
  onClick: () => void | boolean | Promise<void | boolean>;
  busy?: boolean;
  label?: string;
  variant?: 'default' | 'primary' | 'compact';
  title?: string;
}

export function SaveGameButton({
  onClick,
  busy = false,
  label = 'SAVE GAME',
  variant = 'default',
  title = 'Download complete portable game save (.iplgame.json) from server'
}: SaveGameButtonProps) {
  const baseClass =
    variant === 'primary'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-4 py-2.5 text-xs font-extrabold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer'
      : variant === 'compact'
        ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer'
        : 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <button
      type="button"
      data-testid="portable-save-game-btn"
      disabled={busy}
      title={title}
      onClick={() => void onClick()}
      className={baseClass}
    >
      <Save className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
      <span>{busy ? 'SAVING...' : label}</span>
    </button>
  );
}

export function RestoreVerificationChecklist({ preview }: { preview: PortableSavePreview }) {
  const vs = preview.verificationSummary;
  if (!vs) return null;

  const hasStandings = Boolean(vs.standingsSummary && vs.standingsSummary.length > 0);
  const completedCount = preview.seasonSummary?.completedMatches ?? 0;
  const totalCount = preview.seasonSummary?.totalMatches ?? 0;
  const formatNrr = (nrr: number) => `${nrr >= 0 ? '+' : ''}${nrr.toFixed(3)}`;

  return (
    <div
      data-testid="restore-verification-checklist"
      className="rounded-xl border border-emerald-400/25 bg-[#050811] p-4 space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
        <div className="flex items-center gap-1.5 text-emerald-300 font-bold">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Restore Verification Checklist</span>
        </div>
        <span className="text-[11px] text-slate-400">Read-only snapshot summary</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[11px]">
        <div className="rounded-lg border border-white/[0.06] bg-[#0B111E] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-slate-400">Auction Status</span>
          <span className="font-mono font-semibold text-white">
            {vs.auctionCompleted === null
              ? 'Not included'
              : vs.auctionCompleted
                ? `Completed (${vs.soldPlayersCount ?? 0} sold)`
                : `In Progress (${vs.soldPlayersCount ?? 0} sold)`}
          </span>
        </div>

        <div className="rounded-lg border border-white/[0.06] bg-[#0B111E] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-slate-400">Owned Players</span>
          <span className="font-mono font-semibold text-white tabular-nums">
            {vs.totalOwnedPlayersCount} across {vs.franchiseSquadCounts.length} teams
          </span>
        </div>

        {preview.seasonSummary && (
          <div className="rounded-lg border border-white/[0.06] bg-[#0B111E] px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-slate-400">Completed Matches</span>
            <span className="font-mono font-semibold text-emerald-300 tabular-nums">
              {completedCount}/{totalCount}
            </span>
          </div>
        )}

        <div className="rounded-lg border border-white/[0.06] bg-[#0B111E] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-slate-400">Orange Cap</span>
          <span className="font-mono font-semibold text-amber-300 truncate">
            {vs.orangeCap
              ? `${vs.orangeCap.playerName} (${vs.orangeCap.teamCode}, ${vs.orangeCap.runs}r)`
              : 'No batting stats yet'}
          </span>
        </div>

        <div className="rounded-lg border border-white/[0.06] bg-[#0B111E] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-slate-400">Purple Cap</span>
          <span className="font-mono font-semibold text-sky-300 truncate">
            {vs.purpleCap
              ? `${vs.purpleCap.playerName} (${vs.purpleCap.teamCode}, ${vs.purpleCap.wickets}w)`
              : 'No bowling stats yet'}
          </span>
        </div>

        {(vs.pendingDecisionType || preview.liveMatchSummary?.pendingDecisionType) && (
          <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-amber-200">Pending Decision</span>
            <span className="font-mono font-bold text-amber-100 truncate">
              {vs.pendingDecisionType ?? preview.liveMatchSummary?.pendingDecisionType}
              {vs.pendingDecisionTeam ? ` (${vs.pendingDecisionTeam})` : ''}
            </span>
          </div>
        )}
      </div>

      {/* Franchise Squad Counts */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold text-slate-300">Franchise Squad Counts</p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
          {vs.franchiseSquadCounts.map((team) => (
            <div
              key={team.code}
              className="flex items-center justify-between rounded border border-white/[0.06] bg-[#0B111E] px-2 py-1 font-mono text-[11px] tabular-nums"
            >
              <span className="text-slate-300">{team.code}</span>
              <span className="font-bold text-white">{team.squadCount}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Standings & NRR */}
      {hasStandings && vs.standingsSummary && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-300">Standings & NRR</p>
          <div className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#0B111E]">
            <table className="w-full text-left font-mono text-[11px] tabular-nums">
              <thead className="border-b border-white/[0.08] text-slate-400">
                <tr>
                  <th className="px-2.5 py-1.5 font-semibold">#</th>
                  <th className="px-2.5 py-1.5 font-semibold">Team</th>
                  <th className="px-2.5 py-1.5 font-semibold text-right">P</th>
                  <th className="px-2.5 py-1.5 font-semibold text-right">Pts</th>
                  <th className="px-2.5 py-1.5 font-semibold text-right">NRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {vs.standingsSummary.map((row, idx) => (
                  <tr key={row.code}>
                    <td className="px-2.5 py-1 text-slate-400">{idx + 1}</td>
                    <td className="px-2.5 py-1 font-bold text-white">{row.code}</td>
                    <td className="px-2.5 py-1 text-right text-slate-300">{row.played}</td>
                    <td className="px-2.5 py-1 text-right font-semibold text-emerald-300">
                      {row.points}
                    </td>
                    <td className="px-2.5 py-1 text-right text-slate-200">{formatNrr(row.nrr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

interface RestoreGameModalProps {
  isOpen: boolean;
  busy: boolean;
  onClose: () => void;
  onPreviewFile: (
    rawSaveJson: string
  ) => Promise<{ preview: PortableSavePreview; normalizedSave?: PortableGameSaveFile }>;
  onConfirmRestore: (payload: {
    rawJson: string;
    savedAt?: string;
    mode: PortableSaveRestoreMode;
    confirmReplace: boolean;
  }) => Promise<void>;
}

const MAX_PRETTY_RAW_FILE_READ_BYTES = 64 * 1024 * 1024;

export function RestoreGameModal({
  isOpen,
  busy,
  onClose,
  onPreviewFile,
  onConfirmRestore
}: RestoreGameModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<PortableSavePreview | null>(null);
  const [pendingRawJson, setPendingRawJson] = useState<string | null>(null);
  const [restoreMode, setRestoreMode] = useState<PortableSaveRestoreMode>('NEW_GAME');
  const [confirmReplaceChecked, setConfirmReplaceChecked] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  if (!isOpen) return null;

  const resetState = () => {
    setSelectedFilename(null);
    setPreview(null);
    setPendingRawJson(null);
    setRestoreMode('NEW_GAME');
    setConfirmReplaceChecked(false);
    setErrorText(null);
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setErrorText(null);
    setPreview(null);
    setPendingRawJson(null);
    setSelectedFilename(file.name);
    setPreviewing(true);
    try {
      if (file.size === 0) {
        throw new Error('The selected file is empty.');
      }
      if (file.size > MAX_PRETTY_RAW_FILE_READ_BYTES) {
        throw new Error(
          `Selected file (${(file.size / (1024 * 1024)).toFixed(1)} MiB) exceeds the 30 MiB maximum upload limit.`
        );
      }

      const text = await file.text();
      let payloadToUpload = text;
      if (file.size > PORTABLE_SAVE_MAX_BYTES) {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(text);
        } catch {
          throw new Error('The selected file is not valid JSON or is truncated.');
        }
        payloadToUpload = JSON.stringify(parsedJson);
        const compactByteLen = new Blob([payloadToUpload]).size;
        if (compactByteLen > PORTABLE_SAVE_MAX_BYTES) {
          throw new Error(
            `Save file (${(compactByteLen / (1024 * 1024)).toFixed(2)} MiB) exceeds the maximum supported upload size of 30 MiB.`
          );
        }
      } else {
        const trimmed = text.trim();
        if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
          throw new Error('The selected file is not a valid JSON save object.');
        }
      }

      const res = await onPreviewFile(payloadToUpload);
      setPreview(res.preview);
      setPendingRawJson(payloadToUpload);
      setRestoreMode('NEW_GAME');
      setConfirmReplaceChecked(false);
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Unable to validate this portable save file.'
      );
    } finally {
      setPreviewing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const hasExistingConflict = Boolean(
    preview?.existingConflict.auctionExists || preview?.existingConflict.seasonExists
  );

  const canSubmit =
    Boolean(preview && pendingRawJson) &&
    !busy &&
    !previewing &&
    (restoreMode === 'NEW_GAME' || (restoreMode === 'REPLACE_EXISTING' && confirmReplaceChecked));

  return (
    <div
      data-testid="restore-game-modal"
      className="fixed inset-0 z-50 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] bg-black/80 backdrop-blur-sm"
    >
      <div className="flex min-h-full items-start justify-center p-2.5 sm:items-center sm:p-4">
        <div className="my-auto flex w-full max-w-2xl min-w-0 flex-col max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] rounded-xl border border-white/15 bg-[#0B111E] overflow-hidden shadow-2xl">
          <div className="flex shrink-0 items-start sm:items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="flex min-w-0 items-start sm:items-center gap-2.5">
              <Upload className="h-5 w-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
                  Restore Game from Portable Save
                </h2>
                <p className="text-xs text-slate-400">
                  Upload any exported <span className="font-mono text-amber-300">.iplgame.json</span>{' '}
                  (or legacy v1 backup JSON) to inspect and restore exact state.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                resetState();
                onClose();
              }}
              className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close restore modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div
            data-testid="restore-modal-body"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] p-4 sm:p-6 space-y-4 sm:space-y-5"
          >
            {/* File Upload Dropzone */}
            <div className="rounded-xl border border-dashed border-amber-400/35 bg-[#050811] p-4 sm:p-5 text-center space-y-3">
              <input
                ref={fileInputRef}
                data-testid="restore-file-input"
                type="file"
                accept=".iplgame.json,.json,application/json"
                onChange={(e) => void handleFilePicked(e.target.files?.[0])}
                className="hidden"
              />
              <FileJson className="mx-auto h-8 w-8 text-amber-400" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white break-all">
                  {selectedFilename ? selectedFilename : 'Choose a Portable Save File'}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Validated against player catalog, SHA-256 checksum, franchise purses & fixture
                  integrity before any write occurs.
                </p>
              </div>
              <button
                type="button"
                disabled={previewing || busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>{previewing ? 'Validating Save File...' : 'Select Save File (.iplgame.json)'}</span>
              </button>
            </div>

            {errorText && (
              <div
                data-testid="restore-error-banner"
                className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-200"
              >
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold text-red-100">Save File Validation Failed</p>
                  <p className="mt-0.5 break-words">{errorText}</p>
                </div>
              </div>
            )}

            {preview && pendingRawJson && (
              <div data-testid="restore-preview-card" className="space-y-4">
                {/* Integrity + Migration Badges */}
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-200">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    {preview.checksumVerified
                      ? 'SHA-256 Integrity Verified'
                      : 'Validated & Migrated Safely'}
                  </span>
                  {preview.migratedFromVersion !== null && (
                    <span className="inline-flex items-center gap-1 rounded border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200">
                      Migrated from v{preview.migratedFromVersion}
                    </span>
                  )}
                </div>

                {preview.migrationNotes.length > 0 && (
                  <div className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
                    {preview.migrationNotes.map((note, idx) => (
                      <p key={idx}>{note}</p>
                    ))}
                  </div>
                )}

                {/* Preview Details */}
                <div className="rounded-xl border border-white/10 bg-[#050811] p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-amber-400">{preview.stageLabel}</p>
                      <h3 className="font-display text-xl sm:text-2xl font-extrabold text-white break-words">
                        {preview.gameName}
                      </h3>
                    </div>
                    <div className="text-left sm:text-right font-mono text-[11px] text-slate-400">
                      <p>Saved {formatRelativeSaveTime(preview.savedAt)}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {preview.auctionSummary && (
                      <div className="min-w-0 rounded-lg border border-white/[0.06] bg-[#0B111E] p-3 space-y-1">
                        <p className="text-[11px] font-semibold text-slate-400">Auction State</p>
                        <p className="font-bold text-white truncate">
                          {preview.auctionSummary.auctionName} ({preview.auctionSummary.userFranchise})
                        </p>
                        <p className="font-mono text-[11px] text-amber-300 tabular-nums break-words">
                          Phase: {preview.auctionSummary.phase} · Lot {preview.auctionSummary.lotNumber}/
                          {preview.auctionSummary.totalLots}
                          {preview.auctionSummary.currentSet
                            ? ` · ${preview.auctionSummary.currentSet}`
                            : ''}
                        </p>
                      </div>
                    )}

                    {preview.seasonSummary && (
                      <div className="min-w-0 rounded-lg border border-white/[0.06] bg-[#0B111E] p-3 space-y-1">
                        <p className="text-[11px] font-semibold text-slate-400">Tournament Season</p>
                        <p className="font-bold text-white truncate">
                          {preview.seasonSummary.tournamentName} ({preview.seasonSummary.userFranchise})
                        </p>
                        <p className="font-mono text-[11px] text-emerald-300 tabular-nums break-words">
                          {preview.seasonSummary.completedMatches}/
                          {preview.seasonSummary.totalMatches} Matches ·{' '}
                          {preview.seasonSummary.champion
                            ? `Champion: ${preview.seasonSummary.champion}`
                            : preview.seasonSummary.tournamentStage}
                        </p>
                      </div>
                    )}
                  </div>

                  {preview.liveMatchSummary && (
                    <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-amber-300">
                          Match #{preview.liveMatchSummary.matchNumber} · {preview.liveMatchSummary.title}
                        </p>
                        <p className="font-mono text-xs font-bold text-white">
                          {preview.liveMatchSummary.scoreLine} · {preview.liveMatchSummary.phase}
                        </p>
                      </div>
                      {preview.liveMatchSummary.pendingDecisionType && (
                        <span className="rounded border border-amber-400/50 bg-[#050811] px-2 py-1 font-mono text-[10px] font-bold text-amber-200">
                          Awaiting: {preview.liveMatchSummary.pendingDecisionType}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <RestoreVerificationChecklist preview={preview} />

                {/* Existing Game Conflict Notice */}
                {hasExistingConflict && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-100 space-y-1">
                    <p className="font-bold text-amber-300">
                      Matching Game Already Exists on Server
                    </p>
                    <p>
                      {preview.existingConflict.existingSeasonName
                        ? `Season "${preview.existingConflict.existingSeasonName}" `
                        : ''}
                      {preview.existingConflict.existingAuctionName
                        ? `Auction "${preview.existingConflict.existingAuctionName}" `
                        : ''}
                      shares the same internal ID. Choose "Restore as New Game" (recommended) to keep
                      both independent, or confirm replacement below.
                    </p>
                  </div>
                )}

                {/* Restore Mode Selection */}
                <div className="space-y-2.5 text-xs">
                  <p className="font-semibold text-slate-300">Choose Restore Option</p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreMode('NEW_GAME');
                        setConfirmReplaceChecked(false);
                      }}
                      className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                        restoreMode === 'NEW_GAME'
                          ? 'border-emerald-400 bg-emerald-500/10'
                          : 'border-white/10 bg-[#050811] hover:border-white/25'
                      }`}
                    >
                      <p className="font-bold text-white">Option A: Restore as New Game</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Assigns fresh independent IDs. Existing server games remain untouched.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRestoreMode('REPLACE_EXISTING')}
                      className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                        restoreMode === 'REPLACE_EXISTING'
                          ? 'border-amber-400 bg-amber-500/10'
                          : 'border-white/10 bg-[#050811] hover:border-white/25'
                      }`}
                    >
                      <p className="font-bold text-white">Option B: Replace Existing Game</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Overwrites any existing game on the server with the same original save ID.
                      </p>
                    </button>
                  </div>

                  {restoreMode === 'REPLACE_EXISTING' && (
                    <label className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmReplaceChecked}
                        onChange={(e) => setConfirmReplaceChecked(e.target.checked)}
                        className="mt-0.5 shrink-0 accent-amber-400"
                      />
                      <span className="text-[11px] text-amber-100">
                        I confirm overwriting the matching saved auction/season on the server (other
                        games and exported save files are unaffected).
                      </span>
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 sm:gap-3 border-t border-white/10 px-4 py-3 sm:px-6 sm:py-4 bg-[#070B14]">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                resetState();
                onClose();
              }}
              className="rounded-lg border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/10 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="confirm-restore-btn"
              disabled={!canSubmit}
              onClick={() => {
                if (!pendingRawJson) return;
                void onConfirmRestore({
                  rawJson: pendingRawJson,
                  savedAt: preview?.savedAt,
                  mode: restoreMode,
                  confirmReplace: confirmReplaceChecked
                });
              }}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>
                {busy
                  ? 'Restoring Game...'
                  : restoreMode === 'NEW_GAME'
                    ? 'Restore as New Game & Resume'
                    : 'Overwrite & Restore Game'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface NewGameModalProps {
  isOpen: boolean;
  savedAuctions: SavedAuctionMeta[];
  savedSeasons: SavedSeasonMeta[];
  onClose: () => void;
  onStartFresh: () => void;
  onOpenRestoreModal: () => void;
  onDeleteAuction: (id: string) => Promise<boolean | void>;
  onDeleteSeason: (id: string) => Promise<boolean | void>;
}

export function NewGameModal({
  isOpen,
  savedAuctions,
  savedSeasons,
  onClose,
  onStartFresh,
  onOpenRestoreModal,
  onDeleteAuction,
  onDeleteSeason
}: NewGameModalProps) {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showDeleteSection, setShowDeleteSection] = useState(false);

  const handleConfirmDelete = async (
    key: string,
    label: string,
    action: () => Promise<boolean | void>
  ) => {
    if (deletingKey !== null) return;
    setDeleteError(null);
    setDeletingKey(key);
    try {
      const ok = await action();
      if (ok === false) {
        setDeleteError(`Unable to delete "${label}". The saved game was not removed.`);
        return;
      }
      setConfirmKey(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? `Unable to delete "${label}" (${err.message}).`
          : `Unable to delete "${label}".`
      );
    } finally {
      setDeletingKey(null);
    }
  };

  if (!isOpen) return null;

  const totalSaved = savedAuctions.length + savedSeasons.length;

  return (
    <div
      data-testid="new-game-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0B111E] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold tracking-widest text-amber-400">
              NEW GAME & SAVE MANAGEMENT
            </p>
            <h2 className="font-display text-2xl font-bold text-white">
              Start Fresh, Restore Save, or Manage Existing Games
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close new game modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-6 space-y-4">
          {/* Choice 1: Completely Fresh Game */}
          <button
            type="button"
            data-testid="new-game-fresh-btn"
            onClick={() => {
              onClose();
              onStartFresh();
            }}
            className="w-full flex items-center justify-between gap-4 rounded-xl border border-amber-400/45 bg-amber-500/10 p-4 text-left hover:bg-amber-500/15 transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3">
              <Play className="h-5 w-5 text-amber-400 fill-current shrink-0 mt-0.5" />
              <div>
                <p className="font-display text-xl font-bold text-white">
                  1. Start a Completely Fresh Game
                </p>
                <p className="mt-0.5 text-xs text-slate-300">
                  Launch a brand-new Mega Auction with new IDs. All {totalSaved} existing saved game(s)
                  and previously downloaded save files remain completely safe.
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 shrink-0">
              Start Fresh
            </span>
          </button>

          {/* Choice 2: Restore from Save File */}
          <button
            type="button"
            data-testid="new-game-restore-btn"
            onClick={() => {
              onClose();
              onOpenRestoreModal();
            }}
            className="w-full flex items-center justify-between gap-4 rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-4 text-left hover:bg-emerald-500/15 transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3">
              <Upload className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-display text-xl font-bold text-white">
                  2. Restore from an Existing Save File
                </p>
                <p className="mt-0.5 text-xs text-slate-300">
                  Upload any downloaded <span className="font-mono text-emerald-300">.iplgame.json</span>{' '}
                  file to continue from its exact auction, tournament, or live match state.
                </p>
              </div>
            </div>
            <span className="rounded-lg border border-emerald-400/50 bg-[#050811] px-3.5 py-2 text-xs font-bold text-emerald-200 shrink-0">
              Upload Save
            </span>
          </button>

          {/* Choice 3: Delete an Existing Saved Game */}
          <div className="rounded-xl border border-white/10 bg-[#050811] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDeleteSection((v) => !v)}
              className="w-full flex items-center justify-between gap-4 p-4 text-left hover:bg-white/[0.03] cursor-pointer"
            >
              <div className="flex items-start gap-3">
                <Trash2 className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-display text-xl font-bold text-white">
                    3. Delete an Existing Saved Game ({totalSaved})
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Select a specific saved auction or season to delete from server storage. Other
                    saves and exported files are never deleted.
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-slate-300 shrink-0">
                {showDeleteSection ? 'Hide List' : 'Manage'}
              </span>
            </button>

            {showDeleteSection && (
              <div className="border-t border-white/[0.08] p-4 space-y-3 text-xs">
                {deleteError && (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                    {deleteError}
                  </div>
                )}
                {totalSaved === 0 ? (
                  <p className="text-slate-400 text-center py-2">No saved games on the server.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {savedSeasons.map((s) => {
                      const key = `season_${s.id}`;
                      return (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0B111E] px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-emerald-300 truncate">
                              Season: {s.tournamentName} ({s.userFranchise})
                            </p>
                            <p className="text-[11px] font-mono text-slate-400">
                              {s.completedFixtures}/{s.totalFixtures} Matches · Purse{' '}
                              {formatLakhs(s.userPurseRemainingLakhs)}
                            </p>
                          </div>
                          {confirmKey === key ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={deletingKey === key}
                                onClick={() =>
                                  void handleConfirmDelete(key, s.tournamentName, () =>
                                    onDeleteSeason(s.id)
                                  )
                                }
                                className="rounded bg-red-500 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === key ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingKey === key}
                                onClick={() => setConfirmKey(null)}
                                className="px-1.5 text-[11px] text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmKey(key)}
                              className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-500/20 shrink-0 cursor-pointer"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {savedAuctions.map((a) => {
                      const key = `auction_${a.id}`;
                      return (
                        <div
                          key={a.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0B111E] px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-amber-300 truncate">
                              Auction: {a.auctionName} ({a.userFranchise})
                            </p>
                            <p className="text-[11px] font-mono text-slate-400">
                              {a.phase} · Lot {a.lotNumber}/{a.totalLots} · Purse{' '}
                              {formatLakhs(a.userPurseRemainingLakhs)}
                            </p>
                          </div>
                          {confirmKey === key ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={deletingKey === key}
                                onClick={() =>
                                  void handleConfirmDelete(key, a.auctionName, () =>
                                    onDeleteAuction(a.id)
                                  )
                                }
                                className="rounded bg-red-500 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === key ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingKey === key}
                                onClick={() => setConfirmKey(null)}
                                className="px-1.5 text-[11px] text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmKey(key)}
                              className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-500/20 shrink-0 cursor-pointer"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface SaveHistoryModalProps {
  isOpen: boolean;
  history: PortableSaveSessionHistoryEntry[];
  hasActiveGame: boolean;
  isDirtySinceLastSave: boolean;
  lastSavedAt: string | null;
  lastSavedFilename: string | null;
  onClose: () => void;
  onTriggerSaveNow: () => Promise<void | boolean>;
  onRedownloadEntry: (entry: PortableSaveSessionHistoryEntry) => void;
}

export function SaveHistoryModal({
  isOpen,
  history,
  hasActiveGame,
  isDirtySinceLastSave,
  lastSavedAt,
  lastSavedFilename,
  onClose,
  onTriggerSaveNow,
  onRedownloadEntry
}: SaveHistoryModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0B111E] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <History className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Portable Save Status & Session History
              </h2>
              <p className="text-xs text-slate-400">
                Session-only export checkpoints. Keep downloaded{' '}
                <span className="font-mono text-emerald-300">.iplgame.json</span> files on your
                device for permanent recovery.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close save history modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-6 space-y-5 text-xs">
          {/* Current Status Strip */}
          <div className="rounded-xl border border-white/10 bg-[#050811] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {lastSavedAt && !isDirtySinceLastSave ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Clock className="h-4 w-4 text-amber-400" />
                )}
                <span className="font-bold text-white">
                  {!hasActiveGame
                    ? 'No active game loaded'
                    : lastSavedAt && !isDirtySinceLastSave
                      ? 'Up to Date — Last Save File Matches Current Progress'
                      : lastSavedAt
                        ? 'Unsaved Changes Since Last Exported File'
                        : 'Not Yet Exported in This Session'}
                </span>
              </div>
              {lastSavedAt && (
                <p className="text-slate-400">
                  Last exported {formatRelativeSaveTime(lastSavedAt)}
                  {lastSavedFilename ? ` · ${lastSavedFilename}` : ''}
                </p>
              )}
            </div>

            {hasActiveGame && (
              <SaveGameButton
                variant="primary"
                onClick={() => void onTriggerSaveNow()}
                label="SAVE GAME NOW"
              />
            )}
          </div>

          {/* Session Checkpoints List */}
          <div className="space-y-2.5">
            <p className="font-semibold text-slate-300">
              Recent Save Checkpoints This Session ({history.length})
            </p>
            {history.length === 0 ? (
              <p className="rounded-lg border border-white/[0.06] bg-[#050811] p-5 text-center text-slate-400">
                No portable save files generated in this browser session yet. Click SAVE GAME from any
                screen to download a complete snapshot.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-[#050811] overflow-hidden">
                {history.map((entry) => (
                  <div
                    key={entry.saveId}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{entry.gameName}</p>
                      <p className="text-[11px] text-amber-300">{entry.stageLabel}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-400 truncate">
                        {formatRelativeSaveTime(entry.savedAt)} · {entry.filename}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRedownloadEntry(entry)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-3 py-2 text-[11px] font-semibold text-slate-200 hover:bg-white/10 shrink-0 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Download Again</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
