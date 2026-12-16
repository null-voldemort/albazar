import {useStore} from '../../context/StoreContext';

export function InfoPage({type}: {type: 'terms' | 'privacy'}) {
  const {settings} = useStore();
  const title = type === 'terms' ? 'Terms of Service' : 'Privacy Policy';
  const content =
    type === 'terms' ? settings.terms_content : settings.privacy_content;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <h1 className="font-display text-3xl font-bold text-heading">{title}</h1>
      <div className="theme-card p-6 sm:p-8 text-sm text-text leading-relaxed whitespace-pre-line">
        {content || `${settings.store_name || 'Al Bazar'} ${title}.`}
      </div>
    </div>
  );
}
