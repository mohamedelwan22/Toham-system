import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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
  /**
   * التوكن اللي الخادم بيرجّعه بعد تغيير كلمة المرور.
   *
   * تغيير الباسورد بيلغي كل التوكنات القديمة، فالتوكن اللي في المتصفح ده كمان
   * بيبقى باطلًا. الخادم بيبعت توكنًا جديدًا لنفس الجلسة، وده اللي بيتحفظ هنا
   * عشان المستخدم يفضل في شاشته بدل ما يتحوّل لصفحة الدخول وهو لسه حالًا حفظ.
   */
  replaceToken: (token: string) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** شكل /auth/me: الدور هنا هو اللي في التوكن نفسه، مش نسخة محفوظة في المتصفح. */
type MePayload = {
  userId: string;
  name: string;
  username: string | null;
  role: 'admin' | 'rep';
  repId: string | null;
};

function toSessionUser(payload: MePayload): SessionUser {
  return {
    id: payload.userId,
    name: payload.name,
    username: payload.username ?? undefined,
    role: payload.role,
    repId: payload.repId,
  };
}

function readStoredUser(): SessionUser | null {
  const raw = localStorage.getItem('user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }): JSX.Element | null {
  const [user, setUser] = useState<SessionUser | null>(readStoredUser);
  // الشاشة بتتبني من نسخة المتصفح، والتوكن ممكن يبقى حساب تاني: نفس الأصل
  // بيتشارك في localStorage، فمندوب دخل في تاب تاني بيبدّل التوكن تحت مدير
  // لسه فاتح شاشته. أول تحميل بيسأل الخادم مين صاحب التوكن فعلًا، فالدور في
  // الشاشة يطابق الدور اللي الخادم بيسمح بيه بدل شاشة إدارة كل طلبها 403.
  const [sessionChecked, setSessionChecked] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      setSessionChecked(true);
      return undefined;
    }
    let alive = true;
    // الطلب اللي ما بيرجعش (سيرفر بيعيد التشغيل مثلًا) كان بيسيب الشاشة بيضاء
    // للأبد. بعد مهلة قصيرة بنرسم بالجلسة المحفوظة، والخادم لسه هو الحكم على
    // كل طلب بعده.
    const settle = setTimeout(() => {
      if (alive) setSessionChecked(true);
    }, 4000);
    api
      .get('/auth/me')
      .then((res) => {
        if (!alive) return;
        const fresh = toSessionUser(res.data.data as MePayload);
        localStorage.setItem('user', JSON.stringify(fresh));
        setUser(fresh);
      })
      .catch(() => {
        // 401 بيتولاه الـinterceptor (يمسح التوكن ويوديه على /login).
        // أي فشل تاني (شبكة مثلًا) بيسيب الجلسة المحفوظة زي ما هي.
      })
      .finally(() => {
        clearTimeout(settle);
        if (alive) setSessionChecked(true);
      });
    return () => {
      alive = false;
      clearTimeout(settle);
    };
  }, []);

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
        const fresh = toSessionUser(res.data.data as MePayload);
        localStorage.setItem('user', JSON.stringify(fresh));
        setUser(fresh);
      },
      replaceToken(token): void {
        localStorage.setItem('token', token);
      },
    }),
    [user]
  );

  // مفيش رسم قبل ما نعرف مين صاحب التوكن، عشان ما تطلعش شاشة بدور غلط لحظة.
  if (!sessionChecked) return null;

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
