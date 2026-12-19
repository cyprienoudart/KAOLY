"""Tests of the Recette pipeline (pytest only, standard library otherwise)."""
import csv
import json
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import actions as A  # noqa: E402
import brief as BR  # noqa: E402
import build  # noqa: E402
import charge as C  # noqa: E402
import detecteurs as D  # noqa: E402
import equipes as EQ  # noqa: E402
import grille as G  # noqa: E402
import rejeu as RJ  # noqa: E402
from chiffrage import chiffrer, total  # noqa: E402


@pytest.fixture(scope="module")
def file():
    X = build.charger()
    acts, ctx = build.file_actions(X)
    return X, {a["id"]: a for a in acts}, ctx


def test_tranches_anciennete():
    assert D.tranche(31) == 30 and D.tranche(120) == 90 and D.tranche(181) == D.SEUIL_CONTENTIEUX


def test_nombre_fr():
    assert C.nombre_fr("1 140,00") == 1140.0
    assert C.nombre_fr("1\u202f140,5") == 1140.5
    assert C.nombre_fr("1\u00a0368,00") == 1368.0
    assert C.nombre_fr("-69,00") == -69.0
    assert C.nombre_fr("320.0") == 320.0
    assert C.nombre_fr("") is None
    with pytest.raises(ValueError):
        C.nombre_fr("abc")


def test_dates_et_durees():
    assert C.date_fr("15/01/25") == date(2025, 1, 15)
    assert C.date_fr("02/12/2024 08:20") == date(2024, 12, 2)
    assert C.duree_min("1h16") == 76
    assert C.duree_min("0h34") == 34


def test_regle_42_jours():
    cloture = G.conditions_contrats()["cloture_jours"]
    assert cloture == 42
    assert D.dans_fenetre(D.REF - timedelta(days=42), cloture)
    assert not D.dans_fenetre(D.REF - timedelta(days=43), cloture)
    assert not D.dans_fenetre(D.REF + timedelta(days=1), cloture)


def test_grille_parsee():
    g = G.grille_tarifaire()
    assert g["Lyon"]["deplacement"] == 69 and g["Paris"]["main_oeuvre_h"] == 92
    assert g["Lyon"]["pas_min"] == 30 and g["Lyon"]["minimum_min"] == 60


def test_chiffrage_hors_contrat():
    g, cond = G.grille_tarifaire(), G.conditions_contrats()
    v = dict(site="Lyon", type="depannage", statut="terminee", minutes=149)
    lignes = chiffrer(v, None, g, cond, [], {})
    assert total(lignes) == 69 + 2.5 * 86
    assert total(chiffrer(v, "Confort", g, cond, [], {})) == 0
    retour = dict(v, type="revisite", minutes=20)
    assert total(chiffrer(retour, None, g, cond, [], {})) == 86  # one-hour minimum, no travel


def _facture(**kw):
    base = dict(site="Lyon", numero="X", date=date(2026, 1, 1), echeance=date(2026, 2, 1), reglement=None,
                ttc=100.0, relances=0.0)
    base.update(kw)
    return base


def test_exclusion_factures_contestees():
    ech = D.REF - timedelta(days=60)
    f_ok, f_tort = _facture(numero="A", echeance=ech), _facture(numero="B", echeance=ech)
    f_relancee = _facture(numero="C", relances=2.0, echeance=ech)
    f_payee = _facture(numero="D", echeance=ech, reglement=D.REF - timedelta(days=1))
    f_recente = _facture(numero="E", echeance=D.REF - timedelta(days=10))
    f_vieille = _facture(numero="F", echeance=D.REF - timedelta(days=200), relances=3.0)
    toutes = [f_ok, f_tort, f_relancee, f_payee, f_recente, f_vieille]
    assert [f["numero"] for f in D.echues_sans_relance(toutes, {"B": 50.0})] == ["A"]
    assert [f["numero"] for f in D.contentieux(toutes, {"B": 50.0})] == ["F"]


def _ligne_brute(p):
    with open(C.RACINE / p["fichier"], encoding="utf-8") as f:
        return list(csv.reader(f))[p["ligne"] - 1]


