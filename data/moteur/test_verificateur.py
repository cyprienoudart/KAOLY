import copy
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import llm as L  # noqa: E402
import lot  # noqa: E402
import verificateur as V  # noqa: E402

POSTE = "Comptable (agence Lyon)"

PLAYBOOK = {
    "version": 1,
    "prompt_systeme": "Tu es le moteur de tri de Brévane.",
    "types": [{"id": t, "description": "", "mots_cles": [], "poste": {"Paris": POSTE, "Lyon": POSTE}, "a_preparer": ""}
              for t in ("panne", "litige_facture", "autre")],
    "sortie": ["type", "urgence", "equipement", "demande", "brouillon", "action_preparee"],
    "postes": [{"poste": POSTE, "service": "Finance", "site": "Vénissieux", "effectif": 1}],
}

EVENEMENT = {
    "id": "mail-1", "source": "mail", "date": "2026-11-28T09:14:00", "site": "Lyon", "fil": "T-881",
    "client_id": "411LY0128", "client_nom": "Brasserie des Terreaux",
    "texte": "Bonjour, la facture LY-F2026-01412 du 15/10 est erronée, merci de corriger.",
    "ids_cites": ["LY-F2026-01412"], "type_regle": "litige_facture", "poste": POSTE, "equipe": "Cash",
    "dossier": {"contrat": None, "interventions": [],
                "facture": {"numero": "LY-F2026-01412", "date": "2026-10-15", "montant_ttc": "1 368,00",
                            "montant_ht": 1140.0},
                "devis": None, "fil": []},
    "llm": None, "verification": None, "pre_calcule": True,
}


def sortie(**champs):
    base = {"type": "litige_facture", "urgence": 2, "equipement": "", "demande": "corriger la facture",
            "brouillon": "Bonjour, nous reprenons la facture LY-F2026-01412 du 15/10/2026 (1 140,00 € HT, "
                         "1368 € TTC). Cdt, Service comptable - Brévane",
            "action_preparee": "Vérifier LY-F2026-01412"}
    return {**base, **champs}


def verifier(**champs):
    return V.verifier(EVENEMENT, sortie(**champs), {POSTE})


def test_brouillon_fidele_au_dossier_passe():
    assert verifier() == {"ok": True, "rejets": []}


def test_nombre_absent_du_dossier_rejete():
    r = verifier(brouillon="Bonjour, un avoir de 450 € vous sera adressé. Cdt")
    assert not r["ok"]
    assert r["rejets"] == ["brouillon : nombre 450 absent du dossier"]


def test_nombre_au_format_francais_compare_a_la_valeur():
    assert verifier(brouillon="Montant : 1\u202f368,00 €")["ok"]
    assert not verifier(brouillon="Montant : 1\u202f369,00 €")["ok"]


def test_identifiant_invente_rejete():
    r = verifier(brouillon="Votre facture LY-F2026-09999 est annulée.")
    assert r["rejets"] == ["brouillon : id LY-F2026-09999 absent du dossier"]


def test_date_absente_rejetee_et_date_sans_annee_acceptee():
    assert verifier(brouillon="Passage prévu le 28/11.")["ok"]
    assert verifier(brouillon="Passage prévu le 15 octobre.")["ok"]
    assert verifier(brouillon="Passage prévu le 3 décembre 2026.")["rejets"] == [
        "brouillon : date 03/12/2026 absent du dossier"]


def test_heure_absente_rejetee():
    assert verifier(brouillon="Le technicien passera à 9h14.")["ok"]
    assert verifier(brouillon="Le technicien passera à 14h30.")["rejets"] == [
        "brouillon : heure 14h30 absent du dossier"]


def test_autres_champs_texte_verifies():
    assert verifier(action_preparee="Émettre un avoir de 80 €")["rejets"] == [
        "action_preparee : nombre 80 absent du dossier"]


def test_poste_hors_salaries_rejete():
    ev = {**EVENEMENT, "poste": "Chargée de clientèle SAV (Vénissieux)"}
    r = V.verifier(ev, sortie(), {POSTE})
    assert r["rejets"] == ["poste « Chargée de clientèle SAV (Vénissieux) » absent de data/raw/data/rh/salaries.csv"]


def test_postes_lus_dans_salaries():
    postes = V.postes_salaries()
    assert POSTE in postes and "Chargée de clientèle SAV (Vénissieux)" not in postes


def test_type_en_desaccord_a_revoir():
    assert verifier(type="panne")["rejets"] == ["type LLM panne ≠ type règle litige_facture : à revoir par un humain"]


