import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {Pagination as PaginationType} from '../../types';

export function Pagination({
  pagination,
  onPageChange,
}: {
  pagination: PaginationType;
  onPageChange: (page: number) => void;
}) {
  if (pagination.totalPages <= 1) return null;

  const {page, totalPages, total} = pagination;

  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-4 pt-6 border-t border-border"
    >
      <p className="text-xs text-muted tabular-nums">
        Page {page} of {totalPages} · {total} items
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-btn border border-border text-text hover:bg-surface disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          Previous
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-btn border border-border text-text hover:bg-surface disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          Next
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
}
