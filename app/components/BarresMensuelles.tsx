import { moisFr } from "@/lib/format";

export interface Serie {
  libelle: string;
  couleur: string;
  valeurs: number[];
}

// Stacked monthly bars (server-rendered SVG). Values and labels all come from the caller.
export function BarresMensuelles({
  mois,
  series,
  formater,
  libelle,
}: {
  mois: string[];
  series: Serie[];
  formater: (n: number) => string;
  libelle: string;
}) {
  const totaux = mois.map((_, i) => series.reduce((s, x) => s + x.valeurs[i], 0));
  const max = Math.max(1, ...totaux);
  const L = 680, H = 200, G = 64, B = 24;
  const pas = (L - G) / Math.max(1, mois.length);
  const y = (v: number) => H - B - (v / max) * (H - B - 10);
  return (
    <figure>
      <svg viewBox={`0 0 ${L} ${H}`} className="w-full" role="img" aria-label={libelle}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={G} x2={L} y1={y(max * f)} y2={y(max * f)} stroke="#d9d3c5" />
            <text x={G - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" className="fill-gris">{formater(max * f)}</text>
          </g>
        ))}
        {mois.map((m, i) => {
          let base = 0;
          const x = G + i * pas + pas * 0.15;
          return (
            <g key={m}>
              {series.map((s) => {
                const v = s.valeurs[i];
                const r = <rect key={s.libelle} x={x} width={pas * 0.7} y={y(base + v)} height={y(base) - y(base + v)} fill={s.couleur} />;
                base += v;
                return r;
              })}
              {i % 2 === 0 && (
                <text x={x + pas * 0.35} y={H - 8} textAnchor="middle" fontSize="9" fill="#1c2733">{moisFr(m)}</text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-4 text-xs">
        {series.map((s) => (
          <span key={s.libelle} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5" style={{ background: s.couleur }} /> {s.libelle}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
