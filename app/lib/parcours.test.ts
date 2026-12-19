import assert from "node:assert/strict";
import { test } from "node:test";
import { etapeSuivante, PARCOURS } from "./parcours.ts";

test("each step leads to the next one, in the demo order", () => {
  assert.deepEqual(
    PARCOURS.map((e) => etapeSuivante(e.chemin)?.chemin ?? null),
    ["/bras-droit", "/rattrapage", "/regles", "/croissance", null],
  );
});

test("a page outside the path is refused, not silently skipped", () => {
  assert.throws(() => etapeSuivante("/inconnue"));
});
