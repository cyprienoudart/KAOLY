import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Repertoire } from "./pseudo.ts";
import type { Action, Brief, ClientIndex, Croissance, Equipe, Fuites, Grille, Meta, Playbook, Rappels, Rattrapage, Rejeu, Tresorerie } from "./types";

// Repo layout: app/ (this Next project) next to data/out/ (the data contract).
export const REPO_ROOT = path.join(process.cwd(), "..");
export const DATA_DIR = path.join(REPO_ROOT, "data", "out", "recette");

interface Source {
  dossier: string;
  commande: string;
}

const RECETTE: Source = { dossier: DATA_DIR, commande: "python3 data/recette/build.py" };
const MOTEUR: Source = { dossier: path.join(REPO_ROOT, "data", "out", "moteur"), commande: "python3 data/moteur/build.py" };

export class DonneesAbsentes extends Error {
  fichier: string;

  constructor(fichier: string, commande: string) {
    super(`Fichier de données absent : ${fichier}. Lancer : ${commande}`);
    this.fichier = fichier;
  }
}

// Parsed files are kept per process and re-read when their mtime changes (the data
// agent regenerates them while the dev server runs).
const memo = new Map<string, { mtime: number; valeur: unknown }>();

async function lire<T>(source: Source, fichier: string): Promise<T> {
  const chemin = path.join(source.dossier, fichier);
  let mtime: number;
  try {
    mtime = (await stat(chemin)).mtimeMs;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new DonneesAbsentes(path.relative(REPO_ROOT, chemin), source.commande);
    throw e;
  }
  const deja = memo.get(chemin);
  if (deja && deja.mtime === mtime) return deja.valeur as T;
  const valeur = JSON.parse(await readFile(chemin, "utf8")) as T;
  memo.set(chemin, { mtime, valeur });
  return valeur;
}

export const lireMeta = () => lire<Meta>(RECETTE, "meta.json");
export const lireActions = () => lire<Action[]>(RECETTE, "actions.json");
export const lireEquipes = () => lire<Equipe[]>(RECETTE, "equipes.json");
export const lireFuites = () => lire<Fuites>(RECETTE, "fuites.json");
export const lireTresorerie = () => lire<Tresorerie>(RECETTE, "tresorerie.json");
export const lireGrille = () => lire<Grille>(RECETTE, "grille.json");
export const lireClients = () => lire<ClientIndex[]>(RECETTE, "clients.json");
export const lireBrief = () => lire<Brief>(RECETTE, "brief.json");
export const lireRejeu = () => lire<Rejeu>(RECETTE, "rejeu.json");
export const lireRappels = () => lire<Rappels>(RECETTE, "rappels.json");
export const lirePlaybook = () => lire<Playbook>(MOTEUR, "playbook.json");
export const lireRattrapage = () => lire<Rattrapage>(MOTEUR, "rattrapage.json");
export const lireCroissance = () => lire<Croissance>(MOTEUR, "croissance.json");
export const lireRepertoire = () => lire<Repertoire>(MOTEUR, "repertoire.json");

export async function lireAction(id: string): Promise<Action | undefined> {
  const actions = await lireActions();
  return actions.find((a) => a.id === id);
}

export async function indexActions(): Promise<Map<string, Action>> {
  return new Map((await lireActions()).map((a) => [a.id, a]));
}
