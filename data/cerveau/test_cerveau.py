import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import contexte as CX  # noqa: E402

C = CX.C
PUBLIE = C.RACINE / "data" / "out" / "cerveau" / "contexte.json"


@pytest.fixture(scope="module")
def ctx():
    return CX.construire()


@pytest.fixture(scope="module")
def historique():
    return CX.Historique()


def test_published_context_is_rebuilt_identically(ctx):
    assert json.loads(PUBLIE.read_text(encoding="utf-8")) == ctx
    assert CX.construire() == ctx


def test_system_prompt_starts_with_cerveau_md(ctx):
    assert ctx["prompt_systeme"].startswith(CX.CERVEAU.read_text(encoding="utf-8").rstrip())


@pytest.mark.parametrize("dossier", ["documents", "entretiens"])
def test_every_document_and_interview_is_in_the_context_whole(ctx, dossier):
    fichiers = sorted((C.BRUT / dossier).glob("*.md"))
    assert fichiers
    for f in fichiers:
        assert f.read_text(encoding="utf-8").strip() in ctx["prompt_systeme"], f.name
        assert C.rel(f) in {s["fichier"] for s in ctx["sources"]}


def test_tone_examples_are_real_outgoing_mails_with_their_id(ctx):
    lignes = (C.RACINE / C.rel(C.F["courriels"])).read_text(encoding="utf-8").splitlines()
    for boite, nom, _ in CX.TYPES_SORTANTS:
        mails = ctx["exemples"][boite][nom]
        assert len(mails) == CX.EXEMPLES_PAR_TYPE, (boite, nom)
        for m in mails:
            brut = json.loads(lignes[m["ligne"] - 1])
            assert brut["id"] == m["id"]
            assert brut["de"] == boite
            assert brut["corps"] == m["corps"] and brut["objet"] == m["objet"]


def test_tone_example_types_do_not_take_incoming_mail():
    entrant = dict(de="compta@client.fr", objet="Relance facture FA2026-000001")
    assert CX.type_sortant(entrant) is None
    assert CX.type_sortant(dict(entrant, de="compta@brevane-fc.fr")) == ("compta@brevane-fc.fr", "relance")


def test_history_is_found_by_crm_email_or_customer_id(historique):
    client = next(c for c in historique.clients.values() if c["emails"] and historique.mails[c["id"]])
    par_id = historique.de(client["id"])
    assert historique.de(client["emails"][0].upper()) == par_id
    assert par_id["mails"]
    for m in par_id["mails"]:
        assert set(client["emails"]) & {m["de"].lower(), m["a"].lower()}
    for nom in ("contrats", "interventions", "factures", "devis", "appels"):
        assert all(r["client"] == client["id"] for r in par_id[nom])


def test_history_of_an_unknown_key_is_none(historique):
    assert historique.de("personne@inconnu.fr") is None
    assert historique.de("CLI-00000") is None
