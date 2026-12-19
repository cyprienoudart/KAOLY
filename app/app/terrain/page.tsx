import { Terrain, type BonConcerne } from "@/components/Terrain";
import { lireAction, lireClients } from "@/lib/data";

export const dynamic = "force-dynamic";

/** `/terrain?bon=<action id>`: the bon the technician is closing, shown on top (client, town, contract). */
async function bonConcerne(id: string | undefined): Promise<BonConcerne | null> {
  if (!id) return null;
  const action = await lireAction(id);
  if (!action) return { introuvable: id };
  const client = (await lireClients()).find((c) => c.id === action.client.id);
  return {
    bon: action.preuves[0]?.id ?? action.id,
    client: action.client.nom,
    lieu: client ? `${client.ville} · ${client.site}` : action.site,
    contrat: client?.contrat?.formule ?? null,
  };
}

export default async function PageTerrain({ searchParams }: { searchParams: Promise<{ bon?: string }> }) {
  const { bon } = await searchParams;
  return <Terrain concerne={await bonConcerne(bon)} />;
}
