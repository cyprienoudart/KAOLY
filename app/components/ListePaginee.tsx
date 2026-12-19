"use client";

import type React from "react";
import { useState } from "react";

/** Long lists: 20 rows, then "Voir plus". Never thousands of cards at once. The parent filters, this only pages. */
export function ListePaginee<T>({ items, rendre, pas = 20, cle }: { items: T[]; rendre: (item: T) => React.ReactNode; pas?: number; cle: (item: T) => string }) {
  const [n, setN] = useState(pas);
  const visibles = items.slice(0, n);
  return (
    <>
      <ul className="divide-y divide-filet">
        {visibles.map((item) => (
          <li key={cle(item)}>{rendre(item)}</li>
        ))}
      </ul>
      {items.length > n && (
        <button type="button" onClick={() => setN(n + pas)} className="mt-3 w-full border border-filet py-3 text-sm hover:border-encre">
          Voir plus ({items.length - n} restants)
        </button>
      )}
    </>
  );
}
