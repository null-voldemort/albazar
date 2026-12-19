import {useEffect, useLayoutEffect} from 'react';
import {useLocation} from 'react-router-dom';

// Every page must open at the top. The browser would otherwise keep the previous
// scroll position (or restore a stale one), so we take over restoration and reset
// the scroll on each route change. In-page anchors (#section) are still honoured.
if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

export function ScrollToTop() {
  const {pathname, hash} = useLocation();

  useLayoutEffect(() => {
    if (hash) {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el) {
        el.scrollIntoView();
        return;
      }
    }
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [pathname, hash]);

  // Lazy pages and late-loading content can shift the view after first paint;
  // re-assert the top once more on the next frame for plain page navigations.
  useEffect(() => {
    if (hash) return;
    const id = requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => cancelAnimationFrame(id);
  }, [pathname, hash]);

  return null;
}
