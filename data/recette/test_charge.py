import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import charge as C  # noqa: E402

LYON_FACTURES = "\ufeffN° pièce;Date;Code client;Nature;Réf. bon;Total HT;Total TTC;Echéance;Réglée le;Relances\n"


def _ecrire(dossier, nom, texte):
    chemin = dossier / nom
    chemin.write_text(texte, encoding="utf-8")
    return chemin


def _remplacer(monkeypatch, cle, chemin):
    monkeypatch.setitem(C.F, cle, chemin)
    monkeypatch.setattr(C, "rel", str)


def _entete(nom):
    return ",".join(C.modele(nom)["columns_fr_to_en"])


def test_doublon_exact_ecarte_et_compte(tmp_path):
    ligne = ",".join(["INT-IDF-T-1"] + [""] * 19)
    chemin = _ecrire(tmp_path, "interventions_idf.csv", "\n".join([_entete("interventions_idf.csv"), ligne, ligne, ""]))
    lu = C.lecture(chemin)
    assert (lu.lues, len(lu.lignes), lu.doublons) == (2, 1, 1)


def test_doublons_des_interventions_paris_ecartes():
    ids = [v["id"] for v in C.interventions()]
    assert len(ids) == len(set(ids))
    lu = C.lecture(C.F["int_idf"])
    assert lu.doublons == 326 and lu.lues - lu.doublons == len(lu.lignes)


def test_meme_id_contenu_different_echoue(tmp_path):
    a, b = ",".join(["INT-IDF-T-1", "x"] + [""] * 18), ",".join(["INT-IDF-T-1", "y"] + [""] * 18)
    chemin = _ecrire(tmp_path, "interventions_idf.csv", "\n".join([_entete("interventions_idf.csv"), a, b, ""]))
    with pytest.raises(C.ExportInvalide, match="déjà vu"):
        C.lecture(chemin)


def test_format_lyon(tmp_path, monkeypatch):
    chemin = _ecrire(tmp_path, "factures_lyon_ebp.csv", LYON_FACTURES +
                     "LY-F-T1;01/12/24;411LY0128;CONTRAT;;1 140,00;1\u202f368,00;15/01/2025;;\n")
    _remplacer(monkeypatch, "fact_ly", chemin)
    f = [x for x in C.factures() if x["site"] == "Lyon"]
    assert len(f) == 1
    assert (f[0]["date"], f[0]["echeance"], f[0]["ht"], f[0]["ttc"], f[0]["tva"], f[0]["relances"], f[0]["reglement"]) == \
        (date(2024, 12, 1), date(2025, 1, 15), 1140.0, 1368.0, 228.0, 0.0, None)


def test_initiales_lyon_vers_matricule_sans_ambiguite():
    equipe = [dict(matricule="E1", initiales="ABC", service="Technique", site="Lyon", entree=date(2020, 1, 1), sortie=None),
              dict(matricule="E2", initiales="ABC", service="Direction", site="Lyon", entree=date(2020, 1, 1), sortie=None),
              dict(matricule="E3", initiales="DEF", service="Technique", site="Lyon", entree=date(2020, 1, 1), sortie=None),
              dict(matricule="E4", initiales="DEF", service="Technique", site="Lyon", entree=date(2025, 6, 1), sortie=None)]
    ini = C.Initiales(equipe, {"Technique"})
    assert ini.matricule("ABC", "Lyon", date(2025, 1, 1)) == "E1"
    assert ini.matricule("DEF", "Lyon", date(2025, 1, 1)) == "E3"
    assert ini.matricule("DEF", "Lyon", date(2025, 7, 1)) is None
    assert ini.matricule("ABC", "Paris", date(2025, 1, 1)) is None


