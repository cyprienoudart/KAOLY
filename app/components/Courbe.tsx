import type { Tresorerie } from "@/lib/types";
import { eurosRonds, moisFr } from "@/lib/format";

const SERIES = [
  { cle: "relances", libelle: "Relances encaissées", couleur: "#2f6f8f" },
  { cle: "bons", libelle: "Bons facturés", couleur: "#1c2733" },
  { cle: "renouvellements", libelle: "Renouvellements", couleur: "#8aa9b8" },
] as const;

// Stacked monthly bars of the cash estimate + cumulative line. Labelled ESTIMATION.
export function Courbe({ tresorerie }: { tresorerie: Tresorerie }) {
  const mois = tresorerie.mois;
  const totaux = mois.map((m) => m.relances + m.bons + m.renouvellements);
  const cumul = totaux.reduce<number[]>((acc, t) => [...acc, (acc.at(-1) ?? 0) + t], []);
  const max = Math.max(1, ...cumul);
  const L = 640, H = 220, G = 56, B = 28;
  const pas = (L - G) / Math.max(1, mois.length);
  const y = (v: number) => H - B - (v / max) * (H - B - 12);

  return (
    <figure>
      <svg viewBox={`0 0 ${L} ${H}`} className="w-full" role="img" aria-label="Projection de trésorerie estimée par mois">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={G} x2={L} y1={y(max * f)} y2={y(max * f)} stroke="#d9d3c5" />
            <text x={G - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" className="chiffre" fill="#6b7280">
              {eurosRonds(max * f)}
            </text>
          </g>
        ))}
        {mois.map((m, i) => {
          let base = 0;
          const x = G + i * pas + pas * 0.2;
          return (
            <g key={m.mois}>
              {SERIES.map((s) => {
                const v = m[s.cle];
                const r = <rect key={s.cle} x={x} width={pas * 0.6} y={y(base + v)} height={y(base) - y(base + v)} fill={s.couleur} />;
                base += v;
                return r;
              })}
              <text x={x + pas * 0.3} y={H - 8} textAnchor="middle" fontSize="10" fill="#1c2733">{moisFr(m.mois)}</text>
            </g>
          );
        })}
        <polyline
          fill="none"
          stroke="#c8402a"
          strokeWidth="2"
          strokeDasharray="5 4"
          points={cumul.map((c, i) => `${G + i * pas + pas * 0.5},${y(c)}`).join(" ")}
        />
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-4 text-xs">
        {SERIES.map((s) => (
          <span key={s.cle} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5" style={{ background: s.couleur }} /> {s.libelle} (par mois)
          </span>
        ))}
        <span className="flex items-center gap-1 text-vermillon">- - - cumul : {eurosRonds(cumul.at(-1) ?? 0)}</span>
      </figcaption>
    </figure>
  );
}
