import { DonneesAbsentes } from "@/lib/data";

// Shown when the data contract is missing: no placeholder numbers, ever.
export function Absent({ erreur }: { erreur: unknown }) {
  if (!(erreur instanceof DonneesAbsentes)) throw erreur;
  return (
    <div className="border border-vermillon bg-white p-4">
      <p className="font-titre font-bold uppercase text-vermillon">Données absentes</p>
      <p className="chiffre mt-1 text-sm">{erreur.message}</p>
    </div>
  );
}
