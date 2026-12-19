import { z } from "zod";

// The one LLM entry point of the app (engine and dictation). Provider and model come from the
// environment, like data/moteur/llm.py: MOTEUR_LLM (default gemini), MOTEUR_MODELE.

export class ErreurLlm extends Error {}

type Appel = (modele: string, systeme: string, texte: string, schema: object) => Promise<string>;

async function gemini(modele: string, systeme: string, texte: string, schema: object): Promise<string> {
  const cle = process.env.GEMINI_API_KEY;
  if (!cle) throw new ErreurLlm("GEMINI_API_KEY absente des variables d'environnement.");
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": cle },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systeme }] },
      contents: [{ role: "user", parts: [{ text: texte }] }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0.2 },
    }),
  });
  const corps = (await r.json()) as {
    error?: { message?: string };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  if (!r.ok) throw new ErreurLlm(`Gemini HTTP ${r.status} : ${corps.error?.message ?? JSON.stringify(corps).slice(0, 300)}`);
  const parties = corps.candidates?.[0]?.content?.parts;
  if (!parties) throw new ErreurLlm(`Réponse Gemini sans texte : ${JSON.stringify(corps).slice(0, 300)}`);
  return parties.map((p) => p.text ?? "").join("");
}

const FOURNISSEURS: Record<string, { appel: Appel; defaut: string }> = {
  gemini: { appel: gemini, defaut: "gemini-2.5-flash" },
};

function fournisseur() {
  const nom = process.env.MOTEUR_LLM ?? "gemini";
  const f = FOURNISSEURS[nom];
  if (!f) throw new ErreurLlm(`MOTEUR_LLM=${nom} inconnu ; connus : ${Object.keys(FOURNISSEURS).join(", ")}`);
  return { nom, appel: f.appel, modele: process.env.MOTEUR_MODELE ?? f.defaut };
}

/** "gemini/gemini-2.5-flash": the label written next to every output. */
export function modeleLlm(): string {
  const f = fournisseur();
  return `${f.nom}/${f.modele}`;
}

export function schemaJson(schema: z.ZodType): object {
  const json: Record<string, unknown> = z.toJSONSchema(schema);
  delete json.$schema;
  return json;
}

/** One call, JSON output constrained by the schema and parsed by it: an off-schema answer is an error. */
export async function genererJson<T>(systeme: string, texte: string, schema: z.ZodType<T>): Promise<T> {
  const f = fournisseur();
  const brut = await f.appel(f.modele, systeme, texte, schemaJson(schema));
  let valeur: unknown;
  try {
    valeur = JSON.parse(brut);
  } catch (e) {
    throw new ErreurLlm(`JSON illisible (${modeleLlm()}) : ${(e as Error).message}`);
  }
  const p = schema.safeParse(valeur);
  if (!p.success) throw new ErreurLlm(`Sortie hors schéma (${modeleLlm()}) : ${z.prettifyError(p.error)}`);
  return p.data;
}
