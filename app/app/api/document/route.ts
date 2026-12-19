import { randomUUID } from "node:crypto";
import { z } from "zod";
import { lireClients, lireGrille } from "@/lib/data";
import {
  CONSIGNE_LECTURE,
  CONSIGNE_MAIL,
  construire,
  demandeDepuis,
  demandeSchema,
  lectureSchema,
  mailSchema,
  reconnaitreClient,
  texteMail,
  verifierMail,
  type Demande,
  type Mail,
} from "@/lib/document";
import { formuleProposee, lireParc } from "@/lib/document-serveur";
import { ajouter, ConflitChaine, JOURNAL_NON_CONNECTE, redisOuNull } from "@/lib/journal";
import { ACTEUR_MAX } from "@/lib/journal-regles";
import { ErreurLlm, genererJson } from "@/lib/llm";

export const dynamic = "force-dynamic";

const MESSAGE_MAX = 4000;

const corpsSchema = z.discriminatedUnion("etape", [
  z.object({ etape: z.literal("preparer"), message: z.string().min(20).max(MESSAGE_MAX) }),
  z.object({ etape: z.literal("chiffrer"), message: z.string().max(MESSAGE_MAX), demande: demandeSchema, mail: mailSchema }),
  z.object({
    etape: z.literal("envoyer"),
    id: z.string().regex(/^DOC-[A-Z0-9-]+$/).max(80),
    acteur: z.string().min(1).max(ACTEUR_MAX),
    message: z.string().max(MESSAGE_MAX),
    demande: demandeSchema,
    mail: mailSchema,
  }),
]);

async function documentDe(demande: Demande, inconnues: string[] = []) {
  const [grille, clients, parc] = await Promise.all([lireGrille(), lireClients(), lireParc()]);
  const client = clients.find((c) => c.id === demande.client_id);
  if (!client) throw new RangeError(`Client ${demande.client_id} absent de clients.json`);
  return construire(grille, client, parc.get(client.id) ?? [], demande, inconnues);
}

async function preparer(message: string) {
  const lecture = await genererJson(CONSIGNE_LECTURE, message, lectureSchema);
  const [grille, clients] = await Promise.all([lireGrille(), lireClients()]);
  const reconnu = reconnaitreClient(clients, message, lecture.sortie);
  if (!reconnu.trouve) {
    return Response.json(
      { erreur: `Customer “${lecture.sortie.client}” not matched without ambiguity.`, lecture: lecture.sortie, candidats: reconnu.candidats },
      { status: 422 },
    );
  }
  const { demande, inconnues } = demandeDepuis(lecture.sortie, reconnu.trouve, grille, await formuleProposee(reconnu.trouve.id));
  const document = await documentDe(demande, inconnues);
  const redaction = await genererJson(CONSIGNE_MAIL, texteMail(document, message), mailSchema);
  return Response.json({
    id: `DOC-${reconnu.trouve.id}-${randomUUID().slice(0, 8).toUpperCase()}`,
    lecture: lecture.sortie,
    demande,
    document,
    mail: redaction.sortie,
    verification: verifierMail(document, redaction.sortie, message),
    source: lecture.source,
  });
}

async function envoyer(id: string, acteur: string, message: string, demande: Demande, mail: Mail) {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  const document = await documentDe(demande);
  const verification = verifierMail(document, mail, message);
  if (!verification.ok) return Response.json({ erreur: "The email cites figures that are not in the document.", verification }, { status: 422 });
  if (document.non_chiffre.length > 0) return Response.json({ erreur: `To complete before sending: ${document.non_chiffre.join("; ")}` }, { status: 422 });
  const r = await ajouter(redis, (entrees) =>
    entrees.some((e) => e.action_id === id)
      ? { ok: false, statut: 409, erreur: `Document ${id} already sent.` }
      : {
          ok: true,
          demande: { acteur: acteur.trim(), action_id: id, decision: "document_envoye", montant: document.total_ht, payload: { demande, document, mail, envoi: "simule" } },
        },
  );
  if (!r.ok) return Response.json({ erreur: r.erreur }, { status: r.statut });
  return Response.json({ entree: r.entree, document, verification }, { status: 201 });
}

export async function POST(req: Request) {
  let brut: unknown;
  try {
    brut = await req.json();
  } catch {
    return Response.json({ erreur: "Request body: JSON expected." }, { status: 400 });
  }
  const parse = corpsSchema.safeParse(brut);
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });
  const c = parse.data;
  try {
    if (c.etape === "preparer") return await preparer(c.message);
    if (c.etape === "envoyer") return await envoyer(c.id, c.acteur, c.message, c.demande, c.mail);
    const document = await documentDe(c.demande);
    return Response.json({ document, verification: verifierMail(document, c.mail, c.message) });
  } catch (e) {
    if (e instanceof ErreurLlm) return Response.json({ erreur: e.message }, { status: 502 });
    if (e instanceof ConflitChaine) return Response.json({ erreur: e.message }, { status: 409 });
    if (e instanceof RangeError) return Response.json({ erreur: e.message }, { status: 404 });
    throw e;
  }
}
