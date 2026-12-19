import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {apiFetch} from '../lib/api';
import type {AdminUser} from '../types';

export interface AdminAuthTransition {
  mfaRequired?: boolean;
  mfaEnrollmentRequired?: boolean;
  user?: AdminUser;
}

export interface AdminMfaEnrollment {
  secret: string;
  otpauthUrl: string;
  expiresAt: string;
}

interface AdminAuthContextValue {
  admin: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AdminAuthTransition>;
  setupInitial: (name: string, email: string, password: string, setupToken?: string) => Promise<AdminAuthTransition>;
  startMfaEnrollment: () => Promise<AdminMfaEnrollment>;
  completeMfaEnrollment: (code: string) => Promise<string[]>;
  verifyMfa: (code: string) => Promise<AdminUser>;
  logout: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({children}: {children: React.ReactNode}) {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{user: AdminUser}>('/api/admin/auth/me')
      .then((res) => setAdmin(res.user))
      .catch(() => setAdmin(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    return apiFetch<AdminAuthTransition>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({email, password}),
    });
  }, []);

  const setupInitial = useCallback(async (name: string, email: string, password: string, setupToken = '') => {
    return apiFetch<AdminAuthTransition>('/api/admin/auth/setup-initial', {
      method: 'POST',
      body: JSON.stringify({name, email, password, setupToken}),
    });
  }, []);

  const startMfaEnrollment = useCallback(async () => {
    return apiFetch<AdminMfaEnrollment>('/api/admin/auth/mfa/enroll/start', {method: 'POST'});
  }, []);

  const completeMfaEnrollment = useCallback(async (code: string) => {
    const result = await apiFetch<{user: AdminUser; recoveryCodes: string[]}>(
      '/api/admin/auth/mfa/enroll/verify',
      {method: 'POST', body: JSON.stringify({code})}
    );
    setAdmin(result.user);
    return result.recoveryCodes;
  }, []);

  const verifyMfa = useCallback(async (code: string) => {
    const result = await apiFetch<{user: AdminUser}>('/api/admin/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({code}),
    });
    setAdmin(result.user);
    return result.user;
  }, []);

  const logout = useCallback(async () => {
    await apiFetch('/api/admin/auth/logout', {method: 'POST'});
    setAdmin(null);
  }, []);

  const hasPermission = useCallback((perm: string) => {
    if (!admin) return false;
    if (admin.role === 'admin' || admin.permissions.includes('*')) return true;
    return admin.permissions.includes(perm);
  }, [admin]);

  return (
    <AdminAuthContext.Provider value={{
      admin, loading, login, setupInitial, startMfaEnrollment,
      completeMfaEnrollment, verifyMfa, logout, hasPermission,
    }}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return ctx;
}
