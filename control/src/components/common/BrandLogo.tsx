import React, {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {resolveApiUrl} from '../../lib/api';

interface BrandLogoProps {
  heightClass?: string;
  className?: string;
}

export function BrandLogo({
  heightClass = 'h-10 sm:h-11',
  className = '',
}: BrandLogoProps) {
  const {settings} = useStore();
  const [failed, setFailed] = useState(false);

  const src = settings.logo_url || '/logo.png';
  const name = settings.store_name || 'Al Bazar';

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <span
        className={`font-display text-xl font-bold tracking-tight text-heading whitespace-nowrap ${className}`}
      >
        {name}
      </span>
    );
  }

  if (src === '/logo.png') {
    // The bundled logo already contains the "Al Bazar" wordmark, so render it alone.
    // It is a taller mark than a typical icon, so scale the requested height up.
    const base = Number(/(?:^|\s)h-(\d+)/.exec(heightClass)?.[1] ?? 10);
    const sm = Number(/sm:h-(\d+)/.exec(heightClass)?.[1] ?? base);
    const scale = 1.7 * 4;
    return (
      <img
        src={src === '/logo.png' ? src : resolveApiUrl(src)}
        alt={name}
        onError={() => setFailed(true)}
        style={{'--lh': `${base * scale}px`, '--lh-sm': `${sm * scale}px`} as React.CSSProperties}
        className={`brand-logo-img w-auto object-contain shrink-0 ${className}`}
      />
    );
  }

  return (
    <img
      src={src === '/logo.png' ? src : resolveApiUrl(src)}
      alt={name}
      onError={() => setFailed(true)}
      className={`${heightClass} w-auto max-w-[160px] object-contain rounded-md bg-white/95 px-1 py-0.5 shrink-0 ${className}`}
    />
  );
}
