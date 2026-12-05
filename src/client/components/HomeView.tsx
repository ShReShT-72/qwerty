import { ArrowRight, BookOpen, Play, RotateCcw, Trash2, Trophy, X } from 'lucide-react';
import { useState } from 'react';
import type { SavedAuctionMeta } from '../../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../../data/franchises.ts';
import { formatLakhs } from '../../engine/rules.ts';

interface HomeViewProps {
  savedAuctions: SavedAuctionMeta[];
  loadingSaves: boolean;
  onStartNew: () => void;
  onResumeAuction: (id: string) => void;
  onDeleteSaved: (id: string) => void;
  onOpenSimulator: () => void;
}

export function HomeView({
  savedAuctions,
  loadingSaves,
  onStartNew,
  onResumeAuction,
  onDeleteSaved,
  onOpenSimulator
}: HomeViewProps) {
  const [showRules, setShowRules] = useState(false);
  const [showSavesDrawer, setShowSavesDrawer] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const latestSave = savedAuctions[0] ?? null;

  return (
    <div className="relative overflow-hidden">
      {/* Grand Architectural Stadium Floodlight Arena Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/3 h-[540px] w-[540px] rounded-full bg-amber-500/10 blur-[150px]" />
        <div className="absolute -top-24 right-1/6 h-[460px] w-[460px] rounded-full bg-sky-500/10 blur-[150px]" />
        <svg
          viewBox="0 0 1440 560"
          className="absolute inset-x-0 top-0 w-full opacity-25"
          fill="none"
        >
          <ellipse cx="720" cy="520" rx="710" ry="280" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
          <ellipse cx="720" cy="530" rx="560" ry="215" stroke="rgba(245,158,11,0.22)" strokeWidth="1" />
          <ellipse cx="720" cy="540" rx="360" ry="135" stroke="rgba(16,185,129,0.2)" strokeWidth="1.5" />
          <path d="M160 35L198 175M160 35H220M166 52H214" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
          <path d="M1280 35L1242 175M1280 35H1220M1274 52H1226" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
          <polygon points="160,40 540,410 270,440" fill="url(#heroBeamL)" />
          <polygon points="1280,40 900,410 1170,440" fill="url(#heroBeamR)" />
          <defs>
            <linearGradient id="heroBeamL" x1="160" y1="40" x2="470" y2="410" gradientUnits="userSpaceOnUse">
              <stop stopColor="rgba(255,255,255,0.14)" />
              <stop offset="1" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
            <linearGradient id="heroBeamR" x1="1280" y1="40" x2="970" y2="410" gradientUnits="userSpaceOnUse">
              <stop stopColor="rgba(255,255,255,0.14)" />
              <stop offset="1" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      <main className="relative mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:py-16">
        {/* Grand Hero Split */}
        <section className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
          <div className="flex flex-col justify-center lg:col-span-7">
            <p className="text-xs font-semibold tracking-widest text-amber-400">
              10 Franchises · 9 Independent AI Agents · Full Auction Engine
            </p>

            <h1 className="mt-3 font-display text-5xl font-extrabold tracking-tight text-white sm:text-6xl lg:text-[74px] lg:leading-[0.98] [text-wrap:balance]">
              THE ULTIMATE IPL AUCTION
            </h1>

            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Build Your Dream Squad. Outsmart Nine AI Franchises. Win the Auction.
            </p>

            {/* Primary Action Cluster */}
            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={onStartNew}
                className="inline-flex items-center gap-2.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-7 py-4 text-sm font-extrabold text-slate-950 hover:from-amber-300 hover:to-amber-400 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                Start New Auction
              </button>

              <button
                type="button"
                onClick={() => setShowSavesDrawer(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#0B111E] px-6 py-4 text-sm font-semibold text-white hover:bg-[#131C30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 text-amber-400" />
                Resume Auction
                {savedAuctions.length > 0 && (
                  <span className="font-mono text-xs text-amber-400">({savedAuctions.length})</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowRules(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-transparent px-5 py-4 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="h-4 w-4" />
                How to Play
              </button>
            </div>

            {latestSave && (
              <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5 max-w-2xl">
                <div className="text-xs text-slate-300">
                  <span className="font-semibold text-white">Quick Resume:</span>{' '}
                  {latestSave.auctionName} · {latestSave.userFranchise} · Lot{' '}
                  <span className="font-mono text-white">
                    {latestSave.lotNumber}/{latestSave.totalLots}
                  </span>{' '}
                  · Purse{' '}
                  <span className="font-mono font-semibold text-amber-400">
                    {formatLakhs(latestSave.userPurseRemainingLakhs)}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onResumeAuction(latestSave.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 whitespace-nowrap cursor-pointer"
                  >
                    Continue Auction
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>

                  {confirmDeleteId === latestSave.id ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteSaved(latestSave.id);
                        }}
                        className="rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-300 hover:bg-red-500/25 cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-xs text-slate-400 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(latestSave.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-xs font-medium text-slate-400 hover:border-red-500/40 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Grand Stage Media Showcase */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="relative flex-1 overflow-hidden rounded-xl border border-white/15 bg-[#0B111E] min-h-[260px]">
              <img
                src="/src/assets/images/auction_gavel_stage_1796347515149.jpg"
                alt="Luxury auctioneer gavel on a dark slate IPL auction stage"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-[#050811]/35 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-amber-400">Mega & 2026 Mock Modes</p>
                  <p className="mt-0.5 font-display text-2xl font-bold text-white">
                    Championship Broadcast Desk
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSimulator}
                  className="rounded-lg border border-white/25 bg-[#050811]/85 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  10-AI Simulator
                </button>
              </div>
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#0B111E] p-4">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#050811]">
                <img
                  src="/src/assets/images/auction_trophy_1796347515200.jpg"
                  alt="Championship cricket trophy illustration"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                  <Trophy className="h-3.5 w-3.5" />
                  <span>Championship Squad Architecture</span>
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-white">
                  Purse Discipline & Dynamic Salary Caps
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Balance openers, finishers, keepers, and death pacers while nine independent AI franchises adapt in real time.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Architectural Pillars Strip (Hairline Divided) */}
        <section className="mt-14 grid grid-cols-1 divide-y divide-white/10 border-y border-white/10 sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          <div className="py-6 sm:px-6 first:sm:pl-0">
            <p className="font-mono text-3xl font-bold text-white">10 Teams</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">Independent AI Rivals</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Every rival tracks purse reserves, role quotas, home venue fit, and transparent bid reasoning.
            </p>
          </div>
          <div className="py-6 sm:px-6">
            <p className="font-mono text-3xl font-bold text-white">519 Players</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">47 Ordered Auction Sets</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Complete auction list factoring ICC T20I rankings, last-year form, recent form, and availability.
            </p>
          </div>
          <div className="py-6 sm:px-6">
            <p className="font-mono text-3xl font-bold text-white">10 Stadiums</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">Pitch & Match Conditions</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Chepauk turn, Wankhede bounce, and simulated evening dew shift role values dynamically.
            </p>
          </div>
          <div className="py-6 sm:px-6 last:lg:pr-0">
            <p className="font-mono text-3xl font-bold text-white">Save & Test</p>
            <p className="mt-1.5 text-sm font-semibold text-amber-400">Atomic Persistence & Seeds</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Pause or save after any lot, resume instantly, or run seeded 10-AI league simulations.
            </p>
          </div>
        </section>
      </main>

      {/* Saved Games Modal */}
      {showSavesDrawer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0B111E] p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Saved Auctions</h2>
                <p className="text-xs text-slate-400">
                  Resume an active room or review completed squad reports.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSavesDrawer(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close saved auctions dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 max-h-[60vh] divide-y divide-white/10 overflow-y-auto pr-1">
              {loadingSaves ? (
                <p className="py-8 text-center text-sm text-slate-400">Loading saved auctions...</p>
              ) : savedAuctions.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-slate-300">No saved auctions found yet.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSavesDrawer(false);
                      onStartNew();
                    }}
                    className="mt-4 rounded-lg bg-amber-500 px-5 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    Configure New Auction
                  </button>
                </div>
              ) : (
                savedAuctions.map((save) => {
                  const fInfo = FRANCHISE_BY_CODE[save.userFranchise];
                  return (
                    <div
                      key={save.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-400">
                          <span className="font-semibold text-white">{fInfo?.code}</span>
                          <span>·</span>
                          <span>{save.mode === 'MOCK_2026' ? '2026 Mock' : 'Mega Auction'}</span>
                          <span>·</span>
                          <span>{save.phase}</span>
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-white">
                          {save.auctionName}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-slate-400">
                          Lot {save.lotNumber}/{save.totalLots} · Squad {save.userSquadCount} · Purse{' '}
                          {formatLakhs(save.userPurseRemainingLakhs)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowSavesDrawer(false);
                            onResumeAuction(save.id);
                          }}
                          className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                        >
                          {save.phase === 'COMPLETED' ? 'View Results' : 'Resume'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSaved(save.id)}
                          aria-label={`Delete ${save.auctionName}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* How to Play Modal */}
      {showRules && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0B111E] p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="font-display text-2xl font-bold text-white">How to Play IPL AI Auction</h2>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close rules dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 max-h-[65vh] space-y-4 overflow-y-auto pr-1 text-sm text-slate-300 leading-relaxed">
              <div>
                <h3 className="font-semibold text-white">1. Franchise Selection & Setup</h3>
                <p className="mt-1 text-slate-400">
                  Choose any of the ten IPL franchises and pick Mega Auction or 2026 Mock Auction rules. The other nine franchises are operated by independent AI agents.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">2. Bidding Increments & Purse Protection</h3>
                <p className="mt-1 text-slate-400">
                  Bids rise in IPL steps (+₹5L under ₹1 Cr, +₹10L up to ₹2 Cr, +₹20L up to ₹5 Cr, and +₹25L above ₹5 Cr). The engine automatically reserves ₹30L per mandatory unfilled slot.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">3. Overseas Limit & Squad Balance</h3>
                <p className="mt-1 text-slate-400">
                  Stay within your overseas limit (default 8) and cover openers, middle-order anchors, finishers, wicketkeepers, pace bowlers, and spinners.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-white">4. Dynamic Valuations & Salary Caps</h3>
                <p className="mt-1 text-slate-400">
                  Player valuations and salary caps factor in ICC T20I rankings, last-year & recent form, national availability, and stadium pitch conditions.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowRules(false);
                  onStartNew();
                }}
                className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Start Setup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
