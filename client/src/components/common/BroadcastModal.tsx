import {useCallback, useEffect, useRef, useState} from 'react';
import {apiFetch} from '../../lib/api';
import type {PublicBroadcast} from '../../types';
import {BroadcastDialog} from './BroadcastDialog';

// Module-level flag: survives route changes but resets on a full page refresh,
// so the popup appears once per page load rather than on every visit to "/".
let shownThisPageLoad = false;
let started = false;

const DAY_MS = 24 * 60 * 60 * 1000;

function safeStorage(kind: 'session' | 'local'): Storage | null {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function seenKey(id: number) {
  return `ab_broadcast_seen_${id}`;
}

function wasSeenRecently(item: PublicBroadcast): boolean {
  if (item.frequency === 'every_load') return false;
  const storage = safeStorage(item.frequency === 'once_per_session' ? 'session' : 'local');
  const raw = storage?.getItem(seenKey(item.id));
  if (!raw) return false;
  if (item.frequency === 'once_per_session') return true;
  const at = Number(raw);
  return Number.isFinite(at) && Date.now() - at < DAY_MS;
}

function markSeen(item: PublicBroadcast) {
  if (item.frequency === 'every_load') return;
  const storage = safeStorage(item.frequency === 'once_per_session' ? 'session' : 'local');
  try {
    storage?.setItem(seenKey(item.id), String(Date.now()));
  } catch {
    /* storage unavailable: the popup simply shows again next time */
  }
}

function preload(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

function ping(id: number, kind: 'view' | 'click') {
  apiFetch(`/api/store/broadcasts/${id}/${kind}`, {method: 'POST', keepalive: true}).catch(() => {});
}

/** Fetches active offer broadcasts and shows them as a poster popup once per page load. */
export function BroadcastModal() {
  const [items, setItems] = useState<PublicBroadcast[]>([]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    if (shownThisPageLoad || started) return () => {
      alive.current = false;
    };
    started = true;
    (async () => {
      try {
        const res = await apiFetch<{items: PublicBroadcast[]}>('/api/store/broadcasts');
        const candidates = res.items.filter((item) => !wasSeenRecently(item));
        // Only show posters that actually load, so visitors never see a broken popup.
        const loaded: PublicBroadcast[] = [];
        for (const item of candidates) {
          if (await preload(item.image_url)) loaded.push(item);
        }
        if (!alive.current || loaded.length === 0) {
          started = false;
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
        if (!alive.current) {
          started = false;
          return;
        }
        shownThisPageLoad = true;
        loaded.forEach(markSeen);
        setItems(loaded);
      } catch {
        started = false;
      }
    })();
    return () => {
      alive.current = false;
    };
  }, []);

  const close = useCallback(() => setItems([]), []);
  const onView = useCallback((item: PublicBroadcast) => ping(item.id, 'view'), []);
  const onOpen = useCallback((item: PublicBroadcast) => ping(item.id, 'click'), []);

  if (items.length === 0) return null;
  return <BroadcastDialog items={items} onClose={close} onView={onView} onOpen={onOpen} />;
}
