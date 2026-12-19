import {ArrowLeft, CheckCircle2, Copy, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserPlus} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Navigate, useNavigate} from 'react-router-dom';
import {BrandLogo} from '../../components/common/BrandLogo';
import {useAdminAuth, type AdminMfaEnrollment} from '../../context/AdminAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch, STOREFRONT_BASE_URL} from '../../lib/api';

type AuthStep = 'credentials' | 'enroll' | 'verify' | 'recovery';

export function AdminLoginPage() {
  const {
    admin, login, setupInitial, startMfaEnrollment,
    completeMfaEnrollment, verifyMfa,
  } = useAdminAuth();
  const {settings, addToast} = useStore();
  const navigate = useNavigate();

  const [needsSetup, setNeedsSetup] = useState(false);
  const [requiresSetupToken, setRequiresSetupToken] = useState(false);
  const [setupAllowed, setSetupAllowed] = useState(true);
  const [checking, setChecking] = useState(true);
  const [step, setStep] = useState<AuthStep>('credentials');
  const [enrollment, setEnrollment] = useState<AdminMfaEnrollment | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [setupToken, setSetupToken] = useState('');
  const [name, setName] = useState('Store Owner');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{needsSetup: boolean; requiresSetupToken: boolean; setupAllowed: boolean}>('/api/admin/auth/setup-status')
      .then((result) => {
        setNeedsSetup(result.needsSetup);
        setRequiresSetupToken(Boolean(result.requiresSetupToken));
        setSetupAllowed(result.setupAllowed !== false);
      })
      .catch(() => setSetupAllowed(false))
      .finally(() => setChecking(false));
  }, []);

  if (admin && step !== 'recovery') return <Navigate to="/" replace />;

  const hasMinLen = password.length >= 12;
  const hasLetterAndNum = /[A-Za-z]/.test(password) && /\d/.test(password);

  const moveToMfaStep = async (transition: {mfaRequired?: boolean; mfaEnrollmentRequired?: boolean}) => {
    if (transition.mfaEnrollmentRequired) {
      const nextEnrollment = await startMfaEnrollment();
      setEnrollment(nextEnrollment);
      setStep('enroll');
      return;
    }
    if (transition.mfaRequired) {
      setStep('verify');
      return;
    }
    throw new Error('The sign-in could not be completed. Please try again.');
  };

  const handleCredentials = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (needsSetup) {
      if (!setupAllowed) {
        setError('Owner setup is unavailable. Contact the platform administrator.');
        return;
      }
      if (!hasMinLen || !hasLetterAndNum) {
        setError('Use a password of at least 12 characters containing letters and numbers.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const transition = needsSetup
        ? await setupInitial(name, email, password, setupToken)
        : await login(email, password);
      await moveToMfaStep(transition);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (step === 'enroll') {
        const codes = await completeMfaEnrollment(code.trim());
        setRecoveryCodes(codes);
        setCode('');
        setStep('recovery');
        return;
      }
      await verifyMfa(code.trim());
      addToast(`Signed in to ${settings.store_name || 'Al Bazar'} Control.`);
      navigate('/', {replace: true});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      addToast('Recovery codes copied. Store them somewhere private.');
    } catch {
      setError('Copy failed. Select and copy the recovery codes manually.');
    }
  };

  const finishRecovery = () => {
    setRecoveryCodes([]);
    addToast('Multi-factor authentication is enabled.');
    navigate('/', {replace: true});
  };

  const title = step === 'credentials'
    ? (needsSetup ? 'Create Owner Account' : 'Control Sign In')
    : step === 'enroll'
      ? 'Secure Your Account'
      : step === 'verify'
        ? 'Two-Step Verification'
        : 'Save Your Recovery Codes';

  return (
    <div className="min-h-screen bg-surface flex flex-col justify-between px-4 py-8 sm:py-12">
      <div className="max-w-md w-full mx-auto flex items-center justify-between text-xs text-muted pb-4">
        <a href={STOREFRONT_BASE_URL} className="inline-flex items-center gap-1.5 hover:text-heading transition-colors font-medium">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Storefront
        </a>
        <span className="inline-flex items-center gap-1.5 font-medium text-primary">
          <Lock className="w-3.5 h-3.5" /> Al Bazar Control
        </span>
      </div>

      <div className="w-full max-w-md mx-auto bg-bg border border-border rounded-[var(--ab-radius-card)] p-6 sm:p-8 space-y-6">
        <div className="space-y-3 border-b border-border pb-5">
          <a href={STOREFRONT_BASE_URL} className="inline-block"><BrandLogo heightClass="h-11" /></a>
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            {step === 'credentials' && needsSetup ? <UserPlus className="w-4 h-4 shrink-0" /> : <ShieldCheck className="w-4 h-4 shrink-0" />}
            <span>{settings.store_name || 'Al Bazar'} · {step === 'credentials' ? (needsSetup ? 'Owner Provisioning' : 'Administrator Access') : 'Account Security'}</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-heading tracking-tight">{title}</h1>
          <p className="text-sm text-muted leading-relaxed">
            {step === 'credentials' && (needsSetup
              ? 'Create the primary owner account. You will then secure it with an authenticator app.'
              : 'Sign in with your administrator or staff credentials. A second verification step is required.')}
            {step === 'enroll' && 'Add Al Bazar to an authenticator app, then enter the current six-digit code to finish securing this account.'}
            {step === 'verify' && 'Enter the current code from your authenticator app. A one-time recovery code can also be used.'}
            {step === 'recovery' && 'These recovery codes are displayed only once. Save them somewhere private and separate from this device.'}
          </p>
        </div>

        {error && <div role="alert" className="p-3 rounded-[var(--ab-radius-input)] bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">{error}</div>}

        {checking && step === 'credentials' ? (
          <div className="py-8 text-center text-sm text-muted">Preparing secure sign-in...</div>
        ) : null}

        {!checking && step === 'credentials' && (
          <form onSubmit={handleCredentials} className="space-y-4">
            {!setupAllowed && needsSetup && <div role="alert" className="p-3 rounded-[var(--ab-radius-input)] bg-amber-50 border border-amber-200 text-xs text-amber-900">Owner setup is not available right now.</div>}
            {needsSetup && requiresSetupToken && (
              <div>
                <label className="block text-xs font-medium text-heading mb-1.5">Owner Setup Token *</label>
                <input required type="password" autoComplete="off" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} className="w-full h-10 px-3.5 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
              </div>
            )}
            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-heading mb-1.5">Full Name *</label>
                <input required minLength={2} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className="w-full h-10 px-3.5 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-heading mb-1.5">Email Address *</label>
              <input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="w-full h-10 px-3.5 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1.5">Password *</label>
              <div className="relative flex items-center">
                <input required type={showPassword ? 'text' : 'password'} autoComplete={needsSetup ? 'new-password' : 'current-password'} minLength={needsSetup ? 12 : 1} value={password} onChange={(event) => setPassword(event.target.value)} className="w-full h-10 pl-3.5 pr-10 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-2.5 p-1 text-muted hover:text-heading cursor-pointer">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            {needsSetup && (
              <>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1.5">Confirm Password *</label>
                  <input required type="password" autoComplete="new-password" minLength={12} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="w-full h-10 px-3.5 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
                </div>
                <div className="p-3 rounded-[var(--ab-radius-input)] bg-surface border border-border space-y-1.5 text-xs">
                  <div className={`flex items-center gap-1.5 ${hasMinLen ? 'text-primary font-medium' : 'text-muted'}`}><CheckCircle2 className="w-3.5 h-3.5" />At least 12 characters</div>
                  <div className={`flex items-center gap-1.5 ${hasLetterAndNum ? 'text-primary font-medium' : 'text-muted'}`}><CheckCircle2 className="w-3.5 h-3.5" />Contains letters and numbers</div>
                </div>
              </>
            )}
            <button type="submit" disabled={submitting || (needsSetup && !setupAllowed)} className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer">
              {submitting ? 'Verifying...' : needsSetup ? 'Create Owner Account' : 'Continue'}
            </button>
          </form>
        )}

        {step === 'enroll' && enrollment && (
          <form onSubmit={handleMfaSubmit} className="space-y-4">
            <div className="rounded-[var(--ab-radius-input)] border border-border bg-surface p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-heading"><KeyRound className="w-4 h-4" />Authenticator setup</div>
              <p className="text-xs text-muted">In your authenticator app, add a time-based account and enter this key:</p>
              <div className="rounded-md bg-bg border border-border p-3 text-center font-mono text-sm tracking-widest break-all select-all">{enrollment.secret}</div>
              <button type="button" onClick={() => navigator.clipboard?.writeText(enrollment.secret).then(() => addToast('Authenticator key copied.'))} className="inline-flex items-center gap-1.5 text-xs font-medium text-primary"><Copy className="w-3.5 h-3.5" />Copy key</button>
              <p className="text-[11px] text-muted">Account: {email || 'Al Bazar administrator'} · Issuer: Al Bazar · Time-based · 6 digits</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1.5">Current authenticator code</label>
              <input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" className="w-full h-12 text-center text-xl tracking-[0.4em] font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
            </div>
            <button type="submit" disabled={submitting || code.length !== 6} className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold disabled:opacity-60">{submitting ? 'Verifying...' : 'Enable MFA and Continue'}</button>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleMfaSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1.5">Authenticator or recovery code</label>
              <input required autoFocus autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/\s/g, '').slice(0, 64))} placeholder="6-digit code or recovery code" className="w-full h-12 text-center text-lg tracking-wider font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none" />
              <p className="mt-2 text-[11px] text-muted">Each recovery code can be used once.</p>
            </div>
            <button type="submit" disabled={submitting || code.length < 6} className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold disabled:opacity-60">{submitting ? 'Verifying...' : 'Verify and Sign In'}</button>
          </form>
        )}

        {step === 'recovery' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-[var(--ab-radius-input)] border border-border bg-surface p-3">
              {recoveryCodes.map((value) => <code key={value} className="text-center text-xs font-mono text-heading py-1 select-all">{value}</code>)}
            </div>
            <button type="button" onClick={copyRecoveryCodes} className="w-full h-10 rounded-[var(--ab-radius-btn)] border border-border text-sm font-semibold text-heading inline-flex items-center justify-center gap-2"><Copy className="w-4 h-4" />Copy recovery codes</button>
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-[var(--ab-radius-input)] p-3">Save these codes before continuing. They cannot be displayed again. Anyone with a recovery code can sign in to this account.</div>
            <button type="button" onClick={finishRecovery} className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold">I've saved my recovery codes</button>
          </div>
        )}
      </div>

      <div className="max-w-md w-full mx-auto text-center text-[11px] text-muted pt-4">{settings.store_name || 'Al Bazar'} · Secure Administration</div>
    </div>
  );
}
