import json
import re
import sys
from functools import cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402

MOTIFS = {
    "EMAIL": r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+",
    "IBAN": r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b",
    "TEL": r"(?:\+33[ .]?|\b0)[1-9](?:[ .-]?\d{2}){4}\b",
    "ADRESSE": r"\b\d{1,4}(?: ?(?:bis|ter|BIS|TER))?,? (?:[Rr]ue|[Aa]venue|[Bb]oulevard|[Bb]d|[Cc]hemin|[Ii]mpasse|[Aa]llée"
               r"|[Pp]lace|[Qq]uai|[Rr]oute|[Cc]ours|[Ss]quare|[Pp]assage|RUE|AVENUE|BOULEVARD|CHEMIN|IMPASSE|ALLÉE|PLACE"
               r"|QUAI|ROUTE|COURS)\b" r'[^\n,;"\\]{2,60}',
}
CIVILITES = ("M", "Mme", "Mlle", "Monsieur", "Madame", "Mademoiselle")
ECART_MAX = 3
MOT = re.compile(r"(?<!\\)[^\W_]+")
SIGNATURE = re.compile(r"([A-ZÀ-Ý][a-zà-ÿ]+(?:-[A-ZÀ-Ý][a-zà-ÿ]+)?) [A-ZÀ-Ý][A-Za-zà-ÿ'-]+")
IDENTIFIANT = re.compile(r"\b[A-Z0-9]+(?:-[A-Z0-9]+)*\b")
JETON = re.compile(r"\[(?:CLIENT|ID_CLIENT|PERSONNE|EMAIL|TEL|IBAN|ADRESSE)_\d+\]")


class DonneePersonnelle(ValueError):
    pass


def _prenoms_signes(clients):
    out = set()
    for _, m in C.lire(C.F["courriels"]):
        lignes = [x.strip() for x in m["corps"].split("\n") if x.strip()]
        if lignes and lignes[-1] not in clients and (s := SIGNATURE.fullmatch(lignes[-1])):
            out.add(s[1])
    return out


def repertoire():
    comptes = C.comptes()
    salaries = C.salaries()
    clients = sorted({c["nom"].strip() for c in comptes if c["nom"].strip()})
    personnes = sorted({f"{s['prenom']} {s['nom']}" for s in salaries} | {f"{s['nom']} {s['prenom']}" for s in salaries})
    prenoms = sorted({s["prenom"] for s in salaries} | _prenoms_signes(set(clients)))
    return dict(commande="python3 data/moteur/build.py", motifs=MOTIFS, civilites=list(CIVILITES),
                noms=dict(CLIENT=clients, PERSONNE=personnes), ids_clients=sorted({c["id"] for c in comptes}),
                prenoms=prenoms)


def _majuscule(mot):
    return mot[0].isupper() and mot[1:].islower() if len(mot) > 1 else False


class Detecteur:
    def __init__(self, rep):
        self.motifs = [(k, re.compile(v)) for k, v in rep["motifs"].items()]
        self.ids = set(rep["ids_clients"])
        self.prenoms = set(rep["prenoms"])
        self.civilites = set(rep["civilites"])
        self.noms = {}
        for categorie, noms in rep["noms"].items():
            for nom in noms:
                mots = [m.lower() for m in MOT.findall(nom)]
                if mots:
                    self.noms.setdefault(mots[0], []).append((mots, categorie))
        for candidats in self.noms.values():
            candidats.sort(key=lambda c: -len(c[0]))

    def _nom_a(self, mots, i, texte):
        for cible, categorie in self.noms.get(mots[i][0].lower(), ()):
            fin = i + len(cible) - 1
            if fin < len(mots) and all(mots[i + k][0].lower() == cible[k] for k in range(len(cible))) \
                    and all(self._colle(mots[k], mots[k + 1], texte) for k in range(i, fin)):
                return fin, categorie
        return None

    def _colle(self, a, b, texte):
        ecart = texte[a[2]:b[1]]
        return len(ecart) <= ECART_MAX and "\n" not in ecart and "\\" not in ecart

    def _personne_a(self, mots, i, texte):
        if i + 1 >= len(mots) or not self._colle(mots[i], mots[i + 1], texte):
            return None
        mot, suivant = mots[i][0], mots[i + 1][0]
        if not suivant.isalpha() or not (_majuscule(suivant) or (suivant.isupper() and len(suivant) > 1)):
            return None
        if mot in self.prenoms and _majuscule(mot):
            return i + 1
        if mot in self.civilites:
            return i + 1
        return None

    def trouver(self, texte):
        bloques = [(m.start(), m.end()) for m in JETON.finditer(texte)]
        pris = []

        def libre(debut, fin):
            return all(fin <= d or debut >= f for d, f in bloques + [(d, f) for d, f, _ in pris])

        for categorie, motif in self.motifs:
            for m in motif.finditer(texte):
                if libre(m.start(), m.end()):
                    pris.append((m.start(), m.end(), categorie))
        for m in IDENTIFIANT.finditer(texte):
            if m[0] in self.ids and libre(m.start(), m.end()):
                pris.append((m.start(), m.end(), "ID_CLIENT"))
        mots = [(m[0], m.start(), m.end()) for m in MOT.finditer(texte) if libre(m.start(), m.end())]
        i = 0
        while i < len(mots):
            trouve = self._nom_a(mots, i, texte)
            fin, categorie = trouve if trouve else (self._personne_a(mots, i, texte), "PERSONNE")
            if fin is None:
                i += 1
                continue
            pris.append((mots[i][1], mots[fin][2], categorie))
            i = fin + 1
        return sorted(pris)


class Table:
    def __init__(self, detecteur):
        self.detecteur = detecteur
        self.jetons = {}
        self.valeurs = {}

    def _jeton(self, categorie, valeur):
        cle = (categorie, " ".join(valeur.lower().split()))
        if cle not in self.jetons:
            n = sum(1 for c, _ in self.jetons if c == categorie) + 1
            self.jetons[cle] = f"[{categorie}_{n}]"
            self.valeurs[self.jetons[cle]] = valeur
        return self.jetons[cle]

    def masquer(self, texte):
        morceaux, curseur = [], 0
        for debut, fin, categorie in self.detecteur.trouver(texte):
            morceaux += [texte[curseur:debut], self._jeton(categorie, texte[debut:fin])]
            curseur = fin
        return "".join(morceaux) + texte[curseur:]

    def reidentifier_json(self, brut):
        return JETON.sub(lambda m: json.dumps(self.valeurs[m[0]], ensure_ascii=False)[1:-1] if m[0] in self.valeurs else m[0],
                         brut)


def controler(detecteur, texte):
    trouves = detecteur.trouver(texte)
    if trouves:
        genres = sorted({c for _, _, c in trouves})
        raise DonneePersonnelle(f"appel LLM refusé : {len(trouves)} donnée(s) personnelle(s) en clair ({', '.join(genres)})")


@cache
def detecteur():
    return Detecteur(repertoire())