def test_creance_ancienne_passe_en_contentieux(file):
    _, acts, _ = file
    assert "REL-FA2025-015634" not in acts          # 382 days past due: no longer a reminder
    a = acts["CTX-FA2025-015634"]
    ligne = _ligne_brute(a["preuves"][0])
    assert ligne[0] == "FA2025-015634" and ligne[-1] == "0" and ligne[-2] == ""
    assert a["montant"] == float(ligne[9]) == 16922.04
    assert a["nature"] == "a_decider" and a["euros_attendus"] == 0
    assert "16 922,04 €" in a["brouillon"]["corps"]


def test_relance_connue(file):
    _, acts, _ = file
    a = acts["REL-FA2026-015281"]
    ligne = _ligne_brute(a["preuves"][0])
    assert ligne[0] == "FA2026-015281" and ligne[-1] == "0" and ligne[-2] == ""
    assert a["montant"] == float(ligne[9])
    retard = (D.REF - date.fromisoformat(ligne[10])).days
    assert 30 < retard <= 180


def test_priorite_esperance_encaissable(file):
    X, acts, ctx = file
    r = ctx["taux"]
    assert r["proba"][D.SEUIL_CONTENTIEUX] < r["proba"][90] < r["proba"][30]
    for a in acts.values():
        if a["type"] == "relance":
            f = next(f for f in ctx["rel"] if f"REL-{f['numero']}" == a["id"])
            t = D.tranche(D.retard(f))
            gain = sum(D.courbe_paiement(X["facts"], t, avec_relance=True)[0]) - \
                sum(D.courbe_paiement(X["facts"], t, avec_relance=False)[0])
            assert abs(a["euros_attendus"] - a["montant"] * gain) < 0.01
    ordre = sorted(acts.values(), key=lambda a: -a["euros_attendus"])
    assert [a["priorite"] for a in ordre] == sorted((a["priorite"] for a in ordre), reverse=True)


def test_bons_app_recents_hors_file(file):
    X, acts, ctx = file
    med, seuil, n = D.delai_app(X["visites"], X["facts"])
    assert n > 0 and med <= seuil
    assert ctx["surveiller"] and all(v["rapport"] == "app" and (D.REF - v["date"]).days <= seuil
                                     for v in ctx["surveiller"])
    assert not any(f"BON-{v['id']}" in acts for v in ctx["surveiller"])


def test_rejeu_meme_detecteur_que_la_file(file):
    X, acts, _ = file
    (m,) = RJ.rejouer(X, [D.REF])
    assert {f"BON-{v['id']}" for v in m["bons"]} == {k for k in acts if k.startswith("BON-")}
    assert {f"CTX-{f['numero']}" for f in m["ctx"]} == {k for k in acts if k.startswith("CTX-")}


def test_fins_de_mois():
    d = RJ.fins_de_mois(date(2024, 12, 1), date(2025, 3, 1))
    assert d == [date(2024, 12, 31), date(2025, 1, 31), date(2025, 2, 28)]


def test_aucune_relance_sur_facture_a_tort(file):
    _, acts, ctx = file
    assert len(ctx["a_tort"]) > 0
    assert not any(f"REL-{n}" in acts for n in ctx["a_tort"])


def test_calcul_egal_montant(file):
    _, acts, _ = file
    for a in acts.values():
        assert abs(sum(l["total"] for l in a["calcul"]) - a["montant"]) < 0.01, a["id"]
        assert a["euros_attendus"] >= 0
        assert 0 <= a["priorite"] <= 100


def test_bons_dans_la_fenetre(file):
    _, acts, _ = file
    bons = [a for a in acts.values() if a["type"] == "bon"]
    assert bons and all(0 <= a["jours_restants"] <= 42 for a in bons)


def test_bon_client_sous_contrat_par_visite_ou_jumeau(file):
    _, acts, _ = file
    assert "BON-INT-IDF-2026-16611" not in acts


