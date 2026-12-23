import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Copy,
  GripVertical,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { IPL_VENUES, VENUE_BY_ID } from '../../data/venues.ts';
import {
  getBattingPositionLabel,
  getPlayerBattingRating,
  getPlayerBowlingRating,
  isEligibleBowler,
  isEligibleWicketkeeper,
  isPlayerImpactEligible,
  isSpecialistWicketkeeper,
  selectDefaultWicketkeeper,
  validateTeamMatchSelection
} from '../../engine/matchPrepEngine.ts';
import { formatLakhs } from '../../engine/rules.ts';
import type {
  FranchiseCode,
  PlayingRole,
  SeasonSnapshot,
  TeamMatchSelection,
  TournamentFixture,
  TournamentPlayerRecord
} from '../../shared/types.ts';
import { getSummaryFormatStats } from '../../shared/playerProfileUtils.ts';
import { FranchiseEmblem } from './FranchiseEmblem.tsx';
import { SaveGameButton } from './PortableSaveModals.tsx';

interface PlayingXISelectionViewProps {
  season: SeasonSnapshot;
  fixture: TournamentFixture;
  editingFranchiseCode?: FranchiseCode | null;
  previousSelectionAvailable: boolean;
  busy: boolean;
  onSaveDraft: (selection: TeamMatchSelection, franchiseCode: FranchiseCode) => Promise<void>;
  onConfirmSelection: (selection: TeamMatchSelection, franchiseCode: FranchiseCode) => Promise<void>;
  onReusePrevious: (franchiseCode: FranchiseCode) => Promise<void>;
  onAutoSuggest: (franchiseCode: FranchiseCode) => Promise<void>;
  onBackToCalendar: () => void;
  onProceedToToss: () => void;
  onSaveGame?: () => void | boolean | Promise<void | boolean>;
  savingPortable?: boolean;
}

type RoleFilter =
  | 'ALL'
  | 'Batter'
  | 'Wicketkeeper Batter'
  | 'All-rounder'
  | 'Bowler';

function shortRole(role: PlayingRole): string {
  switch (role) {
    case 'Wicketkeeper Batter':
      return 'WK-BAT';
    case 'Batting All-rounder':
      return 'BAT-AR';
    case 'Bowling All-rounder':
      return 'BOWL-AR';
    case 'Fast Bowler':
      return 'PACE';
    case 'Spin Bowler':
      return 'SPIN';
    default:
      return 'BAT';
  }
}

