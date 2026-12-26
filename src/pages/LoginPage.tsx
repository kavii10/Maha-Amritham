import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Capacitor } from '@capacitor/core';
import { Lock, Mail, User, ArrowRight, Sun, Moon, Smartphone, Download } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { SupabaseSetupBanner } from '@/components/ui/SupabaseSetupBanner';

export function LoginPage() {
  const { session, signIn, signUpOwner, sendPasswordReset, isConfigured } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (isConfigured && session) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured) {
      toast.error('Please configure Supabase credentials in .env before signing in.');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signIn(email, password);
        toast.success('Welcome back to Maha Amritham');
        navigate('/');
      } else if (mode === 'signup') {
        await signUpOwner(email, password, fullName);
        toast.success('Owner account created. Welcome to Maha Amritham!');
        navigate('/');
      } else {
        await sendPasswordReset(email);
        toast.success('Password reset instructions sent to your email.');
        setMode('login');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-ivory p-4">
      <button
        type="button"
        onClick={toggleTheme}
        className="safe-top fixed right-4 top-4 rounded-xl border border-ivory-200 bg-white p-2.5 text-forest shadow-card hover:bg-ivory-50"
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        {theme === 'dark' ? <Sun className="h-5 w-5 text-gold" /> : <Moon className="h-5 w-5" />}
      </button>
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <BrandLogo />
        </div>

        {!isConfigured && <SupabaseSetupBanner />}

        <div className="rounded-2xl border border-ivory-200 bg-white p-8 shadow-elevated">
          <div className="mb-6">
            <h1 className="font-serif text-2xl font-bold text-forest">
              {mode === 'login'
                ? 'Owner & Staff Sign In'
                : mode === 'signup'
                ? 'Create Owner Account'
                : 'Reset Password'}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              {mode === 'login'
                ? 'Internal meal accounting & financial management portal'
                : mode === 'signup'
                ? 'First registered user is automatically assigned the Owner role'
                : 'Enter your registered email to receive a reset link'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">Full Name</label>
                <div className="relative">
                  <User className="absolute left-3.5 top-3 h-4 w-4 text-ink-muted" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g., Kaviyarasu S"
                    className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2.5 pl-10 pr-4 text-sm focus:border-forest focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-ink-muted" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@mahaamritham.com"
                  className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2.5 pl-10 pr-4 text-sm focus:border-forest focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 h-4 w-4 text-ink-muted" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2.5 pl-10 pr-4 text-sm focus:border-forest focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !isConfigured}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-forest py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-forest-700 disabled:opacity-50"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign In'
                : mode === 'signup'
                ? 'Register Owner'
                : 'Send Reset Link'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-ivory-200 pt-4 text-xs text-ink-muted">
            {mode !== 'login' ? (
              <button onClick={() => setMode('login')} className="font-medium text-forest hover:underline">
                Back to Sign In
              </button>
            ) : (
              <>
                <button onClick={() => setMode('reset')} className="hover:text-forest hover:underline">
                  Forgot password?
                </button>
                <button onClick={() => setMode('signup')} className="font-medium text-forest hover:underline">
                  First-time Owner Setup
                </button>
              </>
            )}
          </div>

          {!Capacitor.isNativePlatform() && (
            <div className="mt-4 rounded-xl border border-forest-100 bg-forest-50 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-forest">
                  <Smartphone className="h-4 w-4 shrink-0" />
                  <span className="font-medium">Install Android App on Mobile</span>
                </div>
                <a
                  href="/maha-amritham.apk"
                  download="Maha-Amritham.apk"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-forest px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-forest-700"
                >
                  <Download className="h-3 w-3" /> APK
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
