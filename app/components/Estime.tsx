/** Small "estimé" badge next to a figure; the explanation sits in the tooltip, not in a sentence on the page. */
export function Estime({ explication }: { explication: string }) {
  return (
    <abbr
      title={explication}
      tabIndex={0}
      className="ml-1 inline-block cursor-help rounded-sm border border-gris px-1 align-middle text-[0.65rem] font-normal uppercase tracking-wide text-gris no-underline"
    >
      estimé
    </abbr>
  );
}