def test_couverture_contrat_client_ou_visite():
    from chiffrage import Couverture
    ct = dict(id="CT-1", client="A", debut=date(2026, 1, 1), fin=None)
    couv = Couverture([ct], {})
    d = date(2026, 6, 1)
    assert couv.contrat_client("A", d) is ct
    assert couv.contrat_client("Z", d) is None
    assert couv.contrat_client("Z", d, "CT-1") is ct         # contract written on the visit


def test_bon_connu_seulement_apres_saisie():
    intervention = D.REF - timedelta(days=10)
    saisie = D.REF - timedelta(days=2)
    v = dict(site="Lyon", id="LY-T", client="C", statut="terminee", attendu=100.0, date=intervention,
             contrat_client=None, rapport="papier", connu_le=saisie)
    assert D.bons_a_facturer([v], [], 42, D.REF - timedelta(days=5)) == ([], [])
    assert D.bons_a_facturer([v], [], 42, D.REF)[0] == [v]
    jamais = dict(v, connu_le=None)
    assert D.bons_a_facturer([jamais], [], 42, D.REF) == ([], [])


def test_libelle_client_quand_id_absent(file):
    _, acts, _ = file
    assert acts["REL-FA2026-013993"]["client"]["nom"] == "Le Rital"
    assert not any("non renseigné" in a["client"]["nom"] for a in acts.values())


def test_delai_cloture_lu_dans_le_document():
    assert G.delai_cloture("un rapport qui n'est pas facturé six semaines après l'intervention ne l'est plus") == 42
    assert G.delai_cloture("un rapport qui n'est pas facturé 10 jours après l'intervention") == 10
    with pytest.raises(ValueError):
        G.delai_cloture("aucune règle")


def test_tresorerie_relances_seulement_le_gain(file):
    import tresorerie as T
    X, acts, ctx = file
    t = T.tresorerie(X, ctx, list(acts.values()))
    gain = sum(a["euros_attendus"] for a in acts.values() if a["type"] == "relance")
    assert abs(sum(m["relances"] for m in t["mois"]) - gain) < 1