@pytest.mark.parametrize("brut, motif", [
    ("pas du json", "JSON illisible"),
    (json.dumps({"type": "litige_facture"}), "champs manquants"),
    (json.dumps(sortie(type="inconnu")), "type inconnu"),
    (json.dumps(sortie(urgence=5)), "urgence hors"),
    (json.dumps(sortie(urgence=True)), "urgence : int attendu"),
    (json.dumps(sortie(brouillon=None)), "brouillon : str attendu"),
])
def test_sortie_invalide_refusee(brut, motif):
    with pytest.raises(L.SortieInvalide, match=motif):
        L.valider(brut, L.types_du(PLAYBOOK))


def test_message_porte_le_dossier_sans_les_champs_calcules():
    envoye = json.loads(L.message(EVENEMENT))
    assert envoye["dossier"]["facture"]["numero"] == "LY-F2026-01412"
    assert "llm" not in envoye and "verification" not in envoye


def test_schema_limite_les_types():
    s = L.schema(["panne", "autre"])
    assert s["properties"]["type"]["enum"] == ["panne", "autre"]
    assert s["required"] == list(L.CHAMPS) and s["properties"]["urgence"]["enum"] == [1, 2, 3]


def test_fournisseur_choisi_par_variable(monkeypatch):
    monkeypatch.setenv("MOTEUR_LLM", "claude-cli")
    monkeypatch.delenv("MOTEUR_MODELE", raising=False)
    assert L.fournisseur()[0] == "claude-cli/claude-haiku-5-5"
    monkeypatch.setenv("MOTEUR_LLM", "inconnu")
    with pytest.raises(L.ErreurFournisseur, match="inconnu"):
        L.fournisseur()


@pytest.fixture
def stock(tmp_path):
    autre = {**copy.deepcopy(EVENEMENT), "id": "mail-2"}
    (tmp_path / "playbook.json").write_text(json.dumps(PLAYBOOK), encoding="utf-8")
    (tmp_path / "rattrapage.json").write_text(json.dumps({
        "genere_le": "2026-12-19", "date_reference": "2026-12-01", "modele": None, "prompt_hash": None,
        "evenements": [copy.deepcopy(EVENEMENT), autre]}), encoding="utf-8")
    return tmp_path


def appel_factice(reponses):
    appels = []

    def appel(systeme, texte, types):
        appels.append((systeme, json.loads(texte)["id"], types))
        return reponses[len(appels) - 1]
    return appel, appels


def test_lot_remplit_llm_et_verification(stock):
    appel, appels = appel_factice([json.dumps(sortie()), json.dumps(sortie(brouillon="Avoir de 450 €"))])
    resume = lot.executer(stock, "factice/v1", appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert out["modele"] == "factice/v1" and out["prompt_hash"] == L.hash_prompt(PLAYBOOK["prompt_systeme"])
    assert [a[0] for a in appels] == [PLAYBOOK["prompt_systeme"]] * 2
    e1, e2 = out["evenements"]
    assert e1["llm"]["brouillon"] == sortie()["brouillon"] and e1["verification"]["ok"]
    assert e2["verification"] == {"ok": False, "rejets": ["brouillon : nombre 450 absent du dossier"]}
    assert "accord type LLM/règle 2/2" in resume and "rejetés 1" in resume


def test_lot_reprend_sans_rappeler_ce_qui_est_fait(stock):
    appel, appels = appel_factice([json.dumps(sortie()), "pas du json", json.dumps(sortie())])
    lot.executer(stock, "factice/v1", appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert out["evenements"][1]["llm"] is None
    assert out["evenements"][1]["verification"]["rejets"][0].startswith("sortie LLM invalide")
    lot.executer(stock, "factice/v1", appel, {POSTE})
    assert [a[1] for a in appels] == ["mail-1", "mail-2", "mail-2"]


def test_lot_recalcule_si_le_prompt_change(stock):
    appel, appels = appel_factice([json.dumps(sortie())] * 4)
    lot.executer(stock, "factice/v1", appel, {POSTE})
    nouveau = {**PLAYBOOK, "prompt_systeme": "Prompt modifié."}
    (stock / "playbook.json").write_text(json.dumps(nouveau), encoding="utf-8")
    lot.executer(stock, "factice/v1", appel, {POSTE})
    assert len(appels) == 4


def test_lot_refuse_un_playbook_aux_champs_differents(stock):
    (stock / "playbook.json").write_text(json.dumps({**PLAYBOOK, "sortie": ["type", "brouillon"]}), encoding="utf-8")
    appel, appels = appel_factice([])
    with pytest.raises(ValueError, match="sortie"):
        lot.executer(stock, "factice/v1", appel, {POSTE})
    assert appels == []
