import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {apiFetch} from '../lib/api';
import type {CustomerUser} from '../types';

interface AuthContextValue {
  user: CustomerUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<CustomerUser>;
  signup: (payload: {
    name: string;
    email?: string;
    phone?: string;
    password: string;
  }) => Promise<CustomerUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({children}: {children: React.ReactNode}) {
  const [user, setUser] = useState<CustomerUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{user: CustomerUser | null}>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await apiFetch<{user: CustomerUser}>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({identifier, password}),
    });
    setUser(data.user);
    return data.user;
  }, []);

  const signup = useCallback(
    async (payload: {
      name: string;
      email?: string;
      phone?: string;
      password: string;
    }) => {
      const data = await apiFetch<{user: CustomerUser}>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setUser(data.user);
      return data.user;
    },
    []
  );

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', {method: 'POST'});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{user, loading, login, signup, logout, refreshUser}}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
