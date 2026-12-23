import { ArrowRight, Download, History, Play, Save, Trash2, Trophy, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type { SavedAuctionMeta, SavedSeasonMeta } from '../../shared/types.ts';
import { formatLakhs } from '../../engine/rules.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';
import { SERVER_DELETE_LOCAL_BACKUP_NOTE } from '../dataSafety.ts';

interface SavedGamesViewProps {
  savedAuctions: SavedAuctionMeta[];
  savedSeasons: SavedSeasonMeta[];
  loading: boolean;
  onStartNewAuction: () => void;
  onResumeAuction: (id: string) => void;
  onDeleteAuction: (id: string) => void | boolean | Promise<void | boolean>;
  onOpenSeason: (id: string) => void;
  onDeleteSeason: (id: string) => void | boolean | Promise<void | boolean>;
  onCreateSeasonFromAuction: (auctionId: string) => void;
  onExportAuction: (id: string, name: string) => Promise<void | boolean>;
  onExportSeason: (id: string, name: string) => Promise<void | boolean>;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  canSaveActiveGame?: boolean;
  savingPortable?: boolean;
  onSavePortableEntry?: (params: {
    auctionId?: string;
    seasonId?: string;
  }) => Promise<void | boolean>;
  onOpenRestoreModal?: () => void;
  onOpenSaveHistory?: () => void;
  onImportBackup: (
    payload: unknown,
    overwrite?: boolean
  ) => Promise<{ ok: boolean; conflict?: boolean; message: string }>;
}

export function SavedGamesView({
  savedAuctions,
  savedSeasons,
  loading,
  onStartNewAuction,
  onResumeAuction,
  onDeleteAuction,
  onOpenSeason,
  onDeleteSeason,
  onCreateSeasonFromAuction,
  onExportAuction,
  onExportSeason,
  onSaveGame,
  canSaveActiveGame = false,
  savingPortable = false,
  onSavePortableEntry,
  onOpenRestoreModal,
  onOpenSaveHistory,
  onImportBackup
}: SavedGamesViewProps) {
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingConflictPayload, setPendingConflictPayload] = useState<unknown | null>(null);
  const [busyBackup, setBusyBackup] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetDeleteConfirm = () => {
    if (deletingKey !== null) return;
    setConfirmDeleteKey(null);
  };

  const handleConfirmDelete = async (
    delKey: string,
    label: string,
    action: () => void | boolean | Promise<void | boolean>
  ) => {
    if (deletingKey !== null) return;
    setBackupNotice(null);
    setDeletingKey(delKey);
    try {
      const outcome = await action();
      if (outcome === false) {
        setBackupNotice({
          type: 'err',
          text: `Unable to delete "${label}". The saved game was not removed.`
        });
        return;
      }
      setConfirmDeleteKey(null);
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text:
          err instanceof Error
            ? `Unable to delete "${label}" (${err.message}).`
            : `Unable to delete "${label}".`
      });
    } finally {
      setDeletingKey(null);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setBackupNotice(null);
    setPendingConflictPayload(null);
    setBusyBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const result = await onImportBackup(parsed, false);
      if (result.ok) {
        setBackupNotice({ type: 'ok', text: result.message });
      } else if (result.conflict) {
        setPendingConflictPayload(parsed);
        setBackupNotice({ type: 'err', text: result.message });
      } else {
        setBackupNotice({ type: 'err', text: result.message });
      }
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text: err instanceof Error ? `Invalid JSON backup file (${err.message}).` : 'Invalid JSON backup file.'
      });
    } finally {
      setBusyBackup(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmOverwrite = async () => {
    if (!pendingConflictPayload) return;
    setBusyBackup(true);
    try {
      const result = await onImportBackup(pendingConflictPayload, true);
      setPendingConflictPayload(null);
      setBackupNotice({ type: result.ok ? 'ok' : 'err', text: result.message });
    } finally {
      setBusyBackup(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-8">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            Career Save Registry & Backup Portability
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-extrabold text-white sm:text-5xl">
            Saved Auctions & Seasons
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Resume any unfinished Mega Auction, inspect completed auction squads, or export/import complete JSON backups across sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canSaveActiveGame && onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}

          {onOpenRestoreModal && (
            <button
              type="button"
              onClick={onOpenRestoreModal}
              className="inline-flex items-center gap-2 rounded-lg border border-sky-400/45 bg-sky-500/15 px-4 py-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25 whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-sky-300" />
              <span>RESTORE GAME</span>
            </button>
          )}

          {onOpenSaveHistory && (
            <button
              type="button"
              onClick={onOpenSaveHistory}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-3.5 py-3 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
            >
              <History className="h-3.5 w-3.5 text-emerald-400" />
              <span>Save History</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            className="hidden"
          />
          <button
            type="button"
            disabled={busyBackup}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B111E] px-4 py-3 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-amber-400" />
            <span>{busyBackup ? 'Importing...' : 'Quick Import JSON'}</span>
          </button>

          <button
            type="button"
            onClick={onStartNewAuction}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Start New Mega Auction
          </button>
        </div>
      </header>

      {backupNotice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            backupNotice.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-100'
          }`}
        >
          <span>{backupNotice.text}</span>
          <div className="flex items-center gap-2">
            {pendingConflictPayload !== null && (
              <button
                type="button"
                disabled={busyBackup}
                onClick={() => void handleConfirmOverwrite()}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Overwrite Existing Save
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setBackupNotice(null);
                setPendingConflictPayload(null);
              }}
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-slate-400">Loading saved games...</p>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          {/* Season Snapshots Column */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden h-fit">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-2xl font-bold text-white">
                  Saved Season Snapshots ({savedSeasons.length})
                </h2>
              </div>
              <span className="text-xs text-slate-400">Auction-derived squads</span>
            </div>

            {savedSeasons.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-3">
                <p>No finalised Season Snapshots yet. Complete a Mega Auction and click Start IPL Tournament to create one.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {savedSeasons.map((s) => {
                  const delKey = `season_${s.id}`;
                  return (
                    <div
                      key={s.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseEmblem code={s.userFranchise} size="md" />
                        <div className="min-w-0">
                          <p className="text-xs text-emerald-400 font-semibold">
                            {s.userFranchise} ·{' '}
                            {s.status === 'TOURNAMENT_ACTIVE'
                              ? `League Active · ${s.completedFixtures}/${s.totalFixtures} Matches`
                              : s.status === 'TOURNAMENT_SETUP_READY'
                                ? 'Tournament Configured'
                                : 'Squads Finalised'}
                          </p>
                          <p className="truncate text-sm font-bold text-white">{s.tournamentName}</p>
                          <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                            Squad {s.userSquadCount} · Purse {formatLakhs(s.userPurseRemainingLakhs)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenSeason(s.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                        >
                          <span>Continue</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onSavePortableEntry
                              ? void onSavePortableEntry({ seasonId: s.id, auctionId: s.sourceAuctionId })
                              : void onExportSeason(s.id, s.tournamentName)
                          }
                          aria-label={`Save portable file for ${s.tournamentName}`}
                          title="Download portable .iplgame.json save file"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>SAVE GAME</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void onExportSeason(s.id, s.tournamentName)}
                          aria-label={`Export ${s.tournamentName} JSON`}
                          title="Download Season JSON backup"
                          className="rounded-lg border border-white/15 bg-[#050811] p-2 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        >
                          <Download className="h-4 w-4" />
                        </button>

                        {confirmDeleteKey === delKey ? (
                          <div className="flex flex-col items-end gap-1.5 max-w-xs">
                            <p className="text-[11px] text-amber-200/90 text-right leading-snug">
                              Are you sure you want to delete this game? {SERVER_DELETE_LOCAL_BACKUP_NOTE}
                            </p>
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={() =>
                                  void handleConfirmDelete(delKey, s.tournamentName, () =>
                                    onDeleteSeason(s.id)
                                  )
                                }
                                className="rounded-lg border border-red-500/40 bg-red-500/20 px-2.5 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/30 disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === delKey ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={resetDeleteConfirm}
                                className="text-xs text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            aria-label={`Delete ${s.tournamentName}`}
                            className="rounded-lg border border-red-500/25 bg-red-500/10 p-2 text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Saved Mega Auctions Column */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden h-fit">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <h2 className="font-display text-2xl font-bold text-white">
                Saved Mega Auctions ({savedAuctions.length})
              </h2>
              <span className="text-xs text-slate-400">Live & completed rooms</span>
            </div>

            {savedAuctions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-3">
                <p>No saved Mega Auctions yet.</p>
                <button
                  type="button"
                  onClick={onStartNewAuction}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  Launch Mega Auction
                </button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {savedAuctions.map((a) => {
                  const delKey = `auction_${a.id}`;
                  const isDone = a.phase === 'COMPLETED';
                  return (
                    <div
                      key={a.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseEmblem code={a.userFranchise} size="md" />
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-semibold ${
                              isDone ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {a.userFranchise} · Mega Auction ·{' '}
                            {a.phase === 'SET_TRANSITION' ? 'Paused Between Sets' : a.phase}
                          </p>
                          <p className="truncate text-sm font-bold text-white">{a.auctionName}</p>
                          <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                            Lot {a.lotNumber}/{a.totalLots} · Squad {a.userSquadCount} · Purse{' '}
                            {formatLakhs(a.userPurseRemainingLakhs)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isDone ? (
                          <button
                            type="button"
                            onClick={() => onCreateSeasonFromAuction(a.id)}
                            className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                          >
                            Review Squads & Tournament
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onResumeAuction(a.id)}
                            className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                          >
                            Resume
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            onSavePortableEntry
                              ? void onSavePortableEntry({ auctionId: a.id })
                              : void onExportAuction(a.id, a.auctionName)
                          }
                          aria-label={`Save portable file for ${a.auctionName}`}
                          title="Download portable .iplgame.json save file"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>SAVE GAME</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void onExportAuction(a.id, a.auctionName)}
                          aria-label={`Export ${a.auctionName} JSON`}
                          title="Download Auction JSON backup"
                          className="rounded-lg border border-white/15 bg-[#050811] p-2 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        >
                          <Download className="h-4 w-4" />
                        </button>

                        {confirmDeleteKey === delKey ? (
                          <div className="flex flex-col items-end gap-1.5 max-w-xs">
                            <p className="text-[11px] text-amber-200/90 text-right leading-snug">
                              Are you sure you want to delete this game? {SERVER_DELETE_LOCAL_BACKUP_NOTE}
                            </p>
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={() =>
                                  void handleConfirmDelete(delKey, a.auctionName, () =>
                                    onDeleteAuction(a.id)
                                  )
                                }
                                className="rounded-lg border border-red-500/40 bg-red-500/20 px-2.5 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/30 disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === delKey ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingKey === delKey}
                                onClick={resetDeleteConfirm}
                                className="text-xs text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            aria-label={`Delete ${a.auctionName}`}
                            className="rounded-lg border border-red-500/25 bg-red-500/10 p-2 text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
