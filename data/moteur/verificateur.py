import sys
from datetime import date
from pathlib import Path
import re

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402
import equipes as EQ  # noqa: E402

MOIS = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
        "septembre", "octobre", "novembre", "décembre")

IDENTIFIANT = re.compile(r"\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]+(?:-[A-Z0-9]+)*\b")
DATE_ISO = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?")
DATE_FR = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?\b")
DATE_LONGUE = re.compile(r"\b(\d{1,2})(?:er)?\s+(" + "|".join(MOIS) + r")(?:\s+(\d{4}))?\b", re.IGNORECASE)
PUCE = re.compile(r"(?:^|(?<=[\s:;]))\d{1,2}\)")
HEURE = re.compile(r"\b(\d{1,2})\s?[h:]\s?(\d{2})\b")
NOMBRE = re.compile(r"\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?")

CHAMPS_TEXTE = ("equipement", "demande", "brouillon", "action_preparee")
FAITS = ("date", "fil", "client_id", "client_nom", "texte", "ids_cites", "euros_en_jeu", "dossier")


def _annee(texte):
    if texte is None:
        return None
    a = int(texte)
    return a + 2000 if a < 100 else a


def _jour(annee, mois, jour):
    try:
        date(annee or 2000, mois, jour)
    except ValueError:
        return []
    return [("jour", mois, jour)] + ([("date", annee, mois, jour), ("nombre", float(annee))] if annee else [])


def elements(texte, source):
    trouves = []

    def retirer(motif, lire):
        nonlocal texte
        for m in motif.finditer(texte):
            trouves.extend(lire(m))
        texte = motif.sub(" ", texte)

    def jour(annee, mois, j):
        formes = _jour(annee, mois, j)
        return formes if source or not annee else [f for f in formes if f[0] != "jour"]

    retirer(DATE_ISO, lambda m: jour(int(m[1]), int(m[2]), int(m[3])) + ([("heure", int(m[4]), int(m[5]))] if m[4] else []))
    retirer(IDENTIFIANT, lambda m: [("id", m[0])])
    retirer(DATE_FR, lambda m: jour(_annee(m[3]), int(m[2]), int(m[1])))
    retirer(DATE_LONGUE, lambda m: jour(_annee(m[3]), MOIS.index(m[2].lower()) + 1, int(m[1])))
    retirer(HEURE, lambda m: [("heure", int(m[1]), int(m[2]))])
    if not source:
        retirer(PUCE, lambda m: [])
    retirer(NOMBRE, lambda m: [("nombre", C.nombre_fr(m[0]))])
    return trouves


def faits(valeur):
    if isinstance(valeur, bool) or valeur is None:
        return set()
    if isinstance(valeur, (int, float)):
        return {("nombre", float(valeur))}
    if isinstance(valeur, str):
        return set(elements(valeur, source=True))
    if isinstance(valeur, dict):
        valeur = list(valeur.values())
    return set().union(*map(faits, valeur)) if valeur else set()


def libelle(element):
    genre, *v = element
    if genre == "nombre":
        n = v[0]
        return f"nombre {int(n) if n == int(n) else n}"
    if genre == "date":
        return f"date {v[2]:02d}/{v[1]:02d}/{v[0]}"
    if genre == "jour":
        return f"date {v[1]:02d}/{v[0]:02d}"
    if genre == "heure":
        return f"heure {v[0]}h{v[1]:02d}"
    return f"id {v[0]}"


def verifier(evenement, llm, postes, regles=frozenset()):
    sources = faits({k: evenement.get(k) for k in FAITS}) | regles
    rejets = []
    for champ in CHAMPS_TEXTE:
        vus = []
        for e in elements(llm[champ], source=False):
            if e not in sources and e not in vus:
                vus.append(e)
                rejets.append(f"{champ} : {libelle(e)} absent du dossier")
    if evenement["poste"] not in postes:
        rejets.append(f"poste « {evenement['poste']} » absent de {C.rel(EQ.SALARIES)}")
    if llm["type"] != evenement["type_regle"]:
        rejets.append(f"type LLM {llm['type']} ≠ type règle {evenement['type_regle']} : à revoir par un humain")
    return {"ok": not rejets, "rejets": rejets}


def postes_salaries():
    return set(EQ.postes_en_poste())
