"""Build data/out/recette/*.json from the raw Paris and Lyon exports.

Run from the repository root:  python3 data/recette/build.py
"""
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import actions as A  # noqa: E402
import brief as BR  # noqa: E402
import charge as C  # noqa: E402
import detecteurs as D  # noqa: E402
import equipes as EQ  # noqa: E402
import export  # noqa: E402
import fuites as FU  # noqa: E402
import grille as G  # noqa: E402
import rappels as RP  # noqa: E402
import rejeu as RJ  # noqa: E402
import tresorerie as T  # noqa: E402
from chiffrage import Couverture  # noqa: E402

SORTIE = C.RACINE / "data" / "out" / "recette"
COMMANDE = "python3 data/recette/build.py"
ENTREES = ["data/raw"]


def genere_le():
    def git(*args):
        return subprocess.run(["git", *args], cwd=C.RACINE, capture_output=True, text=True, check=True,
                              env={**os.environ, "TZ": "Europe/Paris"}).stdout.strip()
    if git("rev-parse", "--is-shallow-repository") == "true":
        sys.exit("genere_le: shallow clone, the inputs' commit date is unknown; fetch the full history (fetch-depth: 0).")
    date = git("log", "-1", "--date=format-local:%Y-%m-%dT%H:%M:%S", "--format=%cd", "--", *ENTREES)
    if not date:
        sys.exit(f"genere_le: no commit touches {' '.join(ENTREES)}; commit the inputs before building.")
    return date


def ecrire(nom, obj, dossier=SORTIE):
    """Write through a temporary file then rename (shared tree)."""
    dossier.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=dossier, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"), default=C.iso)
    os.chmod(tmp, 0o644)
    os.replace(tmp, dossier / nom)


def charger():
    """Everything the detectors need, loaded and prepared once."""
    cat = C.catalogue()
    parc = C.parc()
    ctrs = C.contrats()
    facts = C.factures()
    pieces = C.pieces()
    gr = G.grille_tarifaire()
    cond = G.conditions_contrats()
    clients = C.clients()
    couv = Couverture(ctrs, parc)
    visites = D.preparer_visites(C.interventions(), couv, gr, cond, pieces, cat)
    gdoc = G.garanties_fabricants()
    demandes = C.garanties()
    remplacements = D.remplacements_sous_garantie(
        visites, parc, pieces, cat, gdoc, G.familles_consommables(cat, gdoc["consommables"]),
        {x["intervention"] for x in demandes})
    return dict(cat=cat, parc=parc, ctrs=ctrs, facts=facts, pieces=pieces, grille=gr, cond=cond,
                couv=couv, visites=visites, clients=clients, mails=C.courriels("contrats@"),
                tva=C.taux_tva(facts), devis=C.devis(), gdoc=gdoc, demandes=demandes,
                remplacements=remplacements,
                doubles=D.comptes_en_double(C.comptes(), C.correspondance_clients(), C.renvois_doubles()),
                equipe={s["matricule"]: s for s in C.salaries()})


def taux_mesures(X):
    """Rates measured on the history, shared by the priorities, the cash projection and the replay."""
    perte = D.perte_contrats(X["ctrs"], X["mails"])
    sans, avec = perte[False], perte[True]
    proba, cohortes, gain = {}, {}, {}
    for t in D.TRANCHES:
        c, n = D.courbe_paiement(X["facts"], t)
        proba[t], cohortes[t] = sum(c), n
        gain[t] = sum(D.courbe_paiement(X["facts"], t, avec_relance=True)[0]) - \
            sum(D.courbe_paiement(X["facts"], t, avec_relance=False)[0])
    return dict(tva=X["tva"], perte=perte, perte_sans=sans[0] / sans[1], perte_avec=avec[0] / avec[1],
                delta_perte=sans[0] / sans[1] - avec[0] / avec[1], proba=proba, cohortes=cohortes, gain_relance=gain,
                paiement_bons={s: D.taux_paiement(X["facts"], {"intervention"}, s) for s in ("Paris", "Lyon")},
                acceptation_devis=D.acceptation_devis(X["devis"]), fenetre_devis=D.fenetre_reponse_devis(X["devis"]),
                acceptation_garanties=D.acceptation_garanties(X["demandes"])[0],
                cohorte_garanties=D.acceptation_garanties(X["demandes"])[1])


