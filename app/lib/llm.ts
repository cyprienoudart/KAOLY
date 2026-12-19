import { z } from "zod";
import { lireRepertoire } from "./data.ts";
import { controler, Detecteur, DonneePersonnelle, Table, type Repertoire } from "./pseudo.ts";

// The one LLM entry point of the app (engine and dictation). Provider and model come from the
// environment, like data/moteur/llm.py: MOTEUR_LLM (gemini by default, openai for any
// chat/completions endpoint, anthropic), MOTEUR_MODELE.

export class ErreurLlm extends Error {}

// Reasoning models spend part of the budget before answering (too small: a 400 or a cut answer), while
// free tiers cap tokens per minute (too large: a 429). MOTEUR_JETONS_MAX sets it per provider.
function jetonsMax(): number {
  const n = Number(process.env.MOTEUR_JETONS_MAX ?? 4000);
  if (!Number.isInteger(n) || n <= 0) throw new ErreurLlm(`MOTEUR_JETONS_MAX=${process.env.MOTEUR_JETONS_MAX} : entier positif attendu.`);
  return n;
}

interface Reponse {
  texte: string;
  jetons: number | null;
}

type Appel = (detecteur: Detecteur, modele: string, systeme: string, texte: string, schema: object) => Promise<Reponse>;

function variable(nom: string): string {
  const v = process.env[nom];
  if (!v) throw new ErreurLlm(`${nom} missing from the environment variables.`);
  return v;
}

// Free tiers only: a 429 is never retried on another model, it is said with the wait the provider gives.
export function quotaAtteint(retryAfter: string | null): string {
  const secondes = Number(retryAfter);
  const attente = retryAfter !== null && secondes > 0 ? `in ${Math.ceil(secondes / 60)} min` : "later";
  return `free quota reached, try again ${attente} (HTTP 429)`;
}

export async function poster(detecteur: Detecteur, url: string, entetes: Record<string, string>, corps: object): Promise<unknown> {
  controler(detecteur, JSON.stringify(corps));
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "kaoly-moteur/1.0", ...entetes },
    body: JSON.stringify(corps),
  });
  const brut = await r.text();
  if (r.status === 429) throw new ErreurLlm(quotaAtteint(r.headers.get("retry-after")));
  if (!r.ok) throw new ErreurLlm(`HTTP ${r.status} : ${brut.slice(0, 300)}`);
  return JSON.parse(brut);
}

async function gemini(detecteur: Detecteur, modele: string, systeme: string, texte: string, schema: object): Promise<Reponse> {
  const reponse = (await poster(
    detecteur,
    `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent`,
    { "x-goog-api-key": variable("GEMINI_API_KEY") },
    {
      systemInstruction: { parts: [{ text: systeme }] },
      contents: [{ role: "user", parts: [{ text: texte }] }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0.2 },
    },
  )) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { totalTokenCount?: number } };
  const parties = reponse.candidates?.[0]?.content?.parts;
  if (!parties) throw new ErreurLlm(`Response with no text: ${JSON.stringify(reponse).slice(0, 300)}`);
  return { texte: parties.map((p) => p.text ?? "").join(""), jetons: reponse.usageMetadata?.totalTokenCount ?? null };
}

// Any OpenAI-compatible endpoint (OpenAI, Mistral, Groq, OpenRouter, a local server…).
async function openai(detecteur: Detecteur, modele: string, systeme: string, texte: string, schema: object): Promise<Reponse> {
  const base = variable("MOTEUR_BASE_URL").replace(/\/+$/, "");
  const reponse = (await poster(detecteur, `${base}/chat/completions`, { Authorization: `Bearer ${variable("MOTEUR_CLE")}` }, {
    model: modele,
    temperature: 0.2,
    max_tokens: jetonsMax(),
    messages: [
      { role: "system", content: systeme },
      { role: "user", content: texte },
    ],
    response_format: { type: "json_schema", json_schema: { name: "sortie", schema, strict: true } },
  })) as { choices?: { message?: { content?: string | null } }[]; usage?: { total_tokens?: number } };
  const contenu = reponse.choices?.[0]?.message?.content;
  if (!contenu) throw new ErreurLlm(`Response with no content: ${JSON.stringify(reponse).slice(0, 300)}`);
  return { texte: contenu, jetons: reponse.usage?.total_tokens ?? null };
}

