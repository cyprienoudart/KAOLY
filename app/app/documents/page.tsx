import { Atelier } from "./Atelier";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: string; nom?: string; formule?: string }> }) {
  const { client, nom, formule } = await searchParams;
  const depart =
    client && nom
      ? `Hello,\nWe are ${nom} (${client}) and would like to receive a maintenance contract offer${formule ? ` (${formule} plan)` : ""} for our refrigeration equipment.\nBest regards`
      : "";
  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-titre text-2xl font-extrabold uppercase">Documents</h1>
        <p className="text-sm text-gris">
          Paste a customer message. The brain reads the request and writes the email; the code finds the customer and their equipment and computes every price.
          You check, correct, approve, then send (simulated: written to the journal, no email goes out).
        </p>
      </header>
      <Atelier depart={depart} />
    </div>
  );
}
