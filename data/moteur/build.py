import importlib.util
import json
import os
import sys
import tempfile
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
sys.path.insert(0, str(ICI.parent / "cerveau"))

import contexte as CX  # noqa: E402
import croissance as K  # noqa: E402
import dossier as DO  # noqa: E402
import evenements as E  # noqa: E402
import llm as L  # noqa: E402
import pseudo as P  # noqa: E402

C = E.C
_spec = importlib.util.spec_from_file_location("recette_build", ICI.parent / "recette" / "build.py")
RECETTE = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(RECETTE)
SORTIE = C.RACINE / "data" / "out" / "moteur"
COMMANDE = "python3 data/moteur/build.py"


def ecrire(nom, obj, indent=1):
    SORTIE.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=SORTIE, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"), default=C.iso)
        f.write("\n")
    os.chmod(tmp, 0o644)
    os.replace(tmp, SORTIE / nom)


def mots_cles(t):
    out = []
    for r in t["regles"]:
        for cle in ("boite", "canal", "file", "texte"):
            for m in r.get(cle, []):
                if m not in out:
                    out.append(m)
    return out


def playbook_publie(pb, salaries):
    postes = E.postes_par_type(pb)
    equipes = E.equipes_par_type(pb, salaries)
    liste = salaries.postes(pb["postes_omis"])
    organisation = "\n".join(f"- {p['service']} · {p['poste']} · {p['site']} ({p['effectif']})" for p in liste)
    types = "\n".join(f"- {t['id']} : {t['description']} → poste par défaut : {postes[t['id']]['Paris']} (Paris), "
                      f"{postes[t['id']]['Lyon']} (Lyon)" for t in pb["types"])
    prompt = "\n".join(pb["prompt"]).format(
        entreprise=pb["entreprise"], effectif=len(salaries.actifs()), site_paris=pb["sites"]["Paris"],
        site_lyon=pb["sites"]["Lyon"], date_reference=E.REF.date().isoformat(), omis=", ".join(pb["postes_omis"]), organisation=organisation, types=types,
        sortie=json.dumps(dict.fromkeys(pb["sortie"], "…"), ensure_ascii=False))
    cv = CX.Cerveau(pb["cerveau"])
    tri = cv.systeme("tri", cv.budget, reserve=CX.tokens(prompt) + pb["cerveau"]["reserve_dossier_tokens"])
    return dict(
        version=pb["version"], prompt_systeme=tri["texte"] + "\n" + prompt, sources=tri["sources"], sortie=pb["sortie"],
        types=[dict(id=t["id"], description=t["description"], mots_cles=mots_cles(t), poste=postes[t["id"]],
                    equipe=equipes[t["id"]], a_preparer=t["a_preparer"]) for t in pb["types"]],
        postes=liste)


def carte(ev, faits, annuaire):
    d = faits.dossier(ev)
    euros, detail = faits.euros_en_jeu(ev, d)
    client = annuaire.par_id.get(ev["client_id"])
    return dict(
        id=ev["id"], source=ev["source"], date=ev["date"], site=ev["site"], fil=ev["fil"],
        client_id=ev["client_id"], client_nom=client["nom"] if client else None, texte=ev["texte"],
        ids_cites=ev["ids_cites"], type_regle=ev["type_regle"], poste=ev["poste"], equipe=ev["equipe"],
        dossier=d, euros_en_jeu=euros, euros_detail=detail, llm=None, verification=None, pre_calcule=True,
        preuve=dict(fichier=ev["fichier"], ligne=ev["ligne"]))


def totaux(cartes, cle):
    out = {}
    for c in cartes:
        k = tuple(c[x] for x in cle)
        t = out.setdefault(k, dict(zip(cle, k), nb=0, nb_chiffres=0, euros_en_jeu=0.0))
        t["nb"] += 1
        if c["euros_en_jeu"] is not None:
            t["nb_chiffres"] += 1
            t["euros_en_jeu"] = round(t["euros_en_jeu"] + c["euros_en_jeu"], 2)
    return sorted(out.values(), key=lambda t: (-t["euros_en_jeu"], -t["nb"], tuple(t[x] for x in cle)))


