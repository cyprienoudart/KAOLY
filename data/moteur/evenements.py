import json
import re
import sys
import unicodedata
from datetime import datetime, timedelta
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI.parent / "recette"))

import charge as C  # noqa: E402
import equipes as EQ  # noqa: E402

PLAYBOOK = ICI / "playbook.json"
TEAMS = C.BRUT / "messagerie" / "teams.jsonl"
APPELS = C.BRUT / "telephonie" / "appels_aircall.csv"
REF = datetime(2026, 12, 1)


def lire_playbook(chemin=PLAYBOOK):
    with open(chemin, encoding="utf-8") as f:
        return json.load(f)


def slug(texte):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", texte.lower()).encode("ascii", "ignore").decode())


def normal(texte):
    return " ".join(re.sub(r"[^\w&'’-]+", " ", texte.lower()).split())


class Annuaire:
    def __init__(self, clients):
        self.par_id = {c["id"]: c for c in clients}
        self.par_email = {}
        for n, r in C.lire_csv(C.F["cli_idf"]):
            if r["email"]:
                self.par_email.setdefault(r["email"].lower(), r["id_client"])
        self.par_nom = {}
        for c in clients:
            self.par_nom.setdefault(normal(c["nom"]), set()).add(c["id"])
        self.longueur = max(len(k.split()) for k in self.par_nom)
        self.par_slug = {}
        for c in clients:
            self.par_slug.setdefault(slug(c["nom"]), set()).add(c["id"])

    def par_domaine(self, adresse, minimum=12):
        d = slug(adresse.split("@")[-1].rsplit(".", 1)[0])
        ids = self.par_slug.get(d) or (
            {i for k, v in self.par_slug.items() if k.startswith(d) for i in v} if len(d) >= minimum else set())
        return next(iter(ids)) if len(ids) == 1 else None

    def par_texte(self, texte):
        mots = normal(texte).split()
        for n in range(min(self.longueur, len(mots)), 0, -1):
            trouves = set()
            for i in range(len(mots) - n + 1):
                trouves |= self.par_nom.get(" ".join(mots[i:i + n]), set())
            if len(trouves) == 1:
                return trouves.pop()
            if trouves:
                return None
        return None


class Salaries:
    def __init__(self, chemin=EQ.SALARIES, agences=None):
        self.lignes = [r for _, r in C.lire_csv(chemin)]
        self.agences = agences or C.AGENCES
        self.site = {r["matricule"]: self.agences[r["site"]] for r in self.lignes}
        self.par_email = {r["email"].lower(): r["matricule"] for r in self.lignes if r["email"]}

    def actifs(self):
        return [r for r in self.lignes if not r["date_sortie"]]

    def postes(self, omis=()):
        compte = {}
        for r in self.actifs():
            if r["poste"] in omis:
                continue
            cle = (r["poste"], r["service"], r["site"])
            compte[cle] = compte.get(cle, 0) + 1
        return [dict(poste=p, service=s, site=self.agences[site], effectif=n)
                for (p, s, site), n in sorted(compte.items(), key=lambda x: (x[0][1], x[0][0], x[0][2]))]


def ids_cites(texte, motifs):
    out = []
    for m in motifs.values():
        for i in re.findall(m, texte):
            if i not in out:
                out.append(i)
    return out


def correspond(regle, ev):
    if regle.get("source") and regle["source"] != ev["source"]:
        return False
    if regle.get("boite") and not any(ev.get("boite", "").startswith(b) for b in regle["boite"]):
        return False
    if regle.get("canal") and ev.get("canal") not in regle["canal"]:
        return False
    if regle.get("file") and ev.get("file") not in regle["file"]:
        return False
    texte = ev["texte"].lower()
    if regle.get("texte") and not any(re.search(m, texte, re.M) for m in regle["texte"]):
        return False
    return True


def classer(ev, playbook):
    for t in playbook["types"]:
        if any(correspond(r, ev) for r in t["regles"]):
            return t["id"]
    raise ValueError(f"aucun type pour {ev['id']}")


def postes_par_type(playbook):
    out = {}
    for t in playbook["types"]:
        out[t["id"]] = {}
        for site in ("Paris", "Lyon"):
            p = t.get("poste", {}).get(site)
            if p is None and t.get("regle_equipe"):
                p = EQ.poste_de(t["regle_equipe"], site)
            if p is None:
                raise KeyError(f"type {t['id']} sans poste pour {site}")
            out[t["id"]][site] = p
    return out


def equipes_par_type(playbook, salaries):
    service = {r["poste"]: r["service"] for r in salaries.actifs()}
    postes = postes_par_type(playbook)
    out = {}
    for t in playbook["types"]:
        out[t["id"]] = {site: EQ.equipe_de(t["regle_equipe"]) if t.get("regle_equipe") else service[p]
                        for site, p in postes[t["id"]].items()}
    return out


