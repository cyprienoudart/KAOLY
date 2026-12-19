import json
import sys
from pathlib import Path

import pytest

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))

import quinzaine as Q  # noqa: E402

C = Q.C


@pytest.fixture(scope="module")
def lignes():
    return Q.lignes()


@pytest.fixture(scope="module")
def dossier():
    return Q.dossier()


@pytest.fixture(scope="module")
def publie():
    return json.loads(Q.SORTIE.read_text(encoding="utf-8"))


def par_base(lignes, base):
    return next(l for l in lignes if l["base"] == base)


def test_every_line_is_read_from_data_out_at_its_source(lignes):
    assert lignes
    for l in lignes:
        fichier = C.RACINE / l["source"]["fichier"]
        assert fichier.parent == Q.RECETTE
        doc = json.loads(fichier.read_text(encoding="utf-8"))
        assert Q.pointer(doc, l["source"]["chemin"]) == l["valeur"], l["id"]
        assert l["base"] in Q.BASES


def test_turnover_cash_receivable_and_history_are_all_present_and_separate(lignes):
    assert {l["base"] for l in lignes} == set(Q.BASES)
    contentieux = next(l for l in lignes if l["id"] == "decision_plus_gros_contentieux")
    assert contentieux["base"] == "creance" and "0 € de cash" in contentieux["base_libelle"]


def test_verifier_accepts_figures_copied_from_data_out(lignes, dossier):
    sortie = {"point": " ".join(f"{l['libelle']} : {l['affiche']}." for l in lignes),
              "decisions": [d["titre"] + " ?" for d in dossier["decisions"]]}
    assert Q.verifier(sortie, dossier, lignes) == {"ok": True, "rejets": []}


def test_verifier_rejects_a_number_absent_from_data_out(lignes, dossier):
    sortie = {"point": "Nous avons encaissé 123 456,78 € ce mois.", "decisions": ["Signer ?"]}
    assert Q.verifier(sortie, dossier, lignes)["rejets"] == ["point : nombre 123456.78 absent de data/out"]


def test_turnover_cash_and_result_are_never_added(lignes, dossier):
    ca, cash = par_base(lignes, "chiffre_affaires"), par_base(lignes, "cash")
    somme = Q.euros(ca["valeur"] + cash["valeur"], "€")
    sortie = {"point": f"Au total {somme} à venir.", "decisions": ["Signer ?"]}
    rejets = Q.verifier(sortie, dossier, lignes)["rejets"]
    assert len(rejets) == 1 and "additionne deux bases différentes" in rejets[0]
    assert all(l["base"] != "resultat" for l in lignes)
    assert not any(k.startswith("total") for k in dossier)


def test_verifier_requires_decisions_left_to_the_ceo(lignes, dossier):
    rejets = Q.verifier({"point": "Rien.", "decisions": []}, dossier, lignes)["rejets"]
    assert rejets == ["decisions : aucune décision laissée à la présidente"]


def test_rediger_passes_its_schema_and_the_synthese_direction_context(lignes):
    vus = []

    def appel(systeme, texte, schema):
        vus.append((systeme, texte, schema))
        return json.dumps({"point": f"Devis : {lignes[0]['affiche']}.", "decisions": ["Signez-vous ?"]})

    r = Q.rediger(appel)
    (systeme, texte, schema), = vus
    assert schema == Q.SCHEMA and systeme.startswith(Q.CX.CERVEAU.read_text(encoding="utf-8").rstrip())
    assert texte.startswith(f"TÂCHE : {Q.CONSIGNE}") and r["verification"]["ok"]


def test_rediger_refuses_an_output_outside_the_schema():
    with pytest.raises(Q.L.SortieInvalide):
        Q.rediger(lambda s, t, sc: json.dumps({"point": "x"}))


def test_published_update_is_current_and_passes_the_verifier(publie, lignes, dossier):
    assert publie["lignes"] == lignes and publie["modele"]
    assert publie["verification"] == {"ok": True, "rejets": []}
    assert Q.verifier(publie, dossier, lignes)["ok"]


def test_main_records_provider_and_model_apart(monkeypatch, tmp_path, capsys):
    ecrits = []
    reponse = json.dumps({"point": "x", "decisions": ["Signez-vous ?"]})
    monkeypatch.setattr(Q.L, "fournisseur", lambda: ({"fournisseur": "groq", "modele": "openai/gpt-oss-120b"},
                                                     lambda s, t, sc: reponse))
    monkeypatch.setattr(Q, "ecrire", ecrits.append)
    Q.main()
    assert (ecrits[0]["fournisseur"], ecrits[0]["modele"]) == ("groq", "openai/gpt-oss-120b")
    assert "groq · openai/gpt-oss-120b" in capsys.readouterr().out
