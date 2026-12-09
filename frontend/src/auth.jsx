// Who is logged in, available to every component through React context.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());     // if there is no token there is nothing to check

  useEffect(() => {
    if (!getToken()) return;
    api('/me').then((r) => setUser(r.user)).catch(() => setUser(null)).finally(() => setReady(true));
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
