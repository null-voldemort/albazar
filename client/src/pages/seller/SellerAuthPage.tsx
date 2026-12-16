import {ArrowLeft, Building2, CheckCircle2, Globe2, Lock, ShieldCheck, Store} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {BrandLogo} from '../../components/common/BrandLogo';
import {useSellerAuth} from '../../context/SellerAuthContext';
import {useStore} from '../../context/StoreContext';
import {Select} from '../../components/common/Select';

export function SellerAuthPage() {
  const {login, register} = useSellerAuth();
  const {addToast, settings} = useStore();
  const sellerRegistrationOpen = settings.seller_registration_enabled !== 'false' && settings.platform_maintenance_enabled !== 'true';
  const [mode, setMode] = useState<'login' | 'apply'>(sellerRegistrationOpen ? 'apply' : 'login');

  useEffect(() => {
    if (!sellerRegistrationOpen) setMode('login');
  }, [sellerRegistrationOpen]);

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  // Registration / Application form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Bangladesh');
  const [city, setCity] = useState('Dhaka');
  const [businessType, setBusinessType] = useState('Grocery & Organic');
  const [shopName, setShopName] = useState('');
  const [shopTagline, setShopTagline] = useState('');
  const [notes, setNotes] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [registerLoading, setRegisterLoading] = useState(false);

  const [error, setError] = useState('');

  const passwordValid =
    password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoginLoading(true);
    try {
      await login(loginEmail, loginPassword);
      addToast('Signed in to Seller Portal.');
    } catch (err: any) {
      setError(err?.message || 'Could not sign in.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!passwordValid) {
      setError('Password must be at least 8 characters and include letters and numbers.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setRegisterLoading(true);
    try {
      await register({
        fullName,
        email,
        phone,
        country,
        city,
        businessType,
        shopName,
        shopTagline,
        notes,
        password,
      });
      addToast('Seller application submitted! Awaiting marketplace approval.');
    } catch (err: any) {
      setError(err?.message || 'Application failed.');
    } finally {
      setRegisterLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <header className="bg-bg border-b border-border px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" className="shrink-0">
            <BrandLogo heightClass="h-7" />
          </Link>
          <span className="text-xs font-semibold text-muted uppercase tracking-wider hidden sm:inline">
            Seller Partner Center
          </span>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-heading hover:text-primary whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Marketplace
        </Link>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {settings.platform_maintenance_enabled === 'true' && <div role="status" className="lg:col-span-12 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">The marketplace is in read-only maintenance mode. Seller sign-in and application changes are temporarily paused.</div>}
        {/* Left: Marketplace Partner Value & Rules */}
        <section className="lg:col-span-5 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-primary uppercase tracking-wider">
              Global Seller Onboarding
            </p>
            <h1 className="font-display text-3xl font-bold text-heading leading-tight text-balance">
              Open your storefront on {settings.store_name || 'Al Bazar'}
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Apply to launch an approved shop, organize your own categories and products, configure global or regional service locations, and manage Cash-on-Delivery orders from one dedicated workspace.
            </p>
          </div>

          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-heading">Admin-Verified Quality</p>
                <p className="text-xs text-muted mt-0.5">
                  Every merchant application is reviewed by {settings.store_name || 'Al Bazar'} administrators before public listing to protect customers and legitimate businesses.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t border-border pt-3.5">
              <Store className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-heading">Complete Shop Autonomy</p>
                <p className="text-xs text-muted mt-0.5">
                  Create unlimited categories and sub-aisles, manage pricing, discounts, per-item fees, and your own shop branding.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t border-border pt-3.5">
              <Globe2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-heading">Custom Service Locations &amp; Fees</p>
                <p className="text-xs text-muted mt-0.5">
                  Define every country, city, or delivery zone you serve along with shipping rates, free-delivery thresholds, handling fees, and estimated delivery windows.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Segmented Auth Form */}
        <section className="lg:col-span-7 bg-bg border border-border rounded-[var(--ab-radius-card)] p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-1 p-1 bg-surface rounded-[var(--ab-radius-btn)] border border-border">
            {sellerRegistrationOpen && (
              <button
                type="button"
                onClick={() => {
                  setMode('apply');
                  setError('');
                }}
                className={`flex-1 h-9 text-xs font-semibold rounded-[var(--ab-radius-btn)] transition-colors cursor-pointer ${
                  mode === 'apply'
                    ? 'bg-bg text-heading shadow-xs'
                    : 'text-muted hover:text-heading'
                }`}
              >
                Apply for a Seller Account
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 h-9 text-xs font-semibold rounded-[var(--ab-radius-btn)] transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-bg text-heading shadow-xs'
                  : 'text-muted hover:text-heading'
              }`}
            >
              Existing Seller Sign In
            </button>
          </div>

          {!sellerRegistrationOpen && (
            <div className="p-3.5 rounded-[var(--ab-radius-input)] border border-amber-200 bg-amber-50 text-xs text-amber-900">
              New seller applications are temporarily paused. Existing sellers can still sign in.
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-[var(--ab-radius-input)] border border-rose-200 bg-rose-50 text-xs text-rose-800">
              {error}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Business Email *
                </label>
                <input
                  required
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="merchant@company.com"
                  className="w-full h-10 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Password *
                </label>
                <input
                  required
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Your seller password"
                  className="w-full h-10 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loginLoading}
                className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>{loginLoading ? 'Signing in...' : 'Sign In to Seller Center'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Applicant Full Name *
                  </label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Nadia Rahman"
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Business Email *
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@myshop.com"
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Contact Phone (BD or International) *
                  </label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX or +44..."
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Business Category *
                  </label>
                  <Select
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  >
                    <option value="Grocery & Organic">Grocery &amp; Organic</option>
                    <option value="Fresh Produce & Bakery">Fresh Produce &amp; Bakery</option>
                    <option value="Specialty Foods & Spices">Specialty Foods &amp; Spices</option>
                    <option value="Electronics & Appliances">Electronics &amp; Appliances</option>
                    <option value="Fashion & Lifestyle">Fashion &amp; Lifestyle</option>
                    <option value="Health & Personal Care">Health &amp; Personal Care</option>
                    <option value="Home & Kitchen">Home &amp; Kitchen</option>
                    <option value="Global Import & General">Global Import &amp; General</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Country *
                  </label>
                  <input
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="Bangladesh"
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    City / Hub *
                  </label>
                  <input
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Dhaka"
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-border space-y-3">
                <p className="text-xs font-semibold text-heading flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-primary" />
                  Proposed Storefront Details
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-heading mb-1">
                      Shop Name *
                    </label>
                    <input
                      required
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder="e.g. Dhaka Harvest Market"
                      className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-heading mb-1">
                      Short Tagline
                    </label>
                    <input
                      value={shopTagline}
                      onChange={(e) => setShopTagline(e.target.value)}
                      placeholder="Farm-fresh spices & dry pantry goods"
                      className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Application Notes for Admin Reviewer
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Describe what you plan to sell, regions you cover, and fulfillment readiness..."
                    className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-border">
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Password (8+ chars, letter &amp; digit) *
                  </label>
                  <input
                    required
                    type="password"
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Confirm Password *
                  </label>
                  <input
                    required
                    type="password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={registerLoading}
                className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {registerLoading
                    ? 'Submitting Application...'
                    : 'Submit Seller Application'}
                </span>
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
