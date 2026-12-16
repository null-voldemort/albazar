import {lazy, Suspense} from 'react';
import {BrowserRouter, Route, Routes} from 'react-router-dom';
import {ToastContainer} from './components/common/ToastContainer';
import {StoreLayout} from './components/layout/StoreLayout';
import {AuthProvider} from './context/AuthContext';
import {CartProvider} from './context/CartContext';
import {StoreProvider} from './context/StoreContext';
import {AccountPage} from './pages/store/AccountPage';
import {AuthPage} from './pages/store/AuthPage';
import {CheckoutPage} from './pages/store/CheckoutPage';
import {HomePage} from './pages/store/HomePage';
import {InfoPage} from './pages/store/InfoPage';
import {NotFoundPage} from './pages/store/NotFoundPage';
import {OrderConfirmationPage} from './pages/store/OrderConfirmationPage';
import {ProductDetailPage} from './pages/store/ProductDetailPage';
import {ProductsPage} from './pages/store/ProductsPage';
import {ShopsDirectoryPage} from './pages/store/ShopsDirectoryPage';
import {ShopStorefrontPage} from './pages/store/ShopStorefrontPage';
import {TrackOrderPage} from './pages/store/TrackOrderPage';

// Admin & Seller portals are completely separate and lazy-loaded only when visiting /admin or /seller
const AdminApp = lazy(() => import('./pages/admin/AdminApp'));
const SellerPortalApp = lazy(() => import('./pages/seller/SellerPortalApp'));

export default function App() {
  return (
    <BrowserRouter>
      <StoreProvider>
        <AuthProvider>
          <CartProvider>
            <Routes>
              <Route
                path="/admin/*"
                element={
                  <Suspense
                    fallback={
                      <div className="min-h-screen flex items-center justify-center bg-surface text-sm text-muted">
                        Loading...
                      </div>
                    }
                  >
                    <AdminApp />
                  </Suspense>
                }
              />
              <Route
                path="/seller/*"
                element={
                  <Suspense
                    fallback={
                      <div className="min-h-screen flex items-center justify-center bg-surface text-sm text-muted">
                        Loading Seller Portal...
                      </div>
                    }
                  >
                    <SellerPortalApp />
                  </Suspense>
                }
              />

              <Route
                path="/"
                element={
                  <StoreLayout>
                    <HomePage />
                  </StoreLayout>
                }
              />
              <Route
                path="/shops"
                element={
                  <StoreLayout>
                    <ShopsDirectoryPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/shop"
                element={
                  <StoreLayout>
                    <ProductsPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/shop/:slug"
                element={
                  <StoreLayout>
                    <ShopStorefrontPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/product/:slug"
                element={
                  <StoreLayout>
                    <ProductDetailPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/checkout"
                element={
                  <StoreLayout>
                    <CheckoutPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/order-confirmation/:orderNumber"
                element={
                  <StoreLayout>
                    <OrderConfirmationPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/track-order"
                element={
                  <StoreLayout>
                    <TrackOrderPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/login"
                element={
                  <StoreLayout>
                    <AuthPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/auth"
                element={
                  <StoreLayout>
                    <AuthPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/account"
                element={
                  <StoreLayout>
                    <AccountPage />
                  </StoreLayout>
                }
              />
              <Route
                path="/terms"
                element={
                  <StoreLayout>
                    <InfoPage type="terms" />
                  </StoreLayout>
                }
              />
              <Route
                path="/privacy"
                element={
                  <StoreLayout>
                    <InfoPage type="privacy" />
                  </StoreLayout>
                }
              />
              <Route
                path="*"
                element={
                  <StoreLayout>
                    <NotFoundPage />
                  </StoreLayout>
                }
              />
            </Routes>
            <ToastContainer />
          </CartProvider>
        </AuthProvider>
      </StoreProvider>
    </BrowserRouter>
  );
}
