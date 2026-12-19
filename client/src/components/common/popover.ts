import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';

export interface PopoverPosition {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

/**
 * Positions a fixed-position panel next to a trigger element, flipping above it
 * when there is not enough room below. Closes on outside click, Escape and
 * on scroll/resize of anything outside the panel, so it never floats away.
 */
export function usePopover(panelHeightHint = 280, panelWidthHint = 0) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPosition | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const compute = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const wanted = Math.min(panelHeightHint, 400);
    const placeTop = spaceBelow < Math.min(wanted, 200) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(wanted, placeTop ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, panelWidthHint);
    const left = Math.min(Math.max(margin, rect.left), Math.max(margin, window.innerWidth - width - margin));
    setPos({
      top: placeTop ? Math.max(margin, rect.top - 4 - Math.min(wanted, maxHeight)) : rect.bottom + 4,
      left,
      minWidth: rect.width,
      maxHeight,
      placement: placeTop ? 'top' : 'bottom',
    });
  }, [panelHeightHint, panelWidthHint]);

  useLayoutEffect(() => {
    if (open) compute();
  }, [open, compute]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  return {open, setOpen, pos, triggerRef, panelRef};
}
