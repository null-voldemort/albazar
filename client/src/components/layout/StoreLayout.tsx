import React from 'react';
import {useStore} from '../../context/StoreContext';
import {CartDrawer} from './CartDrawer';
import {Footer} from './Footer';
import {Navbar} from './Navbar';

export function StoreLayout({children}: {children: React.ReactNode}) {
  const {settings} = useStore();

  return (
    <div className="min-h-screen flex flex-col bg-bg text-text">
      <Navbar />

      {settings.platform_maintenance_enabled === 'true' && (
        <div role="status" className="bg-slate-900 border-b border-slate-700 px-4 py-3 text-center text-sm text-white no-print">
          <span className="font-semibold">Temporary maintenance:</span> {settings.platform_maintenance_message || 'The marketplace is temporarily in read-only mode.'} Browsing remains available; sign-in, account changes, cart updates and new orders are paused.
        </div>
      )}

      {settings.platform_maintenance_enabled !== 'true' && settings.accepting_orders === 'false' && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 text-center text-sm text-amber-900 no-print">
          {settings.closed_message ||
            'Al Bazar is temporarily closed for restocking and will reopen shortly.'}
        </div>
      )}

      <main className="flex-1">{children}</main>

      <Footer />
      <CartDrawer />
    </div>
  );
}
