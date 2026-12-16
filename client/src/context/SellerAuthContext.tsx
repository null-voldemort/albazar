import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {apiFetch} from '../lib/api';
import type {SellerUser, Shop} from '../types';

export interface SellerRegisterInput {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  businessType: string;
  shopName: string;
  shopTagline: string;
  notes: string;
  password: string;
}

interface SellerAuthContextValue {
  seller: SellerUser | null;
  shop: Shop | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: SellerRegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setShop: React.Dispatch<React.SetStateAction<Shop | null>>;
}

const SellerAuthContext = createContext<SellerAuthContextValue | null>(null);

export function SellerAuthProvider({children}: {children: React.ReactNode}) {
  const [seller, setSeller] = useState<SellerUser | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch<{seller: SellerUser; shop: Shop | null}>(
        '/api/seller/auth/me'
      );
      setSeller(res.seller);
      setShop(res.shop);
    } catch {
      setSeller(null);
      setShop(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{seller: SellerUser; shop: Shop | null}>(
      '/api/seller/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({email, password}),
      }
    );
    setSeller(res.seller);
    setShop(res.shop);
  };

  const register = async (input: SellerRegisterInput) => {
    const res = await apiFetch<{seller: SellerUser; shop: Shop | null}>(
      '/api/seller/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    setSeller(res.seller);
    setShop(res.shop);
  };

  const logout = async () => {
    await apiFetch('/api/seller/auth/logout', {method: 'POST'});
    setSeller(null);
    setShop(null);
  };

  return (
    <SellerAuthContext.Provider
      value={{
        seller,
        shop,
        loading,
        login,
        register,
        logout,
        refresh,
        setShop,
      }}
    >
      {children}
    </SellerAuthContext.Provider>
  );
}

export function useSellerAuth() {
  const ctx = useContext(SellerAuthContext);
  if (!ctx) {
    throw new Error('useSellerAuth must be used inside SellerAuthProvider');
  }
  return ctx;
}
