import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import graphe  # noqa: E402

C = graphe.C
CONNU = "CLI-14679"


@pytest.fixture(scope="module")
def g():
    return graphe.construire_graphe()


@pytest.fixture(scope="module")
def base(tmp_path_factory, g):
    chemin = tmp_path_factory.mktemp("graphe") / "brevane.db"
    graphe.ecrire(g, chemin, "2026-12-19T16:00:00")
    with sqlite3.connect(chemin) as b:
        yield b


def _voisins_de_type(base, client, arete, genre):
    sous = graphe.voisins(base, client, 1, (arete,))
    return {n["id"] for n in sous["noeuds"] if n["type"] == genre}


def test_client_connu_egal_a_charge(base):
    equipements = {e["id"] for e in C.parc().values() if e["client"] == CONNU}
    contrats = {c["id"] for c in C.contrats() if c["client"] == CONNU}
    factures = {f["numero"] for f in C.factures() if f["client"] == CONNU}
    assert equipements and contrats and factures
    assert _voisins_de_type(base, CONNU, "possede", "equipement") == equipements
    assert _voisins_de_type(base, CONNU, "signe", "contrat") == contrats
    assert _voisins_de_type(base, CONNU, "adressee_a", "facture") == factures


def test_chaque_arete_porte_sa_ligne_source(base):
    for fichier, ligne in base.execute("SELECT DISTINCT fichier, ligne FROM aretes WHERE type != 'situe_a' LIMIT 2000"):
        assert (C.RACINE / fichier).exists()
        assert ligne >= 1


def test_voisins_suit_la_profondeur_et_les_types(base):
    un = graphe.voisins(base, CONNU, 1)
    deux = graphe.voisins(base, CONNU, 2, ("possede", "sur"))
    assert {a["type"] for a in deux["aretes"]} <= {"possede", "sur"}
    assert any(n["type"] == "intervention" for n in deux["noeuds"])
    assert all(CONNU in (a["source"], a["cible"]) for a in un["aretes"])


def test_facture_sans_client_et_intervention_sans_equipement_sont_orphelines():
    g = graphe.Graphe()
    g.noeud("F1", "facture", "x", "Paris", "f.csv", 2)
    g.noeud("I1", "intervention", "x", "Lyon", "i.csv", 2)
    g.lien("F1", "adressee_a", None, "Paris", "f.csv", 2, attendu=True)
    g.lien("I1", "sur", "EQ-404", "Lyon", "i.csv", 2, attendu=True)
    g.lien("I1", "traite", None, "Lyon", "i.csv", 2)
    assert g.orphelines() == {("adressee_a", "Paris"): 1, ("sur", "Lyon"): 1}


def test_un_id_ne_designe_qu_un_noeud():
    g = graphe.Graphe()
    g.noeud("X1", "facture", "x", "Paris", "f.csv", 2)
    with pytest.raises(ValueError):
        g.noeud("X1", "devis", "x", "Paris", "d.csv", 3)
