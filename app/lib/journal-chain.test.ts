// node --test lib/journal-chain.test.ts (npm test): chain rules without Redis.
import assert from "node:assert/strict";
import { test } from "node:test";
import { canonique, chainer, GENESE, hashEntree, sha256, verifier, type EntreeStockee } from "./journal-chain.ts";

const T = "2026-12-19T12:00:00.000Z";

function chaine(n: number): EntreeStockee[] {
  const out: EntreeStockee[] = [];
  for (let i = 0; i < n; i++) {
    out.push(chainer(out.at(-1) ?? null, { acteur: "Marion", action_id: `A-${i}`, decision: "valider", montant: 100 + i, payload: { i } }, T));
  }
  return out;
}

test("canonical JSON sorts keys recursively and drops undefined", () => {
  assert.equal(canonique({ b: 1, a: { d: [1, "x"], c: null }, u: undefined }), '{"a":{"c":null,"d":[1,"x"]},"b":1}');
});

test("first link starts from 64 zeros and hash = sha256(prev ‖ canonical entry)", () => {
  const [e] = chaine(1);
  assert.equal(e.prev_hash, GENESE);
  assert.equal(e.seq, 1);
  const sans: Partial<EntreeStockee> = { ...e };
  delete sans.hash;
  delete sans.payload;
  assert.equal(e.hash, sha256(GENESE + canonique(sans)));
  assert.equal(hashEntree(e), e.hash);
});

test("an intact chain verifies", () => {
  const v = verifier(chaine(5));
  assert.equal(v.ok, true);
});

test("an edited amount breaks at that link", () => {
  const c = chaine(5);
  c[2] = { ...c[2], montant: 1 };
  const v = verifier(c);
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.seq, 3);
});

test("an edited payload breaks at that link", () => {
  const c = chaine(4);
  c[1] = { ...c[1], payload: { i: 99 } };
  const v = verifier(c);
  assert.equal(v.ok, false);
  if (!v.ok) assert.match(v.raison, /payload/);
});

test("a deleted entry breaks the chain", () => {
  const c = chaine(4);
  c.splice(1, 1);
  const v = verifier(c);
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.index, 1);
});
