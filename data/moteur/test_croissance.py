import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import croissance as K  # noqa: E402
import grille as G  # noqa: E402

POSTES = {"Paris": "Commercial terrain", "Lyon": "Commercial terrain"}
EQUIPES = {"Paris": "Commerce", "Lyon": "Commerce"}
GRILLE = {"Paris": dict(deplacement=79.0, main_oeuvre_h=92.0, controle_etancheite=145.0, pas_min=30, minimum_min=60),
          "Lyon": dict(deplacement=69.0, main_oeuvre_h=84.0, controle_etancheite=135.0, pas_min=30, minimum_min=60)}


@pytest.fixture(scope="module")
def conditions():
    return G.conditions_contrats()


def equipement(id_, client, agence="Gennevilliers", fluide="R404A", charge="2.0", contrat=None):
    return dict(id=id_, client=client, marque="Polarys", contrat=contrat, fichier="parc.csv", ligne=2,
                champs=dict(agence=agence, type="Armoire réfrigérée", fluide=fluide, charge_kg=charge))


def visite(id_, client, d=date(2026, 6, 1), site="Paris", minutes=240.0, type_="depannage"):
    return dict(id=id_, client=client, date=d, site=site, type=type_, statut="terminee", minutes=minutes,
                fichier="interventions.csv", ligne=2)


def devis(statut, origine="commercial", objet=K.OBJET_DEVIS_CONTRAT):
    return dict(objet=objet, origine=origine, statut=statut, envoi=date(2026, 1, 10))


def sources(conditions, parc, contrats=(), clients=(), interventions=(), lot_devis=None):
    return dict(contrats=list(contrats), parc={e["id"]: e for e in parc}, clients=list(clients),
                interventions=list(interventions), pieces={}, catalogue={},
                devis=lot_devis or [devis("accepte"), devis("refuse"), devis("sans_reponse"), devis("refuse")],
                grille=GRILLE, conditions=conditions, obligations=K.obligations_fluides(),
                objectif=dict(objectif_ht=1_000_000.0, source="cr_codir.md"))


def contrat(id_, client, debut=date(2026, 1, 1), fin=date(2026, 12, 31)):
    return dict(id=id_, client=client, formule="Essentiel", debut=debut, fin=fin)


def test_prix_egal_formule_du_catalogue(conditions):
    for nom, f in conditions["formules"].items():
        assert K.prix_annuel(nom, 7, conditions) == f["prix_base"] + 7 * f["prix_par_equipement"]
    assert K.prix_annuel("Essentiel", 3, conditions) == 480 + 3 * 60
    assert K.prix_annuel("Premium", 2, conditions) == 1450 + 2 * 190


def test_aucun_client_sous_contrat_actif_propose(conditions):
    parc = [equipement("EQ-1", "A"), equipement("EQ-2", "B"), equipement("EQ-3", "C"),
            equipement("EQ-4", "D", contrat="CT-D"), equipement("EQ-5", "L", agence="Vénissieux"),
            equipement("EQ-6", "E")]
    clients = [dict(id="A", nom="Actif sous contrat", siret="1"), dict(id="B", nom="Jumeau", siret="2"),
               dict(id="B2", nom="Jumeau titulaire", siret="2"), dict(id="C", nom="Libre", siret="3"),
               dict(id="D", nom="Equipement sous contrat", siret="4"), dict(id="L", nom="Lyon libre", siret="5"),
               dict(id="E", nom="Ancien contrat", siret="6")]
    contrats = [contrat("CT-A", "A"), contrat("CT-B2", "B2"), contrat("CT-D", "Z"),
                contrat("CT-E", "E", debut=date(2024, 1, 1), fin=date(2025, 12, 31))]
    visites = [visite(f"V-{c}", c) for c in "ABCDE"] + [visite("V-L", "L", site="Lyon")]
    r = K.construire(POSTES, EQUIPES, sources=sources(conditions, parc, contrats, clients, visites))
    assert sorted(ev["client_id"] for ev in r["evenements"]) == ["C", "E", "L"]
    assert {ev["site"] for ev in r["evenements"]} == {"Paris", "Lyon"}


