import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import llm as L  # noqa: E402
import pseudo as P  # noqa: E402
import verificateur as V  # noqa: E402

RACINE = Path(__file__).resolve().parents[2]
EMAIL = re.compile(r"@[A-Za-z0-9-]+\.")
TELEPHONE = re.compile(r"\b0[1-9](?:[ .-]?\d{2}){4}\b")
N_GRAMMES = 6
MARQUEURS_FOURNISSEUR = ("urlopen", "generativelanguage", "api.anthropic.com", "chat/completions", "openrouter",
                         "api.groq.com", '"claude", "-p"', 'from "ai"', "@ai-sdk", "api.openai.com", "api.mistral.ai")
EXCLUS = ("node_modules", ".next", "data/raw")


@pytest.fixture(scope="module")
def detecteur():
    return P.detecteur()


@pytest.fixture(scope="module")
def stock():
    with open(RACINE / "data" / "out" / "moteur" / "rattrapage.json", encoding="utf-8") as f:
        return json.load(f)["evenements"]


def _groupes(texte):
    mots = [m.lower() for m in P.MOT.findall(texte)]
    return {" ".join(mots[i:i + n]) for n in range(1, N_GRAMMES + 1) for i in range(len(mots) - n + 1)}


def _connus(rep):
    noms = rep["noms"]["CLIENT"] + rep["noms"]["PERSONNE"]
    return {" ".join(m.lower() for m in P.MOT.findall(n)) for n in noms} - {""}


def test_the_published_directory_is_the_one_built_from_the_exports():
    with open(RACINE / "data" / "out" / "moteur" / "repertoire.json", encoding="utf-8") as f:
        assert json.load(f) == P.repertoire()


def test_a_real_case_file_keeps_no_known_name_email_phone_or_customer_id(detecteur, stock):
    rep = P.repertoire()
    connus, ids = _connus(rep), set(rep["ids_clients"])
    retires, restes = 0, []
    for e in stock:
        table = P.Table(detecteur)
        envoye = table.masquer(L.message(e))
        retires += len(table.valeurs)
        groupes = _groupes(envoye)
        restes += [(e["id"], "nom") for _ in groupes & connus]
        restes += [(e["id"], "id client") for i in re.findall(r"[A-Z0-9]+(?:-[A-Z0-9]+)*", envoye) if i in ids]
        restes += [(e["id"], "email") for _ in EMAIL.findall(envoye)]
        restes += [(e["id"], "téléphone") for _ in TELEPHONE.findall(envoye)]
        P.controler(detecteur, envoye)
    print(f"{retires} données personnelles retirées sur {len(stock)} événements, {len(restes)} restante(s)")
    assert len(stock) == 685
    assert retires > 0
    assert restes == []


def test_tokens_are_stable_within_a_call(detecteur):
    table = P.Table(detecteur)
    a = table.masquer("Bonjour, ici Pascal Roux, joignable au 06 12 34 56 78 ou pascal@exemple.fr.")
    b = table.masquer("Rappeler pascal@exemple.fr et Pascal Roux.")
    assert a == "Bonjour, ici [PERSONNE_1], joignable au [TEL_1] ou [EMAIL_1]."
    assert b == "Rappeler [EMAIL_1] et [PERSONNE_1]."


def test_amounts_dates_and_business_ids_stay_in_clear(detecteur):
    texte = "Facture FA-2026-00123 du 15/10/2026, 1 140,00 € HT, devis DV-2026-0042, contrat CT-IDF-0487."
    assert P.Table(detecteur).masquer(texte) == texte


def test_iban_and_street_address_are_masked(detecteur):
    table = P.Table(detecteur)
    assert table.masquer("IBAN FR76 3000 6000 0112 3456 7890 189, livrer au 12 rue de la Paix, Paris") == \
        "IBAN [IBAN_1], livrer au [ADRESSE_1], Paris"


def test_a_prompt_with_an_email_is_refused_before_any_network_call(monkeypatch):
    def reseau(*_, **__):
        raise AssertionError("appel réseau tenté")
    monkeypatch.setattr(urllib.request, "urlopen", reseau)
    monkeypatch.setattr(subprocess, "run", reseau)
    with pytest.raises(P.DonneePersonnelle, match="EMAIL") as e:
        L._poster("https://fournisseur.example/v1", {"contents": "écrire à jeanne.martin@exemple.fr"}, {})
    assert "jeanne" not in str(e.value)
    with pytest.raises(P.DonneePersonnelle, match="EMAIL"):
        L.claude_cli("m", "sys", "écrire à jeanne.martin@exemple.fr", ["panne"])


def test_the_single_exit_masks_before_sending_and_reidentifies_the_answer(detecteur, stock):
    evenement = next(e for e in stock if e["source"] == "mail" and e["client_nom"] and e["client_id"])
    envoyes = []

    def fournisseur(modele, systeme, texte, types):
        envoyes.append((systeme, texte))
        P.controler(detecteur, systeme)
        P.controler(detecteur, texte)
        return json.dumps({"type": evenement["type_regle"], "urgence": 2, "equipement": "",
                           "demande": "rappeler le client",
                           "brouillon": "Bonjour [CLIENT_1], nous revenons vers vous.",
                           "action_preparee": "rappeler [CLIENT_1] ([ID_CLIENT_1])"}, ensure_ascii=False)

    sortie = L.extraire({"prompt_systeme": "Tu tries le courrier.", "types": [{"id": evenement["type_regle"]}]},
                        evenement, L.sortie_unique(fournisseur, "m"))
    assert evenement["client_nom"] not in envoyes[0][1]
    assert evenement["client_id"] not in envoyes[0][1]
    assert sortie["brouillon"] == f"Bonjour {evenement['client_nom']}, nous revenons vers vous."
    assert sortie["action_preparee"] == f"rappeler {evenement['client_nom']} ({evenement['client_id']})"
    assert V.verifier(evenement, sortie, V.postes_salaries()) == {"ok": True, "rejets": []}


def test_a_value_with_quotes_is_put_back_as_valid_json(detecteur):
    table = P.Table(detecteur)
    assert table.masquer('Signé Pascal "Roux"') == 'Signé [PERSONNE_1]"'
    assert json.loads(table.reidentifier_json('{"a": "[PERSONNE_1]"}')) == {"a": 'Pascal "Roux'}


def test_no_provider_is_called_outside_the_single_exit():
    autorises = {"data/moteur/llm.py", "data/moteur/test_verificateur.py", "app/lib/llm.ts", "app/lib/llm.test.ts",
                 "data/moteur/test_pseudo.py"}
    fautifs = []
    for zone, suffixes in (("data", (".py",)), ("app", (".ts", ".tsx", ".js", ".mjs"))):
        for f in (RACINE / zone).rglob("*"):
            rel = f.relative_to(RACINE).as_posix()
            if f.suffix not in suffixes or any(x in rel for x in EXCLUS) or rel in autorises:
                continue
            texte = f.read_text(encoding="utf-8")
            fautifs += [(rel, m) for m in MARQUEURS_FOURNISSEUR if m in texte]
    assert fautifs == []
