import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

export type SessionUser = {
  id: string;
  name: string;
  username?: string;
  role: 'admin' | 'rep';
  repId: string | null;
};

type AuthContextValue = {
  user: SessionUser | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredUser(): SessionUser | null {
  const raw = localStorage.getItem('user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(readStoredUser);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      async login(username, password) {
        const res = await api.post('/auth/login', { username, password });
        const { token, user: sessionUser } = res.data.data as {
          token: string;
          user: SessionUser;
        };
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(sessionUser));
        setUser(sessionUser);
      },
      logout() {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
      },
    }),
    [user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
