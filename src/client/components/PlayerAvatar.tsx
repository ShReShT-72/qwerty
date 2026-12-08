import type { DataOrigin, FranchiseCode, PlayingRole } from '../../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';

interface PlayerAvatarProps {
  name: string;
  role: PlayingRole;
  nationality: string;
  isOverseas: boolean;
  dataOrigin: DataOrigin;
  priorFranchise?: FranchiseCode | null;
  size?: 'sm' | 'md' | 'lg';
}

export function PlayerAvatar({
  name,
  role,
  isOverseas,
  priorFranchise,
  size = 'md'
}: PlayerAvatarProps) {
  const franchiseColor = priorFranchise
    ? FRANCHISE_BY_CODE[priorFranchise]?.primaryColor ?? '#F59E0B'
    : isOverseas
      ? '#38BDF8'
      : '#F59E0B';

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const sizeClass =
    size === 'lg'
      ? 'w-20 h-24 sm:w-28 sm:h-32 xl:w-32 xl:h-36'
      : size === 'sm'
        ? 'w-11 h-11'
        : 'w-16 h-18';

  return (
    <div
      className={`relative flex flex-col items-center justify-end overflow-hidden rounded-xl border border-white/[0.12] bg-gradient-to-b from-[#131C30] via-[#0B111E] to-[#050811] select-none shrink-0 ${sizeClass}`}
      aria-hidden="true"
    >
      {/* Subtle jersey accent strip */}
      <div
        className="absolute inset-x-0 top-0 h-1"
        style={{ backgroundColor: franchiseColor }}
      />
      <svg
        viewBox="0 0 120 130"
        className="w-full h-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle cx="60" cy="40" r="19" fill="#162036" stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
        <path
          d="M22 124C22 92 36 74 60 74C84 74 98 92 98 124H22Z"
          fill="#0B111E"
          stroke={franchiseColor}
          strokeWidth="2"
        />
        <path
          d="M47 75L60 92L73 75"
          stroke={franchiseColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x="60"
          y="46"
          textAnchor="middle"
          fill="#F8FAFC"
          fontSize="14"
          fontWeight="700"
          fontFamily="Barlow Condensed, sans-serif"
          letterSpacing="1"
        >
          {initials}
        </text>
        <text
          x="60"
          y="112"
          textAnchor="middle"
          fill="rgba(248,250,252,0.62)"
          fontSize="9"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {role === 'Wicketkeeper Batter'
            ? 'WK'
            : role === 'Fast Bowler'
              ? 'PACE'
              : role === 'Spin Bowler'
                ? 'SPIN'
                : role.includes('All-rounder')
                  ? 'ALL'
                  : 'BAT'}
        </text>
      </svg>
    </div>
  );
}
