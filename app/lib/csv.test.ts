import assert from "node:assert/strict";
import { test } from "node:test";
import { cellule, versCsv } from "./csv.ts";

test("formula-like cells are neutralised", () => {
  for (const v of ["=HYPERLINK(\"x\")", "+1", "-2+3", "@SUM(A1)"]) assert.equal(cellule(v).replace(/^"|"$/g, "").startsWith("'"), true, v);
  assert.equal(cellule("547,20"), "547,20");
  assert.equal(cellule("LY26-5635"), "LY26-5635");
});

test("separators and quotes are quoted", () => {
  assert.equal(cellule('a;"b"'), '"a;""b"""');
  assert.equal(versCsv([["a", "=1"]]), "a;'=1\r\n");
});