function formatCareerSummary(p: TournamentPlayerRecord): string {
  const s = getSummaryFormatStats(p.careerStats, p.formatStats);
  const parts: string[] = [];
  if (s.sourceFormat === 'IPL') parts.push('IPL');
  else if (s.sourceFormat === 'T20') parts.push('T20I');
  if (s.matches !== null) parts.push(`${s.matches}M`);
  if (s.runs !== null && (s.wickets === null || p.role === 'Batter' || p.role === 'Wicketkeeper Batter' || p.role === 'Batting All-rounder')) {
    parts.push(`${s.runs}R`);
    if (s.strikeRate !== null) parts.push(`SR ${s.strikeRate.toFixed(1)}`);
  }
  if (s.wickets !== null && (p.role === 'Fast Bowler' || p.role === 'Spin Bowler' || p.role === 'Bowling All-rounder' || p.role === 'Batting All-rounder')) {
    parts.push(`${s.wickets}W`);
    if (s.economy !== null) parts.push(`Ec ${s.economy.toFixed(2)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Catalog Profile';
}

function formatSeasonSummary(p: TournamentPlayerRecord): string {
  const st = p.seasonStats;
  if (st.matches === 0) return 'Season Debut';
  const bits = [`${st.matches}M`];
  if (st.runs > 0) bits.push(`${st.runs}R`);
  if (st.wickets > 0) bits.push(`${st.wickets}W`);
  return bits.join(' · ');
}

function syncDraftWithSquad(
  raw: TeamMatchSelection,
  squad: TournamentPlayerRecord[],
  impactEnabled: boolean
): TeamMatchSelection {
  const byId = new Map(squad.map((p) => [p.playerId, p]));
  const xi = raw.playingXIIds.filter((id) => byId.get(id)?.isAvailable);
  const xiSet = new Set(xi);

  const battingOrderIds = raw.battingOrderIds.filter((id) => xiSet.has(id));
  for (const id of xi) {
    if (!battingOrderIds.includes(id)) battingOrderIds.push(id);
  }

  let preferredBowlerIds = raw.preferredBowlerIds.filter((id) => {
    const p = byId.get(id);
    return Boolean(p && xiSet.has(id) && isEligibleBowler(p));
  });
  // Auto-populate eligible bowlers when reaching valid bowling options if user didn't pick manually yet
  if (preferredBowlerIds.length === 0) {
    preferredBowlerIds = xi.filter((id) => {
      const p = byId.get(id);
      return Boolean(p && isEligibleBowler(p));
    });
  }

  let captainId = xiSet.has(raw.captainId) ? raw.captainId : '';
  if (!captainId && xi.length > 0) {
    const taggedCap = xi.find((id) => byId.get(id)?.tacticalTags.includes('Captaincy'));
    if (taggedCap) captainId = taggedCap;
  }

  const viceCaptainId =
    xiSet.has(raw.viceCaptainId) && raw.viceCaptainId !== captainId ? raw.viceCaptainId : '';

  const xiPlayers = xi
    .map((id) => byId.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const curWk = xiSet.has(raw.wicketkeeperId) ? byId.get(raw.wicketkeeperId) : undefined;
  let wicketkeeperId = curWk && isEligibleWicketkeeper(curWk) ? curWk.playerId : '';
  if (!wicketkeeperId) {
    wicketkeeperId = selectDefaultWicketkeeper(xiPlayers)?.playerId ?? '';
  }

  const substituteBenchIds = squad
    .filter((p) => p.isAvailable && !xiSet.has(p.playerId))
    .map((p) => p.playerId);
  const benchSet = new Set(substituteBenchIds);

  const impactPlayerCandidateIds = impactEnabled
    ? raw.impactPlayerCandidateIds.filter((id) => benchSet.has(id)).slice(0, 5)
    : [];

  const primaryImpactPlayerId =
    impactEnabled && raw.primaryImpactPlayerId && impactPlayerCandidateIds.includes(raw.primaryImpactPlayerId)
      ? raw.primaryImpactPlayerId
      : null;

  return {
    ...raw,
    playingXIIds: xi,
    battingOrderIds,
    preferredBowlerIds,
    captainId,
    viceCaptainId,
    wicketkeeperId,
    substituteBenchIds,
    impactPlayerCandidateIds,
    primaryImpactPlayerId
  };
}

export function PlayingXISelectionView({
  season,
  fixture,
  editingFranchiseCode = null,
  previousSelectionAvailable,
  busy,
  onSaveDraft,
  onConfirmSelection,
  onReusePrevious,
  onAutoSuggest,
  onBackToCalendar,
  onProceedToToss,
  onSaveGame,
  savingPortable = false
}: PlayingXISelectionViewProps) {
  const prep = fixture.preparation;
  const activeControlledCode =
    prep?.controlMode === 'AI_SIMULATE_BOTH'
      ? null
      : prep?.controlledFranchise ??
        (fixture.homeFranchise === season.userFranchise
          ? fixture.homeFranchise
          : fixture.awayFranchise === season.userFranchise
            ? fixture.awayFranchise
            : null);

  const userIsHome = activeControlledCode === fixture.homeFranchise;
  const userIsAway = activeControlledCode === fixture.awayFranchise;

  // Determine which team is currently being edited:
  // 1) Explicit editingFranchiseCode passed from prompt
  // 2) Single unconfirmed side (survives page reload / portable restore)
  // 3) User's controlled franchise in this fixture
  const resolvedTargetCode: FranchiseCode = (() => {
    if (
      editingFranchiseCode &&
      (editingFranchiseCode === fixture.homeFranchise ||
        editingFranchiseCode === fixture.awayFranchise)
    ) {
      return editingFranchiseCode;
    }
    if (prep) {
      if (!prep.homeSelection.isConfirmed && prep.awaySelection.isConfirmed) {
        return fixture.homeFranchise;
      }
      if (!prep.awaySelection.isConfirmed && prep.homeSelection.isConfirmed) {
        return fixture.awayFranchise;
      }
    }
    return activeControlledCode ?? fixture.homeFranchise;
  })();

  const editingIsHome = resolvedTargetCode === fixture.homeFranchise;
  const isEditingUserSide = activeControlledCode !== null && resolvedTargetCode === activeControlledCode;
  const isEditingOpponent = activeControlledCode !== null && resolvedTargetCode !== activeControlledCode;

  const userTeam = season.franchises[resolvedTargetCode];
  const oppCode = editingIsHome ? fixture.awayFranchise : fixture.homeFranchise;
  const oppTeam = season.franchises[oppCode];
  const venue = VENUE_BY_ID[fixture.venueId] ?? IPL_VENUES[0];
  const effectiveControlSettings =
    prep?.controlSettingsOverride ?? season.tournamentConfig.controlSettings;

  const serverUserSelection = useMemo(() => {
    if (!prep) return null;
    return editingIsHome ? prep.homeSelection : prep.awaySelection;
  }, [prep, editingIsHome]);

  const hasPreviousForEditedTeam = useMemo(() => {
    const currentIdx = season.fixtures.findIndex((f) => f.id === fixture.id);
    const found = season.fixtures.some((f, idx) => {
      if (f.id === fixture.id || f.status !== 'COMPLETED') return false;
      if (currentIdx !== -1 && idx >= currentIdx) return false;
      const sel =
        f.homeFranchise === userTeam.code
          ? f.preparation?.homeSelection
          : f.awayFranchise === userTeam.code
            ? f.preparation?.awaySelection
            : null;
      return Boolean(sel?.isConfirmed);
    });
    return found || (isEditingUserSide && previousSelectionAvailable);
  }, [season.fixtures, fixture.id, userTeam.code, isEditingUserSide, previousSelectionAvailable]);

  const [draft, setDraft] = useState<TeamMatchSelection>(() =>
    serverUserSelection
      ? syncDraftWithSquad(
          serverUserSelection,
          userTeam.squad,
          season.tournamentConfig.impactPlayerEnabled
        )
      : {
          franchiseCode: userTeam.code,
          isHuman: isEditingUserSide,
          playingXIIds: [],
          captainId: '',
          viceCaptainId: '',
          wicketkeeperId: '',
          battingOrderIds: [],
          preferredBowlerIds: [],
          substituteBenchIds: userTeam.squad.filter((p) => p.isAvailable).map((p) => p.playerId),
          impactPlayerCandidateIds: [],
          primaryImpactPlayerId: null,
          isConfirmed: false
        }
  );

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [draggedBatId, setDraggedBatId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [manualWkSelected, setManualWkSelected] = useState(false);

  // Sync local draft whenever server updates selection (e.g. Reuse Previous / Auto-Suggest / Reload)
  useEffect(() => {
    if (!serverUserSelection) return;
    setManualWkSelected(false);
    setDraft(
      syncDraftWithSquad(
        serverUserSelection,
        userTeam.squad,
        season.tournamentConfig.impactPlayerEnabled
      )
    );
  }, [serverUserSelection, userTeam.squad, season.tournamentConfig.impactPlayerEnabled]);

  const squadMap = useMemo(
    () => new Map(userTeam.squad.map((p) => [p.playerId, p])),
    [userTeam.squad]
  );

  const validation = useMemo(
    () => validateTeamMatchSelection(draft, userTeam, season.tournamentConfig),
    [draft, userTeam, season.tournamentConfig]
  );

  const filteredSquad = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...userTeam.squad]
      .sort((a, b) => {
        const aIn = draft.playingXIIds.includes(a.playerId) ? 1 : 0;
        const bIn = draft.playingXIIds.includes(b.playerId) ? 1 : 0;
        if (aIn !== bIn) return bIn - aIn;
        return b.purchasePriceLakhs - a.purchasePriceLakhs;
      })
      .filter((p) => {
        if (roleFilter === 'Batter' && p.role !== 'Batter') return false;
        if (roleFilter === 'Wicketkeeper Batter' && p.role !== 'Wicketkeeper Batter') return false;
        if (
          roleFilter === 'All-rounder' &&
          p.role !== 'Batting All-rounder' &&
          p.role !== 'Bowling All-rounder'
        ) {
          return false;
        }
        if (roleFilter === 'Bowler' && p.role !== 'Fast Bowler' && p.role !== 'Spin Bowler') {
          return false;
        }
        if (q.length > 0) {
          const text = `${p.name} ${p.nationality} ${p.role} ${p.battingStyle} ${p.bowlingStyle}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });
  }, [userTeam.squad, draft.playingXIIds, roleFilter, searchQuery]);

  // Notice for AI vs AI spectator fixtures when neither side was explicitly opened for manual editing
  const hasUnconfirmedSide = Boolean(
    prep && (!prep.homeSelection.isConfirmed || !prep.awaySelection.isConfirmed)
  );
  if (!userIsHome && !userIsAway && prep && !editingFranchiseCode && !hasUnconfirmedSide) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 space-y-6">
        <div className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-8 space-y-4 text-center">
          <p className="text-xs font-semibold tracking-widest text-amber-400">
            AI vs AI Match #{fixture.matchNumber} · {fixture.homeFranchise} vs {fixture.awayFranchise}
          </p>
          <h1 className="font-display text-4xl font-extrabold text-white">
            Both AI Franchises Confirmed Playing XIs
          </h1>
          <p className="text-sm text-slate-300">
            {FRANCHISE_BY_CODE[fixture.homeFranchise].name} and{' '}
            {FRANCHISE_BY_CODE[fixture.awayFranchise].name} have already selected their match-day
            lineups based on venue pitch ratings and team philosophy.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onProceedToToss}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-xs font-extrabold text-slate-950 cursor-pointer"
            >
              <span>Proceed to Toss Simulator</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onBackToCalendar}
              className="rounded-lg border border-white/15 bg-[#050811] px-5 py-3 text-xs font-semibold text-white cursor-pointer"
            >
              Back to Fixtures
            </button>
            {onSaveGame && (
              <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
            )}
          </div>
        </div>
      </div>
    );
  }

  const xiSet = new Set(draft.playingXIIds);
  const xiPlayers = draft.battingOrderIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const benchPlayers = draft.substituteBenchIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));

  const togglePlayerInXI = (player: TournamentPlayerRecord) => {
    if (!player.isAvailable) return;
    setStatusNotice(null);

    if (xiSet.has(player.playerId)) {
      if (draft.wicketkeeperId === player.playerId) {
        setManualWkSelected(false);
      }
      const nextXI = draft.playingXIIds.filter((id) => id !== player.playerId);
      setDraft((prev) =>
        syncDraftWithSquad(
          {
            ...prev,
            playingXIIds: nextXI,
            battingOrderIds: prev.battingOrderIds.filter((id) => id !== player.playerId),
            preferredBowlerIds: prev.preferredBowlerIds.filter((id) => id !== player.playerId),
            isConfirmed: false
          },
          userTeam.squad,
          season.tournamentConfig.impactPlayerEnabled
        )
      );
      return;
    }

    if (draft.playingXIIds.length >= 11) {
      setStatusNotice('Playing XI already has 11 players. Deselect a player first to swap.');
      return;
    }

    const nextXI = [...draft.playingXIIds, player.playerId];
    setDraft((prev) => {
      const currentWkPlayer = prev.wicketkeeperId ? squadMap.get(prev.wicketkeeperId) : undefined;
      const shouldPromoteDesignatedWk =
        !manualWkSelected &&
        isSpecialistWicketkeeper(player) &&
        (!currentWkPlayer || !isSpecialistWicketkeeper(currentWkPlayer));

      return syncDraftWithSquad(
        {
          ...prev,
          playingXIIds: nextXI,
          wicketkeeperId: shouldPromoteDesignatedWk ? '' : prev.wicketkeeperId,
          battingOrderIds: [...prev.battingOrderIds, player.playerId],
          preferredBowlerIds: isEligibleBowler(player)
            ? [...prev.preferredBowlerIds, player.playerId]
            : prev.preferredBowlerIds,
          impactPlayerCandidateIds: prev.impactPlayerCandidateIds.filter(
            (id) => id !== player.playerId
          ),
          primaryImpactPlayerId:
            prev.primaryImpactPlayerId === player.playerId ? null : prev.primaryImpactPlayerId,
          isConfirmed: false
        },
        userTeam.squad,
        season.tournamentConfig.impactPlayerEnabled
      );
    });
  };

  const moveBattingOrder = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.battingOrderIds.length) return;
    setDraft((prev) => {
      const next = [...prev.battingOrderIds];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, battingOrderIds: next, isConfirmed: false };
    });
  };

  const dropBattingOrderOn = (targetId: string) => {
    if (!draggedBatId || draggedBatId === targetId) return;
    setDraft((prev) => {
      const fromIdx = prev.battingOrderIds.indexOf(draggedBatId);
      const toIdx = prev.battingOrderIds.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev.battingOrderIds];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, battingOrderIds: next, isConfirmed: false };
    });
    setDraggedBatId(null);
  };

  const togglePreferredBowler = (playerId: string) => {
    setDraft((prev) => {
      const exists = prev.preferredBowlerIds.includes(playerId);
      const next = exists
        ? prev.preferredBowlerIds.filter((id) => id !== playerId)
        : [...prev.preferredBowlerIds, playerId];
      return { ...prev, preferredBowlerIds: next, isConfirmed: false };
    });
  };

  const movePreferredBowler = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.preferredBowlerIds.length) return;
    setDraft((prev) => {
      const next = [...prev.preferredBowlerIds];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, preferredBowlerIds: next, isConfirmed: false };
    });
  };

  const toggleImpactCandidate = (playerId: string) => {
    setDraft((prev) => {
      const exists = prev.impactPlayerCandidateIds.includes(playerId);
      if (exists) {
        return {
          ...prev,
          impactPlayerCandidateIds: prev.impactPlayerCandidateIds.filter((id) => id !== playerId),
          primaryImpactPlayerId:
            prev.primaryImpactPlayerId === playerId ? null : prev.primaryImpactPlayerId,
          isConfirmed: false
        };
      }
      if (prev.impactPlayerCandidateIds.length >= 5) {
        setStatusNotice('Maximum 5 Impact Player candidates allowed.');
        return prev;
      }
      const nextCandidates = [...prev.impactPlayerCandidateIds, playerId];
      const p = squadMap.get(playerId);
      const elig = p
        ? isPlayerImpactEligible(p, validation.metrics.overseasCount, season.tournamentConfig)
            .eligible
        : false;
      return {
        ...prev,
        impactPlayerCandidateIds: nextCandidates,
        primaryImpactPlayerId:
          prev.primaryImpactPlayerId ?? (elig ? playerId : null),
        isConfirmed: false
      };
    });
  };

  const handleClearXI = () => {
    setManualWkSelected(false);
    setStatusNotice(`Playing XI cleared. Select 11 players for ${userTeam.code}.`);
    setDraft({
      franchiseCode: userTeam.code,
      isHuman: isEditingUserSide,
      playingXIIds: [],
      captainId: '',
      viceCaptainId: '',
      wicketkeeperId: '',
      battingOrderIds: [],
      preferredBowlerIds: [],
      substituteBenchIds: userTeam.squad.filter((p) => p.isAvailable).map((p) => p.playerId),
      impactPlayerCandidateIds: [],
      primaryImpactPlayerId: null,
      isConfirmed: false
    });
  };

  const eligibleBowlersInXI = xiPlayers.filter((p) => isEligibleBowler(p));
  const preferredBowlerSet = new Set(draft.preferredBowlerIds);
  const orderedPrefBowlers = draft.preferredBowlerIds
    .map((id) => squadMap.get(id))
    .filter((p): p is TournamentPlayerRecord => Boolean(p));
  const otherBowlersInXI = eligibleBowlersInXI.filter((p) => !preferredBowlerSet.has(p.playerId));

  const controlModeText = isEditingOpponent
    ? `Editing Opponent XI (${userTeam.code})`
    : !isEditingUserSide
      ? `Editing ${userTeam.code} XI`
      : effectiveControlSettings.fullAutoMatch
        ? `Full Auto Mode (${userTeam.code})`
        : effectiveControlSettings.autoPlayingXI
          ? `Auto Playing XI Suggested (${userTeam.code})`
          : `Manual Control Active (${userTeam.code})`;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      {/* Match Preparation Header */}
      <header className="flex flex-col gap-5 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold tracking-widest text-amber-400">
              MATCH #{fixture.matchNumber} · MATCHDAY {fixture.matchday} · {fixture.scheduledDate}
            </span>
            <span className="text-slate-500">·</span>
            <span className="font-medium text-emerald-400">{controlModeText}</span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <FranchiseEmblem code={fixture.homeFranchise} size="md" />
              <h1 className="font-display text-3xl font-extrabold text-white sm:text-4xl">
                {fixture.homeFranchise} vs {fixture.awayFranchise}
              </h1>
              <FranchiseEmblem code={fixture.awayFranchise} size="md" />
            </div>
          </div>

          <p className="text-xs text-slate-400">
            <span className="text-slate-200 font-medium">{venue.name}, {venue.city}</span> ·{' '}
            {venue.pitchBehaviour} Avg 1st Inn{' '}
            <span className="font-mono text-white tabular-nums">{venue.avgFirstInningsScore}</span>{' '}
            · Spin <span className="font-mono text-white tabular-nums">{venue.spinAssistance}</span>{' '}
            · Pace <span className="font-mono text-white tabular-nums">{venue.paceAssistance}</span>{' '}
            · Bat <span className="font-mono text-white tabular-nums">{venue.battingFriendliness}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onSaveGame && (
            <SaveGameButton onClick={onSaveGame} busy={savingPortable} label="SAVE GAME" />
          )}
          <button
            type="button"
            onClick={onBackToCalendar}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Fixtures
          </button>

          {hasPreviousForEditedTeam && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setManualWkSelected(false);
                setStatusNotice(`Loaded previous match Playing XI for ${userTeam.code}.`);
                void onReusePrevious(userTeam.code);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/10 px-3.5 py-2.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Reuse Previous Match Setup
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setManualWkSelected(false);
              setStatusNotice(`Generated venue-tailored XI suggestion for ${userTeam.code} — review or edit freely.`);
              void onAutoSuggest(userTeam.code);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto-Suggest XI (Review)
          </button>

          <button
            type="button"
            disabled={busy || draft.playingXIIds.length === 0}
            onClick={handleClearXI}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B111E] px-3.5 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </header>

      {/* Live Selection Counter Strip */}
      <section className="grid grid-cols-2 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0B111E] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Selected Players
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-extrabold tabular-nums ${
              validation.metrics.selectedCount === 11 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            SELECTED PLAYERS: {validation.metrics.selectedCount}/11
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-400">Overseas Quota</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              validation.metrics.overseasCount > season.tournamentConfig.maxOverseasInXI
                ? 'text-red-400'
                : 'text-white'
            }`}
          >
            {validation.metrics.overseasCount} / {season.tournamentConfig.maxOverseasInXI} Max
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-400">Wicketkeepers in XI</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              validation.metrics.wicketkeepersInXI >= 1 ||
              (draft.wicketkeeperId &&
                (() => {
                  const p = squadMap.get(draft.wicketkeeperId);
                  return Boolean(p && isEligibleWicketkeeper(p));
                })())
                ? 'text-emerald-400'
                : 'text-amber-400'
            }`}
          >
            {validation.metrics.wicketkeepersInXI}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-400">Bowling Options in XI</p>
          <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
            {validation.metrics.eligibleBowlersCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-400">Substitute Bench</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-200 tabular-nums">
            {validation.metrics.benchCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-400">
            {isEditingOpponent ? `Your Team (${oppTeam.code})` : `Opponent (${oppTeam.code})`}
          </p>
          <p className="mt-1 text-xs font-semibold text-emerald-400">
            {prep && (editingIsHome ? prep.awaySelection.isConfirmed : prep.homeSelection.isConfirmed)
              ? isEditingOpponent
                ? 'XI Confirmed & Ready'
                : 'AI XI Locked & Ready'
              : 'Preparing'}
          </p>
        </div>
      </section>

      {statusNotice && (
        <div className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          {statusNotice}
        </div>
      )}

      {/* Main Two-Column Team Selection Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* LEFT (7 cols): Full Franchise Squad Table */}
        <section className="xl:col-span-7 rounded-xl border border-white/[0.08] bg-[#0B111E] overflow-hidden flex flex-col">
          <div className="border-b border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  {userTeam.name} Complete Squad ({userTeam.squad.length} Players)
                </h2>
                <p className="text-xs text-slate-400">
                  {isEditingOpponent
                    ? `Editing opponent lineup · Click players to customize ${userTeam.code}'s Playing XI`
                    : 'Exact Mega Auction squad · Click players to add or remove from your Playing XI'}
                </p>
              </div>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {userTeam.analysis.indianCount} IND · {userTeam.analysis.overseasCount} OS
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter player, role, or style..."
                  className="w-full rounded-lg border border-white/15 bg-[#050811] pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1 rounded-lg bg-[#050811] p-1 border border-white/[0.06] text-[11px]">
                {(
                  [
                    ['ALL', 'All'],
                    ['Batter', 'Bat'],
                    ['Wicketkeeper Batter', 'WK'],
                    ['All-rounder', 'AR'],
                    ['Bowler', 'Bowl']
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRoleFilter(val)}
                    className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      roleFilter === val
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#050811] text-[11px] text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Pick</th>
                  <th className="px-3 py-2.5 font-medium">Player & Origin</th>
                  <th className="px-3 py-2.5 font-medium">Role & Styles</th>
                  <th className="px-3 py-2.5 text-right font-medium">Bat / Bowl</th>
                  <th className="px-3 py-2.5 font-medium">Career & Season Stats</th>
                  <th className="px-3 py-2.5 text-right font-medium">Price & Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredSquad.map((p) => {
                  const selected = xiSet.has(p.playerId);
                  const batRating = getPlayerBattingRating(p);
                  const bowlRating = getPlayerBowlingRating(p);
                  const batPos = draft.battingOrderIds.indexOf(p.playerId);
                  const isCap = draft.captainId === p.playerId;
                  const isVC = draft.viceCaptainId === p.playerId;
                  const isWK = draft.wicketkeeperId === p.playerId;
                  const isImp = draft.primaryImpactPlayerId === p.playerId;

                  return (
                    <tr
                      key={p.playerId}
                      onClick={() => togglePlayerInXI(p)}
                      className={`transition-colors cursor-pointer ${
                        !p.isAvailable
                          ? 'opacity-45 cursor-not-allowed bg-red-950/10'
                          : selected
                            ? 'bg-emerald-500/[0.08] hover:bg-emerald-500/[0.12]'
                            : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!p.isAvailable}
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePlayerInXI(p);
                          }}
                          className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold cursor-pointer ${
                            selected
                              ? 'bg-emerald-500 text-slate-950'
                              : 'border border-white/20 bg-[#050811] text-slate-200 hover:border-amber-400'
                          }`}
                        >
                          {selected ? `#${batPos + 1} IN` : 'ADD'}
                        </button>
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-white">{p.name}</span>
                          {isCap && (
                            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                              C
                            </span>
                          )}
                          {isVC && (
                            <span className="rounded bg-sky-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                              VC
                            </span>
                          )}
                          {isWK && (
                            <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                              WK
                            </span>
                          )}
                          {isImp && (
                            <span className="rounded bg-purple-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-purple-300">
                              IMP
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {userTeam.code} · {p.nationality} ·{' '}
                          <span className={p.isOverseas ? 'text-amber-300 font-semibold' : 'text-slate-300'}>
                            {p.isOverseas ? 'Overseas' : 'Domestic'}
                          </span>
                        </p>
                      </td>

                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-200">
                          {p.role}{' '}
                          <span className="font-mono text-[10px] text-slate-400">
                            ({shortRole(p.role)})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400 truncate max-w-[200px]">
                          {p.battingStyle} · {p.bowlingStyle}
                        </p>
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="text-amber-300 font-bold">{batRating}</span>
                        <span className="text-slate-500"> / </span>
                        <span className="text-sky-300 font-bold">{bowlRating}</span>
                      </td>

                      <td className="px-3 py-2.5">
                        <p className="font-mono text-[11px] text-slate-200 tabular-nums">
                          {formatCareerSummary(p)}
                        </p>
                        <p className="text-[11px] text-slate-400">{formatSeasonSummary(p)}</p>
                      </td>

                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <p className="font-mono font-bold text-amber-400 tabular-nums">
                          {formatLakhs(p.purchasePriceLakhs)}
                        </p>
                        <p
                          className={`text-[11px] font-medium ${
                            p.isAvailable ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {p.isAvailable ? 'Available' : 'Unavailable'}
                        </p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* RIGHT (5 cols): Leadership, Batting Order, Bowling Plan, Bench/Impact & Validation */}
        <aside className="xl:col-span-5 space-y-5">
          {/* Leadership & Wicketkeeper Controls */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-4">
            <h2 className="font-display text-xl font-bold text-white">
              Leadership & Wicketkeeper
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <label className="space-y-1.5">
                <span className="block text-slate-400 font-medium">Captain (C)</span>
                <select
                  aria-label="Select Captain"
                  value={draft.captainId}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      captainId: e.target.value,
                      viceCaptainId:
                        prev.viceCaptainId === e.target.value ? '' : prev.viceCaptainId,
                      isConfirmed: false
                    }))
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#050811] px-2.5 py-2 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="">Select Captain</option>
                  {xiPlayers.map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block text-slate-400 font-medium">Vice-Captain (VC)</span>
                <select
                  aria-label="Select Vice-Captain"
                  value={draft.viceCaptainId}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      viceCaptainId: e.target.value,
                      isConfirmed: false
                    }))
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#050811] px-2.5 py-2 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="">Select VC</option>
                  {xiPlayers
                    .filter((p) => p.playerId !== draft.captainId)
                    .map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block text-slate-400 font-medium">Wicketkeeper (WK)</span>
                <select
                  aria-label="Select Wicketkeeper"
                  value={draft.wicketkeeperId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setManualWkSelected(Boolean(nextId));
                    setDraft((prev) => ({
                      ...prev,
                      wicketkeeperId: nextId,
                      isConfirmed: false
                    }));
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#050811] px-2.5 py-2 text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="">Select WK</option>
                  {xiPlayers
                    .filter((p) => isEligibleWicketkeeper(p))
                    .map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.name} ({isSpecialistWicketkeeper(p) ? 'WK' : 'Batter'})
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </section>

          {/* 1-11 Batting Order & Opening Pair */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-white">
                Batting Order (1–11)
              </h2>
              <span className="text-[11px] text-slate-400">Drag rows or use arrows</span>
            </div>

            {xiPlayers.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/10 p-6 text-center text-xs text-slate-400">
                Select players from the squad list on the left to set your opening pair and 1–11 batting order.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                {xiPlayers.map((p, idx) => (
                  <div
                    key={p.playerId}
                    draggable
                    onDragStart={() => setDraggedBatId(p.playerId)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => dropBattingOrderOn(p.playerId)}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      idx < 2
                        ? 'border-amber-400/25 bg-amber-500/[0.06]'
                        : 'border-white/[0.08] bg-[#050811]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GripVertical className="h-3.5 w-3.5 text-slate-500 shrink-0 cursor-grab" />
                      <span className="w-5 font-mono font-bold text-amber-400 tabular-nums">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {p.name}{' '}
                          {p.isOverseas && (
                            <span className="text-[10px] font-bold text-amber-300">(OS)</span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {getBattingPositionLabel(idx)} · Bat{' '}
                          <span className="font-mono text-slate-200 tabular-nums">
                            {getPlayerBattingRating(p)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move ${p.name} up`}
                        disabled={idx === 0}
                        onClick={() => moveBattingOrder(idx, -1)}
                        className="rounded border border-white/15 p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${p.name} down`}
                        disabled={idx === xiPlayers.length - 1}
                        onClick={() => moveBattingOrder(idx, 1)}
                        className="rounded border border-white/15 p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Preferred Bowling Order */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-white">
                Preferred Bowling Order
              </h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {orderedPrefBowlers.length} Priority Bowlers
              </span>
            </div>

            {eligibleBowlersInXI.length === 0 ? (
              <p className="text-xs text-slate-400">
                Select at least 1 eligible bowler in your XI to define tactical bowling priority.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {orderedPrefBowlers.map((p, idx) => (
                  <div
                    key={p.playerId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-sky-400/20 bg-[#050811] px-3 py-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-sky-400 tabular-nums">
                        B{idx + 1}
                      </span>
                      <span className="font-medium text-white truncate">{p.name}</span>
                      <span className="text-[11px] text-slate-400">
                        ({getPlayerBowlingRating(p)} Bowl)
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePreferredBowler(idx, -1)}
                        className="rounded border border-white/15 p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedPrefBowlers.length - 1}
                        onClick={() => movePreferredBowler(idx, 1)}
                        className="rounded border border-white/15 p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePreferredBowler(p.playerId)}
                        className="ml-1 text-[11px] text-slate-400 hover:text-red-300 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}

                {otherBowlersInXI.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {otherBowlersInXI.map((p) => (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => togglePreferredBowler(p.playerId)}
                        className="rounded border border-white/15 bg-[#050811] px-2.5 py-1 text-[11px] text-slate-300 hover:border-sky-400 cursor-pointer"
                      >
                        + {p.name} ({getPlayerBowlingRating(p)})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Substitute Bench & Impact Player Rule */}
          {season.tournamentConfig.impactPlayerEnabled && (
            <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-white">
                  Impact Player Bench (Up to 5)
                </h2>
                <span className="font-mono text-slate-400 tabular-nums">
                  {draft.impactPlayerCandidateIds.length}/5 Nominated
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {validation.metrics.overseasCount >= season.tournamentConfig.maxOverseasInXI
                  ? `XI already uses ${validation.metrics.overseasCount}/${season.tournamentConfig.maxOverseasInXI} overseas slots — only Domestic substitutes are eligible to swap in as Primary Impact Player.`
                  : `XI uses ${validation.metrics.overseasCount}/${season.tournamentConfig.maxOverseasInXI} overseas slots — both Overseas and Domestic substitutes are Impact-eligible.`}
              </p>

              <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                {benchPlayers.map((p) => {
                  const isCandidate = draft.impactPlayerCandidateIds.includes(p.playerId);
                  const isPrimary = draft.primaryImpactPlayerId === p.playerId;
                  const elig = isPlayerImpactEligible(
                    p,
                    validation.metrics.overseasCount,
                    season.tournamentConfig
                  );

                  return (
                    <div
                      key={p.playerId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#050811] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">
                          {p.name}{' '}
                          <span className={p.isOverseas ? 'text-amber-300 text-[10px]' : 'text-slate-400 text-[10px]'}>
                            ({p.isOverseas ? 'OS' : 'IND'} · {shortRole(p.role)})
                          </span>
                        </p>
                        {!elig.eligible && (
                          <p className="text-[10px] text-red-400 truncate">{elig.reason}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleImpactCandidate(p.playerId)}
                          className={`rounded px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                            isCandidate
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                              : 'border border-white/15 text-slate-300 hover:border-white/35'
                          }`}
                        >
                          {isCandidate ? 'Sub Listed' : '+ Sub'}
                        </button>
                        {isCandidate && (
                          <button
                            type="button"
                            disabled={!elig.eligible}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                primaryImpactPlayerId: isPrimary ? null : p.playerId,
                                isConfirmed: false
                              }))
                            }
                            className={`rounded px-2 py-1 text-[11px] font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                              isPrimary
                                ? 'bg-emerald-500 text-slate-950'
                                : 'border border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/15'
                            }`}
                          >
                            {isPrimary ? 'Primary Impact' : 'Set Impact'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Validation Status & Action Bar */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0B111E] p-5 space-y-4 text-xs">
            {validation.errors.length > 0 ? (
              <div className="space-y-1.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3.5 text-red-200">
                <p className="flex items-center gap-1.5 font-semibold text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Compliance Checks Remaining ({validation.errors.length})
                </p>
                <ul className="space-y-1 text-[11px] list-disc pl-4">
                  {validation.errors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-emerald-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  <strong className="text-white">Playing XI Validated:</strong> All IPL squad, overseas, keeper, leadership, and batting order rules satisfied.
                </span>
              </div>
            )}

            {validation.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-[11px] text-amber-200 space-y-1">
                {validation.warnings.map((w) => (
                  <p key={w}>Advisory: {w}</p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStatusNotice(`${userTeam.code} Playing XI draft saved to server.`);
                  void onSaveDraft(draft, userTeam.code);
                }}
                className="flex-1 rounded-lg border border-white/15 bg-[#050811] px-4 py-3 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
              >
                Save Draft
              </button>

              <button
                type="button"
                disabled={busy || !validation.valid}
                onClick={() => void onConfirmSelection(draft, userTeam.code)}
                className="flex-[2] inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-xs font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 disabled:opacity-45 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {busy
                    ? 'Locking Playing XI...'
                    : isEditingOpponent
                      ? `Confirm ${userTeam.code} Playing XI & Proceed to Toss`
                      : 'Confirm Playing XI & Proceed to Toss'}
                </span>
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
