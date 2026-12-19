import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Action, ClientIndex, Fuites, Grille, Meta, Rejeu, Tresorerie } from "./types";

// Repo layout: app/ (this Next project) next to data/out/recette/ (the data contract).
export const REPO_ROOT = path.join(process.cwd(), "..");
export const DATA_DIR = path.join(REPO_ROOT, "data", "out", "recette");

export class DonneesAbsentes extends Error {
  constructor(public fichier: string) {
    super(`Fichier de données absent : data/out/recette/${fichier}. Lancer : python3 data/recette/build.py`);
  }
}

// Parsed files are kept per process and re-read when their mtime changes (the data
// agent regenerates them while the dev server runs).
const memo = new Map<string, { mtime: number; valeur: unknown }>();

async function lire<T>(fichier: string): Promise<T> {
  const chemin = path.join(DATA_DIR, fichier);
  let mtime: number;
  try {
    mtime = (await stat(chemin)).mtimeMs;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new DonneesAbsentes(fichier);
    throw e;
  }
  const deja = memo.get(chemin);
  if (deja && deja.mtime === mtime) return deja.valeur as T;
  const valeur = JSON.parse(await readFile(chemin, "utf8")) as T;
  memo.set(chemin, { mtime, valeur });
  return valeur;
}

export const lireMeta = () => lire<Meta>("meta.json");
export const lireActions = () => lire<Action[]>("actions.json");
export const lireFuites = () => lire<Fuites>("fuites.json");
export const lireTresorerie = () => lire<Tresorerie>("tresorerie.json");
export const lireGrille = () => lire<Grille>("grille.json");
export const lireClients = () => lire<ClientIndex[]>("clients.json");
export const lireRejeu = () => lire<Rejeu>("rejeu.json");

export async function lireAction(id: string): Promise<Action | undefined> {
  const actions = await lireActions();
  return actions.find((a) => a.id === id);
}

export async function indexActions(): Promise<Map<string, Action>> {
  return new Map((await lireActions()).map((a) => [a.id, a]));
}
