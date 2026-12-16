import {Check, Eye, EyeOff, MapPin, PackageSearch, Tag, Truck} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import {Link, useNavigate, useSearchParams} from 'react-router-dom';
import {BrandLogo} from '../../components/common/BrandLogo';
import {useAuth} from '../../context/AuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {isValidBdPhone, normalizeBdPhone} from '../../lib/phone';

type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';

const inputClass =
  'w-full h-11 px-3.5 text-sm border border-border rounded-input bg-bg text-heading placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none transition-shadow';

const COPY: Record<AuthMode, {title: string; subtitle: string; cta: string}> = {
  login: {title: 'Sign in', subtitle: 'Welcome back! Sign in to continue shopping.', cta: 'Sign in'},
  signup: {title: 'Create your account', subtitle: 'Join in under a minute — it is free.', cta: 'Create account'},
  forgot: {
    title: 'Forgot your password?',
    subtitle: 'Enter your mobile number or email and we will help you get back in.',
    cta: 'Request password reset',
  },
  reset: {title: 'Set a new password', subtitle: 'Enter your reset token and choose a new password.', cta: 'Update password'},
};

function passwordChecks(value: string) {
  return {
    length: value.length >= 8,
    letter: /[A-Za-z]/.test(value),
    number: /\d/.test(value),
  };
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-heading mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted mt-1">{hint}</span>}
    </label>
  );
}

