import json
import os
import sys
import tempfile
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
sys.path.insert(0, str(ICI.parent / "moteur"))

import contexte as CX  # noqa: E402
import llm as L  # noqa: E402
import verificateur as V  # noqa: E402

C = CX.C
RECETTE = C.RACINE / "data" / "out" / "recette"
SORTIE = C.RACINE / "data" / "out" / "cerveau" / "quinzaine.json"
COMMANDE = "MOTEUR_LLM=claude-cli python3 data/cerveau/quinzaine.py"
TACHE = "synthese_direction"
BASES = {
    "chiffre_affaires": "chiffre d'affaires",
    "cash": "cash attendu",
    "creance": "créance, 0 € de cash attendu",
    "historique": "historique mesuré, jamais additionné à la trésorerie",
}
BASE_DECISION = {"R-DEV": "chiffre_affaires", "R-REN": "chiffre_affaires", "R-CTX": "creance"}
UNITE_EUROS = {"HT": "€ HT", "TTC": "€ TTC"}
CONSIGNE = (
    "Rédige le point de quinzaine que la présidente enverra à l'administratrice judiciaire de la procédure de "
    "sauvegarde. Tu es son assistant : tu proposes, tu ne décides rien et tu n'envoies rien. Reprends les chiffres "
    "du dossier tels qu'ils sont écrits dans « affiche », sans arrondir, sans recalculer et sans additionner deux "
    "lignes : le chiffre d'affaires, le cash, les créances et l'historique ne s'additionnent jamais. Dis la base de "
    "chaque chiffre. N'écris aucun nombre, aucune date ni aucun identifiant absent du dossier, pas même pour "
    "numéroter ou compter. « point » est le "
    "texte du courriel, sans formule de signature ; « decisions » liste les décisions que seule la présidente peut "
    "prendre, une par phrase, sous forme de question."
)
SCHEMA = {
    "type": "object",
    "properties": {"point": {"type": "string"}, "decisions": {"type": "array", "items": {"type": "string"}}},
    "required": ["point", "decisions"],
    "additionalProperties": False,
}


def lire(nom):
    with open(RECETTE / nom, encoding="utf-8") as f:
        return json.load(f)


def pointer(doc, chemin):
    for cle in chemin.strip("/").split("/"):
        doc = doc[int(cle)] if isinstance(doc, list) else doc[cle]
    return doc


def euros(valeur, unite):
    entier, _, decimales = f"{valeur:,.2f}".partition(".")
    return f"{entier.replace(',', ' ')},{decimales} {unite}"


def ligne(id_, libelle, fichier, chemin, valeur, unite, base):
    if base not in BASES:
        raise ValueError(f"base inconnue : {base}")
    affiche = euros(valeur, unite) if unite.startswith("€") else f"{valeur:g} {unite}".replace(".", ",")
    return dict(id=id_, libelle=libelle, valeur=valeur, unite=unite, affiche=affiche, base=base,
                base_libelle=BASES[base], source=dict(fichier=C.rel(RECETTE / fichier), chemin=chemin))


def lignes():
    brief, treso, fuites = lire("brief.json"), lire("tresorerie.json"), lire("fuites.json")
    out = []
    for i, d in enumerate(brief["decisions"]):
        out.append(ligne(f"decision_{d['id']}", d["titre"], "brief.json", f"/decisions/{i}/montant",
                         d["montant"], UNITE_EUROS[d["montant_base"]], BASE_DECISION[d["regle"]]))
    for i, e in enumerate(brief["equipes"]):
        if e["euros_attendus"]:
            out.append(ligne(f"cash_{e['equipe']}", f"Encaissements attendus si l'équipe {e['equipe']} traite sa "
                             f"file ({treso['nature']})", "brief.json", f"/equipes/{i}/euros_attendus",
                             e["euros_attendus"], "€", "cash"))
    for i, c in enumerate(fuites["constats"]):
        if c["unite"].startswith("€"):
            out.append(ligne(f"historique_{c['id']}", c["titre"], "fuites.json", f"/constats/{i}/chiffre",
                             c["chiffre"], c["unite"], "historique"))
    return out


def dossier():
    brief = lire("brief.json")
    return dict(date_reference=brief["date_reference"],
                avertissement=lire("fuites.json")["avertissement"],
                decisions=[dict(titre=d["titre"], question=d["question"]) for d in brief["decisions"]],
                lignes=[{k: l[k] for k in ("id", "libelle", "affiche", "base_libelle")} for l in lignes()])


def croisees(ls):
    return {round(a["valeur"] + b["valeur"], 2) for a in ls for b in ls if a["base"] != b["base"]}


def verifier(sortie, doss, ls):
    sources = V.faits(doss)
    interdites = croisees(ls)
    rejets = []
    for champ, textes in (("point", [sortie["point"]]), ("decisions", sortie["decisions"])):
        vus = []
        for t in textes:
            for e in V.elements(t, source=False):
                if e in vus:
                    continue
                vus.append(e)
                if e[0] == "nombre" and round(e[1], 2) in interdites and e not in sources:
                    rejets.append(f"{champ} : {V.libelle(e)} additionne deux bases différentes")
                elif e not in sources:
                    rejets.append(f"{champ} : {V.libelle(e)} absent de data/out")
    if not sortie["decisions"]:
        rejets.append("decisions : aucune décision laissée à la présidente")
    return {"ok": not rejets, "rejets": rejets}


def valider(brut):
    sortie = json.loads(brut)
    if set(sortie) != set(SCHEMA["required"]) or not isinstance(sortie["point"], str) \
            or not all(isinstance(d, str) for d in sortie["decisions"]):
        raise L.SortieInvalide(f"sortie hors schéma : {brut[:300]}")
    return sortie


def rediger(appel, cerveau=None):
    cv = cerveau or CX.Cerveau()
    doss = dossier()
    ls = lignes()
    prompt = cv.assembler(TACHE, CONSIGNE, doss, cv.budget)
    sortie = valider(appel(prompt["texte"], prompt["entree"], SCHEMA))
    return dict(commande=COMMANDE, tache=TACHE, date_reference=doss["date_reference"],
                prompt_hash=L.hash_prompt(prompt["texte"] + prompt["entree"]), sources_contexte=prompt["sources"],
                lignes=ls, point=sortie["point"], decisions=sortie["decisions"],
                verification=verifier(sortie, doss, ls))


def ecrire(resultat):
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=SORTIE.parent, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(resultat, f, ensure_ascii=False, indent=1)
    os.chmod(tmp, 0o644)
    os.replace(tmp, SORTIE)


def main():
    source, appel = L.fournisseur()
    resultat = dict(**source, **rediger(appel))
    ecrire(resultat)
    v = resultat["verification"]
    print(f"quinzaine {source['fournisseur']} · {source['modele']} : {len(resultat['lignes'])} lignes, {len(resultat['decisions'])} décisions, "
          f"vérificateur {'ok' if v['ok'] else 'rejets : ' + ' ; '.join(v['rejets'])}")


if __name__ == "__main__":
    main()
