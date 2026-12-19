import assert from "node:assert/strict";
import { test } from "node:test";
import { decouper, delaiApres, PAGE_MAX, sceneBriefing } from "./frimas.ts";

test("pages keep whole sentences and never exceed the box", () => {
  const texte = "Quatre signatures ce matin. 290 k€ en jeu. Le contrat de la Brasserie du Canal arrive à échéance dans six jours, la relance est rédigée.";
  const pages = decouper(texte, 60);
  assert.ok(pages.every((p) => p.length <= 60), pages.join(" | "));
  assert.equal(pages.join(" "), texte);
  assert.equal(pages[0], "Quatre signatures ce matin. 290 k€ en jeu.");
});

test("a sentence longer than a page is cut at a word, nothing lost", () => {
  const phrase = "mot ".repeat(80).trim() + ".";
  const pages = decouper(phrase);
  assert.ok(pages.length > 1);
  assert.ok(pages.every((p) => p.length <= PAGE_MAX));
  assert.equal(pages.join(" "), phrase);
});

test("the brief scene greets, tells, then offers the way out", () => {
  const scene = sceneBriefing("Quatre signatures ce matin.");
  assert.equal(scene[1].texte, "Quatre signatures ce matin.");
  const fin = scene[scene.length - 1];
  assert.deepEqual(fin.choix?.map((c) => c.href), ["/bras-droit", undefined]);
});

test("punctuation slows the typewriter", () => {
  assert.ok(delaiApres(".") > delaiApres(",") && delaiApres(",") > delaiApres("a"));
});
