// Log in or create an account. Steps: details and the picture check, then (when the studio has email set up) a six-digit code.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../context.js';
import { Notice, errorText } from '../ui.jsx';
import Icon from '../icons.jsx';
import { PasswordField, StatusButton, useStatus } from '../components/Controls.jsx';

export default function AuthPage({ next }) {
  const config = useConfig();
  const { user, login, register, verify } = useAuth();
  const [resendStatus, runResend] = useStatus();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', fullName: '', password: '' });
  const [captcha, setCaptcha] = useState(null);          // { id, svg }
  const [answer, setAnswer] = useState('');
  const [challenge, setChallenge] = useState(null);      // set when a code was emailed
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  // "New picture": every picture works once, so a wrong guess always needs a fresh one.
  const newCaptcha = useCallback(() => {
    if (!config.captcha) return;
    setAnswer('');
    api('/auth/captcha').then(setCaptcha).catch((e) => setError(errorText(e)));
  }, [config.captcha]);
  useEffect(newCaptcha, [newCaptcha]);
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const finish = () => {
    // "next" is only followed if it is a path inside this app (never an outside address).
    const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
    window.location.hash = `#${target}`;
  };
  // As soon as someone is signed in, leave this page (also covers opening the login page while already signed in).
  useEffect(() => { if (user) finish(); }, [user]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const proof = config.captcha ? { captchaId: captcha?.id, captchaAnswer: answer.trim() } : {};
    try {
      const r = mode === 'login' ? await login(form.email, form.password, proof) : await register(form.email, form.fullName, form.password, proof);
      if (r.challenge) { setChallenge(r.challenge); setWait(r.challenge.resendAfterSeconds ?? 60); } else finish();
    } catch (err) { setError(errorText(err)); newCaptcha(); }
    finally { setBusy(false); }
  }

  async function confirm(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await verify(challenge.id, code.trim()); finish(); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  const resend = () => runResend(async () => {
    setError('');
    try { const r = await api('/auth/resend', { method: 'POST', body: { challengeId: challenge.id } }); setChallenge(r.challenge); setWait(r.challenge.resendAfterSeconds ?? 60); setCode(''); return true; }
    catch (err) { setError(errorText(err)); return false; }
  });

  if (challenge) {
    return (
      <section className="narrow">
        <h1>Enter your code</h1>
        <p>We sent a six-digit code to <strong>{challenge.email}</strong>. It works for {challenge.minutes} minutes.</p>
        <form onSubmit={confirm}>
          <label>Code
            <input className="code-input" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required autoComplete="one-time-code" value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          <Notice kind="error">{error}</Notice>
          <div className="btn-row">
            <button type="submit" className="button" disabled={busy || code.length !== 6}><Icon name="check" size={18} />{busy ? 'Checking...' : 'Confirm'}</button>
            <StatusButton type="button" className="button alt" status={resendStatus} disabled={wait > 0} onClick={resend} label={wait > 0 ? `New code in ${wait}s` : 'Send a new code'} busyText="Sending..." doneText="Code sent" />
          </div>
        </form>
        <p><button type="button" className="link-button" onClick={() => { setChallenge(null); setCode(''); setError(''); newCaptcha(); }}>Back</button></p>
      </section>
    );
  }

  return (
    <section className="narrow">
      <h1>{mode === 'login' ? 'Log in' : 'Create an account'}</h1>
      <form onSubmit={submit}>
        {mode === 'register' && (
          <label>Your name
            <input required maxLength="100" autoComplete="name" value={form.fullName} onChange={set('fullName')} />
          </label>
        )}
        <label>Email
          <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} />
        </label>
        <PasswordField label="Password" hint={mode === 'register' ? <span className="muted">(at least 10 characters)</span> : null}
          minLength={mode === 'register' ? 10 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={form.password} onChange={set('password')} />
        {config.captcha && (
          <div className="captcha">
            <span className="field-label">Type the letters you see</span>
            <div className="captcha-row">
              {captcha ? <img className="captcha-image" alt="Picture with letters" width="160" height="60" src={`data:image/svg+xml;utf8,${encodeURIComponent(captcha.svg)}`} /> : <span className="muted">Loading picture...</span>}
              <button type="button" className="icon-button" aria-label="Show a new picture" onClick={newCaptcha}><Icon name="refresh" size={20} /></button>
            </div>
            <input required autoComplete="off" autoCapitalize="none" spellCheck="false" maxLength="8" value={answer} onChange={(e) => setAnswer(e.target.value)} aria-label="Letters in the picture" />
          </div>
        )}
        <Notice kind="error">{error}</Notice>
        <button type="submit" className="button" disabled={busy || (config.captcha && !captcha)}>{busy ? 'Please wait...' : mode === 'login' ? 'Log in' : 'Create account'}</button>
      </form>
      <p>
        {mode === 'login' ? 'New here? ' : 'Already have an account? '}
        <button type="button" className="link-button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); newCaptcha(); }}>
          {mode === 'login' ? 'Create an account' : 'Log in'}
        </button>
      </p>
    </section>
  );
}
