import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import propositions as P  # noqa: E402


def evenement(client, euros, formule="Essentiel", site="Paris", prix=600.0):
    return dict(id=f"PROP-{client}", client_id=client, client_nom=f"Client {client}", site=site,
                poste="Commercial terrain", euros_en_jeu=euros,
                proposition=dict(formule=formule, prix_annuel_ht=prix, equipements=2,
                                 calcul=[dict(libelle="Prix de base annuel", quantite=1, prix_unitaire=480.0, total=480.0)]),
                dossier=dict(interventions=[dict(type="depannage", nb=3, montant_hors_contrat_ht=512.5)]))


STOCK = [evenement("A", 900, "Premium"), evenement("B", 800), evenement("C", 700, "Confort"),
         evenement("D", 600, site="Lyon"), evenement("E", 500), evenement("F", 10)]


def test_choix_garde_le_client_impose_et_couvre_formules_et_lyon():
    choix = P.choisir(STOCK, ["F"])
    ids = [e["client_id"] for e in choix]
    assert ids[0] == "F" and len(choix) == P.NOMBRE
    assert {e["proposition"]["formule"] for e in choix} == {"Premium", "Confort", "Essentiel"}
    assert any(e["site"] == "Lyon" for e in choix)


def test_verificateur_rejette_un_nombre_absent_du_dossier_et_des_documents():
    e = STOCK[1]
    juste = dict(objet="Contrat Essentiel", mail="3 dépannages, 512,50 € HT. Contrat à 600 € HT par an.",
                 pour_poste="Vérifier les 2 équipements.", preuves=[])
    assert P.verifier(e, juste)["ok"]
    faux = dict(juste, mail="Contrat à 550 € HT par an, délai 24 h.")
    assert P.verifier(e, faux)["rejets"] == ["mail : nombre 550 absent du dossier", "mail : nombre 24 absent du dossier"]
    assert P.verifier(e, faux, ["Délai garanti de 24 h ouvrées, 550 €"])["ok"]


def test_les_prix_viennent_du_code_et_le_llm_ne_fait_que_rediger():
    class Cerveau:
        budget = 1000

        def assembler(self, tache, consigne, dossier, budget):
            assert tache == "proposition_contrat" and dossier["proposition"]["prix_annuel_ht"] == 600.0
            return dict(texte="système", entree=json.dumps(dossier), sources=[], exemples=[])

    vu = []

    def appel(systeme, texte, schema):
        vu.append(json.loads(texte))
        return json.dumps(dict(objet="Contrat", mail="Contrat à 600 € HT par an.", pour_poste="Rien.", preuves=["x"]))

    cerveau = Cerveau()
    cerveau.cerveau, cerveau.textes = "", {d: {} for d in P.CX.TITRES}
    r = P.construire(dict(genere_le="2026-12-01", evenements=STOCK), ["B"], appel, "test/modele", cerveau)
    assert len(r["propositions"]) == P.NOMBRE and len(vu) == P.NOMBRE
    for x, e in zip(r["propositions"], P.choisir(STOCK, ["B"])):
        assert x["proposition"] is e["proposition"] and x["verification"]["ok"]


def test_sortie_invalide_refusee_sans_planter():
    class Cerveau:
        budget, cerveau, textes = 1000, "", {d: {} for d in P.CX.TITRES}

        def assembler(self, *a):
            return dict(texte="s", entree="e", sources=[], exemples=[])

    r, _ = P.rediger(STOCK[0], Cerveau(), lambda *a: '{"objet": 1}')
    assert r["redaction"] is None and not r["verification"]["ok"]
