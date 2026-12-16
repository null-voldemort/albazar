import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Link, Navigate, useNavigate} from 'react-router-dom';
import {BrandLogo} from '../../components/common/BrandLogo';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';

export function AdminLoginPage() {
  const {admin, login, setupInitial} = useAdminAuth();
  const {settings, addToast} = useStore();
  const navigate = useNavigate();

  const [needsSetup, setNeedsSetup] = useState(false);
  const [requiresSetupToken, setRequiresSetupToken] = useState(false);
  const [checking, setChecking] = useState(true);

  const [setupToken, setSetupToken] = useState('');
  const [name, setName] = useState('Store Owner');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{
      needsSetup: boolean;
      requiresSetupToken: boolean;
      setupAllowed: boolean;
    }>('/api/admin/auth/setup-status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setRequiresSetupToken(Boolean(res.requiresSetupToken));
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  if (admin) {
    return <Navigate to="/admin" replace />;
  }

  const hasMinLen = password.length >= 8;
  const hasLetterAndNum = /[A-Za-z]/.test(password) && /\d/.test(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (needsSetup) {
      if (!hasMinLen || !hasLetterAndNum) {
        setError(
          'Owner password must be at least 8 characters and include both a letter and a number.'
        );
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (needsSetup) {
        await setupInitial(name, email, password, setupToken);
        addToast('Owner account created. Welcome to Al Bazar Operations.');
      } else {
        await login(email, password);
        addToast(`Signed in to ${settings.store_name || 'Al Bazar'} Console.`);
      }
      navigate('/admin');
    } catch (err: any) {
      setError(err?.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col justify-between px-4 py-8 sm:py-12">
      <div className="max-w-md w-full mx-auto flex items-center justify-between text-xs text-muted pb-4">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 hover:text-heading transition-colors font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Storefront
        </Link>
        <span className="inline-flex items-center gap-1.5 font-medium text-primary">
          <Lock className="w-3.5 h-3.5" />
          Protected Console
        </span>
      </div>

      <div className="w-full max-w-md mx-auto bg-bg border border-border rounded-[var(--ab-radius-card)] p-6 sm:p-8 space-y-6">
        <div className="space-y-3 border-b border-border pb-5">
          <Link to="/" className="inline-block">
            <BrandLogo heightClass="h-11" />
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            {needsSetup ? (
              <UserPlus className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0" />
            )}
            <span>
              {settings.store_name || 'Al Bazar'} ·{' '}
              {needsSetup ? 'First-Run Owner Setup' : 'Operations Sign In'}
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold text-heading tracking-tight">
            {needsSetup ? 'Create Owner Account' : 'Admin & Moderator Sign In'}
          </h1>
          <p className="text-sm text-muted leading-relaxed">
            {needsSetup
              ? 'Set up the primary administrator account to unlock the operations panel. Once created, you can add moderators with custom access checkboxes.'
              : 'Sign in with your administrator or moderator credentials.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--ab-radius-input)] bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800"
          >
            {error}
          </div>
        )}

        {checking ? (
          <div className="py-8 text-center text-sm text-muted">
            Checking workspace security status...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {needsSetup && requiresSetupToken && (
              <div>
                <label className="block text-xs font-medium text-heading mb-1.5">
                  Server Setup Token *
                </label>
                <input
                  required
                  type="password"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  placeholder="SETUP_TOKEN from .env"
                  className="w-full h-10 px-3.5 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
                />
              </div>
            )}

            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-heading mb-1.5">
                  Full Name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Tariqul Islam"
                  className="w-full h-10 px-3.5 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-heading mb-1.5">
                Work Email *
              </label>
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@albazar.com.bd"
                className="w-full h-10 px-3.5 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-heading mb-1.5">
                Password *
              </label>
              <div className="relative flex items-center">
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  minLength={needsSetup ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? 'Min 8 characters with letters & numbers' : 'Enter password'}
                  className="w-full h-10 pl-3.5 pr-10 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 p-1 text-muted hover:text-heading cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {needsSetup && (
              <>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1.5">
                    Confirm Password *
                  </label>
                  <input
                    required
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full h-10 px-3.5 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="p-3 rounded-[var(--ab-radius-input)] bg-surface border border-border space-y-1.5 text-xs">
                  <p className="font-medium text-heading">Password security rules:</p>
                  <div
                    className={`flex items-center gap-1.5 ${
                      hasMinLen ? 'text-primary font-medium' : 'text-muted'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>At least 8 characters</span>
                  </div>
                  <div
                    className={`flex items-center gap-1.5 ${
                      hasLetterAndNum ? 'text-primary font-medium' : 'text-muted'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Contains both letters and numbers</span>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting
                ? 'Verifying...'
                : needsSetup
                ? 'Create Owner Account & Enter'
                : 'Sign In to Console'}
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-border text-[11px] text-muted flex items-center justify-between gap-2">
          <span>Session protected · Rate limited</span>
          <span>Cash on Delivery Storefront</span>
        </div>
      </div>

      <div className="max-w-md w-full mx-auto text-center text-[11px] text-muted pt-4">
        {settings.store_name || 'Al Bazar'} Operations & Inventory Control
      </div>
    </div>
  );
}
