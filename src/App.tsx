import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { initNativeAndroidBridge } from '@/lib/nativeBridge';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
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

export function App() {
  useEffect(() => {
    void initNativeAndroidBridge();
  }, []);

  return (
    <AuthProvider>
      <Toaster position="top-center" richColors offset={16} />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="menu" element={<MenuPage />} />
            <Route path="daily-meals" element={<DailyMealEntryPage />} />
            <Route path="holidays" element={<HolidaysPage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="payments" element={<PaymentsPage />} />
            <Route path="expenses" element={<ExpensesPage />} />
            <Route path="profit-loss" element={<ProfitLossPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
