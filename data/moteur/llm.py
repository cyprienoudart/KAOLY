import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pseudo as P  # noqa: E402

CHAMPS = {"type": str, "urgence": int, "equipement": str, "demande": str, "brouillon": str, "action_preparee": str}
URGENCES = (1, 2, 3)
FAITS_ENVOYES = ("id", "source", "date", "site", "fil", "client_id", "client_nom", "texte", "ids_cites",
                 "type_regle", "poste", "equipe", "euros_en_jeu", "dossier")
TOURS_QUOTA = 5
JETONS_MAX = int(os.environ.get("MOTEUR_JETONS_MAX", "8192"))
ATTENTE_MAX = 120
SOURCE = ("fournisseur", "modele")
UNITES = {"ms": 0.001, "s": 1, "m": 60, "h": 3600}


class SortieInvalide(ValueError):
    pass


class ErreurFournisseur(RuntimeError):
    pass


class QuotaEpuise(ErreurFournisseur):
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


def duree(texte):
    if texte is None:
        return None
    t = texte.strip()
    if re.fullmatch(r"\d+(?:\.\d+)?", t):
        return float(t)
    morceaux = re.findall(r"(\d+(?:\.\d+)?)(ms|h|m|s)", t)
    if not morceaux or "".join(n + u for n, u in morceaux) != t:
        raise ErreurFournisseur(f"durée illisible dans les en-têtes : {texte!r}")
    return sum(float(n) * UNITES[u] for n, u in morceaux)


def _pause_avant_suivant(entetes):
    restants = entetes.get("x-ratelimit-remaining-tokens")
    if restants is not None and int(restants) < JETONS_MAX:
        time.sleep(min(duree(entetes.get("x-ratelimit-reset-tokens")) or 0, ATTENTE_MAX))


def _delai_quota(entetes, detail):
    delais = [duree(entetes.get(k)) for k in ("Retry-After", "x-ratelimit-reset-tokens")]
    if entetes.get("x-ratelimit-remaining-requests") == "0":
        delais.append(duree(entetes.get("x-ratelimit-reset-requests")))
    delais = [d for d in delais if d is not None]
    if delais:
        return max(delais)
    erreur = json.loads(detail) if detail.lstrip().startswith("{") else {}
    for d in (erreur.get("error") or {}).get("details", []):
        if d.get("@type", "").endswith("RetryInfo"):
            return duree(d["retryDelay"])
    raise ErreurFournisseur(f"HTTP 429 sans délai indiqué : {detail[:300]}")


def _poster(url, corps, entetes):
    P.controler(P.detecteur(), json.dumps(corps, ensure_ascii=False))
    requete = urllib.request.Request(url, data=json.dumps(corps).encode("utf-8"),
                                     headers={"Content-Type": "application/json", "User-Agent": "kaoly-moteur/1", **entetes})
    for _ in range(TOURS_QUOTA):
        try:
            with urllib.request.urlopen(requete, timeout=120) as r:
                reponse = json.load(r)
                _pause_avant_suivant(r.headers)
                return reponse
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            if e.code != 429:
                raise ErreurFournisseur(f"HTTP {e.code} : {detail[:300]}") from e
            delai = _delai_quota(e.headers, detail)
            if delai > ATTENTE_MAX:
                raise QuotaEpuise(f"quota du fournisseur épuisé, reprise possible dans {delai / 60:.0f} min") from e
            time.sleep(delai)
    raise ErreurFournisseur(f"quota toujours dépassé après {TOURS_QUOTA} attentes")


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


def _variable(nom):
    valeur = os.environ.get(nom)
    if not valeur:
        raise ErreurFournisseur(f"{nom} absente")
    return valeur


def openai(modele, systeme, texte, schema_sortie):
    cle = os.environ.get("MOTEUR_CLE")
    reponse = _poster(
        _variable("MOTEUR_BASE_URL").rstrip("/") + "/chat/completions",
        {"model": modele, "temperature": 0.2, "max_tokens": JETONS_MAX,
         "messages": [{"role": "system", "content": systeme}, {"role": "user", "content": texte}],
         "response_format": {"type": "json_schema",
                             "json_schema": {"name": "sortie", "strict": True, "schema": schema_sortie}}},
        {"Authorization": f"Bearer {cle}"} if cle else {})
    try:
        return reponse["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as e:
        raise SortieInvalide(f"réponse chat/completions sans contenu : {json.dumps(reponse)[:300]}") from e


def anthropic(modele, systeme, texte, schema_sortie):
    reponse = _poster(
        os.environ.get("MOTEUR_BASE_URL", "https://api.anthropic.com").rstrip("/") + "/v1/messages",
        {"model": modele, "max_tokens": JETONS_MAX, "system": systeme, "temperature": 0.2,
         "messages": [{"role": "user", "content": texte}],
         "tools": [{"name": "sortie", "description": "Sortie du moteur", "input_schema": schema_sortie}],
         "tool_choice": {"type": "tool", "name": "sortie"}},
        {"x-api-key": _variable("MOTEUR_CLE"), "anthropic-version": "2023-06-01"})
    for bloc in reponse.get("content", []):
        if bloc.get("type") == "tool_use":
            return json.dumps(bloc["input"], ensure_ascii=False)
    raise SortieInvalide(f"réponse Anthropic sans sortie structurée : {json.dumps(reponse)[:300]}")


FOURNISSEURS = {"gemini": (gemini, "gemini-2.5-flash"), "claude-cli": (claude_cli, "claude-haiku-5-5"),
                "openai": (openai, None), "anthropic": (anthropic, "claude-haiku-5-5")}


def nom_fournisseur(nom):
    if nom != "openai":
        return nom
    hote = urllib.parse.urlparse(_variable("MOTEUR_BASE_URL")).hostname or ""
    parties = [p for p in hote.split(".") if p not in ("api", "www")]
    return parties[0] if parties else hote


def fournisseur():
    nom = os.environ.get("MOTEUR_LLM", "gemini")
    if nom not in FOURNISSEURS:
        raise ErreurFournisseur(f"MOTEUR_LLM={nom} inconnu ; connus : {', '.join(FOURNISSEURS)}")
    appel, defaut = FOURNISSEURS[nom]
    modele = os.environ.get("MOTEUR_MODELE", defaut)
    if not modele:
        raise ErreurFournisseur(f"MOTEUR_MODELE absente, obligatoire pour MOTEUR_LLM={nom}")
    source = dict(zip(SOURCE, (nom_fournisseur(nom), modele)))
    return source, sortie_unique(appel, modele)


def sortie_unique(appel, modele):
    def appeler(systeme, texte, schema_sortie):
        table = P.Table(P.detecteur())
        return table.reidentifier_json(appel(modele, table.masquer(systeme), table.masquer(texte), schema_sortie))
    return appeler


def extraire(playbook, evenement, appel):
    types = types_du(playbook)
    return valider(appel(playbook["prompt_systeme"], message(evenement), schema(types)), types)
