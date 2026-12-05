import { Menu, X } from 'lucide-react';
import { useState } from 'react';

export type AppRoute =
  | 'HOME'
  | 'SETUP'
  | 'AUCTION'
  | 'RESULTS'
  | 'PLAYERS'
  | 'VENUES'
  | 'SIMULATOR';

interface TopNavProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  hasActiveAuction: boolean;
  onPrimaryCta: () => void;
}

export function TopNav({
  activeRoute,
  onNavigate,
  hasActiveAuction,
  onPrimaryCta
}: TopNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ route: AppRoute; label: string }> = [
    { route: 'HOME', label: 'Arena' },
    { route: 'SETUP', label: 'New Auction' },
    { route: 'PLAYERS', label: 'Player Pool' },
    { route: 'VENUES', label: 'Venues' },
    { route: 'SIMULATOR', label: 'AI Simulator' }
  ];

  const handleNav = (route: AppRoute) => {
    setMobileOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#050811]/92 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('HOME')}
          className="font-display text-2xl font-extrabold tracking-wider text-white whitespace-nowrap shrink-0 hover:text-amber-400 transition-colors cursor-pointer"
        >
          IPL AUCTION
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
          {navItems.map((item) => {
            const active = activeRoute === item.route;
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
            {hasActiveAuction ? 'Live Auction Room' : 'Start Auction'}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex md:hidden items-center justify-center rounded-lg border border-white/15 p-2 text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-white/10 bg-[#0A101D] px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium ${
                  activeRoute === item.route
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
              {hasActiveAuction ? 'Live Auction Room' : 'Start Auction'}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
