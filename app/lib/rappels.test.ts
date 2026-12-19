import assert from "node:assert/strict";
import { test } from "node:test";
import { actionsOuvertes, cleRappel, debut, declenches, joursDuMois, lendemain, LIBRE, nouveaux, prendre, rappelsDuMois, retenu, type GestePrise } from "./rappels.ts";
import type { Rappel } from "./types.ts";

const rappel = (action: string, date: string, euros_attendus: number) =>
  ({ id: `${action}@${date}`, action, date, mois: date.slice(0, 7), euros_attendus }) as Rappel;

const tous = [
  rappel("BON-B", "2025-01-10", 50),
  rappel("REL-A", "2025-01-03", 10),
  rappel("BON-A", "2025-01-10", 900),
  rappel("REN-C", "2025-02-01", 300),
  rappel("BON-C", "2024-12-31", 20),
];

test("days of a month, leap February and month lengths included", () => {
  assert.equal(joursDuMois("2024-02").length, 29);
  assert.equal(joursDuMois("2025-02").length, 28);
  assert.deepEqual(joursDuMois("2024-12").slice(-1), ["2024-12-31"]);
  assert.equal(joursDuMois("2025-01")[0], "2025-01-01");
});

test("a month keeps only its reminders, by day then largest estimate first", () => {
  assert.deepEqual(rappelsDuMois(tous, "2025-01").map((r) => r.action), ["REL-A", "BON-A", "BON-B"]);
  assert.deepEqual(rappelsDuMois(tous, "2025-03"), []);
});

test("the clock fires a reminder on its own day, once", () => {
  const janvier = rappelsDuMois(tous, "2025-01");
  assert.deepEqual(declenches(janvier, "2025-01-09").map((r) => r.action), ["REL-A"]);
  assert.deepEqual(nouveaux(janvier, null, "2025-01-03").map((r) => r.action), ["REL-A"]);
  assert.deepEqual(nouveaux(janvier, "2025-01-03", "2025-01-09"), []);
  assert.deepEqual(nouveaux(janvier, "2025-01-09", "2025-01-10").map((r) => r.action), ["BON-A", "BON-B"]);
});

test("the clock runs day by day across months and stops after the last day", () => {
  const mois = ["2024-12", "2025-01"];
  assert.deepEqual(debut(mois), { mois: "2024-12", jour: "2024-12-01" });
  assert.deepEqual(lendemain({ mois: "2024-12", jour: "2024-12-30" }, mois), { mois: "2024-12", jour: "2024-12-31" });
  assert.deepEqual(lendemain({ mois: "2024-12", jour: "2024-12-31" }, mois), { mois: "2025-01", jour: "2025-01-01" });
  assert.equal(lendemain({ mois: "2025-01", jour: "2025-01-31" }, mois), null);
});

test("the DOM id follows the unique reminder id, so two days of the same action differ", () => {
  assert.notEqual(cleRappel(rappel("BON-A", "2025-01-10", 1)), cleRappel(rappel("BON-A", "2025-02-10", 1)));
});

test("the toast is held while the pointer or the focus is on it, released only when neither is", () => {
  const suite = (...g: GestePrise[]) => g.reduce(prendre, LIBRE);
  assert.equal(retenu(LIBRE), false);
  assert.equal(retenu(suite("focus", "survol", "sortie")), true, "pointer leaves, keyboard focus still inside");
  assert.equal(retenu(suite("survol", "focus", "blur")), true, "focus leaves, pointer still over it");
  assert.equal(retenu(suite("focus", "survol", "sortie", "blur")), false);
  assert.equal(retenu(suite("focus", "survol", "vide")), false, "the last toast left");
});

test("only reminded actions still in today's queue get a link, each once", () => {
  assert.deepEqual(actionsOuvertes([...tous, rappel("BON-A", "2025-02-10", 1)], [{ id: "BON-A" }, { id: "DEV-1" }]), ["BON-A"]);
});
