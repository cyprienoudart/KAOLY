// The single LLM entry point: provider chosen by the environment, output parsed by the schema, any failure named.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { z } from "zod";
import { ErreurLlm, genererJson, poster, quotaAtteint } from "./llm.ts";
import { Detecteur, DonneePersonnelle, type Repertoire } from "./pseudo.ts";
import { lireRepertoire } from "./data.ts";

const SCHEMA = z.object({ type: z.enum(["panne", "autre"]), urgence: z.number() });
const ENV = { ...process.env };
const FETCH = globalThis.fetch;
const appels: { url: string; corps: Record<string, unknown>; entetes: Record<string, string> }[] = [];

function repondre(statut: number, corps: unknown) {
  appels.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    appels.push({ url, corps: JSON.parse(String(init.body)), entetes: init.headers as Record<string, string> });
    return new Response(JSON.stringify(corps), { status: statut });
  }) as typeof fetch;
}

afterEach(() => {
  process.env = { ...ENV };
  globalThis.fetch = FETCH;
});

test("gemini is the default and its model label comes with the output", async () => {
  process.env.GEMINI_API_KEY = "k";
  delete process.env.MOTEUR_LLM;
  delete process.env.MOTEUR_MODELE;
  repondre(200, { candidates: [{ content: { parts: [{ text: '{"type":"panne","urgence":3}' }] } }], usageMetadata: { totalTokenCount: 812 } });
  assert.deepEqual(await genererJson("sys", "txt", SCHEMA), {
    sortie: { type: "panne", urgence: 3 },
    source: { fournisseur: "gemini", modele: "gemini-2.5-flash" },
    jetons: 812,
    envoye: "txt",
  });
  assert.match(appels[0].url, /gemini-2\.5-flash:generateContent$/);
});

test("openai-compatible endpoint: base URL, key, model and a strict JSON schema", async () => {
  Object.assign(process.env, { MOTEUR_LLM: "openai", MOTEUR_BASE_URL: "https://api.groq.com/openai/v1/", MOTEUR_CLE: "k", MOTEUR_MODELE: "m-1" });
  repondre(200, { choices: [{ message: { content: '{"type":"autre","urgence":1}' } }], usage: { total_tokens: 3120 } });
  const r = await genererJson("sys", "txt", SCHEMA);
  assert.deepEqual(r, { sortie: { type: "autre", urgence: 1 }, source: { fournisseur: "groq", modele: "m-1" }, jetons: 3120, envoye: "txt" });
  assert.equal(appels[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(appels[0].entetes.Authorization, "Bearer k");
  assert.equal((appels[0].corps.response_format as { type: string }).type, "json_schema");
  assert.equal(appels[0].corps.max_tokens, 4000);
  assert.equal(appels[0].entetes["User-Agent"], "kaoly-moteur/1.0");
});

test("anthropic: the schema is a forced tool and its input is the output", async () => {
  Object.assign(process.env, { MOTEUR_LLM: "anthropic", MOTEUR_CLE: "k" });
  delete process.env.MOTEUR_MODELE;
  repondre(200, { content: [{ type: "tool_use", input: { type: "panne", urgence: 2 } }] });
  assert.deepEqual(await genererJson("sys", "txt", SCHEMA), {
    sortie: { type: "panne", urgence: 2 },
    source: { fournisseur: "anthropic", modele: "claude-haiku-5-5" },
    jetons: null,
    envoye: "txt",
  });
  assert.deepEqual(appels[0].corps.tool_choice, { type: "tool", name: "sortie" });
});

test("a refused key, a missing setting or an off-schema answer is an ErreurLlm naming the model", async () => {
  process.env.GEMINI_API_KEY = "k";
  delete process.env.MOTEUR_LLM;
  repondre(402, { error: { message: "credits depleted" } });
  await assert.rejects(genererJson("s", "t", SCHEMA), (e) => e instanceof ErreurLlm && /^gemini : HTTP 402/.test(e.message));
  repondre(429, { error: { message: "rate limit" } });
  await assert.rejects(genererJson("s", "t", SCHEMA), (e) => e instanceof ErreurLlm && /quota gratuit atteint, réessayer plus tard/.test(e.message));
  repondre(200, { candidates: [{ content: { parts: [{ text: '{"type":"inconnu","urgence":1}' }] } }] });
  await assert.rejects(genererJson("s", "t", SCHEMA), (e) => e instanceof ErreurLlm && /hors schéma/.test(e.message));
  Object.assign(process.env, { MOTEUR_LLM: "openai" });
  delete process.env.MOTEUR_MODELE;
  await assert.rejects(genererJson("s", "t", SCHEMA), (e) => e instanceof ErreurLlm && /MOTEUR_MODELE requis/.test(e.message));
  process.env.MOTEUR_LLM = "inconnu";
  await assert.rejects(genererJson("s", "t", SCHEMA), (e) => e instanceof ErreurLlm && /MOTEUR_LLM=inconnu/.test(e.message));
});

test("a quota error gives the wait in minutes when the provider says it", () => {
  assert.equal(quotaAtteint("16"), "quota gratuit atteint, réessayer dans 1 min (HTTP 429)");
  assert.equal(quotaAtteint("150"), "quota gratuit atteint, réessayer dans 3 min (HTTP 429)");
  assert.equal(quotaAtteint(null), "quota gratuit atteint, réessayer plus tard (HTTP 429)");
});

test("a prompt with an email is refused before any network call", async () => {
  let reseau = 0;
  globalThis.fetch = (async () => {
    reseau += 1;
    return new Response("{}");
  }) as typeof fetch;
  const detecteur = new Detecteur((await lireRepertoire()) as Repertoire);
  await assert.rejects(
    poster(detecteur, "https://fournisseur.example/v1", {}, { contents: "écrire à jeanne.martin@exemple.fr" }),
    (e) => e instanceof DonneePersonnelle && /EMAIL/.test(e.message) && !e.message.includes("jeanne"),
  );
  assert.equal(reseau, 0);
});

test("names and contacts leave masked, both prompts, and come back reidentified", async () => {
  process.env.GEMINI_API_KEY = "k";
  delete process.env.MOTEUR_LLM;
  delete process.env.MOTEUR_MODELE;
  repondre(200, { candidates: [{ content: { parts: [{ text: '{"brouillon":"Bonjour [CLIENT_1], [PERSONNE_1] vous rappelle."}' }] } }] });
  const r = await genererJson(
    "Exemple de ton : Bien à vous, Pascal Roux",
    "Panne chez Pausa Café Rungis, rappeler gerance@pausacaferungis.fr au 06 12 34 56 78.",
    z.object({ brouillon: z.string() }),
  );
  const corps = JSON.stringify(appels[0].corps);
  for (const clair of ["Pausa Café Rungis", "Pascal Roux", "gerance@", "06 12 34 56 78"]) assert.ok(!corps.includes(clair), clair);
  assert.equal(r.envoye, "Panne chez [CLIENT_1], rappeler [EMAIL_1] au [TEL_1].");
  assert.equal(r.sortie.brouillon, "Bonjour Pausa Café Rungis, Pascal Roux vous rappelle.");
});
