import assert from "node:assert/strict";
import { test } from "node:test";

test("ci must turn red", () => {
  assert.equal(1, 2);
});
