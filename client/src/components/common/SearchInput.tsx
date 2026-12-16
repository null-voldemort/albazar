import {Search, X} from 'lucide-react';
import React from 'react';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  rightSlot?: React.ReactNode;
}

export function SearchInput({
  value,
  onChange,
  onClear,
  onFocus,
  onBlur,
  placeholder = 'Search...',
  ariaLabel = 'Search',
  className = '',
  size = 'md',
  autoFocus = false,
  inputRef,
  rightSlot,
}: SearchInputProps) {
  const heightClass = size === 'sm' ? 'h-9' : 'h-10';

  return (
    <div
      className={`flex items-center gap-2 px-3 ${heightClass} bg-bg border border-border rounded-[var(--ab-radius-input)] transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 ${className}`}
    >
      <Search className="w-4 h-4 text-muted shrink-0 pointer-events-none" />
      <input
        ref={inputRef}
        type="search"
        autoFocus={autoFocus}
        value={value}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="flex-1 min-w-0 h-full bg-transparent text-sm text-heading placeholder:text-muted focus:outline-none!"
      />
      {value.length > 0 && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange('');
            onClear?.();
          }}
          aria-label="Clear search"
          className="p-1 rounded hover:bg-surface text-muted hover:text-heading transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      {rightSlot}
    </div>
  );
}
