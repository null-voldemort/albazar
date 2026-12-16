import {Link} from 'react-router-dom';
import {useStore} from '../../context/StoreContext';

export function NotFoundPage() {
  const {t} = useStore();

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-20 text-center space-y-4">
      <p className="font-display text-6xl font-bold text-primary" aria-hidden="true">
        404
      </p>
      <h1 className="font-display text-2xl font-bold text-heading">{t('pageNotFound')}</h1>
      <p className="text-sm text-muted">{t('pageNotFoundBody')}</p>
      <Link
        to="/"
        className="inline-flex h-10 items-center rounded-btn bg-primary px-5 text-sm font-semibold text-primary-contrast"
      >
        {t('goToHomepage')}
      </Link>
    </div>
  );
}
