import assert from "node:assert/strict";
import { test } from "node:test";
import { CARACTERES_MAX_JOUR, CARACTERES_MAX_REQUETE, creerLecteur, RefusVoix, syntheseElevenLabs, VOIX_MODELE } from "./voix.ts";

function compteur() {
  const appels: string[] = [];
  const synthese = async (texte: string) => {
    appels.push(texte);
    return new TextEncoder().encode(texte).buffer as ArrayBuffer;
  };
  return { appels, synthese };
}

test("the same text is paid once: the second reading comes from the cache, even while the first is in flight", async () => {
  const { appels, synthese } = compteur();
  const l = creerLecteur(synthese, () => "2026-12-19");
  const [a, b] = await Promise.all([l.lire("Bonjour."), l.lire("Bonjour.")]);
  const c = await l.lire("Bonjour.");
  assert.equal(appels.length, 1);
  assert.equal(a.caracteres + b.caracteres + c.caracteres, 8);
  assert.equal(c.depuisCache, true);
  assert.equal(l.restant(), CARACTERES_MAX_JOUR - 8);
});

test("a text over the per-request cap is refused without calling the provider", async () => {
  const { appels, synthese } = compteur();
  const l = creerLecteur(synthese);
  await assert.rejects(l.lire("x".repeat(CARACTERES_MAX_REQUETE + 1)), RefusVoix);
  assert.equal(appels.length, 0);
});

test("the daily cap refuses the text that would cross it, and resets the next day", async () => {
  const { appels, synthese } = compteur();
  let jour = "2026-12-19";
  const l = creerLecteur(synthese, () => jour);
  let i = 0;
  while (l.restant() >= CARACTERES_MAX_REQUETE) await l.lire(String(i++).padEnd(CARACTERES_MAX_REQUETE, "a"));
  await assert.rejects(l.lire("b".repeat(CARACTERES_MAX_REQUETE)), /Daily cap reached/);
  assert.equal(appels.length, i);
  jour = "2026-12-20";
  await l.lire("b".repeat(CARACTERES_MAX_REQUETE));
  assert.equal(appels.length, i + 1);
});

test("a provider failure is not cached and gives its characters back", async () => {
  let echec = true;
  const l = creerLecteur(async () => {
    if (echec) throw new RefusVoix("panne");
    return new ArrayBuffer(1);
  });
  await assert.rejects(l.lire("Bonjour."), /panne/);
  assert.equal(l.restant(), CARACTERES_MAX_JOUR);
  echec = false;
  assert.equal((await l.lire("Bonjour.")).depuisCache, false);
});

test("ElevenLabs is called with the key in a header, the cheap model and English; an HTTP error becomes a readable refusal", async () => {
  let vu: { url: string; init: RequestInit } | null = null;
  const ok = syntheseElevenLabs("cle-test", async (url, init) => {
    vu = { url: String(url), init: init! };
    return new Response(new Uint8Array([1, 2]));
  });
  assert.equal((await ok("Bonjour.")).byteLength, 2);
  const corps = JSON.parse(String(vu!.init.body));
  assert.deepEqual(corps, { text: "Bonjour.", model_id: VOIX_MODELE, language_code: "en" });
  assert.equal((vu!.init.headers as Record<string, string>)["xi-api-key"], "cle-test");
  assert.ok(!vu!.url.includes("cle-test"));
  const ko = syntheseElevenLabs("k", async () => new Response("quota_exceeded", { status: 401 }));
  await assert.rejects(ko("Bonjour."), (e) => e instanceof RefusVoix && /401/.test(e.message) && !e.message.includes("k\""));
  const panne = syntheseElevenLabs("k", async () => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(panne("Bonjour."), /unreachable/);
});
