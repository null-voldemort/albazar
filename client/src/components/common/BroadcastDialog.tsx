import {ChevronLeft, ChevronRight, X} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import type {PublicBroadcast} from '../../types';

interface BroadcastDialogProps {
  items: PublicBroadcast[];
  onClose: () => void;
  /** Called once per poster the first time it is on screen. */
  onView?: (item: PublicBroadcast) => void;
  /** Called when the visitor taps the poster. */
  onOpen?: (item: PublicBroadcast) => void;
  /** Admin preview: poster is not clickable and nothing is tracked. */
  preview?: boolean;
}

/**
 * Full-screen offer poster. Purely presentational so the admin preview and the
 * real storefront popup render identically.
 */
export function BroadcastDialog({items, onClose, onView, onOpen, preview = false}: BroadcastDialogProps) {
  const [index, setIndex] = useState(0);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const viewed = useRef(new Set<number>());
  const item = items[Math.min(index, items.length - 1)];

  useEffect(() => {
    if (!item || viewed.current.has(item.id)) return;
    viewed.current.add(item.id);
    onView?.(item);
  }, [item, onView]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, items.length - 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [onClose, items.length]);

  if (!item) return null;

  const poster = (
    <img
      src={item.image_url}
      alt={item.title}
      draggable={false}
      className="block max-h-[78vh] sm:max-h-[82vh] w-auto max-w-full object-contain rounded-xl shadow-2xl bg-white"
    />
  );

  const posterLink = preview ? (
    <div className="rounded-xl">{poster}</div>
  ) : item.external ? (
    <a
      href={item.link}
      target="_blank"
      rel="noopener noreferrer sponsored"
      onClick={() => onOpen?.(item)}
      className="block rounded-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70"
      aria-label={`${item.title} — open offer`}
    >
      {poster}
    </a>
  ) : (
    <Link
      to={item.link}
      onClick={() => {
        onOpen?.(item);
        onClose();
      }}
      className="block rounded-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70"
      aria-label={`${item.title} — open offer`}
    >
      {poster}
    </Link>
  );

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-8 bg-black/70 backdrop-blur-[2px] animate-[fadeIn_.2s_ease-out]"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-w-full">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close offer"
          className="absolute -top-3 -right-3 z-10 w-9 h-9 rounded-full bg-white text-heading shadow-lg flex items-center justify-center hover:bg-surface cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/60"
        >
          <X className="w-5 h-5" />
        </button>

        {posterLink}

        {preview && (
          <span className="absolute top-3 left-3 rounded-full bg-black/70 text-white text-[11px] font-semibold px-2.5 py-1">
            Preview — visitors can click this poster
          </span>
        )}

        {items.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setIndex((i) => Math.max(i - 1, 0))}
              disabled={index === 0}
              aria-label="Previous offer"
              className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setIndex((i) => Math.min(i + 1, items.length - 1))}
              disabled={index === items.length - 1}
              aria-label="Next offer"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <div className="absolute -bottom-6 left-0 right-0 flex justify-center gap-1.5" aria-hidden="true">
              {items.map((it, i) => (
                <span
                  key={it.id}
                  className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/50'}`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
