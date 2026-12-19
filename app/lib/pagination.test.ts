import assert from "node:assert/strict";
import { test } from "node:test";
import { nombreVisible, PAS } from "./pagination.ts";

test("no or bad ?n= shows one step", () => {
  assert.equal(nombreVisible(undefined), PAS);
  assert.equal(nombreVisible("abc"), PAS);
  assert.equal(nombreVisible("-5"), PAS);
  assert.equal(nombreVisible("3"), PAS);
});

test("?n= grows by whole steps and reads the first value of a repeated param", () => {
  assert.equal(nombreVisible(String(PAS * 2)), PAS * 2);
  assert.equal(nombreVisible(String(PAS * 2 + 1)), PAS * 3);
  assert.equal(nombreVisible([String(PAS * 3), "1"]), PAS * 3);
});
