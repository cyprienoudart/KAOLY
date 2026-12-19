import copy
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import llm as L  # noqa: E402
import lot  # noqa: E402
import verificateur as V  # noqa: E402

POSTE = "Comptable (agence Lyon)"
SOURCE = {"fournisseur": "factice", "modele": "v1"}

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


def test_puces_de_liste_ignorees_mais_pas_les_quantites():
    assert verifier(action_preparee="Étapes : 1) appeler le client ; 2) vérifier LY-F2026-01412")["ok"]
    assert verifier(action_preparee="1) relancer\n2) clore")["ok"]
    assert verifier(action_preparee="Rappeler (appel du 28/11 à 09:14)")["ok"]
    assert verifier(action_preparee="Le dossier montre 5 interventions (3 dépannages)")["rejets"] == [
        "action_preparee : nombre 5 absent du dossier", "action_preparee : nombre 3 absent du dossier"]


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
    assert L.fournisseur()[0] == {"fournisseur": "claude-cli", "modele": "claude-haiku-5-5"}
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

    def appel(systeme, texte, schema_sortie):
        appels.append((systeme, json.loads(texte)["id"], schema_sortie))
        return reponses[len(appels) - 1]
    return appel, appels


def test_lot_remplit_llm_et_verification(stock):
    appel, appels = appel_factice([json.dumps(sortie()), json.dumps(sortie(brouillon="Avoir de 450 €"))])
    resume = lot.executer(stock, SOURCE, appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert out["fournisseur"] == "factice" and out["modele"] == "v1" and out["prompt_hash"] == L.hash_prompt(PLAYBOOK["prompt_systeme"])
    assert [a[0] for a in appels] == [PLAYBOOK["prompt_systeme"]] * 2
    e1, e2 = out["evenements"]
    assert e1["llm"] == {**sortie(), "fournisseur": "factice", "modele": "v1"} and e1["verification"]["ok"]
    assert e2["verification"] == {"ok": False, "rejets": ["brouillon : nombre 450 absent du dossier"]}
    assert "accord type LLM/règle 2/2" in resume and "rejetés 1" in resume


def test_lot_reprend_sans_rappeler_ce_qui_est_fait(stock):
    appel, appels = appel_factice([json.dumps(sortie()), "pas du json", json.dumps(sortie())])
    lot.executer(stock, SOURCE, appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert out["evenements"][1]["llm"] is None
    assert out["evenements"][1]["verification"]["rejets"][0].startswith("sortie LLM invalide")
    lot.executer(stock, SOURCE, appel, {POSTE})
    assert [a[1] for a in appels] == ["mail-1", "mail-2", "mail-2"]


def test_lot_recalcule_si_le_prompt_change(stock):
    appel, appels = appel_factice([json.dumps(sortie())] * 4)
    lot.executer(stock, SOURCE, appel, {POSTE})
    nouveau = {**PLAYBOOK, "prompt_systeme": "Prompt modifié."}
    (stock / "playbook.json").write_text(json.dumps(nouveau), encoding="utf-8")
    lot.executer(stock, SOURCE, appel, {POSTE})
    assert len(appels) == 4


def test_lot_refuse_un_playbook_aux_champs_differents(stock):
    (stock / "playbook.json").write_text(json.dumps({**PLAYBOOK, "sortie": ["type", "brouillon"]}), encoding="utf-8")
    appel, appels = appel_factice([])
    with pytest.raises(ValueError, match="sortie"):
        lot.executer(stock, SOURCE, appel, {POSTE})
    assert appels == []


def test_un_fait_des_regles_publiees_est_une_source():
    action = "Passer le bon en P1 si le devis dépasse 20 000 €"
    regles = V.faits("P1 : passage le jour même. Un devis de plus de 20 000 € HT passe par la présidente.")
    assert not V.verifier(EVENEMENT, sortie(action_preparee=action), {POSTE})["ok"]
    assert V.verifier(EVENEMENT, sortie(action_preparee=action), {POSTE}, regles)["ok"]
    assert V.verifier(EVENEMENT, sortie(action_preparee="Passer en P4"), {POSTE}, regles)["rejets"] == [
        "action_preparee : id P4 absent du dossier"]


def test_lot_reverifie_le_cache_sans_rappeler_le_llm(stock):
    action = "Ouvrir un bon P1"
    appel, appels = appel_factice([json.dumps(sortie(action_preparee=action))] * 2)
    lot.executer(stock, SOURCE, appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert not out["evenements"][0]["verification"]["ok"]
    out["evenements"][0]["llm"] = {**sortie(), **SOURCE}
    (stock / "rattrapage.json").write_text(json.dumps(out), encoding="utf-8")
    lot.executer(stock, SOURCE, appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert len(appels) == 2
    assert out["evenements"][0]["verification"]["ok"] and not out["evenements"][1]["verification"]["ok"]


def test_euros_en_jeu_est_un_fait():
    ev = {**EVENEMENT, "euros_en_jeu": 2280.0}
    assert V.verifier(ev, sortie(brouillon="Montant en jeu : 2 280 €"), {POSTE})["ok"]


@pytest.fixture
def serveur():
    recu = {"requetes": [], "reponses": []}

    class Gestion(BaseHTTPRequestHandler):
        def do_POST(self):
            corps = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            recu["requetes"].append((self.path, self.headers, corps))
            code, entetes, reponse = recu["reponses"].pop(0)
            self.send_response(code)
            for k, v in entetes.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(json.dumps(reponse).encode())

        def log_message(self, *args):
            pass

    http = HTTPServer(("127.0.0.1", 0), Gestion)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    recu["url"] = f"http://127.0.0.1:{http.server_port}"
    yield recu
    http.shutdown()


def test_fournisseur_openai_generique(serveur, monkeypatch):
    monkeypatch.setenv("MOTEUR_LLM", "openai")
    monkeypatch.setenv("MOTEUR_BASE_URL", serveur["url"] + "/v1/")
    monkeypatch.setenv("MOTEUR_CLE", "cle-test")
    monkeypatch.setenv("MOTEUR_MODELE", "openai/gpt-oss-120b")
    serveur["reponses"] += [(429, {"Retry-After": "0"}, {}),
                            (200, {}, {"choices": [{"message": {"content": json.dumps(sortie())}}]})]
    modele, appel = L.fournisseur()
    assert modele == {"fournisseur": "127", "modele": "openai/gpt-oss-120b"}
    assert L.extraire(PLAYBOOK, EVENEMENT, appel) == sortie()
    chemin, entetes, corps = serveur["requetes"][-1]
    assert chemin == "/v1/chat/completions" and entetes["Authorization"] == "Bearer cle-test"
    assert corps["model"] == "openai/gpt-oss-120b" and corps["max_tokens"] == L.JETONS_MAX
    assert corps["messages"][0] == {"role": "system", "content": PLAYBOOK["prompt_systeme"]}
    assert corps["response_format"]["json_schema"]["schema"] == L.schema(L.types_du(PLAYBOOK))


def test_fournisseur_openai_exige_un_modele(monkeypatch):
    monkeypatch.setenv("MOTEUR_LLM", "openai")
    monkeypatch.delenv("MOTEUR_MODELE", raising=False)
    with pytest.raises(L.ErreurFournisseur, match="MOTEUR_MODELE"):
        L.fournisseur()


def test_fournisseur_anthropic_natif(serveur, monkeypatch):
    monkeypatch.setenv("MOTEUR_LLM", "anthropic")
    monkeypatch.setenv("MOTEUR_BASE_URL", serveur["url"])
    monkeypatch.setenv("MOTEUR_CLE", "cle-test")
    monkeypatch.delenv("MOTEUR_MODELE", raising=False)
    serveur["reponses"].append((200, {}, {"content": [{"type": "text", "text": "ok"},
                                                      {"type": "tool_use", "name": "sortie", "input": sortie()}]}))
    modele, appel = L.fournisseur()
    assert modele == {"fournisseur": "anthropic", "modele": "claude-haiku-5-5"}
    assert L.extraire(PLAYBOOK, EVENEMENT, appel) == sortie()
    chemin, entetes, corps = serveur["requetes"][-1]
    assert chemin == "/v1/messages" and entetes["x-api-key"] == "cle-test"
    assert corps["system"] == PLAYBOOK["prompt_systeme"] and corps["tool_choice"]["name"] == "sortie"


def test_erreur_http_du_fournisseur_remontee(serveur, monkeypatch):
    monkeypatch.setenv("MOTEUR_BASE_URL", serveur["url"])
    serveur["reponses"].append((402, {}, {"error": {"message": "credits depleted"}}))
    with pytest.raises(L.ErreurFournisseur, match="HTTP 402"):
        L.openai("m", "s", "t", ["panne"])


@pytest.mark.parametrize("url, nom", [
    ("https://api.groq.com/openai/v1", "groq"),
    ("https://openrouter.ai/api/v1", "openrouter"),
    ("https://ai-gateway.vercel.sh/v1", "ai-gateway"),
    ("http://localhost:11434/v1", "localhost"),
])
def test_fournisseur_openai_nomme_par_son_hote_sans_doublon(monkeypatch, url, nom):
    monkeypatch.setenv("MOTEUR_LLM", "openai")
    monkeypatch.setenv("MOTEUR_BASE_URL", url)
    monkeypatch.setenv("MOTEUR_MODELE", "openai/gpt-oss-120b")
    assert L.fournisseur()[0] == {"fournisseur": nom, "modele": "openai/gpt-oss-120b"}


def test_lot_recalcule_si_le_fournisseur_change(stock):
    appel, appels = appel_factice([json.dumps(sortie())] * 4)
    lot.executer(stock, SOURCE, appel, {POSTE})
    lot.executer(stock, {**SOURCE, "fournisseur": "autre"}, appel, {POSTE})
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert len(appels) == 4 and out["evenements"][0]["llm"]["fournisseur"] == "autre"


def test_duree_des_entetes():
    assert L.duree("2h52m48s") == 2 * 3600 + 52 * 60 + 48
    assert L.duree("32.97s") == 32.97 and L.duree("120ms") == 0.12 and L.duree("7") == 7
    with pytest.raises(L.ErreurFournisseur, match="illisible"):
        L.duree("bientôt")


@pytest.fixture
def pauses(monkeypatch):
    faites = []
    monkeypatch.setattr(L.time, "sleep", faites.append)
    return faites


def reponse_ok():
    return {"choices": [{"message": {"content": json.dumps(sortie())}}]}


def test_openai_ralentit_quand_le_quota_de_jetons_baisse(serveur, monkeypatch, pauses):
    monkeypatch.setenv("MOTEUR_BASE_URL", serveur["url"])
    serveur["reponses"] += [
        (200, {"x-ratelimit-remaining-tokens": "100", "x-ratelimit-reset-tokens": "7.5s"}, reponse_ok()),
        (429, {"x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "12s"}, {}),
        (200, {"x-ratelimit-remaining-tokens": "60000"}, reponse_ok())]
    L.openai("m", "s", "t", ["litige_facture"])
    L.openai("m", "s", "t", ["litige_facture"])
    assert pauses == [7.5, 12]


@pytest.mark.parametrize("entetes", [
    {"Retry-After": "3600"},
    {"x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "2h52m48s",
     "x-ratelimit-reset-tokens": "1s"},
])
def test_openai_quota_du_jour_epuise_sans_attendre(serveur, monkeypatch, pauses, entetes):
    monkeypatch.setenv("MOTEUR_BASE_URL", serveur["url"])
    serveur["reponses"].append((429, entetes, {"error": {"message": "rate limit"}}))
    with pytest.raises(L.QuotaEpuise, match="épuisé"):
        L.openai("m", "s", "t", ["litige_facture"])
    assert pauses == [] and len(serveur["requetes"]) == 1


def test_lot_garde_le_cache_et_s_arrete_proprement_si_quota_epuise(stock, monkeypatch, capsys):
    appels = []

    def appel(systeme, texte, schema_sortie):
        appels.append(texte)
        if len(appels) > 1:
            raise L.QuotaEpuise("quota du fournisseur épuisé, reprise possible dans 173 min")
        return json.dumps(sortie())
    monkeypatch.setattr(L, "fournisseur", lambda: (SOURCE, appel))
    monkeypatch.setattr(lot.V, "postes_salaries", lambda: {POSTE})
    monkeypatch.setattr(sys, "argv", ["lot.py", "--dossier", str(stock)])
    with pytest.raises(SystemExit) as fin:
        lot.main()
    assert "épuisé" in str(fin.value.code) and "Cache gardé" in str(fin.value.code)
    out = json.loads((stock / "rattrapage.json").read_text(encoding="utf-8"))
    assert out["evenements"][0]["llm"]["modele"] == "v1" and out["evenements"][1]["llm"] is None
    assert len(appels) == 2