def test_ids_clients_en_double_fusionnes():
    corr = C.correspondance_clients()
    assert corr["CLI-30013"]["garde"] == "CLI-11958"
    assert corr["CLI-30064"]["garde"] == "411LY1204"
    assert corr["CLI-30029"] == dict(garde="CLI-18250", raison="même SIRET")
    cl = C.clients()
    ids = [c["id"] for c in cl]
    assert len(ids) == len(set(ids)) == 5259
    assert not set(corr) & set(ids)
    assert not {v["client"] for v in C.interventions()} & set(corr)
    assert not {f["client"] for f in C.factures()} & set(corr)
    assert not {d["client"] for d in C.devis()} & set(corr)


def test_compte_garde_porte_contrats_et_parc():
    corr = C.correspondance_clients()
    porteurs = {c["client"] for c in C.contrats()} | {e["client"] for e in C.parc().values()}
    assert {m["garde"] for m in corr.values()} <= porteurs


def test_colonne_manquante_echoue(tmp_path, monkeypatch):
    chemin = _ecrire(tmp_path, "factures_lyon_ebp.csv", LYON_FACTURES.replace(";Relances", "") +
                     "LY-F-T1;01/12/24;411LY0128;CONTRAT;;1 140,00;1 368,00;15/01/2025;\n")
    _remplacer(monkeypatch, "fact_ly", chemin)
    with pytest.raises(C.ExportInvalide, match="colonnes"):
        C.factures()


def test_mauvais_separateur_echoue(tmp_path):
    chemin = _ecrire(tmp_path, "factures_lyon_ebp.csv", LYON_FACTURES.replace(";", ","))
    with pytest.raises(C.ExportInvalide, match="séparateur"):
        C.lecture(chemin)


def test_champ_en_trop_echoue(tmp_path):
    chemin = _ecrire(tmp_path, "factures_lyon_ebp.csv", LYON_FACTURES +
                     "LY-F-T1;01/12/24;411LY0128;CONTRAT;;1 140,00;1 368,00;15/01/2025;;;x\n")
    with pytest.raises(C.ExportInvalide, match="ligne 2"):
        C.lecture(chemin)


def test_cellule_illisible_nomme_la_ligne(tmp_path, monkeypatch):
    chemin = _ecrire(tmp_path, "factures_lyon_ebp.csv", LYON_FACTURES +
                     "LY-F-T1;31/31/24;411LY0128;CONTRAT;;1 140,00;1 368,00;15/01/2025;;\n")
    _remplacer(monkeypatch, "fact_ly", chemin)
    with pytest.raises(C.ExportInvalide, match="ligne 2"):
        C.factures()


def test_valeur_inconnue_echoue(tmp_path, monkeypatch):
    entete = "\ufeff" + ";".join(C.modele("interventions_lyon.csv")["columns_fr_to_en"])
    ligne = "LY-T;01/12/2024 08:43;MAIL;411LY0708;X;mat;NOUVEAU;P1;p;RMA;02/12/24;0h34;TERMINEE;resolu;o;12/12/2024"
    _remplacer(monkeypatch, "int_ly", _ecrire(tmp_path, "interventions_lyon.csv", f"{entete}\n{ligne}\n"))
    with pytest.raises(C.ExportInvalide, match="NOUVEAU"):
        C.interventions()


def test_fichier_hors_schema_echoue(tmp_path):
    with pytest.raises(C.ExportInvalide, match="SCHEMA"):
        C.lecture(_ecrire(tmp_path, "inconnu.csv", "a,b\n1,2\n"))


def test_qualite_compte_tout():
    q = C.qualite()
    par_fichier = {f["fichier"]: f for f in q["fichiers"]}
    assert len(par_fichier) == len(C.schema())
    i = par_fichier[C.rel(C.F["int_idf"])]
    assert i["ecartees"]["ligne en double exact"] == 326 and i["gardees"] == i["lues"] - 326
    assert q["clients"]["comptes_lus"] - q["clients"]["ids_fusionnes"] == q["clients"]["comptes_gardes"]
    assert all(s["lignes"] > 0 for s in q["signalees"])
