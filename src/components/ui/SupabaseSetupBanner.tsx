import React from 'react';
import { Database, ExternalLink } from 'lucide-react';

export function SupabaseSetupBanner() {
  return (
    <div className="rounded-2xl border border-gold/50 bg-gold-50 p-5 shadow-card">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-forest text-gold">
          <Database className="h-5 w-5" />
        </div>
        <div className="space-y-2 text-sm">
          <h3 className="font-semibold text-forest">
            Supabase Database Not Connected
          </h3>
          <p className="text-ink-muted">
            Maha Amritham uses Supabase PostgreSQL for persistent business accounting. No data is
            being faked or stored locally. To connect your database:
          </p>
          <ol className="list-inside list-decimal space-y-1 text-xs text-ink">
            <li>
              Copy <code className="rounded bg-white px-1.5 py-0.5 font-mono">.env.example</code> to{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono">.env</code> and set{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono">VITE_SUPABASE_ANON_KEY</code>.
            </li>
            <li>
              Run the SQL migrations in <code className="rounded bg-white px-1.5 py-0.5 font-mono">supabase/migrations/</code>{' '}
              (<code className="font-mono">001_initial_schema.sql</code>,{' '}
              <code className="font-mono">002_rls_and_functions.sql</code>,{' '}
              <code className="font-mono">003_seed_data.sql</code>) in your Supabase SQL Editor.
            </li>
            <li>Restart the Vite dev server and sign up as the Owner.</li>
          </ol>
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-forest underline hover:text-forest-700"
          >
            Open Supabase Dashboard <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