def mails(playbook, annuaire):
    interne = playbook["domaine_interne"]
    lus = C.courriels("")
    sortants = {}
    for m in lus:
        if m["de"].lower().endswith(interne):
            sortants.setdefault(m["thread"], []).append(m["date"])
    out = []
    for m in lus:
        if m["de"].lower().endswith(interne):
            continue
        texte = f"{m['objet']}\n{m['corps'].strip()}"
        client = annuaire.par_email.get(m["de"].lower()) or annuaire.par_domaine(m["de"]) \
            or annuaire.par_texte(m["objet"]) or annuaire.par_texte(m["corps"])
        out.append(dict(
            id=m["id"], source="mail", date=m["date"], fil=m["thread"], boite=m["boite"], de=m["de"],
            objet=m["objet"], texte=texte, client_id=client,
            repondu=any(d >= m["date"] for d in sortants.get(m["thread"], [])),
            fichier=C.rel(C.F["courriels"]), ligne=m["ligne"]))
    return out


def teams(annuaire):
    lus = []
    with open(TEAMS, encoding="utf-8") as f:
        for n, l in enumerate(f, start=1):
            m = json.loads(l)
            m["ligne"] = n
            lus.append(m)
    reponses = {}
    for m in lus:
        if m["reponse_a"]:
            reponses.setdefault(m["reponse_a"], []).append(m)
    return [dict(id=m["id"], source="teams", date=m["date"], fil=m["id"], canal=m["canal"], auteur=m["auteur"],
                 texte=m["texte"], client_id=annuaire.par_texte(m["texte"]), repondu=m["id"] in reponses,
                 reponses=[dict(id=r["id"], date=r["date"], auteur=r["auteur"], texte=r["texte"])
                           for r in reponses.get(m["id"], [])],
                 fichier=C.rel(TEAMS), ligne=m["ligne"])
            for m in lus if not m["reponse_a"]]


def appels():
    out = []
    for n, r in C.lire_csv(APPELS):
        date = datetime.strptime(r["date_heure"], "%Y-%m-%d %H:%M:%S").isoformat()
        texte = " · ".join(x for x in (f"Appel {r['file']}", r["motif"], r["note"]) if x)
        out.append(dict(id=f"APP-{n:06d}", source="appel", date=date, fil=r["numero_appelant"], file=r["file"],
                        numero=r["numero_appelant"], texte=texte, client_id=r["client_ref"] or None,
                        repondu=r["decroche"] == "oui", fichier=C.rel(APPELS), ligne=n))
    return out


def site_de(ev, annuaire, salaries, factures, devis):
    if ev.get("boite", "").startswith("sav-lyon@") or ev.get("canal") in ("#dispatch-lyon", "#lyon") \
            or ev.get("file") == "SAV Lyon":
        return "Lyon"
    for i in ev["ids_cites"]:
        if i in factures:
            return factures[i]["site"]
        if i in devis:
            return devis[i]["site"]
    if ev["client_id"] in annuaire.par_id:
        return annuaire.par_id[ev["client_id"]]["site"]
    if ev["source"] == "teams" and ev["auteur"] in salaries.site:
        return salaries.site[ev["auteur"]]
    return "Paris"


def ingerer(playbook, annuaire, salaries, factures, devis):
    postes = postes_par_type(playbook)
    equipes = equipes_par_type(playbook, salaries)
    evs = mails(playbook, annuaire) + teams(annuaire) + appels()
    for ev in evs:
        ev["ids_cites"] = ids_cites(ev["texte"], playbook["ids"])
        if not ev["client_id"]:
            ev["client_id"] = next((x["client"] for i in ev["ids_cites"]
                                    for x in (factures.get(i), devis.get(i)) if x and x["client"]), None)
        ev["site"] = site_de(ev, annuaire, salaries, factures, devis)
        ev["type_regle"] = classer(ev, playbook)
        ev["poste"] = postes[ev["type_regle"]][ev["site"]]
        ev["equipe"] = equipes[ev["type_regle"]][ev["site"]]
    evs.sort(key=lambda e: (e["date"], e["id"]))
    return evs


def stock(evs, jours, ref=REF):
    debut = (ref - timedelta(days=jours)).isoformat()
    fin = ref.isoformat()
    dernier = {}
    for ev in evs:
        if ev["source"] == "mail":
            dernier[ev["fil"]] = max(dernier.get(ev["fil"], ev["date"]), ev["date"])
    return [ev for ev in evs if not ev["repondu"] and debut <= ev["date"] < fin
            and (ev["source"] != "mail" or ev["date"] == dernier[ev["fil"]])]
