import hashlib
import importlib.util
import sys
from pathlib import Path

import pytest

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))

import dossier as DO  # noqa: E402
import evenements as E  # noqa: E402

C = E.C
D = DO.D
_spec = importlib.util.spec_from_file_location("moteur_build", ICI / "build.py")
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)

PROTOTYPE = {
    "M010930": "relance_intervention", "M009791": "panne", "M002976": "panne", "M004990": "panne",
    "M001525": "relance_intervention", "M015728": "relance_intervention", "M005664": "panne", "M004721": "panne",
    "M011919": "panne", "M000229": "relance_intervention", "M004634": "relance_intervention",
    "M005013": "relance_intervention", "M013557": "relance_intervention", "M000455": "panne", "M009407": "panne",
    "M007683": "relance_intervention",
    "M012141": "panne", "M014532": "relance_intervention", "M008319": "panne", "M013386": "relance_intervention",
    "M012315": "relance_intervention", "M015371": "panne", "M013848": "relance_intervention",
    "M015797": "relance_intervention", "M000167": "panne", "M004968": "panne",
    "M036169": "demande_devis", "M034030": "demande_devis", "M035260": "demande_devis", "M034816": "demande_devis",
    "M033726": "demande_devis", "M036451": "demande_devis", "M033713": "demande_devis", "M036106": "demande_devis",
    "M036574": "demande_devis", "M035175": "demande_devis",
    "M023068": "litige_facture", "M033306": "litige_facture", "M029764": "litige_facture",
    "M026506": "litige_facture", "M025882": "litige_facture", "M017805": "litige_facture",
    "M026172": "litige_facture", "M020481": "litige_facture", "M021574": "litige_facture",
    "M031241": "litige_facture",
    "M036768": "garantie_fournisseur", "M036833": "garantie_fournisseur", "M036777": "garantie_fournisseur",
    "M036795": "garantie_fournisseur",
}

CLES_EVENEMENT = {"id", "source", "date", "site", "fil", "client_id", "client_nom", "texte", "ids_cites",
                  "type_regle", "poste", "equipe", "dossier", "llm", "verification", "pre_calcule", "euros_en_jeu"}
CLES_DOSSIER = {"contrat", "interventions", "facture", "devis", "fil"}


@pytest.fixture(scope="module")
def moteur():
    publie, rattrapage, evs, croissance = build.construire()
    return publie, rattrapage, {e["id"]: e for e in evs}, croissance


def ligne_source(fichier, ligne):
    for n, r in C.lire(C.RACINE / fichier):
        if n == ligne:
            return r
    raise KeyError(f"{fichier}:{ligne}")


def test_chaque_type_a_un_poste_de_salaries():
    pb = E.lire_playbook()
    en_poste = {r["poste"] for r in E.Salaries().actifs()}
    postes = E.postes_par_type(pb)
    assert set(postes) == {t["id"] for t in pb["types"]}
    for t, par_site in postes.items():
        assert set(par_site) == {"Paris", "Lyon"}
        for site, poste in par_site.items():
            assert poste in en_poste, (t, site, poste)


def test_postes_alignes_sur_equipes():
    pb = E.lire_playbook()
    postes = E.postes_par_type(pb)
    for t in pb["types"]:
        if t.get("regle_equipe"):
            for site in ("Paris", "Lyon"):
                if site not in t.get("poste", {}):
                    assert postes[t["id"]][site] == E.EQ.poste_de(t["regle_equipe"], site)


def test_prototype_classe_comme_a_la_main(moteur):
    _, _, evs, _ = moteur
    faux = {i: (evs[i]["type_regle"], t) for i, t in PROTOTYPE.items() if evs[i]["type_regle"] != t}
    assert len(PROTOTYPE) == 50 and not faux


def test_nouvelle_panne_sous_un_objet_de_reponse_reste_une_panne():
    pb = E.lire_playbook()
    ev = dict(id="X", source="mail", boite="sav-lyon@brevane-fc.fr",
              texte="Re: panne Grand Hôtel Ambre Nord 3\nla CF neg affiche HI depuis cette nuit")
    assert E.classer(ev, pb) == "panne"
    ev["texte"] = "RE: Panne\nBonjour, sans nouvelles de votre part. Quelqu'un peut passer ?"
    assert E.classer(ev, pb) == "relance_intervention"


def test_chaque_evenement_du_stock_a_un_type(moteur):
    publie, rattrapage, _, _ = moteur
    types = {t["id"]: t for t in publie["types"]}
    assert rattrapage["evenements"]
    for e in rattrapage["evenements"]:
        assert e["type_regle"] in types
        assert e["poste"] == types[e["type_regle"]]["poste"][e["site"]]
        assert e["equipe"] == types[e["type_regle"]]["equipe"][e["site"]]


def test_contrat_de_la_section_7(moteur):
    publie, rattrapage, _, _ = moteur
    assert {"version", "prompt_systeme", "types", "postes"} <= set(publie)
    assert {"genere_le", "date_reference", "modele", "prompt_hash", "evenements", "totaux"} <= set(rattrapage)
    assert rattrapage["date_reference"] == "2026-12-01"
    for e in rattrapage["evenements"]:
        assert CLES_EVENEMENT <= set(e)
        assert set(e["dossier"]) == CLES_DOSSIER
        assert e["llm"] is None and e["pre_calcule"] is True
        assert e["source"] in ("mail", "teams", "appel")


