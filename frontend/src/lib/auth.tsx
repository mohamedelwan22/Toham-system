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
  /** بعد تعديل بيانات الحساب: بيقرا /auth/me ويحدّث الجلسة والاسم في الشاشة. */
  refresh: () => Promise<void>;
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
      async refresh() {
        const res = await api.get('/auth/me');
        const d = res.data.data as {
          userId: string;
          name: string;
          username: string | null;
          role: 'admin' | 'rep';
          repId: string | null;
        };
        const fresh: SessionUser = {
          id: d.userId,
          name: d.name,
          username: d.username ?? undefined,
          role: d.role,
          repId: d.repId,
        };
        localStorage.setItem('user', JSON.stringify(fresh));
        setUser(fresh);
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
