import json
import sys
from pathlib import Path

import pytest

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
sys.path.insert(0, str(ICI.parent / "moteur"))

import contexte as CX  # noqa: E402

C = CX.C
PUBLIE = C.RACINE / "data" / "out" / "cerveau" / "contexte.json"
PLAYBOOK_PUBLIE = C.RACINE / "data" / "out" / "moteur" / "playbook.json"
CERVEAU = CX.CERVEAU.read_text(encoding="utf-8").rstrip()


@pytest.fixture(scope="module")
def ctx():
    return CX.construire()


@pytest.fixture(scope="module")
def cerveau():
    return CX.Cerveau()


@pytest.fixture(scope="module")
def historique():
    return CX.Historique()


def test_published_context_is_rebuilt_identically(ctx):
    assert json.loads(PUBLIE.read_text(encoding="utf-8")) == ctx
    assert CX.construire() == ctx


def test_every_task_starts_with_cerveau_md_and_fits_the_budget_with_room_for_the_file(ctx):
    for nom, t in ctx["taches"].items():
        assert t["texte"].startswith(CERVEAU), nom
        assert t["tokens"] + ctx["reserve_dossier_tokens"] <= ctx["budget_tokens"], nom


def test_task_documents_exist_and_every_document_serves_a_task(cerveau):
    cites = {f"{d}.md" for t in cerveau.taches.values() for d in t["documents"]}
    assert cites <= set(cerveau.textes["documents"])
    assert cites == {p.name for p in (C.BRUT / "documents").glob("*.md")}


def test_task_documents_come_first_in_table_order(cerveau):
    for nom, t in cerveau.taches.items():
        s = cerveau.systeme(nom, None)
        attendus = [C.rel(C.BRUT / "documents" / f"{d}.md") for d in t["documents"]]
        assert s["sources"][:len(attendus)] == attendus


def test_interviews_only_go_to_the_tasks_that_allow_them(cerveau):
    for nom, t in cerveau.taches.items():
        entretiens = [f for f in cerveau.systeme(nom, None)["sources"] if "/entretiens/" in f]
        assert bool(entretiens) == bool(t.get("entretiens")), nom


@pytest.mark.parametrize("dossier", ["documents", "entretiens"])
def test_without_budget_every_document_and_interview_is_in_the_context_whole(cerveau, dossier):
    complet = cerveau.systeme("synthese_direction", None)["texte"]
    fichiers = sorted((C.BRUT / dossier).glob("*.md"))
    assert fichiers
    for f in fichiers:
        assert f.read_text(encoding="utf-8").strip() in complet, f.name


def test_a_small_budget_drops_documents_but_keeps_cerveau_md(cerveau):
    s = cerveau.systeme("fiche_technicien", CX.tokens(CERVEAU) + 50)
    assert s["texte"].startswith(CERVEAU)
    assert s["sources"] == [] and s["ecartes"]


def test_one_call_counts_the_file_against_the_budget(cerveau):
    petit = cerveau.assembler("proposition_contrat", "Propose un contrat.", {"client": "CLI-1"}, cerveau.budget)
    gros = cerveau.assembler("proposition_contrat", "Propose un contrat.", {"x": "y" * 12000}, cerveau.budget)
    assert petit["tokens"] <= cerveau.budget
    assert len(gros["sources"]) < len(petit["sources"])
    assert "DOSSIER" in petit["entree"] and "CLI-1" in petit["entree"]


def test_tone_examples_are_real_outgoing_mails_with_their_id(cerveau):
    lignes = (C.RACINE / C.rel(C.F["courriels"])).read_text(encoding="utf-8").splitlines()
    for boite, nom, _ in CX.TYPES_SORTANTS:
        mails = cerveau.exemples[boite][nom]
        assert len(mails) == CX.EXEMPLES_PAR_TYPE, (boite, nom)
        for m in mails:
            brut = json.loads(lignes[m["ligne"] - 1])
            assert brut["id"] == m["id"]
            assert brut["de"] == boite
            assert brut["corps"] == m["corps"] and brut["objet"] == m["objet"]


def test_each_task_shows_the_tone_examples_of_its_mailbox_and_type(ctx, cerveau):
    for nom, t in cerveau.taches.items():
        if t.get("exemples"):
            boite, type_ = t["exemples"]
            assert ctx["taches"][nom]["exemples"] == [m["id"] for m in cerveau.exemples[boite][type_]]
            for m in cerveau.exemples[boite][type_]:
                assert m["corps"].strip() in ctx["taches"][nom]["texte"]


def test_tone_example_types_do_not_take_incoming_mail():
    entrant = dict(de="compta@client.fr", objet="Relance facture FA2026-000001")
    assert CX.type_sortant(entrant) is None
    assert CX.type_sortant(dict(entrant, de="compta@brevane-fc.fr")) == ("compta@brevane-fc.fr", "relance")


def test_playbook_system_prompt_is_derived_from_cerveau_md(ctx):
    playbook_publie = json.loads(PLAYBOOK_PUBLIE.read_text(encoding="utf-8"))
    publie = playbook_publie["prompt_systeme"]
    tri = [C.rel(C.BRUT / "documents" / f"{d}.md") for d in CX.table()["taches"]["tri"]["documents"]]
    assert publie.startswith(CERVEAU)
    assert playbook_publie["sources"] == tri[:len(playbook_publie["sources"])]
    assert "## TÂCHE : tri des messages entrants" in publie
    assert CX.tokens(publie) + json.loads(CX.PLAYBOOK.read_text())["cerveau"]["reserve_dossier_tokens"] <= ctx["budget_tokens"]
    playbook = CX.PLAYBOOK.read_text(encoding="utf-8")
    for phrase in ("Tu es le moteur de tri", "Tu ne décides rien", "ton de Brévane"):
        assert phrase not in playbook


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