// Anthropic Messages API: the schema is a forced tool, its input is the JSON output.
async function anthropic(detecteur: Detecteur, modele: string, systeme: string, texte: string, schema: object): Promise<Reponse> {
  const reponse = (await poster(
    detecteur,
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": variable("MOTEUR_CLE"), "anthropic-version": "2023-06-01" },
    {
      model: modele,
      max_tokens: jetonsMax(),
      temperature: 0.2,
      system: systeme,
      messages: [{ role: "user", content: texte }],
      tools: [{ name: "sortie", description: "Réponse structurée", input_schema: schema }],
      tool_choice: { type: "tool", name: "sortie" },
    },
  )) as { content?: { type: string; input?: unknown }[]; usage?: { input_tokens: number; output_tokens: number } };
  const outil = reponse.content?.find((c) => c.type === "tool_use");
  if (!outil) throw new ErreurLlm(`Response with no structured output: ${JSON.stringify(reponse).slice(0, 300)}`);
  return { texte: JSON.stringify(outil.input), jetons: reponse.usage ? reponse.usage.input_tokens + reponse.usage.output_tokens : null };
}

const FOURNISSEURS: Record<string, { appel: Appel; defaut: string | null }> = {
  gemini: { appel: gemini, defaut: "gemini-2.5-flash" },
  openai: { appel: openai, defaut: null },
  anthropic: { appel: anthropic, defaut: "claude-haiku-5-5" },
};

/** Who produced an output, written next to it (same fields as data/moteur/llm.py). */
export interface SourceLlm {
  fournisseur: string;
  modele: string;
}

// For an OpenAI-compatible endpoint the provider is named after its host (api.groq.com → groq).
function nomFournisseur(nom: string): string {
  if (nom !== "openai") return nom;
  const hote = new URL(variable("MOTEUR_BASE_URL")).hostname;
  return hote.split(".").find((p) => p !== "api" && p !== "www") ?? hote;
}

function fournisseur() {
  const nom = process.env.MOTEUR_LLM ?? "gemini";
  const f = FOURNISSEURS[nom];
  if (!f) throw new ErreurLlm(`MOTEUR_LLM=${nom} inconnu ; connus : ${Object.keys(FOURNISSEURS).join(", ")}`);
  const modele = process.env.MOTEUR_MODELE ?? f.defaut;
  if (!modele) throw new ErreurLlm(`MOTEUR_MODELE required for MOTEUR_LLM=${nom}.`);
  return { appel: f.appel, source: { fournisseur: nomFournisseur(nom), modele } };
}

const detecteurs = new WeakMap<Repertoire, Detecteur>();

async function detecteurCourant(): Promise<Detecteur> {
  const rep = await lireRepertoire();
  const deja = detecteurs.get(rep);
  if (deja) return deja;
  const d = new Detecteur(rep);
  detecteurs.set(rep, d);
  return d;
}

export function schemaJson(schema: z.ZodType): object {
  const json: Record<string, unknown> = z.toJSONSchema(schema);
  delete json.$schema;
  return json;
}

/**
 * One call, JSON output constrained by the schema and parsed by it, returned with its source and the tokens the provider counted. Any failure
 * (configuration, provider, quota, off-schema answer) is an ErreurLlm naming the provider setting.
 */
export async function genererJson<T>(
  systeme: string,
  texte: string,
  schema: z.ZodType<T>,
): Promise<{ sortie: T; source: SourceLlm; jetons: number | null; envoye: string }> {
  const reglage = `${process.env.MOTEUR_LLM ?? "gemini"}${process.env.MOTEUR_MODELE ? `/${process.env.MOTEUR_MODELE}` : ""}`;
  try {
    const { appel, source } = fournisseur();
    const detecteur = await detecteurCourant();
    const table = new Table(detecteur);
    const envoye = table.masquer(texte);
    const { texte: brut, jetons } = await appel(detecteur, source.modele, table.masquer(systeme), envoye, schemaJson(schema));
    let valeur: unknown;
    try {
      valeur = JSON.parse(brut);
    } catch (e) {
      throw new ErreurLlm(`JSON illisible : ${(e as Error).message}`);
    }
    const p = schema.safeParse(table.reidentifier(valeur));
    if (!p.success) throw new ErreurLlm(`output outside the schema: ${z.prettifyError(p.error)}`);
    return { sortie: p.data, source, jetons, envoye };
  } catch (e) {
    if (e instanceof ErreurLlm || e instanceof DonneePersonnelle) throw new ErreurLlm(`${reglage} : ${e.message}`);
    if (e instanceof TypeError || e instanceof SyntaxError) throw new ErreurLlm(`${reglage} unreachable or unreadable response: ${e.message}`);
    throw e;
  }
}
