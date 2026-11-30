'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { apiGet, apiPost, getStoredTokens, setStoredTokens } from './api';

export type RoleName =
  | 'EMPLOYEE'
  | 'MANAGER'
  | 'HR_OFFICER'
  | 'PAYROLL_SPECIALIST'
  | 'ADMINISTRATOR';

export interface AuthUser {
  id: string;
  email: string;
  organizationId: string;
  organization?: {
    id: string;
    name: string;
    code: string;
    timezone: string;
    currency: string;
  };
  roles: RoleName[];
  permissions: string[];
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    employmentStatus?: string;
    department?: { id: string; name: string; code: string } | null;
    designation?: { id: string; title: string } | null;
  } | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (...perms: string[]) => boolean;
  hasRole: (...roles: RoleName[]) => boolean;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);
  const router = useRouter();

  const refreshProfile = React.useCallback(async () => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const profile = await apiGet<AuthUser>('/auth/me');
      setUser(profile);
    } catch {
      setStoredTokens(null, null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const login = React.useCallback(async (email: string, password: string) => {
    const res = await apiPost<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    }>('/auth/login', { email, password });
    setStoredTokens(res.accessToken, res.refreshToken);
    const fullProfile = await apiGet<AuthUser>('/auth/me');
    setUser(fullProfile);
  }, []);

  const logout = React.useCallback(async () => {
    const { refreshToken } = getStoredTokens();
    try {
      await apiPost('/auth/logout', { refreshToken });
    } catch {
      // Ignore logout errors when session already expired
    }
    setStoredTokens(null, null);
    setUser(null);
    router.push('/login');
  }, [router]);

  const hasPermission = React.useCallback(
    (...perms: string[]) => {
      if (!user) return false;
      return perms.some((p) => user.permissions.includes(p));
    },
    [user]
  );

  const hasRole = React.useCallback(
    (...roles: RoleName[]) => {
      if (!user) return false;
      return roles.some((r) => user.roles.includes(r));
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, refreshProfile, hasPermission, hasRole }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
