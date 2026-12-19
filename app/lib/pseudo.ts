export interface Repertoire {
  motifs: Record<string, string>;
  civilites: string[];
  noms: Record<string, string[]>;
  ids_clients: string[];
  prenoms: string[];
}

export class DonneePersonnelle extends Error {}

type Mot = { texte: string; debut: number; fin: number };
type Trouve = { debut: number; fin: number; categorie: string };

const ECART_MAX = 3;
const MOT = /(?<!\\)[\p{L}\p{N}]+/gu;
const IDENTIFIANT = /\b[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g;
const JETON = /\[(?:CLIENT|ID_CLIENT|PERSONNE|EMAIL|TEL|IBAN|ADRESSE)_\d+\]/g;

const estMajuscule = (s: string) => s === s.toUpperCase() && s !== s.toLowerCase();
const estMinuscule = (s: string) => s === s.toLowerCase() && s !== s.toUpperCase();
const capitalise = (mot: string) => mot.length > 1 && estMajuscule(mot[0]) && estMinuscule(mot.slice(1));
const alphabetique = (mot: string) => /^\p{L}+$/u.test(mot);

export class Detecteur {
  private motifs: [string, RegExp][];
  private ids: Set<string>;
  private prenoms: Set<string>;
  private civilites: Set<string>;
  private noms = new Map<string, { mots: string[]; categorie: string }[]>();

  constructor(rep: Repertoire) {
    this.motifs = Object.entries(rep.motifs).map(([k, v]) => [k, new RegExp(v, "g")]);
    this.ids = new Set(rep.ids_clients);
    this.prenoms = new Set(rep.prenoms);
    this.civilites = new Set(rep.civilites);
    for (const [categorie, noms] of Object.entries(rep.noms)) {
      for (const nom of noms) {
        const mots = [...nom.matchAll(MOT)].map((m) => m[0].toLowerCase());
        if (mots.length === 0) continue;
        const liste = this.noms.get(mots[0]) ?? [];
        liste.push({ mots, categorie });
        this.noms.set(mots[0], liste);
      }
    }
    for (const liste of this.noms.values()) liste.sort((a, b) => b.mots.length - a.mots.length);
  }

  private colle(a: Mot, b: Mot, texte: string): boolean {
    const ecart = texte.slice(a.fin, b.debut);
    return ecart.length <= ECART_MAX && !ecart.includes("\n") && !ecart.includes("\\");
  }

  private nomA(mots: Mot[], i: number, texte: string): { fin: number; categorie: string } | null {
    for (const { mots: cible, categorie } of this.noms.get(mots[i].texte.toLowerCase()) ?? []) {
      const fin = i + cible.length - 1;
      if (fin >= mots.length) continue;
      if (!cible.every((m, k) => mots[i + k].texte.toLowerCase() === m)) continue;
      let colles = true;
      for (let k = i; k < fin; k++) colles &&= this.colle(mots[k], mots[k + 1], texte);
      if (colles) return { fin, categorie };
    }
    return null;
  }

  private personneA(mots: Mot[], i: number, texte: string): number | null {
    if (i + 1 >= mots.length || !this.colle(mots[i], mots[i + 1], texte)) return null;
    const mot = mots[i].texte;
    const suivant = mots[i + 1].texte;
    if (!alphabetique(suivant) || !(capitalise(suivant) || (estMajuscule(suivant) && suivant.length > 1))) return null;
    if ((this.prenoms.has(mot) && capitalise(mot)) || this.civilites.has(mot)) return i + 1;
    return null;
  }

  trouver(texte: string): Trouve[] {
    const bloques = [...texte.matchAll(JETON)].map((m) => ({ debut: m.index, fin: m.index + m[0].length }));
    const pris: Trouve[] = [];
    const libre = (debut: number, fin: number) => [...bloques, ...pris].every((p) => fin <= p.debut || debut >= p.fin);

    for (const [categorie, motif] of this.motifs) {
      for (const m of texte.matchAll(motif)) {
        if (libre(m.index, m.index + m[0].length)) pris.push({ debut: m.index, fin: m.index + m[0].length, categorie });
      }
    }
    for (const m of texte.matchAll(IDENTIFIANT)) {
      if (this.ids.has(m[0]) && libre(m.index, m.index + m[0].length)) pris.push({ debut: m.index, fin: m.index + m[0].length, categorie: "ID_CLIENT" });
    }
    const mots = [...texte.matchAll(MOT)]
      .map((m) => ({ texte: m[0], debut: m.index, fin: m.index + m[0].length }))
      .filter((m) => libre(m.debut, m.fin));
    let i = 0;
    while (i < mots.length) {
      const nom = this.nomA(mots, i, texte);
      const fin = nom ? nom.fin : this.personneA(mots, i, texte);
      if (fin === null) {
        i += 1;
        continue;
      }
      pris.push({ debut: mots[i].debut, fin: mots[fin].fin, categorie: nom ? nom.categorie : "PERSONNE" });
      i = fin + 1;
    }
    return pris.sort((a, b) => a.debut - b.debut);
  }
}

export class Table {
  private jetons = new Map<string, string>();
  private valeurs = new Map<string, string>();
  private compte = new Map<string, number>();
  private detecteur: Detecteur;

  constructor(detecteur: Detecteur) {
    this.detecteur = detecteur;
  }

  private jeton(categorie: string, valeur: string): string {
    const cle = `${categorie}\u0000${valeur.toLowerCase().split(/\s+/).filter(Boolean).join(" ")}`;
    const deja = this.jetons.get(cle);
    if (deja) return deja;
    const n = (this.compte.get(categorie) ?? 0) + 1;
    this.compte.set(categorie, n);
    const jeton = `[${categorie}_${n}]`;
    this.jetons.set(cle, jeton);
    this.valeurs.set(jeton, valeur);
    return jeton;
  }

  masquer(texte: string): string {
    let sortie = "";
    let curseur = 0;
    for (const { debut, fin, categorie } of this.detecteur.trouver(texte)) {
      sortie += texte.slice(curseur, debut) + this.jeton(categorie, texte.slice(debut, fin));
      curseur = fin;
    }
    return sortie + texte.slice(curseur);
  }

  reidentifier(valeur: unknown): unknown {
    if (typeof valeur === "string") return valeur.replace(JETON, (j) => this.valeurs.get(j) ?? j);
    if (Array.isArray(valeur)) return valeur.map((v) => this.reidentifier(v));
    if (valeur !== null && typeof valeur === "object") {
      return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [k, this.reidentifier(v)]));
    }
    return valeur;
  }
}

export function controler(detecteur: Detecteur, texte: string): void {
  const trouves = detecteur.trouver(texte);
  if (trouves.length === 0) return;
  const genres = [...new Set(trouves.map((t) => t.categorie))].sort();
  throw new DonneePersonnelle(`appel LLM refusé : ${trouves.length} donnée(s) personnelle(s) en clair (${genres.join(", ")})`);
}