def volumes(evs, jours):
    out = {}
    for ev in E.stock(evs, jours):
        out.setdefault(ev["source"], {}).setdefault(ev["type_regle"], 0)
        out[ev["source"]][ev["type_regle"]] += 1
    return out


def lire_sortie(nom):
    try:
        with open(SORTIE / nom, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return None


def reprendre_lot(rattrapage, ancien):
    if not ancien or ancien.get("prompt_hash") != rattrapage["prompt_hash"] or not ancien.get("modele"):
        return rattrapage
    lus = {e["id"]: e for e in ancien["evenements"] if e.get("llm") or e.get("verification")}
    for e in rattrapage["evenements"]:
        a = lus.get(e["id"])
        if a and a["texte"] == e["texte"]:
            e["llm"], e["verification"] = a["llm"], a["verification"]
    for cle in L.SOURCE:
        rattrapage[cle] = ancien.get(cle)
    return rattrapage


def construire(ancien=None):
    pb = E.lire_playbook()
    salaries = E.Salaries()
    clients = C.clients()
    annuaire = E.Annuaire(clients)
    factures = {f["numero"]: f for f in C.factures()}
    devis = {d["id"]: d for d in C.devis()}
    evs = E.ingerer(pb, annuaire, salaries, factures, devis)
    faits = DO.Faits(annuaire, factures, devis, evs)
    publie = playbook_publie(pb, salaries)
    st = E.stock(evs, pb["fenetre_stock_jours"])
    cartes = [carte(ev, faits, annuaire) for ev in st]
    rattrapage = dict(
        genere_le=RECETTE.genere_le(), date_reference=E.REF.date().isoformat(),
        commande=COMMANDE, modele=None, prompt_hash=L.hash_prompt(publie["prompt_systeme"]),
        fenetre_jours=pb["fenetre_stock_jours"],
        volumes=dict(evenements=len(evs), stock_7j=volumes(evs, 7), stock_30j=volumes(evs, 30)),
        totaux=dict(par_poste=totaux(cartes, ("poste", "site")), par_type=totaux(cartes, ("type_regle",))),
        evenements=cartes)
    croissance = K.construire(E.postes_par_type(pb)[K.TYPE], E.equipes_par_type(pb, salaries)[K.TYPE],
                              genere_le=rattrapage["genere_le"])
    return publie, reprendre_lot(rattrapage, ancien), evs, croissance


def main():
    publie, rattrapage, evs, croissance = construire(lire_sortie("rattrapage.json"))
    ecrire("playbook.json", publie)
    ecrire("rattrapage.json", rattrapage)
    ecrire("croissance.json", croissance, indent=None)
    ecrire("repertoire.json", P.repertoire())
    v = rattrapage["volumes"]
    print(f"{v['evenements']} événements lus ; stock au {rattrapage['date_reference']} : "
          f"{len(rattrapage['evenements'])} sur {rattrapage['fenetre_jours']} jours")
    for j in ("stock_7j", "stock_30j"):
        print(j, {s: sum(t.values()) for s, t in v[j].items()}, v[j])
    for t in rattrapage["totaux"]["par_type"]:
        print(f"  {t['type_regle']:<22} {t['nb']:>4}  {t['nb_chiffres']:>4} chiffrés  {t['euros_en_jeu']:>12,.2f} € HT")
    t = croissance["totaux"]
    print(f"croissance : {t['clients']} clients, {t['equipements']} équipements, potentiel {t['potentiel_ht']:,.2f} € HT/an, "
          f"attendu {t['attendu_ht']:,.2f} € HT/an ({t['base']}) ; {t['par_site']}")


if __name__ == "__main__":
    main()
