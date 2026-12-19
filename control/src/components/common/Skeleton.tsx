
export function ProductCardSkeleton() {
  return (
    <div className="theme-card overflow-hidden animate-pulse">
      <div className="aspect-[4/3] bg-surface-alt" />
      <div className="p-4 space-y-3">
        <div className="h-3 w-24 bg-surface-alt rounded" />
        <div className="h-4 w-3/4 bg-surface-alt rounded" />
        <div className="flex items-center justify-between pt-2 border-t border-border">
          <div className="h-4 w-16 bg-surface-alt rounded" />
          <div className="h-7 w-16 bg-surface-alt rounded-btn" />
        </div>
      </div>
    </div>
  );
}

export function TableRowsSkeleton({rows = 5, cols = 5}: {rows?: number; cols?: number}) {
  return (
    <>
      {Array.from({length: rows}).map((_, r) => (
        <tr key={r} className="border-b border-border animate-pulse">
          {Array.from({length: cols}).map((__, c) => (
            <td key={c} className="px-4 py-3">
              <div className="h-4 bg-surface-alt rounded w-4/5" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