function PasswordInput({
  value,
  onChange,
  autoComplete,
  placeholder,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder?: string;
  id?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        required
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className={`${inputClass} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-btn text-muted hover:text-heading cursor-pointer"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

function PasswordChecklist({value}: {value: string}) {
  const checks = passwordChecks(value);
  const items: Array<[boolean, string]> = [
    [checks.length, 'At least 8 characters'],
    [checks.letter, 'A letter'],
    [checks.number, 'A number'],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-2" aria-label="Password requirements">
      {items.map(([ok, text]) => (
        <li key={text} className={`flex items-center gap-1 text-[11px] ${ok ? 'text-emerald-700' : 'text-muted'}`}>
          <Check className={`w-3 h-3 ${ok ? 'opacity-100' : 'opacity-30'}`} />
          {text}
        </li>
      ))}
    </ul>
  );
}

export function AuthPage() {
  const {login, signup} = useAuth();
  const {addToast, smsConfigured, settings} = useStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/account';

  const [mode, setMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    const paramMode = searchParams.get('mode');
    const paramToken = searchParams.get('token');
    if (paramMode === 'reset') {
      setMode('reset');
      if (paramToken) {
        setResetToken(paramToken);
        // Keep the credential in component state, not browser history or
        // subsequent same-origin request referrers.
        setSearchParams({mode: 'reset'}, {replace: true});
      }
    } else if (paramMode === 'signup' && settings.customer_registration_enabled !== 'false') {
      setMode('signup');
    }
  }, [searchParams, setSearchParams, settings.customer_registration_enabled]);

  const storeName = settings.store_name || 'Al Bazar';
  const copy = COPY[mode];
  const platformMaintenanceActive = settings.platform_maintenance_enabled === 'true';
  const customerRegistrationOpen = settings.customer_registration_enabled !== 'false' && !platformMaintenanceActive;

  useEffect(() => {
    if (!customerRegistrationOpen && mode === 'signup') setMode('login');
  }, [customerRegistrationOpen, mode]);
  const phoneInvalid = useMemo(() => phone.trim().length > 0 && !isValidBdPhone(phone), [phone]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setInfo('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (platformMaintenanceActive) {
      setError('Sign-in and account changes are temporarily paused during marketplace maintenance. Please try again later.');
      return;
    }

    if (mode === 'signup') {
      if (!phone.trim() && !email.trim()) {
        setError('Please enter a mobile number or an email address.');
        return;
      }
      if (phoneInvalid) {
        setError('Please enter a valid 11-digit Bangladeshi mobile number (01XXXXXXXXX).');
        return;
      }
    }
    if (mode === 'signup' || mode === 'reset') {
      const checks = passwordChecks(mode === 'signup' ? password : newPassword);
      if (!checks.length || !checks.letter || !checks.number) {
        setError('Password must be at least 8 characters and include a letter and a number.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const cleanId = normalizeBdPhone(identifier) || identifier.trim();
        await login(cleanId, password);
        addToast(`Welcome back to ${storeName}.`);
        navigate(redirect);
      } else if (mode === 'signup') {
        const cleanPhone = phone.trim() ? normalizeBdPhone(phone) || phone.trim() : '';
        await signup({name, email, phone: cleanPhone, password});
        addToast(`Your ${storeName} account has been created.`);
        navigate(redirect);
      } else if (mode === 'forgot') {
        const cleanId = normalizeBdPhone(identifier) || identifier.trim();
        const res = await apiFetch<{message: string; smsConfigured?: boolean}>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({identifier: cleanId}),
        });
        setInfo(res.message);
        if (res.smsConfigured) setMode('reset');
      } else if (mode === 'reset') {
        const res = await apiFetch<{message: string}>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({token: resetToken.trim(), newPassword}),
        });
        setInfo(res.message);
        setMode('login');
      }
    } catch (err: any) {
      setError(err?.message || 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const benefits = [
    {icon: Truck, text: 'Cash on Delivery available'},
    {icon: PackageSearch, text: 'Track every order in one place'},
    {icon: MapPin, text: 'Save addresses for faster checkout'},
    {icon: Tag, text: 'Exclusive offers from top stores'},
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 sm:py-12">
      <div className="grid md:grid-cols-5 rounded-card overflow-hidden border border-border bg-bg shadow-sm">
        {/* Brand panel */}
        <aside className="hidden md:flex md:col-span-2 flex-col justify-between gap-10 p-8 bg-primary text-primary-contrast">
          <div className="space-y-6">
            <div className="inline-flex rounded-lg bg-white p-1.5">
              <BrandLogo heightClass="h-10" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-bold leading-snug">
                {mode === 'signup' ? `Join ${storeName}` : `Welcome to ${storeName}`}
              </h2>
              <p className="text-sm opacity-90 leading-relaxed">
                Bangladesh&apos;s marketplace for everyday shopping — groceries, essentials and more from trusted stores.
              </p>
            </div>
          </div>
          <ul className="space-y-3.5">
            {benefits.map(({icon: Icon, text}) => (
              <li key={text} className="flex items-center gap-3 text-sm">
                <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </aside>

        {/* Form panel */}
        <section className="md:col-span-3 p-6 sm:p-10">
          {(mode === 'login' || (mode === 'signup' && customerRegistrationOpen)) && (
            <div className="flex gap-6 border-b border-border mb-6" role="tablist">
              {(['login', ...(customerRegistrationOpen ? ['signup' as const] : [])] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  onClick={() => switchMode(tab)}
                  className={`pb-2.5 -mb-px text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                    mode === tab ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-heading'
                  }`}
                >
                  {tab === 'login' ? 'Sign in' : 'Create account'}
                </button>
              ))}
            </div>
          )}

          <div className="mb-5">
            <h1 className="font-display text-2xl font-bold text-heading">{copy.title}</h1>
            <p className="text-sm text-muted mt-1">{copy.subtitle}</p>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3 rounded-btn bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}
          {info && (
            <div role="status" className="mb-4 p-3 rounded-btn bg-primary-soft border border-primary/25 text-xs text-heading">
              {info}
            </div>
          )}

          {platformMaintenanceActive && <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Sign-in, registration and password recovery are temporarily paused during marketplace maintenance.</div>}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
            {mode === 'signup' && (
              <>
                <Field label="Full name">
                  <input
                    required
                    minLength={2}
                    autoFocus
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Rafiqul Islam"
                    className={inputClass}
                  />
                </Field>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Mobile number" hint={phoneInvalid ? undefined : 'Mobile or email — at least one'}>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      aria-invalid={phoneInvalid}
                      className={`${inputClass} ${phoneInvalid ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200' : ''}`}
                    />
                    {phoneInvalid && (
                      <span className="block text-[11px] text-rose-600 mt-1">Enter 11 digits, like 01XXXXXXXXX</span>
                    )}
                  </Field>
                  <Field label="Email address">
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={inputClass}
                    />
                  </Field>
                </div>
                <div>
                  <Field label="Password">
                    <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder="Create a password" />
                  </Field>
                  <PasswordChecklist value={password} />
                </div>
              </>
            )}

            {mode === 'login' && (
              <>
                <Field label="Mobile number or email">
                  <input
                    required
                    autoFocus
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="01XXXXXXXXX or you@example.com"
                    className={inputClass}
                  />
                </Field>
                <div>
                  <Field label="Password">
                    <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" placeholder="Enter your password" />
                  </Field>
                  <div className="flex justify-end mt-1.5">
                    <button
                      type="button"
                      disabled={platformMaintenanceActive}
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Forgot password?
                    </button>
                  </div>
                </div>
              </>
            )}

            {mode === 'forgot' && (
              <div className="space-y-3">
                {!smsConfigured && (
                  <div className="p-3 rounded-btn bg-surface border border-border text-xs text-muted leading-relaxed">
                    SMS verification is not active yet. Please contact store support
                    {settings.contact_phone ? ` at ${settings.contact_phone}` : ''} to receive a reset token or temporary
                    password. If you already have a reset token, choose &ldquo;I have a reset token&rdquo; below.
                  </div>
                )}
                <Field label="Registered mobile number or email">
                  <input
                    required
                    autoFocus
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="01XXXXXXXXX or you@example.com"
                    className={inputClass}
                  />
                </Field>
              </div>
            )}

            {mode === 'reset' && (
              <>
                <Field label="Reset token">
                  <input
                    required
                    autoFocus
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste your reset token"
                    className={`${inputClass} font-mono`}
                  />
                </Field>
                <div>
                  <Field label="New password">
                    <PasswordInput value={newPassword} onChange={setNewPassword} autoComplete="new-password" placeholder="Create a new password" />
                  </Field>
                  <PasswordChecklist value={newPassword} />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading || platformMaintenanceActive}
              className="w-full h-11 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading ? 'Please wait…' : copy.cta}
            </button>

            {mode === 'signup' && (
              <p className="text-[11px] text-muted text-center leading-relaxed">
                By creating an account you agree to our{' '}
                <Link to="/terms" className="text-primary hover:underline">
                  Terms
                </Link>{' '}
                and{' '}
                <Link to="/privacy" className="text-primary hover:underline">
                  Privacy Policy
                </Link>
                .
              </p>
            )}

            {(mode === 'forgot' || mode === 'reset') && (
              <div className="flex items-center justify-between text-xs pt-1">
                <button type="button" onClick={() => switchMode('login')} className="text-muted hover:text-heading cursor-pointer">
                  ← Back to sign in
                </button>
                {mode === 'forgot' && (
                  <button type="button" onClick={() => switchMode('reset')} className="text-primary hover:underline cursor-pointer">
                    I have a reset token
                  </button>
                )}
              </div>
            )}
          </form>

          {mode === 'login' && (
            <p className="mt-6 pt-5 border-t border-border text-center text-sm text-muted">
              New to {storeName}?{' '}
              {customerRegistrationOpen && <button type="button" onClick={() => switchMode('signup')} className="font-semibold text-primary hover:underline cursor-pointer">
                Create an account
              </button>}
            </p>
          )}
          {mode === 'signup' && (
            <p className="mt-6 pt-5 border-t border-border text-center text-sm text-muted">
              Already have an account?{' '}
              <button type="button" onClick={() => switchMode('login')} className="font-semibold text-primary hover:underline cursor-pointer">
                Sign in
              </button>
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
