import React from 'react';
import {Link} from 'react-router-dom';
import {
  ArrowUp,
  Banknote,
  Clock,
  Headset,
  Languages,
  Mail,
  MapPin,
  Phone,
  Truck,
} from 'lucide-react';
import {useStore} from '../../context/StoreContext';
import {BrandLogo} from '../common/BrandLogo';

const linkClass =
  'ab-footer-link focus-visible:outline-white';

function FooterHeading({children}: {children: React.ReactNode}) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-wider text-footer-text mb-3">
      {children}
    </h3>
  );
}

export function Footer() {
  const {settings, categories, lang, setLang, t} = useStore();
  const topCategories = categories.filter((c) => !c.parent_id).slice(0, 6);
  const storeName = settings.store_name || 'Al Bazar';
  const currency = settings.currency_code || 'BDT';

  const perks = [
    {icon: Truck, title: t('footerDeliveryTitle'), desc: t('footerDeliveryDesc')},
    {icon: Banknote, title: t('footerPaymentTitle'), desc: t('footerPaymentDesc')},
    {icon: Headset, title: t('footerSupportTitle'), desc: t('footerSupportDesc')},
  ];

  const contacts = [
    settings.contact_phone && {icon: Phone, text: settings.contact_phone, href: `tel:${settings.contact_phone.replace(/\s+/g, '')}`},
    settings.contact_email && {icon: Mail, text: settings.contact_email, href: `mailto:${settings.contact_email}`},
    settings.contact_address && {icon: MapPin, text: settings.contact_address},
    settings.opening_hours && {icon: Clock, text: settings.opening_hours},
  ].filter(Boolean) as {icon: typeof Phone; text: string; href?: string}[];

  return (
    <footer id="site-footer" className="ab-footer bg-footer-bg text-footer-text mt-14 no-print">
      {/* Perks strip */}
      <div className="ab-footer-perks border-b border-white/10">
        <ul className="max-w-7xl mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-7">
          {perks.map(({icon: Icon, title, desc}) => (
            <li key={title} className="flex items-center gap-3">
              <span className="grid place-items-center size-9 shrink-0 rounded-full bg-white/10">
                <Icon className="size-4.5" aria-hidden="true" />
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-medium">{title}</span>
                <span className="block text-xs text-footer-text/60">{desc}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Main grid */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-2 md:grid-cols-12 gap-x-7 gap-y-9">
        <div className="col-span-2 md:col-span-5 space-y-5">
          <Link to="/" className="ab-footer-brandmark">
            <BrandLogo heightClass="h-8" />
          </Link>
          <p className="text-sm text-footer-text/70 leading-relaxed max-w-sm">
            {settings.footer_text ||
              'Everyday groceries, fresh produce, fish, meat and household essentials delivered across Bangladesh.'}
          </p>
          {contacts.length > 0 && (
            <ul className="space-y-2 text-sm">
              {contacts.map(({icon: Icon, text, href}) => (
                <li key={text} className="flex items-start gap-2.5">
                  <Icon className="size-4 mt-0.5 shrink-0 text-footer-text/60" aria-hidden="true" />
                  {href ? (
                    <a href={href} className={linkClass}>
                      {text}
                    </a>
                  ) : (
                    <span className="text-footer-text/70">{text}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <nav aria-label={t('allCategories')} className="md:col-span-2">
          <FooterHeading>{t('allCategories')}</FooterHeading>
          <ul className="space-y-2 text-sm">
            {topCategories.map((cat) => (
              <li key={cat.id}>
                <Link to={`/shop?category=${cat.slug}`} className={linkClass}>
                  {cat.name}
                </Link>
              </li>
            ))}
            <li>
              <Link to="/shop" className="text-white/90 hover:underline">
                {t('footerSeeAll')} →
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label={t('customerCare')} className="md:col-span-2">
          <FooterHeading>{t('customerCare')}</FooterHeading>
          <ul className="space-y-2 text-sm">
            <li>
              <Link to="/track-order" className={linkClass}>
                {t('trackOrderTitle')}
              </Link>
            </li>
            <li>
              <Link to="/shops" className={linkClass}>
                {t('shops')}
              </Link>
            </li>
            <li>
              <Link to="/account" className={linkClass}>
                {t('myAccount')}
              </Link>
            </li>
            <li>
              <Link to="/checkout" className={linkClass}>
                {t('cart')}
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label={t('footerCompanyTitle')} className="md:col-span-3">
          <FooterHeading>{t('footerCompanyTitle')}</FooterHeading>
          <ul className="space-y-2 text-sm">
            <li>
              <Link to="/terms" className={linkClass}>
                {t('terms')}
              </Link>
            </li>
            <li>
              <Link to="/privacy" className={linkClass}>
                {t('privacy')}
              </Link>
            </li>
          </ul>
          <div className="mt-5">
            <FooterHeading>{t('footerSellersTitle')}</FooterHeading>
            <Link
              to="/seller"
              className="inline-flex items-center rounded-btn border border-white/25 px-3 py-1.5 text-sm hover:bg-white/10 transition-colors"
            >
              {t('sellOnAlBazar')}
            </Link>
          </div>
        </nav>
      </div>

      {/* Bottom bar */}
      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-footer-text/60">
          <p>
            © {new Date().getFullYear()} {storeName}. {t('footerRights')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="inline-flex items-center gap-2">
              {t('footerAccepted')}
              <span className="rounded border border-white/20 px-2 py-0.5 text-footer-text/80">
                {t('cashOnDelivery')} · {currency}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
              className="inline-flex items-center gap-1.5 rounded border border-white/20 px-2 py-0.5 text-footer-text/80 hover:bg-white/10 cursor-pointer"
            >
              <Languages className="size-3.5" aria-hidden="true" />
              {t('footerLanguage')}
            </button>
            <button
              type="button"
              onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
              className="inline-flex items-center gap-1.5 rounded border border-white/20 px-2 py-0.5 text-footer-text/80 hover:bg-white/10 cursor-pointer"
            >
              <ArrowUp className="size-3.5" aria-hidden="true" />
              {t('footerBackToTop')}
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
