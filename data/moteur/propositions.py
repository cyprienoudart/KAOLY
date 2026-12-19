import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
sys.path.insert(0, str(ICI.parent / "cerveau"))

import contexte as CX  # noqa: E402
import llm as L  # noqa: E402
import lot  # noqa: E402
import verificateur as V  # noqa: E402

TACHE = "proposition_contrat"
COMMANDE = "MOTEUR_LLM=claude-cli python3 data/moteur/propositions.py --client CLI-15472"
NOMBRE = 5
CONSIGNE = ("Rédige la proposition de contrat de maintenance de ce client : l'objet et le corps du mail au client, "
            "la ligne « Pour {poste} : », et les preuves (identifiants et champs du DOSSIER utilisés). "
            "La formule, le prix et le calcul sont ceux de « proposition » : tu ne les changes pas.")
CHAMPS = {"objet": str, "mail": str, "pour_poste": str, "preuves": list}
SCHEMA = {"type": "object", "additionalProperties": False, "required": list(CHAMPS),
          "properties": {"objet": {"type": "string"}, "mail": {"type": "string"}, "pour_poste": {"type": "string"},
                         "preuves": {"type": "array", "items": {"type": "string"}}}}


def choisir(evenements, imposes=(), nombre=NOMBRE):
    par_client = {e["client_id"]: e for e in evenements}
    choix = [par_client[c] for c in imposes]
    tri = sorted(evenements, key=lambda e: (-e["euros_en_jeu"], e["id"]))
    besoins = [lambda e, f=f: e["proposition"]["formule"] == f for f in ("Premium", "Confort", "Essentiel")]
    besoins.append(lambda e: e["site"] == "Lyon")
    for besoin in besoins:
        if not any(besoin(e) for e in choix):
            choix += [next(e for e in tri if besoin(e) and e not in choix)]
    choix += [e for e in tri if e not in choix][:max(0, nombre - len(choix))]
    return choix[:max(nombre, len(imposes))]


def dossier(evenement):
    return {k: evenement[k] for k in ("client_id", "client_nom", "site", "poste", "proposition", "dossier")}


def valider(brut):
    try:
        sortie = json.loads(brut)
    except json.JSONDecodeError as e:
        raise L.SortieInvalide(f"JSON illisible : {e}") from e
    for champ, genre in CHAMPS.items():
        if not isinstance(sortie.get(champ), genre):
            raise L.SortieInvalide(f"{champ} : {genre.__name__} attendu")
    return {c: sortie[c] for c in CHAMPS}


def documents(cerveau, contexte):
    textes = {x["fichier"]: x["texte"] for d in CX.TITRES for x in cerveau.textes[d].values()}
    return [cerveau.cerveau] + [textes[f] for f in contexte["sources"]]


def verifier(evenement, sortie, docs=()):
    sources = V.faits(dossier(evenement)) | V.faits(list(docs))
    rejets = []
    for champ in ("objet", "mail", "pour_poste"):
        vus = []
        for e in V.elements(sortie[champ], source=False):
            if e not in sources and e not in vus:
                vus.append(e)
                rejets.append(f"{champ} : {V.libelle(e)} absent du dossier")
    return {"ok": not rejets, "rejets": rejets}


def rediger(evenement, cerveau, appel):
    a = cerveau.assembler(TACHE, CONSIGNE.format(poste=evenement["poste"]), dossier(evenement), cerveau.budget)
    try:
        sortie = valider(appel(a["texte"], a["entree"], SCHEMA))
    except L.SortieInvalide as e:
        return dict(redaction=None, verification={"ok": False, "rejets": [f"sortie LLM invalide : {e}"]}), a
    return dict(redaction=sortie, verification=verifier(evenement, sortie, documents(cerveau, a))), a


def construire(croissance, imposes, appel, modele, cerveau):
    propositions, contexte = [], None
    for e in choisir(croissance["evenements"], imposes):
        r, contexte = rediger(e, cerveau, appel)
        propositions.append(dict(id=e["id"], client_id=e["client_id"], client_nom=e["client_nom"], site=e["site"],
                                 poste=e["poste"], proposition=e["proposition"], euros_en_jeu=e["euros_en_jeu"], **r))
    return dict(genere_le=datetime.now().isoformat(timespec="seconds"), commande=COMMANDE, modele=modele,
                source=f"data/out/moteur/croissance.json (genere_le {croissance['genere_le']})",
                cerveau=dict(tache=TACHE, sources=contexte["sources"], exemples=contexte["exemples"],
                             prompt_hash=L.hash_prompt(contexte["texte"])),
                propositions=propositions)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--client", action="append", default=[])
    args = p.parse_args()
    modele, appel = L.fournisseur()
    sortie = construire(lot.lire(lot.SORTIE / "croissance.json"), args.client, appel, modele, CX.Cerveau())
    lot.ecrire(lot.SORTIE / "propositions.json", sortie)
    for x in sortie["propositions"]:
        print(x["client_id"], x["proposition"]["formule"], x["proposition"]["prix_annuel_ht"],
              "ok" if x["verification"]["ok"] else x["verification"]["rejets"])


if __name__ == "__main__":
    main()