def _csv(chemin):
    with open(C.RACINE / chemin, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def test_regle_devis(file):
    X, acts, ctx = file
    r = ctx["taux"]
    brut = {d["devis_id"]: d for d in _csv("data/raw/data/commerce/devis.csv")}
    fenetre = max((date.fromisoformat(d["date_reponse"]) - date.fromisoformat(d["date_envoi"])).days
                   for d in brut.values() if d["statut"] == "accepte")
    attendus = {f"DEV-{k}" for k, d in brut.items() if d["statut"] == "a_envoyer"} | \
        {f"DEV-{k}" for k, d in brut.items() if d["statut"] == "en_attente"
         and (D.REF - date.fromisoformat(d["date_envoi"])).days <= fenetre}
    devis = {k: a for k, a in acts.items() if a["type"] == "devis"}
    assert set(devis) == attendus and len(devis) > 0
    for a in devis.values():
        d = brut[a["preuves"][0]["id"]]
        assert a["montant"] == float(d["montant_ht"]) and a["preuves"][0]["champs"] == d
        if d["statut"] == "a_envoyer":
            t = D.tranche_devis((D.REF - date.fromisoformat(d["date_demande"])).days)
            assert a["euros_attendus"] == round(a["montant"] * (1 + X["tva"]) * r["acceptation_devis"][t][0], 2) > 0
        else:
            assert a["euros_attendus"] == 0 and a["priorite"] == 0
    assert r["acceptation_devis"][0][0] > r["acceptation_devis"][D.TRANCHES_DEVIS[-1]][0]


def test_regle_garantie(file):
    X, acts, _ = file
    deposees = {g["intervention_id"] for g in _csv("data/raw/data/stock/garanties_constructeur.csv")}
    statuts = [g["statut"] for g in _csv("data/raw/data/stock/garanties_constructeur.csv")]
    taux = statuts.count("acceptée") / (statuts.count("acceptée") + statuts.count("refusée"))
    cat = {p["ref"]: p for p in _csv("data/raw/data/stock/catalogue_pieces.csv")}
    gar = [a for a in acts.values() if a["type"] == "garantie"]
    assert len(gar) == len(D.garanties_a_reclamer(X["remplacements"], X["gdoc"]["delai_jours"])) > 0
    for a in gar:
        visite, piece, eq, article = a["preuves"]
        assert visite["id"] not in deposees
        assert 0 <= a["jours_restants"] <= X["gdoc"]["delai_jours"]
        assert article["champs"] == cat[piece["champs"]["ref_piece"]] and article["champs"]["marque"] == eq["champs"]["marque"]
        prix = float(piece["champs"]["quantite"]) * float(article["champs"]["prix_achat_ht"]) + X["gdoc"]["forfait_mo"]
        assert a["montant"] == round(prix, 2)
        assert a["euros_attendus"] == round(a["montant"] * taux, 2)
    nr = [x for x in X["remplacements"] if not x["deposee"]]
    assert (len(nr), len(X["remplacements"]), round(sum(x["montant"] for x in nr), 2)) == (155, 224, 36573.75)


def test_file_triee_par_euros_attendus(file):
    _, acts, _ = file
    out = list(acts.values())
    assert [a["euros_attendus"] for a in out] == sorted((a["euros_attendus"] for a in out), reverse=True)


def test_libelle_tranche_devis():
    assert [A.delai_tranche(t) for t in D.TRANCHES_DEVIS] == [
        "moins de 7 jours", "de 7 à 13 jours", "de 14 à 20 jours", "de 21 à 27 jours", "28 jours ou plus"]
def test_chaque_action_a_un_poste_existant(file):
    _, acts, _ = file
    postes = EQ.postes_en_poste()
    assert acts and all(a["poste"] in postes and a["equipe"] in EQ.EQUIPES for a in acts.values())


def test_table_des_postes_lue_dans_salaries():
    lignes = EQ.table()
    assert {l["regle"] for l in lignes} == {r for regles in EQ.EQUIPES.values() for r in regles}
    assert {l["site_action"]: l["poste"] for l in lignes if l["regle"] == "R-BON"} == {
        "Paris": "Assistante facturation", "Lyon": "Assistante d'exploitation (saisie des rapports)"}


def test_regle_sans_poste_echoue(monkeypatch):
    monkeypatch.setitem(EQ.EQUIPES, "Données", ("R-DON", "R-XXX"))
    with pytest.raises(KeyError):
        EQ.table()
    with pytest.raises(KeyError):
        EQ.router([dict(regle="R-XXX-1", site="Paris")])


def test_poste_absent_de_salaries_echoue(monkeypatch):
    monkeypatch.setitem(EQ.POSTES, "R-DON", "Poste inventé")
    with pytest.raises(ValueError):
        EQ.table()


def test_equipes_somme_les_actions(file):
    _, acts, _ = file
    eq = EQ.equipes_json(list(acts.values()))
    assert sum(e["nb_actions"] for e in eq) == len(acts)
    for e in eq:
        assert e["nb_actions"] == len(e["actions"])
        assert e["montant"] == pytest.approx(sum(acts[i]["montant"] for i in e["actions"]), abs=0.01)
        assert all(acts[i]["poste"] == e["poste"] for i in e["actions"])


# ---------------------------------------------------------------- R-DON (data team)

def _salarie(mat, ini, entree, sortie=None):
    return dict(matricule=mat, initiales=ini, site="Lyon", service="Technique", entree=entree, sortie=sortie)


def test_initiales_candidats_selon_presence():
    ini = C.Initiales([_salarie("E1", "LMA", date(2020, 1, 1)), _salarie("E2", "LMA", date(2024, 6, 1)),
                       _salarie("E3", "DDE", date(2020, 1, 1), date(2024, 1, 1))], {"Technique"})
    assert ini.candidats("LMA", "Lyon", date(2025, 1, 1)) == ["E1", "E2"]
    assert ini.matricule("LMA", "Lyon", date(2025, 1, 1)) is None
    assert ini.matricule("LMA", "Lyon", date(2024, 1, 1)) == "E1"
    assert ini.candidats("DDE", "Lyon", date(2025, 1, 1)) == []


def test_initiales_ambigues_groupees():
    def v(i, ini, cands, tech=None, site="Lyon"):
        return dict(id=i, site=site, date=date(2025, 1, int(i[-1])), initiales=ini, candidats=cands, technicien=tech)
    vis = [v("B1", "LMA", ["E1", "E2"]), v("B2", "LMA", ["E2", "E1"]), v("B3", "LMA", ["E1"], tech="E1"),
           v("B4", "DDE", []), v("B5", "XYZ", None, site="Paris")]
    g = D.initiales_ambigues(vis)
    assert [(x["initiales"], x["candidats"], [y["id"] for y in x["visites"]]) for x in g] == [
        ("LMA", ["E1", "E2"], ["B2", "B1"])]


def test_rdon_une_action_par_compte_double_sans_montant(file):
    X, acts, ctx = file
    corr = C.correspondance_clients()
    don = [a for a in acts.values() if a["regle"] == "R-DON-1"]
    assert len(don) == len(corr) > 0
    for a in don:
        double = a["id"].removeprefix("DON-")
        assert corr[double]["garde"] == a["client"]["id"]
        assert [p["id"] for p in a["preuves"]] == [double, a["client"]["id"]]
        assert all(p["fichier"].startswith("data/raw/data/crm/") for p in a["preuves"])
        assert a["montant"] == 0 and a["euros_attendus"] == 0 and a["export"] is None and a["calcul"] == []
        assert (a["equipe"], a["poste"]) == ("Données", "Contrôleur de gestion")


def test_rdon_initiales_routees_vers_lyon(file):
    X, acts, ctx = file
    don = [a for a in acts.values() if a["regle"] == "R-DON-2"]
    assert len(don) == len(ctx["ambigues"]) > 0
    for a, g in zip(sorted(don, key=lambda a: a["id"]), sorted(ctx["ambigues"], key=lambda g: g["initiales"])):
        assert a["id"] == f"DON-INITIALES-{g['initiales']}" and f"{len(g['visites'])} bons" in a["titre"]
        assert [p["id"] for p in a["preuves"][:len(g["candidats"])]] == g["candidats"]
        assert a["poste"] == "Assistante d'exploitation (saisie des rapports)" and a["site"] == "Lyon"
        assert a["montant"] == 0 and a["export"] is None


def test_fuites_compte_les_doublons(file):
    X, _, ctx = file
    import fuites as FU
    c = {x["id"]: x for x in FU.fuites(X, ctx)["constats"]}
    assert c["clients_en_double"]["chiffre"] == len(C.correspondance_clients())
    assert c["clients_en_double"]["exemples"] and c["clients_en_double"]["commande"].endswith("clients_en_double")
    assert c["bons_lyon_initiales_ambigues"]["chiffre"] == sum(len(g["visites"]) for g in ctx["ambigues"])


# ---------------------------------------------------------------- rappels.json

import rappels as RP  # noqa: E402


@pytest.fixture(scope="module")
def rappels(file):
    X, _, ctx = file
    return X, RP.rappels(X, ctx["taux"])


def test_rappel_bon_a_j35_seulement_sans_facture():
    cloture = 42
    d = date(2025, 3, 3)
    v = dict(site="Paris", id="INT-T", client="C", statut="terminee", attendu=200.0, date=d, contrat_client=None,
             rapport="papier", connu_le=d)
    X = dict(visites=[v], facts=[], cond=dict(cloture_jours=cloture))
    j = d + timedelta(days=cloture - RP.PREAVIS_BON)
    assert RP.bons_oublies(X, d, d + timedelta(days=60)) == [(j, v)]
    assert RP.bons_oublies(X, j + timedelta(days=1), d + timedelta(days=60)) == []
    facture = dict(site="Paris", numero="F1", ref="INT-T", client="C", nature="intervention",
                   date=j - timedelta(days=1))
    assert RP.bons_oublies(dict(X, facts=[facture]), d, d + timedelta(days=60)) == []
    tard = dict(v, site="Lyon", connu_le=j + timedelta(days=1))        # slip typed after J+35: unknown that day
    assert RP.bons_oublies(dict(X, visites=[tard]), d, d + timedelta(days=60)) == []


def test_rappel_relance_a_j31_seulement_sans_relance():
    ech = date(2025, 6, 1)
    j = ech + timedelta(days=D.SEUIL_RELANCE + 1)
    f = _facture(numero="A", date=date(2025, 5, 1), echeance=ech, ref=None)
    X = dict(visites=[], facts=[f, _facture(numero="B", date=date(2025, 5, 1), echeance=ech, relances=1.0, ref=None),
                                _facture(numero="C", date=date(2025, 5, 1), echeance=ech, reglement=j - timedelta(days=1), ref=None)])
    assert RP.relances_oubliees(X, ech, ech + timedelta(days=90)) == [(j, f)]
    assert RP.relances_oubliees(X, ech, j - timedelta(days=1)) == []


def test_rappel_contrat_a_j30_seulement_sans_proposition():
    c = dict(id="CT-IDF-9999", reconduction="expresse", debut=date(2024, 7, 1), fin=None)
    t = date(2025, 6, 30)
    j = t - timedelta(days=RP.PREAVIS_REN)
    X = dict(ctrs=[c], mails=[])
    assert RP.renouvellements_oublies(X, date(2025, 1, 1), date(2025, 12, 31)) == [(j, c, t)]
    mail = dict(date=(t - timedelta(days=100)).isoformat() + "T09:00", objet="Proposition de renouvellement",
                corps="Contrat CT-IDF-9999")
    assert RP.renouvellements_oublies(dict(X, mails=[mail]), date(2025, 1, 1), date(2025, 12, 31)) == []


def test_rappels_coherents_avec_rejeu(file, rappels):
    X, out = rappels
    fins = RJ.fins_de_mois()
    assert [m["date_rejeu"] for m in out["mois"]] == [d.isoformat() for d in fins]
    assert out["periode"] == dict(debut=RJ.DEBUT.isoformat(), fin=fins[-1].isoformat())
    assert out["seuils"]["cloture_jours"] == X["cond"]["cloture_jours"]
    assert out["seuils"]["bon_jours_apres_intervention"] == X["cond"]["cloture_jours"] - RP.PREAVIS_BON
    rj = RJ.rejouer(X, fins)
    contrats = {(c["id"], t) for m in rj for c, t in m["ren"]}
    for r, c, t in RP.renouvellements_oublies(X, *RP.periode()):
        if t > fins[0]:      # a contract without proposal at J-30 had none at its J-90 month end either
            assert (c["id"], t) in contrats
    assert len({x["id"] for x in out["rappels"]}) == len(out["rappels"])
    bons = [x["action"] for x in out["rappels"] if x["type"] == "bon"]
    assert len(set(bons)) == len(bons)       # a forgotten bon is reminded once, never again
    file_jour = {}
    for x in out["rappels"]:
        assert x["mois"] == x["date"][:7] and x["equipe"] and x["poste"] and x["preuves"][0]["ligne"] > 1
        if x["type"] == "bon":       # the very detector of the daily queue, run on the reminder's day
            if x["date"] not in file_jour:
                f_, _ = D.bons_a_facturer(X["visites"], X["facts"], X["cond"]["cloture_jours"],
                                          date.fromisoformat(x["date"]))
                file_jour[x["date"]] = {f"BON-{v['id']}" for v in f_}
            assert x["action"] in file_jour[x["date"]]


def test_rappels_bornes_par_mois(rappels):
    _, out = rappels
    par = {}
    for x in out["rappels"]:
        par.setdefault((x["mois"], x["type"]), []).append(x)
    for m in out["mois"]:
        for t, s in m["types"].items():
            gardes = par.get((m["mois"], t), [])
            assert len(gardes) == s["affiches"] == min(s["rappels"], RP.MAX_PAR_TYPE)
    assert sum(t["rappels"] for t in out["totaux"].values()) > len(out["rappels"])


def test_borner_garde_les_plus_gros():
    xs = [dict(mois="2025-01", type="bon", euros_attendus=e, date="2025-01-0%d" % (i + 1), action=f"BON-{i}")
          for i, e in enumerate([5, 50, 1, 30, 20, 40, 10])]
    assert sorted(x["euros_attendus"] for x in RP.borner(xs, 3)) == [30, 40, 50]


# ---------------------------------------------------------------- brief.json (CEO)

@pytest.fixture(scope="module")
def le_brief(file):
    X, acts, ctx = file
    liste = list(acts.values())
    eq = EQ.equipes_json(liste)
    return BR.brief(X, liste, eq, build.FU.fuites(X, ctx), build.COMMANDE), eq


def _dec(id_, enjeu, n=1):
    return dict(id=id_, enjeu_ht=enjeu, nb_actions=n)


def test_decisions_triees_par_enjeu_et_limitees_a_3():
    cands = [_dec("a", 10.0), _dec("b", 500.0), _dec("vide", 9999.0, n=0), _dec("c", 50.0), _dec("d", 500.0),
             _dec("e", 1.0)]
    assert [d["id"] for d in BR.trier_decisions(cands)] == ["b", "d", "c"]
    assert BR.MAX_DECISIONS == 3 and len(BR.trier_decisions(cands, n=10)) == 5


def test_seuil_devis_lu_dans_entretien_presidente():
    s = BR.SEUIL_DEVIS_CEO
    assert s["valeur"] == 20000 and s["base"] == "HT"
    with open(C.RACINE / s["fichier"], encoding="utf-8") as f:
        assert "signer les devis > 20 k€" in f.read().split("\n")[s["ligne"] - 1]


def test_delai_proposition_et_mois_avant():
    texte = open(C.F["conditions"], encoding="utf-8").read()
    assert BR.delai_proposition_mois(texte) == 1
    assert BR.mois_avant(date(2027, 3, 31), 1) == date(2027, 2, 28)
    assert BR.mois_avant(date(2027, 1, 15), 1) == date(2026, 12, 15)


def test_brief_decisions(le_brief, file):
    _, acts, _ = file
    b, _ = le_brief
    dec = b["decisions"]
    assert 0 < len(dec) <= BR.MAX_DECISIONS
    assert [d["enjeu_ht"] for d in dec] == sorted((d["enjeu_ht"] for d in dec), reverse=True)
    for d in dec:
        assert d["montant"] == pytest.approx(sum(a["montant"] for a in d["actions"]), abs=0.01)
        for a in d["actions"]:
            src = acts[a["id"]]
            assert a["montant"] == src["montant"] and a["montant_base"] == d["montant_base"] == src["montant_base"]
            assert a["raison"] and a["source"]["ligne"] > 1
            assert (C.RACINE / a["source"]["fichier"]).exists()
    par_id = {d["id"]: d for d in dec}
    ctx = max((a for a in acts.values() if a["type"] == "contentieux"), key=lambda a: a["montant"])
    assert [a["id"] for a in par_id["plus_gros_contentieux"]["actions"]] == [ctx["id"]]
    assert all(acts[a["id"]]["type"] == "devis" and a["montant"] > 20000 for a in par_id["devis_a_signer"]["actions"])
    assert all(acts[a["id"]]["jours_restants"] < 31 for a in par_id["renouvellements_en_retard"]["actions"])


def test_brief_equipes_reprend_equipes_json(le_brief):
    b, eq = le_brief
    for t in b["equipes"]:
        lignes = [e for e in eq if e["equipe"] == t["equipe"]]
        assert t["nb_actions"] == sum(e["nb_actions"] for e in lignes)
        assert t["montant_ht"] == pytest.approx(sum(e["montant"] for e in lignes if e["montant_base"] == "HT"), abs=0.01)
        assert t["montant_ttc"] == pytest.approx(sum(e["montant"] for e in lignes if e["montant_base"] == "TTC"), abs=0.01)


def test_brief_regenere_par_build():
    b = json.load(open(build.SORTIE / "brief.json", encoding="utf-8"))
    assert b["commande"] == build.COMMANDE and len(b["decisions"]) <= BR.MAX_DECISIONS
