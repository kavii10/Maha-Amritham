import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UtensilsCrossed,
  ClipboardList,
  CalendarOff,
  FileText,
  CreditCard,
  Receipt,
  TrendingUp,
  BarChart3,
  LineChart as LineChartIcon,
  Settings,
  LogOut,
  Menu,
  X,
  Bell,
  UserCheck,
  MoreHorizontal,
  Sun,
  Moon,
} from 'lucide-react';
import { format } from 'date-fns';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { SupabaseSetupBanner } from '@/components/ui/SupabaseSetupBanner';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/menu', label: 'Food Menu & Pricing', icon: UtensilsCrossed },
  { to: '/daily-meals', label: 'Daily Meal Entry', icon: ClipboardList },
  { to: '/holidays', label: 'Holiday Management', icon: CalendarOff },
  { to: '/billing', label: 'Monthly Billing', icon: FileText },
  { to: '/payments', label: 'Payments', icon: CreditCard },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/profit-loss', label: 'Profit & Loss', icon: TrendingUp },
  { to: '/analytics', label: 'Analytics', icon: LineChartIcon },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const MOBILE_BOTTOM_TABS = [
  { to: '/', label: 'Home', icon: LayoutDashboard },
  { to: '/daily-meals', label: 'Meals', icon: ClipboardList },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/billing', label: 'Billing', icon: FileText },
];

export function AppLayout() {
  const { profile, profileMissing, user, settings, isConfigured, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const todayFormatted = format(new Date(), 'EEEE, dd MMM yyyy');
  const todayShort = format(new Date(), 'dd MMM');

  return (
    <div className="flex min-h-[100dvh] w-full overflow-x-clip bg-ivory text-ink">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-forest-800/20 bg-forest text-white dark:border-[#272730] dark:bg-[#0D0D10] lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="border-b border-white/10 px-5 py-5">
          <BrandLogo logoUrl={settings?.logo_url} darkBg />
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-gold text-forest-800 shadow-sm'
                      : 'text-ivory-100/85 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-xl bg-forest-700/70 px-3 py-2.5 text-xs dark:bg-[#1A1A20]">
            <div className="font-medium text-gold">Role: {(profile?.role || 'owner').toUpperCase()}</div>
            <div className="mt-0.5 truncate text-ivory-200/80">
              {profile?.full_name || user?.email || 'Owner Account'}
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="safe-top safe-bottom relative z-10 flex w-72 max-w-[85vw] flex-col bg-forest text-white shadow-elevated dark:border-r dark:border-[#272730] dark:bg-[#0D0D10]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
              <BrandLogo logoUrl={settings?.logo_url} darkBg />
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-ivory-100 hover:bg-white/10"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium ${
                        isActive ? 'bg-gold text-forest-800' : 'text-ivory-100/85 hover:bg-white/10'
                      }`
                    }
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4">
              <div className="flex items-center justify-between rounded-xl bg-forest-700/70 px-3 py-2.5 text-xs dark:bg-[#1A1A20]">
                <div className="min-w-0">
                  <div className="font-semibold text-gold">{(profile?.role || 'owner').toUpperCase()}</div>
                  <div className="truncate text-ivory-200/80">
                    {profile?.full_name || user?.email || 'Owner Account'}
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  className="ml-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Logout
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="no-print safe-top sticky top-0 z-30 flex items-center justify-between border-b border-ivory-200 bg-white/95 px-3 py-2.5 backdrop-blur-sm dark:bg-[#121216]/95 sm:px-4 lg:px-8 lg:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-ivory-200 p-2 text-forest hover:bg-ivory lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <BrandLogo logoUrl={settings?.logo_url} compact />
              <div className="min-w-0">
                <div className="truncate font-serif text-sm font-bold leading-tight text-forest">
                  Maha Amritham
                </div>
                <div className="text-[10px] font-medium text-ink-muted">{todayShort}</div>
              </div>
            </div>
            <div className="hidden sm:block lg:block">
              <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">Today</p>
              <p className="text-sm font-semibold text-forest">{todayFormatted}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-xl border border-ivory-200 bg-ivory-50 p-2 text-forest transition-colors hover:bg-ivory"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? (
                <Sun className="h-[18px] w-[18px] text-gold" />
              ) : (
                <Moon className="h-[18px] w-[18px]" />
              )}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative rounded-xl border border-ivory-200 bg-ivory-50 p-2 text-forest hover:bg-ivory"
                aria-label="Notifications"
              >
                <Bell className="h-[18px] w-[18px]" />
                {(!isConfigured || profileMissing) && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-status-error" />
                )}
              </button>
              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-ivory-200 bg-white p-4 shadow-elevated">
                    <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      System Notifications
                    </div>
                    <div className="mt-2 space-y-2 text-xs text-ink">
                      {!isConfigured ? (
                        <div className="rounded-xl bg-gold-50 p-2.5 text-terracotta">
                          Supabase environment variables are not configured yet.
                        </div>
                      ) : profileMissing ? (
                        <div className="rounded-xl bg-terracotta-50 p-2.5 text-status-error">
                          User profile not found in database. Run migration 005_fix_rls_grants_and_bootstrap.sql in Supabase.
                        </div>
                      ) : (
                        <div className="rounded-xl bg-ivory p-2.5">
                          All daily meal sessions & holiday rules are active.
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="hidden items-center gap-2 rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-1.5 sm:flex">
              <UserCheck className="h-4 w-4 text-forest" />
              <div className="text-xs">
                <div className="font-semibold text-ink">
                  {profile?.full_name || user?.email?.split('@')[0] || 'Owner'}
                </div>
                <div className="text-[10px] uppercase text-ink-muted">
                  {profile?.role || 'owner'}
                </div>
              </div>
            </div>

            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-ivory-200 bg-white px-2.5 py-2 text-xs font-medium text-terracotta hover:bg-terracotta-50 sm:px-3"
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-3 py-4 pb-24 sm:px-4 lg:p-8 lg:pb-8">
          {!isConfigured && (
            <div className="mb-5">
              <SupabaseSetupBanner />
            </div>
          )}
          {isConfigured && profileMissing && (
            <div className="mb-5 rounded-2xl border border-status-error/30 bg-terracotta-50 p-4 text-xs text-status-error">
              <strong>Database Permission Setup Needed:</strong> Your signed-in account does not have a record in{' '}
              <code className="rounded bg-white px-1 py-0.5 font-mono">public.profiles</code> yet, so database reads and saves are blocked by Row Level Security. Run{' '}
              <code className="rounded bg-white px-1 py-0.5 font-mono">supabase/migrations/005_fix_rls_grants_and_bootstrap.sql</code> in your Supabase SQL Editor and reload the app.
            </div>
          )}
          <Outlet />
        </main>

        {/* Native-Style Mobile Bottom Tab Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="no-print safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-ivory-200 bg-white/95 backdrop-blur-md dark:bg-[#121216]/95 lg:hidden"
        >
          <div className="grid grid-cols-5">
            {MOBILE_BOTTOM_TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end={tab.to === '/'}
                  className={({ isActive }) =>
                    `flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition-colors ${
                      isActive ? 'text-forest' : 'text-ink-muted hover:text-forest'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={`rounded-full px-3 py-1 transition-colors ${
                          isActive ? 'bg-forest-100 text-forest' : ''
                        }`}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <span>{tab.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-ink-muted hover:text-forest"
            >
              <span className="rounded-full px-3 py-1">
                <MoreHorizontal className="h-[18px] w-[18px]" />
              </span>
              <span>More</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
