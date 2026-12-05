import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import type { FranchiseCode } from '../../shared/types.ts';

interface FranchiseEmblemProps {
  code: FranchiseCode;
  size?: 'sm' | 'md' | 'lg';
}

export function FranchiseEmblem({ code, size = 'md' }: FranchiseEmblemProps) {
  const info = FRANCHISE_BY_CODE[code];
  const dims =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'lg'
        ? 'h-14 w-14 text-lg'
        : 'h-10 w-10 text-sm';

  return (
    <div
      className={`${dims} relative flex shrink-0 items-center justify-center rounded-lg border border-white/15 font-display font-extrabold tracking-wide text-white overflow-hidden`}
      style={{
        background: `linear-gradient(135deg, ${info.primaryColor}33 0%, ${info.secondaryColor}44 100%)`
      }}
      aria-label={`${info.name} emblem`}
    >
      <span
        className="absolute inset-x-0 bottom-0 h-1"
        style={{ backgroundColor: info.primaryColor }}
      />
      <span>{code}</span>
    </div>
  );
}
