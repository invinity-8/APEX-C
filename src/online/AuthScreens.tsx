/**
 * APEX 4.3 – sign-in: a name and a password, nothing else. A stranger sees no names, no roles and no characters, and learns
 * from the answer only that it did not fit. The one-time Game Master setup (setup code + new password) hides behind a small link.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApexEmblem, Spinner } from '../components/brand';
import { SwirlField } from '../entry/Portal';
import '../entry/entry.css';
import { api, ApiError } from './api';

export { ApexEmblem, Spinner };

export function AuthShell({ children, subtitle, wide = false }: { children: ReactNode; subtitle?: string; wide?: boolean }) {
  return (
    <main className="relative flex min-h-full items-center justify-center overflow-hidden px-4 py-10">
      <SwirlField />
      <div className={`relative w-full ${wide ? 'max-w-2xl' : 'max-w-[23rem]'}`}>
        <div className="mb-6 flex flex-col items-center text-center">
          <ApexEmblem className="h-24 w-24 drop-shadow-[0_0_26px_rgba(127,214,255,.4)]" />
          <h1 className="mt-2 pl-[0.35em] font-display text-4xl font-black tracking-[0.35em] text-gold-300">APEX</h1>
          {subtitle && <p className="mt-3 text-sm text-marble-300">{subtitle}</p>}
        </div>
        <div className="login-card">{children}</div>
      </div>
    </main>
  );
}

function PasswordField(props: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; name?: string }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-marble-300">
        {props.label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={props.name}
          type={show ? 'text' : 'password'}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete={props.autoComplete}
          required
          className="login-field pr-16"
        />
        <button
          type="button"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded px-2 py-1 text-[11px] text-marble-300 hover:text-gold-200"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

export function Message({ kind, children }: { kind: 'error' | 'info'; children: ReactNode }) {
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
        kind === 'error' ? 'border-blood-400/50 bg-blood-600/20 text-red-200' : 'border-gold-400/40 bg-gold-400/10 text-gold-200'
      }`}
    >
      {children}
    </div>
  );
}

/** Formats a wait time for humans ("45 s", "12 min"). */
const waitText = (s: number) => (s >= 90 ? `${Math.ceil(s / 60)} min` : `${s} s`);

/** The password is checked by the APEX server (Argon2id); on success it sets an HttpOnly session cookie. */
export function LoginPage({ onBack, onSignedIn }: { onBack: () => void; onSignedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'setup'>('login'), [name, setName] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState(''), [next, setNext] = useState(''), [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [wait, setWait] = useState(0), nameId = useId(), first = useRef<HTMLInputElement>(null);
  useEffect(() => { if (mode === 'login') first.current?.focus(); setError(null); }, [mode]);
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(id); }, [wait]);
  const send = async (e: FormEvent, go: () => Promise<unknown>) => {
    e.preventDefault(); if (busy || wait > 0) return; setBusy(true); setError(null);
    try { await go(); onSignedIn(); } catch (x) { const err = x instanceof ApiError ? x : new ApiError(0, String(x)); setError(err.message); if (err.code === 'rate_limited') setWait(err.retryAfter ?? 60); setPassword(''); } finally { setBusy(false); }
  };
  const note = error && <Message kind="error">{error}{wait > 0 && <span className="block pt-1 tabular-nums">You can try again in {waitText(wait)}.</span>}</Message>;
  return (
    <AuthShell>
      {mode === 'login' ? (
        <form className="space-y-4" aria-busy={busy} data-testid="login" onSubmit={(e) => void send(e, () => api.login(name.trim(), password))}>
          <div><label htmlFor={nameId} className="mb-1 block text-xs font-medium text-marble-300">Name</label><input ref={first} id={nameId} name="username" className="login-field" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required value={name} onChange={(e) => setName(e.target.value)} /></div>
          <PasswordField label="Password" name="password" value={password} onChange={setPassword} autoComplete="current-password" />
          {note}
          <button type="submit" className="btn btn-gold w-full py-2.5 text-sm" disabled={busy || wait > 0 || !password || !name.trim()}>{busy ? <Spinner /> : null}{busy ? 'One moment …' : 'Enter'}</button>
          <div className="flex justify-between text-[11px] text-marble-500"><button type="button" className="hover:text-gold-200" onClick={onBack}>← Back</button><button type="button" className="hover:text-gold-200" onClick={() => setMode('setup')}>Setup code</button></div>
        </form>
      ) : (
        <form className="space-y-4" aria-busy={busy} onSubmit={(e) => { if (next !== repeat) { e.preventDefault(); setError('The two passwords do not match.'); return; } void send(e, () => api.setup(code, next)); }}>
          <p className="text-xs leading-relaxed text-marble-300">Enter the one-time setup code and choose a new password.</p>
          <SetupCodeField value={code} onChange={setCode} />
          <PasswordField label="New password (at least 8 characters)" value={next} onChange={setNext} autoComplete="new-password" />
          <PasswordField label="Repeat the password" value={repeat} onChange={setRepeat} autoComplete="new-password" />
          {note}
          <button type="submit" className="btn btn-gold w-full py-2.5 text-sm" disabled={busy || wait > 0 || !code || !next}>{busy ? <Spinner /> : null} Set password and enter</button>
          <button type="button" className="text-[11px] text-marble-500 hover:text-gold-200" onClick={() => setMode('login')}>← Name and password</button>
        </form>
      )}
    </AuthShell>
  );
}

function SetupCodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-marble-300">
        Setup code
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase().slice(0, 40))}
        autoComplete="one-time-code"
        spellCheck={false}
        required
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        className="w-full rounded-lg border border-ink-500 bg-ink-900 px-3 py-2.5 text-center font-mono text-sm tracking-wider text-marble-50 placeholder:text-marble-500/40 focus:border-gold-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400/40"
      />
    </div>
  );
}

export function Splash({ text }: { text: string }) {
  return (
    <main className="relative flex min-h-full flex-col items-center justify-center gap-4 overflow-hidden" aria-busy="true">
      <SwirlField />
      <ApexEmblem loading className="relative h-36 w-36 drop-shadow-[0_0_30px_rgba(127,214,255,.45)]" />
      <p className="relative font-display text-sm tracking-[0.18em] text-marble-200" role="status">{text}</p>
    </main>
  );
}

export function MessageScreen({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <AuthShell>
      <h2 className="font-display text-lg font-bold text-marble-50">{title}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-marble-300">{children}</div>
      {actions && <div className="mt-5 flex flex-wrap gap-2">{actions}</div>}
    </AuthShell>
  );
}
