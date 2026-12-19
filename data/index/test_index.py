import json
import shutil
import sqlite3
import sys
from datetime import timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import construire  # noqa: E402
from chercher import chercher  # noqa: E402

C = construire.C
PREMIERE = "2026-12-19T10:00:00"


@pytest.fixture(scope="module")
def sources():
    return construire.lots()


@pytest.fixture(scope="module")
def base(tmp_path_factory, sources):
    chemin = tmp_path_factory.mktemp("index") / "brevane.db"
    construire.construire(chemin, sources, PREMIERE)
    return chemin


def _copie(base, tmp_path):
    return Path(shutil.copyfile(base, tmp_path / "copie.db"))


def _par_fichier(bilans):
    return {b.fichier: b for b in bilans}


def test_chaque_ligne_gardee_a_son_passage(base, sources):
    with sqlite3.connect(base) as b:
        couverture = construire.couverture(b, sources)
    assert len(couverture) == len(construire.FICHIERS_LIGNES) + sum(
        len(list(d.glob("*.md"))) for d in construire.DOCUMENTS)
    for fichier, attendues, trouvees in couverture:
        assert trouvees == attendues > 0, fichier


def test_ingestions_coherentes_avec_qualite(base):
    qualite = {f["fichier"]: f for f in json.loads((C.RACINE / "data/out/qualite.json").read_text())["fichiers"]}
    with sqlite3.connect(base) as b:
        ingestions = b.execute("SELECT fichier, lues, ajoutees, rejetees, raisons FROM ingestions WHERE date = ?",
                               (PREMIERE,)).fetchall()
    lignes = [i for i in ingestions if not i[0].endswith(".md")]
    assert len(lignes) == len(construire.FICHIERS_LIGNES)
    for fichier, lues, ajoutees, rejetees, raisons in lignes:
        q = qualite[fichier]
        assert (lues, ajoutees) == (q["lues"], q["gardees"]), fichier
        assert rejetees == sum(json.loads(raisons).values()) == q["ecartees"][construire.DOUBLON_EXACT], fichier


def test_provenance_complete(base):
    with sqlite3.connect(base) as b:
        b.row_factory = sqlite3.Row
        lignes = [dict(r) for r in b.execute("SELECT * FROM passages WHERE rowid % 997 = 0 OR source IN "
                                             "('document', 'entretien')")]
    assert {p["source"] for p in lignes} == {"mail", "teams", "appel", "intervention", "facture", "devis",
                                             "document", "entretien"}
    for p in lignes:
        assert p["fichier"] and p["ligne"] >= 1 and p["type"] and p["ingere_le"] == PREMIERE
        assert p["hash"] == construire.empreinte(p)
        if p["source"] in ("mail", "teams", "appel", "devis"):
            assert p["emetteur"] and p["evenement_le"] and p["evenement_le"] <= p["date"], p["id"]


def test_relance_sur_les_memes_donnees_ne_change_rien(base, sources, tmp_path):
    bilans = construire.construire(_copie(base, tmp_path), sources, "2026-12-19T11:00:00")
    assert all((b.ajoutees, b.modifiees, b.retirees) == (0, 0, 0) for b in bilans)


def test_une_ligne_modifiee_donne_une_modification(base, sources, tmp_path):
    lot = next(l for l in sources if l.fichier.endswith("factures_idf_sage.csv"))
    change = dict(lot.passages[0], texte=lot.passages[0]["texte"].replace("montant_ht : 1600", "montant_ht : 1600 ; note : xyzzyx"))
    assert change["texte"] != lot.passages[0]["texte"]
    autres = [l for l in sources if l is not lot]
    copie = _copie(base, tmp_path)
    bilans = _par_fichier(construire.construire(copie, autres + [lot._replace(passages=[change] + lot.passages[1:])],
                                                "2026-12-19T12:00:00"))
    assert sum(b.modifiees for b in bilans.values()) == bilans[lot.fichier].modifiees == 1
    assert sum(b.ajoutees + b.retirees for b in bilans.values()) == 0
    assert [p["id"] for p in chercher("xyzzyx", base=copie)] == [change["id"]]
    assert chercher("FA2024-000327", limite=1, base=copie)[0]["ingere_le"] == "2026-12-19T12:00:00"


def test_une_ligne_disparue_est_retiree(base, sources, tmp_path):
    lot = next(l for l in sources if l.fichier.endswith("devis.csv"))
    copie = _copie(base, tmp_path)
    autres = [l for l in sources if l is not lot]
    bilans = _par_fichier(construire.construire(copie, autres + [lot._replace(passages=lot.passages[1:])]))
    assert (bilans[lot.fichier].retirees, sum(b.retirees for b in bilans.values())) == (1, 1)
    assert all(p["id"] != lot.passages[0]["id"] for p in chercher(lot.passages[0]["id"], base=copie))


@pytest.mark.parametrize("numero", ["FA2024-000327", "LY-F2024-00089"])
def test_facture_retrouvee_par_son_numero(base, numero):
    premier = chercher(numero, limite=5, base=base)[0]
    assert (premier["source"], premier["id"]) == ("facture", numero)


def test_passage_garde_les_cellules_brutes(base):
    p = chercher("FA2024-000327", sources=["facture"], limite=1, base=base)[0]
    assert "montant_ht : 1600 ;" in p["texte"] and "montant_ttc : 1920.0 ;" in p["texte"]
    assert (p["fichier"], p["ligne"]) == ("data/raw/data/finance/factures_idf_sage.csv", 2)


def test_filtre_client_suit_les_comptes_fusionnes(base):
    corr = C.correspondance_clients()
    f = next(f for f in C.factures() if f["champs"].get("client_ref") in corr)
    double, garde = f["champs"]["client_ref"], f["client"]
    for client in (double, garde):
        assert [p["id"] for p in chercher(f["numero"], client_id=client, limite=1, base=base)] == [f["numero"]]
    resultats = chercher("panne devis facture relance contrat", client_id=double, limite=30, base=base)
    assert resultats and {p["client_id"] for p in resultats} == {garde}


def test_mail_rattache_au_client_par_son_email(base):
    client = next(c for c in C.clients() if c["emails"])
    resultats = chercher(client["emails"][0], client_id=client["id"], sources=["mail"], limite=5, base=base)
    assert resultats and all(p["client_id"] == client["id"] for p in resultats)


def test_budget_de_tokens_respecte(base):
    sans = chercher("compresseur bruyant vitrine givre", limite=50, base=base)
    budget = sum(p["tokens"] for p in sans) // 3
    avec = chercher("compresseur bruyant vitrine givre", limite=50, budget_tokens=budget, base=base)
    assert avec and sum(p["tokens"] for p in avec) <= budget < sum(p["tokens"] for p in sans)


def test_fenetre_de_dates_sans_futur(base):
    d = next(d for d in C.devis() if d["demande"] and d["reponse"] and (d["reponse"] - d["demande"]).days > 2)
    veille_reponse = d["reponse"] - timedelta(days=1)
    assert all(p["id"] != d["id"] for p in chercher(d["id"], jusqua=veille_reponse, base=base))
    assert chercher(d["id"], jusqua=d["reponse"], base=base)[0]["id"] == d["id"]
    for p in chercher("relance facture impayée", jusqua="2026-06-30", limite=50, base=base):
        assert p["date"] is None or p["date"][:10] <= "2026-06-30"
    for p in chercher("relance facture impayée", depuis="2026-06-01", limite=50, base=base):
        assert p["date"] is None or p["date"][:10] >= "2026-06-01"
