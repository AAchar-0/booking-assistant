// Who is logged in, available to every component through React context.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());     // if there is no token there is nothing to check

  // A returning visitor stays signed in. The server hands back a fresh token each visit, so the 30 days start again.
  // If the server is still waking up (free hosting) the saved sign-in is kept and we try again; only a refusal signs the person out.
  useEffect(() => {
    if (!getToken()) return undefined;
    let cancelled = false; let tries = 0;
    const check = () => api('/me').then((r) => {
      if (cancelled) return;
      if (r.token) setToken(r.token);
      setUser(r.user); setReady(true);
    }).catch((e) => {
      if (cancelled) return;
      if (e.status === 401 || e.status === 403) { setToken(null); setUser(null); setReady(true); return; }
      tries += 1;
      if (tries < 25) setTimeout(check, 3000); else setReady(true);
    });
    check();
    return () => { cancelled = true; };
  }, []);

  // Returns { challenge } when the server wants an emailed code next, or the user when sign-in is complete.
  const authenticate = useCallback(async (path, body) => {
    const result = await api(path, { method: 'POST', body });
    if (result.challenge) return { challenge: result.challenge };
    setToken(result.token);
    setUser(result.user);
    return { user: result.user };
  }, []);

  const value = useMemo(() => ({
    user, ready,
    login: (email, password, captcha) => authenticate('/auth/login', { email, password, ...captcha }),
    register: (email, fullName, password, captcha) => authenticate('/auth/register', { email, fullName, password, ...captcha }),
    verify: (challengeId, code) => authenticate('/auth/verify', { challengeId, code }),
    logout: () => { setToken(null); setUser(null); },
  }), [user, ready, authenticate]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
