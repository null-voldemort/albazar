import {Calendar, ChevronLeft, ChevronRight, X} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {type FieldChangeEvent, splitLayoutClasses} from './Select';
import {usePopover} from './popover';

type DateFieldProps = {
  /** "YYYY-MM-DD" for dates, "YYYY-MM-DDTHH:mm" for date-times; empty string for none. */
  value: string;
  onChange: (event: FieldChangeEvent) => void;
  type?: 'date' | 'datetime-local';
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  id?: string;
  name?: string;
  'aria-label'?: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

interface Parts {
  y: number;
  m: number; // 0-11
  d: number;
  h: number; // 0-23
  min: number;
}

function parse(value: string): Parts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value || '');
  if (!match) return null;
  return {y: +match[1], m: +match[2] - 1, d: +match[3], h: match[4] ? +match[4] : 0, min: match[5] ? +match[5] : 0};
}

function format(parts: Parts, withTime: boolean): string {
  const date = `${parts.y}-${pad(parts.m + 1)}-${pad(parts.d)}`;
  return withTime ? `${date}T${pad(parts.h)}:${pad(parts.min)}` : date;
}

function isoDay(y: number, m: number, d: number) {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function display(parts: Parts, withTime: boolean): string {
  const date = `${parts.d} ${MONTHS[parts.m].slice(0, 3)} ${parts.y}`;
  if (!withTime) return date;
  const h12 = parts.h % 12 || 12;
  return `${date}, ${h12}:${pad(parts.min)} ${parts.h >= 12 ? 'PM' : 'AM'}`;
}

/** Styled calendar picker used in place of the browser's native date inputs. */
export function DateField({value, onChange, type = 'date', min, max, required, disabled, className = '', placeholder, id, name, ...rest}: DateFieldProps) {
  const withTime = type === 'datetime-local';
  const parts = parse(value);
  const today = new Date();
  const [view, setView] = useState({y: parts?.y ?? today.getFullYear(), m: parts?.m ?? today.getMonth()});
  const [focusDay, setFocusDay] = useState<number | null>(null);
  const {open, setOpen, pos, triggerRef, panelRef} = usePopover(withTime ? 400 : 340, 288);
  const wasOpen = useRef(false);
  const {wrapper, control} = splitLayoutClasses(className);

  useEffect(() => {
    if (open) {
      setView({y: parts?.y ?? today.getFullYear(), m: parts?.m ?? today.getMonth()});
      setFocusDay(parts ? parts.d : null);
    } else if (wasOpen.current) {
      (triggerRef.current as HTMLElement | null)?.focus();
    }
    wasOpen.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const emit = (next: string) => onChange({target: {value: next, name}, currentTarget: {value: next, name}});

  const minDay = min ? min.slice(0, 10) : null;
  const maxDay = max ? max.slice(0, 10) : null;
  const dayDisabled = (y: number, m: number, d: number) => {
    const key = isoDay(y, m, d);
    return Boolean((minDay && key < minDay) || (maxDay && key > maxDay));
  };

  const grid = useMemo(() => {
    const first = new Date(view.y, view.m, 1).getDay();
    const count = new Date(view.y, view.m + 1, 0).getDate();
    const prevCount = new Date(view.y, view.m, 0).getDate();
    const cells: Array<{y: number; m: number; d: number; outside: boolean}> = [];
    for (let i = first - 1; i >= 0; i -= 1) {
      const pm = view.m === 0 ? 11 : view.m - 1;
      cells.push({y: view.m === 0 ? view.y - 1 : view.y, m: pm, d: prevCount - i, outside: true});
    }
    for (let d = 1; d <= count; d += 1) cells.push({y: view.y, m: view.m, d, outside: false});
    while (cells.length % 7 !== 0 || cells.length < 42) {
      const d = cells.length - first - count + 1;
      cells.push({y: view.m === 11 ? view.y + 1 : view.y, m: view.m === 11 ? 0 : view.m + 1, d, outside: true});
    }
    return cells;
  }, [view]);

  const shiftMonth = (delta: number) => {
    const next = new Date(view.y, view.m + delta, 1);
    setView({y: next.getFullYear(), m: next.getMonth()});
  };

  const pickDay = (y: number, m: number, d: number) => {
    if (dayDisabled(y, m, d)) return;
    const base = parts ?? {y, m, d, h: 9, min: 0};
    emit(format({...base, y, m, d}, withTime));
    if (!withTime) setOpen(false);
    else setView({y, m});
  };

  const setTime = (patch: Partial<Pick<Parts, 'h' | 'min'>>) => {
    const base = parts ?? {y: view.y, m: view.m, d: Math.min(today.getDate(), new Date(view.y, view.m + 1, 0).getDate()), h: 9, min: 0};
    emit(format({...base, ...patch}, true));
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    const current = focusDay ?? (parts && parts.y === view.y && parts.m === view.m ? parts.d : 1);
    const move = (delta: number) => {
      e.preventDefault();
      const next = new Date(view.y, view.m, current + delta);
      setView({y: next.getFullYear(), m: next.getMonth()});
      setFocusDay(next.getDate());
    };
    if (e.key === 'ArrowLeft') move(-1);
    else if (e.key === 'ArrowRight') move(1);
    else if (e.key === 'ArrowUp') move(-7);
    else if (e.key === 'ArrowDown') move(7);
    else if (e.key === 'PageUp') {
      e.preventDefault();
      shiftMonth(-1);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      shiftMonth(1);
    }
  };

  useEffect(() => {
    if (!open || focusDay === null) return;
    panelRef.current?.querySelector<HTMLElement>(`[data-day="${isoDay(view.y, view.m, focusDay)}"]`)?.focus();
  }, [open, focusDay, view, panelRef]);

  const h12 = parts ? parts.h % 12 || 12 : 9;
  const isPm = parts ? parts.h >= 12 : false;
  const todayKey = isoDay(today.getFullYear(), today.getMonth(), today.getDate());
  const selectedKey = parts ? isoDay(parts.y, parts.m, parts.d) : null;

  return (
    <div className={`relative min-w-0 max-w-full ${/(?:^|\s)(?:[a-z0-9-]+:)*(?:w-|flex-1|grow|col-span|block)/.test(wrapper) ? '' : 'inline-block align-middle'} ${wrapper}`}>
      <button
        ref={triggerRef as React.RefObject<HTMLButtonElement>}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={rest['aria-label']}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (!open && e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          } else if (open && e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
          }
        }}
        className={`ab-select-trigger w-full ${control}`}
      >
        <span className={`truncate flex items-center gap-2 ${parts ? '' : 'text-muted'}`}>
          <Calendar className="w-4 h-4 shrink-0 text-muted" aria-hidden="true" />
          {parts ? display(parts, withTime) : placeholder || (withTime ? 'Select date & time' : 'Select date')}
        </span>
        {parts && !required && !disabled ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear date"
            onClick={(e) => {
              e.stopPropagation();
              emit('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                emit('');
              }
            }}
            className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-muted hover:bg-surface-alt hover:text-heading"
          >
            <X className="w-3.5 h-3.5" />
          </span>
        ) : (
          <span className="w-4 shrink-0" />
        )}
      </button>

      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          name={name}
          value={value}
          onChange={() => {}}
          className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
        />
      )}

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={withTime ? 'Choose date and time' : 'Choose date'}
            style={{top: pos.top, left: pos.left, minWidth: Math.max(pos.minWidth, 288)}}
            className="fixed z-[90] w-72 p-3 bg-bg border border-border rounded-[var(--ab-radius-card)] shadow-xl text-heading"
          >
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="Previous month" className="w-8 h-8 rounded-btn flex items-center justify-center hover:bg-surface cursor-pointer">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold" aria-live="polite">
                {MONTHS[view.m]} {view.y}
              </span>
              <button type="button" onClick={() => shiftMonth(1)} aria-label="Next month" className="w-8 h-8 rounded-btn flex items-center justify-center hover:bg-surface cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div role="grid" onKeyDown={onGridKey}>
              <div className="grid grid-cols-7 mb-1" role="row">
                {WEEKDAYS.map((w) => (
                  <span key={w} role="columnheader" className="h-7 flex items-center justify-center text-[11px] font-semibold text-muted">
                    {w}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5">
                {grid.map((cell) => {
                  const key = isoDay(cell.y, cell.m, cell.d);
                  const off = dayDisabled(cell.y, cell.m, cell.d);
                  const isSelected = key === selectedKey;
                  const isToday = key === todayKey;
                  const tabbable = !cell.outside && (focusDay !== null ? cell.d === focusDay : cell.d === 1);
                  return (
                    <button
                      key={key}
                      type="button"
                      role="gridcell"
                      data-day={key}
                      tabIndex={tabbable ? 0 : -1}
                      disabled={off}
                      aria-selected={isSelected}
                      aria-label={`${cell.d} ${MONTHS[cell.m]} ${cell.y}`}
                      onClick={() => pickDay(cell.y, cell.m, cell.d)}
                      onFocus={() => !cell.outside && setFocusDay(cell.d)}
                      className={`h-9 rounded-btn text-sm tabular-nums flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 ${
                        isSelected
                          ? 'bg-primary text-primary-contrast font-semibold'
                          : `${cell.outside ? 'text-muted/60' : ''} hover:bg-primary-soft ${isToday ? 'ring-1 ring-primary text-primary font-semibold' : ''}`
                      }`}
                    >
                      {cell.d}
                    </button>
                  );
                })}
              </div>
            </div>

            {withTime && (
              <div className="mt-3 pt-3 border-t border-border flex items-center gap-2">
                <span className="text-xs font-medium text-muted mr-auto">Time</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Hour"
                  value={pad(h12)}
                  onChange={(e) => {
                    const n = parseInt(e.target.value.replace(/\D/g, '').slice(-2) || '0', 10);
                    const hour12 = Math.min(12, Math.max(1, n || 12));
                    setTime({h: (hour12 % 12) + (isPm ? 12 : 0)});
                  }}
                  className="w-11 h-9 text-center text-sm border border-border rounded-btn bg-bg tabular-nums"
                />
                <span className="text-muted">:</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Minute"
                  value={pad(parts?.min ?? 0)}
                  onChange={(e) => {
                    const n = parseInt(e.target.value.replace(/\D/g, '').slice(-2) || '0', 10);
                    setTime({min: Math.min(59, Math.max(0, n))});
                  }}
                  className="w-11 h-9 text-center text-sm border border-border rounded-btn bg-bg tabular-nums"
                />
                <div className="flex rounded-btn border border-border overflow-hidden" role="group" aria-label="AM or PM">
                  {(['AM', 'PM'] as const).map((label) => {
                    const active = (label === 'PM') === isPm;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setTime({h: (h12 % 12) + (label === 'PM' ? 12 : 0)})}
                        className={`h-9 px-2.5 text-xs font-semibold cursor-pointer ${active ? 'bg-primary text-primary-contrast' : 'bg-bg text-muted hover:bg-surface'}`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-3 pt-3 border-t border-border flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const t = new Date();
                  if (dayDisabled(t.getFullYear(), t.getMonth(), t.getDate())) return;
                  setView({y: t.getFullYear(), m: t.getMonth()});
                  pickDay(t.getFullYear(), t.getMonth(), t.getDate());
                }}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Today
              </button>
              {withTime ? (
                <button type="button" onClick={() => setOpen(false)} className="h-8 px-3 rounded-btn bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer">
                  Done
                </button>
              ) : (
                !required &&
                parts && (
                  <button
                    type="button"
                    onClick={() => {
                      emit('');
                      setOpen(false);
                    }}
                    className="text-xs text-muted hover:text-heading cursor-pointer"
                  >
                    Clear
                  </button>
                )
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
