import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {ErrorBoundary} from './components/common/ErrorBoundary';
import {ToastContainer} from './components/common/ToastContainer';
import {StoreProvider} from './context/StoreContext';
import AdminApp from './pages/admin/AdminApp';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <StoreProvider>
          <AdminApp />
          <ToastContainer />
        </StoreProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
