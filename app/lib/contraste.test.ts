import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The palette lives in globals.css; read it from there so the check follows any change of token.
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function couleur(nom: string): string {
  const m = css.match(new RegExp(`--color-${nom}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(m, `token --color-${nom} missing from globals.css`);
  return m[1];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => p - q);
  return (y + 0.05) / (x + 0.05);
}

test("text colours reach WCAG AA (4.5:1) on every background they are used on", () => {
  const fonds = { papier: couleur("papier"), jaune: couleur("jaune"), blanc: "#ffffff" };
  for (const texte of ["encre", "gris", "froid", "vermillon", "billet"]) {
    for (const [fond, hex] of Object.entries(fonds)) {
      const r = contraste(couleur(texte), hex);
      assert.ok(r >= 4.5, `${texte} on ${fond}: ${r.toFixed(2)} < 4.5`);
    }
  }
});

test("white text on the filled buttons reaches 4.5:1", () => {
  for (const fond of ["froid", "vermillon", "billet", "encre"]) {
    const r = contraste("#ffffff", couleur(fond));
    assert.ok(r >= 4.5, `white on ${fond}: ${r.toFixed(2)} < 4.5`);
  }
});
