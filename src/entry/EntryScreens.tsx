/**
 * Entry experience: the gate → name and password (the online module). These screens contain no server code, so they also render
 * when the deployment is not configured – entering then shows a clear setup error instead of a local game.
 */
import type { ReactNode } from 'react';
import { ImperialVista } from '../components/ImperialVista';
import { ApexEmblem } from '../components/brand';
import { Portal } from './Portal';
import './entry.css';

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="auth-bg flex min-h-full items-center justify-center px-4 py-8">
      <div className="w-full max-w-3xl">{children}</div>
    </main>
  );
}

/** APEX 4.3 – the name, the old gate in the ruins, and the way through it. */
export function WelcomeScreen({ onJoin }: { onJoin: () => void }) {
  return (
    <main className="welcome-bg relative min-h-full overflow-hidden" data-testid="welcome">
      <ImperialVista className="absolute inset-0 h-full w-full" obelisk={false} />
      <div className="welcome-shade absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto flex min-h-[100svh] max-w-5xl flex-col items-center justify-end px-4 pb-[5svh] text-center">
        <h1 className="welcome-title font-display font-black">APEX</h1>
        <Portal onEnter={onJoin} />
      </div>
    </main>
  );
}

/** Shown when "Join Campaign" is clicked on a deployment without online configuration. */
export function NotConnectedScreen({ missing, onBack }: { missing: string[]; onBack: () => void }) {
  return (
    <Shell>
      <div className="panel mx-auto max-w-xl p-6" role="alert">
        <div className="flex items-center gap-3">
          <ApexEmblem className="h-12 w-12" />
          <h1 className="font-display text-xl font-bold text-gold-300">APEX is not connected yet</h1>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-marble-300">
          The campaign cannot be joined because this website was built without its connection to the campaign server. No local game was started –
          nothing could be saved or shared here.
        </p>
        <div className="mt-4 rounded-lg border border-blood-400/40 bg-blood-600/15 p-3 text-xs text-red-200">
          Missing build variables: <b className="font-mono">{missing.join(', ')}</b>
        </div>
        <details className="mt-4 text-xs leading-relaxed text-marble-500">
          <summary className="cursor-pointer text-marble-300">For the administrator: how to fix this</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-marble-300">
            <li>Vercel → project → Settings → Environment Variables.</li>
            <li>
              Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> for <b>Production</b> and <b>Preview</b>.
            </li>
            <li>
              Add the server variables <code>SUPABASE_URL</code> and <code>SUPABASE_SECRET_KEY</code> (never with a <code>VITE_</code> prefix).
            </li>
            <li>Deployments → latest → ⋯ → Redeploy. VITE variables only take effect after a new build.</li>
            <li>
              Check <a className="text-gold-300 underline" href="/api/apex?op=health">/api/apex?op=health</a> – everything should be <code>true</code>.
            </li>
          </ol>
          <p className="mt-2">Full guide in the repository: docs/SETUP_DE.md.</p>
        </details>
        <button className="btn btn-ghost mt-5" onClick={onBack}>
          ← Back to the welcome screen
        </button>
      </div>
    </Shell>
  );
}
