import {ShieldAlert} from 'lucide-react';
import React from 'react';
import {Navigate, Route, Routes} from 'react-router-dom';
import {AdminLayout} from '../../components/admin/AdminLayout';
import {AdminAuthProvider, useAdminAuth} from '../../context/AdminAuthContext';
import {AdminAppearancePage} from './AdminAppearancePage';
import {AdminBannersPage} from './AdminBannersPage';
import {AdminBroadcastsPage} from './AdminBroadcastsPage';
import {AdminCategoriesPage} from './AdminCategoriesPage';
import {AdminCouponsPage} from './AdminCouponsPage';
import {AdminControlCenterPage} from './AdminControlCenterPage';
import {AdminCustomersPage} from './AdminCustomersPage';
import {AdminDashboardPage} from './AdminDashboardPage';
import {AdminDeliveryPage} from './AdminDeliveryPage';
import {AdminFinancePage} from './AdminFinancePage';
import {AdminIntegrationsPage} from './AdminIntegrationsPage';
import {AdminLoginPage} from './AdminLoginPage';
import {AdminLogsPage} from './AdminLogsPage';
import {AdminOrdersPage} from './AdminOrdersPage';
import {AdminOperationsPage} from './AdminOperationsPage';
import {AdminProductsPage} from './AdminProductsPage';
import {AdminSellersShopsPage} from './AdminSellersShopsPage';
import {AdminSettingsPage} from './AdminSettingsPage';
import {AdminStaffPage} from './AdminStaffPage';
import {AdminSecurityCenterPage} from './AdminSecurityCenterPage';
import {AdminTrustSafetyPage} from './AdminTrustSafetyPage';
import {AdminMarketplaceEngagementPage} from './AdminMarketplaceEngagementPage';

function PermissionGate({
  perm,
  children,
}: {
  perm: string;
  children: React.ReactNode;
}) {
  const {hasPermission} = useAdminAuth();
  if (!hasPermission(perm)) {
    return (
      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-10 text-center max-w-lg mx-auto my-8 space-y-3">
        <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
        <h2 className="font-display text-lg font-bold text-heading">
          Module Access Restricted
        </h2>
        <p className="text-sm text-muted">
          Your moderator account does not currently have permission to view this section. Ask the store owner to enable this module for your account.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}


function SuperAdminGate({children}: {children: React.ReactNode}) {
  const {admin} = useAdminAuth();
  if (admin?.role !== 'admin') return <Navigate to="/admin" replace />;
  return <>{children}</>;
}

export default function AdminApp() {
  return (
    <AdminAuthProvider>
      <Routes>
        <Route path="login" element={<AdminLoginPage />} />
        <Route element={<AdminLayout />}>
          <Route index element={<AdminDashboardPage />} />
          <Route
            path="orders"
            element={
              <PermissionGate perm="orders">
                <AdminOrdersPage />
              </PermissionGate>
            }
          />
          <Route
            path="products"
            element={
              <PermissionGate perm="products">
                <AdminProductsPage />
              </PermissionGate>
            }
          />
          <Route
            path="categories"
            element={
              <PermissionGate perm="categories">
                <AdminCategoriesPage />
              </PermissionGate>
            }
          />
          <Route
            path="sellers"
            element={
              <PermissionGate perm="sellers">
                <AdminSellersShopsPage />
              </PermissionGate>
            }
          />
          <Route
            path="finance"
            element={
              <PermissionGate perm="finance">
                <AdminFinancePage />
              </PermissionGate>
            }
          />
          <Route
            path="delivery"
            element={
              <PermissionGate perm="delivery">
                <AdminDeliveryPage />
              </PermissionGate>
            }
          />
          <Route
            path="trust"
            element={
              <PermissionGate perm="trust">
                <AdminTrustSafetyPage />
              </PermissionGate>
            }
          />
          <Route path="engagement" element={<PermissionGate perm="trust"><AdminMarketplaceEngagementPage /></PermissionGate>} />
          <Route
            path="customers"
            element={
              <PermissionGate perm="customers">
                <AdminCustomersPage />
              </PermissionGate>
            }
          />
          <Route
            path="banners"
            element={
              <PermissionGate perm="banners">
                <AdminBannersPage />
              </PermissionGate>
            }
          />
          <Route
            path="broadcasts"
            element={
              <PermissionGate perm="banners">
                <AdminBroadcastsPage />
              </PermissionGate>
            }
          />
          <Route
            path="coupons"
            element={
              <PermissionGate perm="coupons">
                <AdminCouponsPage />
              </PermissionGate>
            }
          />
          <Route
            path="appearance"
            element={
              <PermissionGate perm="settings">
                <AdminAppearancePage />
              </PermissionGate>
            }
          />
          <Route
            path="settings"
            element={
              <PermissionGate perm="settings">
                <AdminSettingsPage />
              </PermissionGate>
            }
          />
          <Route path="control-center" element={<SuperAdminGate><AdminControlCenterPage /></SuperAdminGate>} />
          <Route path="staff" element={<SuperAdminGate><AdminStaffPage /></SuperAdminGate>} />
          <Route path="security" element={<SuperAdminGate><AdminSecurityCenterPage /></SuperAdminGate>} />
          <Route path="integrations" element={<SuperAdminGate><AdminIntegrationsPage /></SuperAdminGate>} />
          <Route path="operations" element={<SuperAdminGate><AdminOperationsPage /></SuperAdminGate>} />
          <Route
            path="logs"
            element={
              <PermissionGate perm="logs">
                <AdminLogsPage />
              </PermissionGate>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </AdminAuthProvider>
  );
}