def file_actions(X, r=None):
    r = r or taux_mesures(X)
    noms = A.Annuaire(X["clients"])
    cloture = X["cond"]["cloture_jours"]
    non_fact, _ = D.visites_sans_facture(X["visites"], X["facts"])
    bons, surveiller = D.bons_a_facturer(X["visites"], X["facts"], cloture)
    a_tort = D.factures_a_tort(X["visites"], X["facts"])
    par_id = {(v["site"], v["id"]): v for v in X["visites"]}
    rel = D.echues_sans_relance(X["facts"], a_tort)
    ctx_ = D.contentieux(X["facts"], a_tort)
    ren = D.renouvellements_sans_proposition(X["ctrs"], X["mails"])
    t_ctx = D.SEUIL_CONTENTIEUX
    out = [A.action_bon(v, noms, X["pieces"], X["tva"], cloture) for v in bons]
    out += [A.action_relance(f, noms, par_id.get((f["site"], f["ref"]))) for f in rel]
    out += [A.action_contentieux(f, noms, par_id.get((f["site"], f["ref"])), r["proba"][t_ctx], r["cohortes"][t_ctx])
            for f in ctx_]
    out += [A.action_renouvellement(c, t, noms, X["tva"], X["cond"]) for c, t in ren]
    dev_envoyer, dev_relancer = D.devis_en_souffrance(X["devis"])
    out += [A.action_devis(d, noms, X["tva"], r["acceptation_devis"], r["fenetre_devis"])
            for d in dev_envoyer + dev_relancer]
    gar = D.garanties_a_reclamer(X["remplacements"], X["gdoc"]["delai_jours"])
    out += [A.action_garantie(x, noms, X["gdoc"], r["acceptation_garanties"], r["cohorte_garanties"]) for x in gar]
    ambigues = D.initiales_ambigues(X["visites"])
    out += [A.action_compte_double(x) for x in X["doubles"]] + [A.action_initiales(g, X["equipe"]) for g in ambigues]
    D.priorites(out, r)
    for a in out:
        a.pop("_tranche", None)
    EQ.router(out)
    out.sort(key=lambda a: (-a["euros_attendus"], a["jours_restants"] if a["jours_restants"] is not None else 9999, a["id"]))
    return out, dict(non_fact=non_fact, a_tort=a_tort, rel=rel, ctx=ctx_, ren=ren, bons=bons,
                     surveiller=surveiller, taux=r,
                     dev_envoyer=dev_envoyer, dev_relancer=dev_relancer, gar=gar, ambigues=ambigues)


def clients_json(X):
    out = []
    for c in X["clients"]:
        k = X["couv"].contrat_client(c["id"], D.REF)
        out.append(dict(id=c["id"], nom=c["nom"], site=c["site"], ville=c["ville"],
                        contrat=None if k is None else dict(id=k["id"], formule=k["formule"],
                                                            fin=(k["fin"] or D.terme_courant(k)).isoformat())))
    return out


def main():
    t0 = datetime.now()
    X = charger()
    acts, ctx = file_actions(X)
    r = ctx["taux"]
    ecrire("actions.json", acts)
    equipes, fuites = EQ.equipes_json(acts), FU.fuites(X, ctx)
    ecrire("equipes.json", equipes)
    ecrire("fuites.json", fuites)
    ecrire("brief.json", BR.brief(X, acts, equipes, fuites, COMMANDE))
    ecrire("tresorerie.json", T.tresorerie(X, ctx, acts))
    ecrire("rejeu.json", RJ.rejeu(X, ctx["taux"]))
    ecrire("rappels.json", RP.rappels(X, ctx["taux"]))
    ecrire("grille.json", G.grille_json(X["cat"]))
    ecrire("clients.json", clients_json(X))
    ecrire("qualite.json", C.qualite(), SORTIE.parent)
    ecrire("meta.json", dict(
        genere_le=genere_le(), date_reference=D.REF.isoformat(),
        commande=COMMANDE, export_note=export.A_VALIDER,
        # Rates the app reuses to value a dictated bon exactly like detecteurs.euros_attendus.
        taux=dict(tva=r["tva"], paiement_bons=r["paiement_bons"]),
        sources=[dict(fichier=C.rel(p), lignes=C.compter_lignes(p)) for p in C.F.values()]))
    resume = {}
    for a in acts:
        r = resume.setdefault(a["type"], [0, 0.0])
        r[0] += 1
        r[1] += a["montant"]
    for k, (n, s) in sorted(resume.items()):
        print(f"{k}: {n} actions, {s:,.2f} EUR")
    print(f"done in {(datetime.now() - t0).total_seconds():.1f} s -> {C.rel(SORTIE)}")


if __name__ == "__main__":
    main()
