import {Check, ChevronDown} from 'lucide-react';
import React, {useEffect, useId, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {usePopover} from './popover';

/** Shape handlers already expect from a native <select> change event. */
export interface FieldChangeEvent {
  target: {value: string; name?: string};
  currentTarget: {value: string; name?: string};
}

interface ParsedOption {
  value: string;
  label: React.ReactNode;
  text: string;
  disabled: boolean;
  group?: string;
}

type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'children' | 'defaultValue'> & {
  value?: string | number | null;
  onChange?: (event: FieldChangeEvent) => void;
  children?: React.ReactNode;
};

function nodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (React.isValidElement(node)) return nodeText((node.props as {children?: React.ReactNode}).children);
  return '';
}

function parseOptions(children: React.ReactNode, group?: string, out: ParsedOption[] = []): ParsedOption[] {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as {value?: string | number; children?: React.ReactNode; disabled?: boolean; label?: string};
    if (child.type === 'option') {
      const text = nodeText(props.children);
      out.push({
        value: props.value !== undefined ? String(props.value) : text,
        label: props.children,
        text,
        disabled: Boolean(props.disabled),
        group,
      });
    } else if (child.type === 'optgroup') {
      parseOptions(props.children, props.label, out);
    } else if (child.type === React.Fragment) {
      parseOptions(props.children, group, out);
    }
  });
  return out;
}

/** Classes that position/size the control within its parent belong on the wrapper, the rest style the trigger. */
const LAYOUT_CLASS = /^(?:[a-z0-9-]+:)*-?(?:w-|min-w-|max-w-|flex-|grow|shrink|basis-|col-|row-|self-|justify-self|order-|m[trblxy]?-|hidden$|block$|inline|absolute|relative|fixed|sticky|inset|top-|left-|right-|bottom-|z-)/;

export function splitLayoutClasses(className: string): {wrapper: string; control: string} {
  const wrapper: string[] = [];
  const control: string[] = [];
  for (const token of className.split(/\s+/).filter(Boolean)) (LAYOUT_CLASS.test(token) ? wrapper : control).push(token);
  return {wrapper: wrapper.join(' '), control: control.join(' ')};
}

/**
 * Drop-in replacement for a native <select>: same <option> children, same
 * `value` / `onChange(e.target.value)` contract, but with a styled, keyboard
 * accessible dropdown that matches the rest of the UI.
 */
export function Select({value, onChange, children, className = '', disabled, required, name, id, title, autoFocus, ...rest}: SelectProps) {
  const options = useMemo(() => parseOptions(children), [children]);
  const current = value === undefined || value === null ? '' : String(value);
  const selectedIndex = options.findIndex((o) => o.value === current);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const placeholderOption = options.find((o) => o.value === '');

  const {open, setOpen, pos, triggerRef, panelRef} = usePopover(288);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const typed = useRef({text: '', at: 0});
  const wasOpen = useRef(false);

  const {wrapper: wrapperClass, control: controlClass} = splitLayoutClasses(className);
  const hasWidth = /(?:^|\s)(?:[a-z0-9-]+:)*(?:w-|flex-1|grow|col-span|hidden|block|inline|flex)/.test(wrapperClass);
  const ariaLabel = rest['aria-label'];
  const ariaLabelledBy = rest['aria-labelledby'];

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    setOpen(false);
    if (option.value !== current) {
      onChange?.({target: {value: option.value, name}, currentTarget: {value: option.value, name}});
    }
  };

  const nextEnabled = (from: number, step: 1 | -1) => {
    for (let i = from + step; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return i;
    return from;
  };

  useEffect(() => {
    if (open) {
      setActive(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled));
    } else if (wasOpen.current) {
      (triggerRef.current as HTMLElement | null)?.focus();
    }
    wasOpen.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || active < 0) return;
    panelRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({block: 'nearest'});
  }, [open, active, panelRef]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => nextEnabled(a, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => nextEnabled(a, -1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(nextEnabled(-1, 1));
        break;
      case 'End':
        e.preventDefault();
        setActive(nextEnabled(options.length, -1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now();
          typed.current.text = now - typed.current.at > 700 ? e.key.toLowerCase() : typed.current.text + e.key.toLowerCase();
          typed.current.at = now;
          const hit = options.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(typed.current.text));
          if (hit >= 0) setActive(hit);
        }
    }
  };

  const showingPlaceholder = !selected || (selected.value === '' && selected === placeholderOption);
  let lastGroup: string | undefined;

  return (
    <div className={`relative min-w-0 max-w-full ${hasWidth ? '' : 'inline-block align-middle'} ${wrapperClass}`}>
      <button
        ref={triggerRef as React.RefObject<HTMLButtonElement>}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        title={title}
        disabled={disabled}
        autoFocus={autoFocus}
        onClick={() => setOpen(!open)}
        onKeyDown={onKeyDown}
        className={`ab-select-trigger w-full ${controlClass}`}
      >
        <span className={`truncate ${showingPlaceholder ? 'text-muted' : ''}`}>
          {selected ? selected.label : ' '}
        </span>
        <ChevronDown className={`ab-select-chevron ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {required && (
        <select
          tabIndex={-1}
          aria-hidden="true"
          required
          name={name}
          value={current}
          onChange={() => {}}
          className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
        >
          {options.map((o) => (
            <option key={`${o.group ?? ''}|${o.value}`} value={o.value} disabled={o.disabled}>
              {o.text}
            </option>
          ))}
        </select>
      )}

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            style={{top: pos.top, left: pos.left, minWidth: pos.minWidth, maxHeight: pos.maxHeight}}
            className="fixed z-[90] overflow-y-auto py-1 bg-bg border border-border rounded-[var(--ab-radius-input)] shadow-xl text-sm text-heading max-w-[min(92vw,28rem)]"
          >
            {options.length === 0 && <div className="px-3 py-2 text-xs text-muted">No options</div>}
            {options.map((o, i) => {
              const header = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              const isSelected = i === selectedIndex;
              return (
                <React.Fragment key={`${o.group ?? ''}|${o.value}|${i}`}>
                  {header && (
                    <div className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{header}</div>
                  )}
                  <div
                    role="option"
                    data-index={i}
                    aria-selected={isSelected}
                    aria-disabled={o.disabled || undefined}
                    onMouseEnter={() => !o.disabled && setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                    className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer ${
                      o.disabled ? 'text-muted/50 cursor-not-allowed' : ''
                    } ${i === active && !o.disabled ? 'bg-primary-soft' : ''} ${isSelected ? 'font-semibold text-primary' : ''}`}
                  >
                    <span className="min-w-0 break-words">{o.label}</span>
                    {isSelected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </div>
                </React.Fragment>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