def test_le_prompt_n_existe_qu_une_fois(moteur):
    publie, rattrapage, _, _ = moteur
    assert rattrapage["prompt_hash"] == hashlib.sha256(publie["prompt_systeme"].encode("utf-8")).hexdigest()[:16]
    for t in publie["types"]:
        assert t["id"] in publie["prompt_systeme"]
    assert rattrapage["date_reference"] in publie["prompt_systeme"]


def test_stock_sans_reponse_dans_la_fenetre(moteur):
    _, rattrapage, evs, _ = moteur
    debut, fin = "2026-11-01", "2026-12-01"
    for e in rattrapage["evenements"]:
        assert not evs[e["id"]]["repondu"]
        assert debut <= e["date"] < fin
    fils = [e["fil"] for e in rattrapage["evenements"] if e["source"] == "mail"]
    assert len(fils) == len(set(fils))


def test_euros_en_jeu_recalcules_depuis_les_sources(moteur):
    _, rattrapage, _, _ = moteur
    taux = D.acceptation_devis(C.devis())
    vus = set()
    for e in rattrapage["evenements"]:
        d, euros, t = e["dossier"], e["euros_en_jeu"], e["type_regle"]
        if t == "demande_devis" and d["devis"] and d["devis"]["statut"] in DO.DEVIS_OUVERTS:
            r = ligne_source(d["devis"]["fichier"], d["devis"]["ligne"])
            fin = C.date_fr(r["date_envoi"]) or D.REF
            tranche = D.tranche_devis((fin - C.date_fr(r["date_demande"])).days)
            assert euros == round(C.nombre_fr(r["montant_ht"]) * taux[tranche][0], 2)
        elif t == "relance_intervention" and d["contrat"]:
            r = ligne_source(d["contrat"]["fichier"], d["contrat"]["ligne"])
            assert r["client_ref"] == e["client_id"] and euros == C.nombre_fr(r["prix_annuel_ht"])
        elif t == "litige_facture" and d["facture"]:
            r = ligne_source(d["facture"]["fichier"], d["facture"]["ligne"])
            assert d["facture"]["numero"] in e["ids_cites"]
            assert euros == C.nombre_fr(r.get("montant_ht") or r.get("Total HT"))
        else:
            assert euros is None and e["euros_detail"] is None
            continue
        vus.add(t)
    assert vus == {"demande_devis", "relance_intervention", "litige_facture"}


def test_totaux_par_poste_et_par_type(moteur):
    _, rattrapage, _, _ = moteur
    ev = rattrapage["evenements"]
    for cle, champs in (("par_poste", ("poste", "site")), ("par_type", ("type_regle",))):
        lignes = rattrapage["totaux"][cle]
        assert sum(t["nb"] for t in lignes) == len(ev)
        for t in lignes:
            groupe = [e for e in ev if all(e[c] == t[c] for c in champs)]
            assert t["nb"] == len(groupe)
            assert t["euros_en_jeu"] == pytest.approx(sum(e["euros_en_jeu"] or 0 for e in groupe), abs=0.01)



def test_build_garde_le_lot_llm_du_meme_prompt(moteur):
    _, rattrapage, _, _ = moteur
    e = rattrapage["evenements"][0]
    llm = {"type": e["type_regle"], "urgence": 1, "equipement": "", "demande": "", "brouillon": "",
           "action_preparee": ""}
    ancien = dict(rattrapage, fournisseur="f", modele="m", evenements=[dict(e, llm=llm, verification={"ok": True, "rejets": []})])
    neuf = build.reprendre_lot(dict(rattrapage, evenements=[dict(x) for x in rattrapage["evenements"]]), ancien)
    assert (neuf["fournisseur"], neuf["modele"]) == ("f", "m") and neuf["evenements"][0]["llm"] == llm
    assert all(x["llm"] is None for x in neuf["evenements"][1:])
    autre = build.reprendre_lot(dict(rattrapage, evenements=[dict(e)]), dict(ancien, prompt_hash="autre"))
    assert autre["evenements"][0]["llm"] is None and autre["modele"] is None


def test_croissance_au_contrat_des_evenements(moteur):
    publie, _, _, croissance = moteur
    type_ = next(t for t in publie["types"] if t["id"] == "proposition_contrat")
    assert croissance["evenements"] and croissance["genere_le"]
    for ev in croissance["evenements"]:
        assert CLES_EVENEMENT <= set(ev) and CLES_DOSSIER <= set(ev["dossier"])
        assert ev["source"] == "parc" and ev["type_regle"] == "proposition_contrat"
        assert ev["poste"] == type_["poste"][ev["site"]] and ev["equipe"] == type_["equipe"][ev["site"]]
    assert croissance["totaux"]["base"] == "chiffre_affaires" and croissance["compteur"]["base"] == "resultat"
