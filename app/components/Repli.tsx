import type React from "react";

/** Folded detail: method, proof paths, technical fields. The surface keeps the decision; this keeps the proof one click away. */
export function Repli({ titre = "Comment c'est calculé", children, ouvert = false }: { titre?: string; children: React.ReactNode; ouvert?: boolean }) {
  return (
    <details className="repli group border-t border-filet" open={ouvert}>
      <summary className="flex cursor-pointer list-none items-center gap-2 py-2 text-sm text-gris hover:text-encre">
        <span aria-hidden className="transition-transform duration-200 group-open:rotate-90">›</span>
        {titre}
      </summary>
      <div className="pb-3 text-sm text-gris">{children}</div>
    </details>
  );
}
