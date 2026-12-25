import React, { useEffect, useState } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';
import { initNativeAndroidBridge } from '@/lib/nativeBridge';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { MenuPage } from '@/pages/MenuPage';
import { DailyMealEntryPage } from '@/pages/DailyMealEntryPage';
import { HolidaysPage } from '@/pages/HolidaysPage';
import { BillingPage } from '@/pages/BillingPage';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { SettingsPage } from '@/pages/SettingsPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, loading, isConfigured } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ivory text-sm font-medium text-forest">
        Loading Maha Amritham...
      </div>
    );
  }

  // When Supabase IS configured, enforce authentication strictly.
  // When Supabase is NOT yet configured, allow rendering the layout with the setup banner.
  if (isConfigured && !session) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'analytics', element: <AnalyticsPage /> },
      { path: 'customers', element: <CustomersPage /> },
      { path: 'menu', element: <MenuPage /> },
      { path: 'daily-meals', element: <DailyMealEntryPage /> },
      { path: 'holidays', element: <HolidaysPage /> },
      { path: 'billing', element: <BillingPage /> },
      { path: 'payments', element: <Navigate to="/billing" replace /> },
      { path: 'expenses', element: <ExpensesPage /> },
      { path: 'profit-loss', element: <Navigate to="/expenses" replace /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);

export function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);

  useEffect(() => {
    void initNativeAndroidBridge();
    const fadeTimer = window.setTimeout(() => setSplashFading(true), 1750);
    const hideTimer = window.setTimeout(() => setShowSplash(false), 2050);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        {showSplash && (
          <div
            className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#F6F0E4] px-6 text-center transition-opacity duration-300 dark:bg-[#070709] ${
              splashFading ? 'pointer-events-none opacity-0' : 'opacity-100'
            }`}
          >
            <div className="relative flex flex-col items-center gap-5">
              <div className="pointer-events-none absolute -top-6 h-64 w-64 rounded-full bg-gold/15 blur-3xl dark:bg-emerald-400/10 sm:h-80 sm:w-80" />
              <img
                src="/logo.png"
                alt="Maha Amritham"
                className="relative h-60 w-60 object-contain drop-shadow-md sm:h-72 sm:w-72"
              />
              <div className="relative">
                <h1 className="font-serif text-3xl font-bold tracking-tight text-forest sm:text-4xl">
                  Maha Amritham
                </h1>
                <p className="mt-1.5 text-xs font-medium text-ink-muted sm:text-sm">
                  Nutritious Veg Meals for Our Elders
                </p>
              </div>
            </div>
          </div>
        )}
        <Toaster position="top-center" richColors offset={16} />
        <RouterProvider router={router} />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
