import { Atelier } from "./Atelier";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: string; nom?: string; formule?: string }> }) {
  const { client, nom, formule } = await searchParams;
  const depart =
    client && nom
      ? `Bonjour,\nNous sommes ${nom} (${client}) et souhaitons recevoir une proposition de contrat d'entretien${formule ? ` ${formule}` : ""} pour nos équipements frigorifiques.\nCordialement`
      : "";
  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-titre text-2xl font-extrabold uppercase">Documents</h1>
        <p className="text-sm text-gris">
          Collez le message d’un client. Le cerveau lit la demande et rédige le mail ; le code retrouve le client, son parc et calcule chaque prix.
          Vous vérifiez, corrigez, validez, puis envoyez (simulé : écrit au journal, aucun mail ne part).
        </p>
      </header>
      <Atelier depart={depart} />
    </div>
  );
}