def test_client_sans_intervention_depuis_12_mois_ecarte(conditions):
    parc = [equipement("EQ-1", "A"), equipement("EQ-2", "B")]
    visites = [visite("V-A", "A", d=date(2025, 11, 30)), visite("V-B", "B", d=date(2025, 12, 2))]
    r = K.construire(POSTES, EQUIPES, sources=sources(conditions, parc, interventions=visites))
    assert [ev["client_id"] for ev in r["evenements"]] == ["B"]


def test_evenement_au_contrat_du_moteur(conditions):
    parc = [equipement("EQ-1", "A"), equipement("EQ-2", "A")]
    r = K.construire(POSTES, EQUIPES, sources=sources(conditions, parc, interventions=[visite("V-1", "A", minutes=20)]))
    ev = r["evenements"][0]
    assert ev["source"] == "parc" and ev["type_regle"] == "proposition_contrat"
    assert ev["poste"] == "Commercial terrain" and ev["llm"] is None and ev["pre_calcule"] is True
    p = ev["proposition"]
    assert p["formule"] == "Essentiel" and p["prix_annuel_ht"] == 480 + 2 * 60
    assert sum(l["total"] for l in p["calcul"]) == p["prix_annuel_ht"]
    assert r["taux_conversion"]["valeur"] == 0.25
    assert ev["euros_en_jeu"] == round(p["prix_annuel_ht"] * 0.25, 2)


def test_formule_au_cout_le_plus_bas_pour_le_client(conditions):
    parc = [equipement("EQ-1", "A")]
    longues = [visite(f"V-{i}", "A", d=date(2026, 3, i + 1), minutes=240.0) for i in range(4)]
    r = K.construire(POSTES, EQUIPES, sources=sources(conditions, parc, interventions=longues))
    p = r["evenements"][0]
    assert p["proposition"]["formule"] == "Confort"
    couts = {c["formule"]: c["cout_total_client_ht"] for c in p["dossier"]["comparaison_formules"]}
    assert couts["Confort"] == min(couts.values())


def test_taux_de_signature_sur_les_devis_de_contrat_a_l_initiative_de_brevane():
    lot = [devis("accepte"), devis("refuse", origine="prospection"), devis("accepte", origine="entrant"),
           devis("accepte", objet="Réparation lourde"), devis("en_attente")]
    t = K.taux_signature(lot)
    assert (t["acceptes"], t["cohorte"], t["valeur"]) == (1, 2, 0.5)


def test_controles_reglementaires_lit_le_prg_en_minuscule_et_la_charge_lyon():
    o = K.obligations_fluides()
    assert o["prg"]["R134A"] == 1430 and o["seuils"] == [(5.0, 1), (50.0, 2)]
    assert K.controles_par_an(equipement("E", "A", fluide="R134a", charge="4,0"), o) == (5.72, 1)
    assert K.controles_par_an(equipement("E", "A", fluide="R404A", charge="13"), o) == (50.99, 2)
    assert K.controles_par_an(equipement("E", "A", fluide="R290", charge="40"), o) == (0.12, 0)
    assert K.controles_par_an(equipement("E", "A", fluide="R404A", charge=""), o) == (None, None)


def test_compteur_garde_le_chiffre_d_affaires_hors_du_resultat(conditions):
    parc = [equipement("EQ-1", "A")]
    r = K.construire(POSTES, EQUIPES, sources=sources(conditions, parc, interventions=[visite("V-1", "A")]))
    assert r["compteur"]["base"] == "resultat" and r["totaux"]["base"] == "chiffre_affaires"
    assert {l["base"] for l in r["compteur"]["lignes"]} == {"chiffre_affaires"}
    assert r["totaux"]["attendu_ht"] == sum(ev["euros_en_jeu"] for ev in r["evenements"])


def test_objectif_lu_dans_le_compte_rendu_du_codir():
    assert K.objectif_sauvegarde()["objectif_ht"] == 1_000_000
