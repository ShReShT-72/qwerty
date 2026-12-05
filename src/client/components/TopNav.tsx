import { Menu, X } from 'lucide-react';
import { useState } from 'react';

export type AppRoute =
  | 'HOME'
  | 'SETUP'
  | 'AUCTION'
  | 'SQUAD_READY'
  | 'RESULTS'
  | 'TOURNAMENT'
  | 'TOURNAMENT_SETUP'
  | 'FIXTURES'
  | 'MATCH_PREP'
  | 'MATCH_TOSS'
  | 'MATCH_READY'
  | 'LIVE_MATCH'
  | 'STANDINGS'
  | 'MY_FRANCHISE'
  | 'SAVED_GAMES'
  | 'SETTINGS'
  | 'PLAYERS'
  | 'VENUES'
  | 'SIMULATOR';

interface TopNavProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  ctaLabel: string;
  onPrimaryCta: () => void;
}

export function TopNav({
  activeRoute,
  onNavigate,
  ctaLabel,
  onPrimaryCta
}: TopNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ route: AppRoute; label: string; activeRoutes: AppRoute[] }> = [
    { route: 'HOME', label: 'Home', activeRoutes: ['HOME'] },
    {
      route: 'SETUP',
      label: 'Mega Auction',
      activeRoutes: ['SETUP', 'AUCTION', 'SQUAD_READY', 'RESULTS', 'PLAYERS', 'VENUES', 'SIMULATOR']
    },
    { route: 'MY_FRANCHISE', label: 'My Franchise', activeRoutes: ['MY_FRANCHISE'] },
    {
      route: 'TOURNAMENT',
      label: 'Tournament',
      activeRoutes: [
        'TOURNAMENT',
        'TOURNAMENT_SETUP',
        'FIXTURES',
        'MATCH_PREP',
        'MATCH_TOSS',
        'MATCH_READY',
        'LIVE_MATCH',
        'STANDINGS'
      ]
    },
    { route: 'SAVED_GAMES', label: 'Saved Games', activeRoutes: ['SAVED_GAMES'] },
    { route: 'SETTINGS', label: 'Settings', activeRoutes: ['SETTINGS'] }
  ];

  const handleNav = (route: AppRoute) => {
    setMobileOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#050811]/92 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('HOME')}
          className="font-display text-2xl font-extrabold tracking-wider text-white whitespace-nowrap shrink-0 hover:text-amber-400 transition-colors cursor-pointer"
        >
          IPL FRANCHISE
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
          {navItems.map((item) => {
            const active = item.activeRoutes.includes(activeRoute);
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`whitespace-nowrap shrink-0 py-1.5 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400 text-white font-semibold'
                    : 'border-transparent text-slate-400 hover:text-white hover:border-white/25'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onPrimaryCta}
            className="hidden sm:inline-flex items-center justify-center rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2.5 text-xs font-bold tracking-wide text-slate-950 hover:from-amber-300 hover:to-amber-400 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {ctaLabel}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex lg:hidden items-center justify-center rounded-lg border border-white/15 p-2 text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-white/10 bg-[#0A101D] px-4 py-3 lg:hidden">
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium ${
                  item.activeRoutes.includes(activeRoute)
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'text-slate-200 hover:bg-white/5'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onPrimaryCta();
              }}
              className="mt-2 w-full rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950"
            >
              {ctaLabel}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
