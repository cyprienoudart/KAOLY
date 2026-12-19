import { readFile } from "node:fs/promises";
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

async function lire<T>(fichier: string): Promise<T> {
  let texte: string;
  try {
    texte = await readFile(path.join(DATA_DIR, fichier), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new DonneesAbsentes(fichier);
    throw e;
  }
  return JSON.parse(texte) as T;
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
