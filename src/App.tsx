import React, { useEffect } from 'react';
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
import { PaymentsPage } from '@/pages/PaymentsPage';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { ProfitLossPage } from '@/pages/ProfitLossPage';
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
      { path: 'payments', element: <PaymentsPage /> },
      { path: 'expenses', element: <ExpensesPage /> },
      { path: 'profit-loss', element: <ProfitLossPage /> },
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
  useEffect(() => {
    void initNativeAndroidBridge();
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <Toaster position="top-center" richColors offset={16} />
        <RouterProvider router={router} />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
