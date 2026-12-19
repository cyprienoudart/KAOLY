import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pseudo as P  # noqa: E402

CHAMPS = {"type": str, "urgence": int, "equipement": str, "demande": str, "brouillon": str, "action_preparee": str}
URGENCES = (1, 2, 3)
FAITS_ENVOYES = ("id", "source", "date", "site", "fil", "client_id", "client_nom", "texte", "ids_cites",
                 "type_regle", "poste", "equipe", "dossier")
TOURS_QUOTA = 5


class SortieInvalide(ValueError):
    pass


class ErreurFournisseur(RuntimeError):
    pass


def hash_prompt(prompt):
    return hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:16]


def types_du(playbook):
    return [t["id"] for t in playbook["types"]]


def message(evenement):
    return json.dumps({k: evenement.get(k) for k in FAITS_ENVOYES}, ensure_ascii=False)


def valider(brut, types):
    try:
        sortie = json.loads(brut)
    except json.JSONDecodeError as e:
        raise SortieInvalide(f"JSON illisible : {e}") from e
    if not isinstance(sortie, dict):
        raise SortieInvalide("la sortie n'est pas un objet JSON")
    manquants = [c for c in CHAMPS if c not in sortie]
    if manquants:
        raise SortieInvalide(f"champs manquants : {', '.join(manquants)}")
    for champ, genre in CHAMPS.items():
        v = sortie[champ]
        if isinstance(v, bool) or not isinstance(v, genre):
            raise SortieInvalide(f"{champ} : {genre.__name__} attendu, reçu {v!r}")
    if sortie["type"] not in types:
        raise SortieInvalide(f"type inconnu du playbook : {sortie['type']}")
    if sortie["urgence"] not in URGENCES:
        raise SortieInvalide(f"urgence hors de 1-3 : {sortie['urgence']}")
    return {c: sortie[c] for c in CHAMPS}


def schema(types):
    proprietes = {c: {"type": "integer" if g is int else "string"} for c, g in CHAMPS.items()}
    proprietes["type"]["enum"] = types
    proprietes["urgence"]["enum"] = list(URGENCES)
    return {"type": "object", "properties": proprietes, "required": list(CHAMPS), "additionalProperties": False}


def _poster(url, corps, entetes):
    P.controler(P.detecteur(), json.dumps(corps, ensure_ascii=False))
    requete = urllib.request.Request(url, data=json.dumps(corps).encode("utf-8"),
                                     headers={"Content-Type": "application/json", **entetes})
    for _ in range(TOURS_QUOTA):
        try:
            with urllib.request.urlopen(requete, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            if e.code != 429:
                raise ErreurFournisseur(f"HTTP {e.code} : {detail[:300]}") from e
            time.sleep(_delai_quota(detail))
    raise ErreurFournisseur(f"quota toujours dépassé après {TOURS_QUOTA} attentes")


def _delai_quota(detail):
    for d in json.loads(detail).get("error", {}).get("details", []):
        if d.get("@type", "").endswith("RetryInfo"):
            return float(d["retryDelay"].rstrip("s"))
    raise ErreurFournisseur(f"HTTP 429 sans délai indiqué : {detail[:300]}")


def gemini(modele, systeme, texte, schema_sortie):
    cle = os.environ.get("GEMINI_API_KEY")
    if not cle:
        raise ErreurFournisseur("GEMINI_API_KEY absente (vercel env pull dans un dossier ignoré par git)")
    reponse = _poster(
        f"https://generativelanguage.googleapis.com/v1beta/models/{modele}:generateContent",
        {"systemInstruction": {"parts": [{"text": systeme}]},
         "contents": [{"role": "user", "parts": [{"text": texte}]}],
         "generationConfig": {"responseMimeType": "application/json", "responseJsonSchema": schema_sortie,
                              "temperature": 0.2}},
        {"x-goog-api-key": cle})
    try:
        return "".join(p.get("text", "") for p in reponse["candidates"][0]["content"]["parts"])
    except (KeyError, IndexError) as e:
        raise SortieInvalide(f"réponse Gemini sans texte : {json.dumps(reponse)[:300]}") from e


def claude_cli(modele, systeme, texte, schema_sortie):
    P.controler(P.detecteur(), systeme)
    P.controler(P.detecteur(), texte)
    commande = ["claude", "-p", "--model", modele, "--system-prompt", systeme, "--json-schema", json.dumps(schema_sortie),
                "--output-format", "json", "--no-session-persistence", "--tools", "", "--strict-mcp-config"]
    with tempfile.TemporaryDirectory() as neutre:
        fini = subprocess.run(commande, input=texte, capture_output=True, text=True, cwd=neutre, timeout=300)
    if fini.returncode != 0:
        raise ErreurFournisseur(f"claude -p a échoué ({fini.returncode}) : {(fini.stderr or fini.stdout)[:300]}")
    reponse = json.loads(fini.stdout)
    if reponse.get("is_error"):
        raise ErreurFournisseur(f"claude -p : {str(reponse.get('result'))[:300]}")
    if reponse.get("structured_output") is None:
        raise SortieInvalide(f"claude -p sans sortie structurée : {str(reponse.get('result'))[:300]}")
    return json.dumps(reponse["structured_output"], ensure_ascii=False)


FOURNISSEURS = {"gemini": (gemini, "gemini-2.5-flash"), "claude-cli": (claude_cli, "claude-haiku-5-5")}


def fournisseur():
    nom = os.environ.get("MOTEUR_LLM", "gemini")
    if nom not in FOURNISSEURS:
        raise ErreurFournisseur(f"MOTEUR_LLM={nom} inconnu ; connus : {', '.join(FOURNISSEURS)}")
    appel, defaut = FOURNISSEURS[nom]
    modele = os.environ.get("MOTEUR_MODELE", defaut)
    return f"{nom}/{modele}", sortie_unique(appel, modele)


def sortie_unique(appel, modele):
    def appeler(systeme, texte, schema_sortie):
        table = P.Table(P.detecteur())
        return table.reidentifier_json(appel(modele, table.masquer(systeme), table.masquer(texte), schema_sortie))
    return appeler


def extraire(playbook, evenement, appel):
    types = types_du(playbook)
    return valider(appel(playbook["prompt_systeme"], message(evenement), schema(types)), types)
