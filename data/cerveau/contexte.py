"""The brain's context, assembled per task under a token budget.

cerveau.md is the only source of the role and the rules. For each task, the playbook table
(data/moteur/playbook.json, key "cerveau") names the documents that matter, in order, and the mailbox
and type of the tone examples. Documents are added while the budget allows; a budget of None gives the
complete context. Interviews go only to the tasks that allow them. Every input is read through
data/recette/charge.py; selection is by key, never by similarity.
"""
import hashlib
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402

CERVEAU = Path(__file__).resolve().with_name("cerveau.md")
PLAYBOOK = C.RACINE / "data" / "moteur" / "playbook.json"
TITRES = {"documents": "DOCUMENTS DE L'ENTREPRISE", "entretiens": "ENTRETIENS DES SALARIÉS"}
EXEMPLES_PAR_TYPE = 3
CARACTERES_PAR_TOKEN = 3.0
TYPES_SORTANTS = [
    ("contrats@brevane-fc.fr", "renouvellement", r"^Renouvellement de votre contrat "),
    ("devis@brevane-fc.fr", "proposition", r"^Devis DV"),
    ("compta@brevane-fc.fr", "relance", r"^(Relance facture |\d+e relance — facture )"),
    ("compta@brevane-fc.fr", "derniere_relance", r"^Dernière relance avant mise en demeure — "),
    ("compta@brevane-fc.fr", "mise_en_demeure", r"^Mise en demeure — "),
    ("sav@brevane-fc.fr", "accuse", r"^RE: demande d'intervention$"),
    ("sav-lyon@brevane-fc.fr", "accuse", r"^RE: demande d'intervention$"),
]


def tokens(texte):
    return math.ceil(len(texte) / CARACTERES_PAR_TOKEN)


def table():
    with open(PLAYBOOK, encoding="utf-8") as f:
        return json.load(f)["cerveau"]


def type_sortant(m):
    for boite, nom, motif in TYPES_SORTANTS:
        if m["de"] == boite and re.match(motif, m["objet"]):
            return boite, nom
    return None


def exemples(courriels=None):
    """{boite: {type: [the most recent real outgoing mails of that type]}}, each with its id."""
    par_type = defaultdict(list)
    for m in courriels if courriels is not None else C.courriels(""):
        cle = type_sortant(m)
        if cle:
            par_type[cle].append(m)
    out = {}
    for boite, nom, _ in TYPES_SORTANTS:
        recents = sorted(par_type[(boite, nom)], key=lambda m: (m["date"], m["id"]))[-EXEMPLES_PAR_TYPE:]
        out.setdefault(boite, {})[nom] = [
            dict(id=m["id"], date=m["date"], objet=m["objet"], corps=m["corps"],
                 fichier=C.rel(C.F["courriels"]), ligne=m["ligne"]) for m in recents]
    return out


class Cerveau:
    def __init__(self, taches=None, textes=None, ex=None):
        t = taches or table()
        self.budget = t["budget_tokens"]
        self.reserve = t["reserve_dossier_tokens"]
        self.taches = t["taches"]
        self.textes = textes or {d: {x["nom"]: x for x in C.textes(d)} for d in TITRES}
        self.exemples = ex if ex is not None else exemples()
        self.cerveau = CERVEAU.read_text(encoding="utf-8").rstrip()

    def candidats(self, tache, complet):
        spec = self.taches[tache]
        docs = [f"{n}.md" for n in spec["documents"]]
        if complet:
            docs += [n for n in self.textes["documents"] if n not in docs]
        out = [("documents", n) for n in docs]
        if spec.get("entretiens"):
            out += [("entretiens", n) for n in self.textes["entretiens"]]
        return out

    def bloc_exemples(self, tache):
        cle = self.taches[tache].get("exemples")
        if not cle:
            return "", []
        mails = self.exemples[cle[0]][cle[1]]
        texte = "## EXEMPLES\n\n" + "\n\n".join(f"### {m['id']} · {m['objet']}\n\n{m['corps'].strip()}" for m in mails)
        return texte, [m["id"] for m in mails]

    def systeme(self, tache, budget, reserve=0):
        """System prompt of a task: cerveau.md, its documents within budget - reserve, its tone examples."""
        bloc, ids = self.bloc_exemples(tache)
        parties, retenus, ecartes = [self.cerveau], [], []
        pris = tokens(self.cerveau) + tokens(bloc) + reserve
        dossier_courant = None
        for dossier, nom in self.candidats(tache, budget is None):
            x = self.textes[dossier][nom]
            partie = f"### {nom}\n\n{x['texte'].strip()}"
            entete = f"## {TITRES[dossier]}" if dossier != dossier_courant else None
            cout = tokens(partie) + (tokens(entete) if entete else 0)
            if budget is not None and pris + cout > budget:
                ecartes.append(x["fichier"])
                continue
            if entete:
                parties.append(entete)
                dossier_courant = dossier
            parties.append(partie)
            retenus.append(x["fichier"])
            pris += cout
        if bloc:
            parties.append(bloc)
        texte = "\n\n".join(parties) + "\n"
        return dict(tache=tache, texte=texte, tokens=tokens(texte), sources=retenus, ecartes=ecartes, exemples=ids)

    def assembler(self, tache, consigne, dossier, budget):
        """System prompt and user message of one call; one code path for the batch and the live engine."""
        entree = (f"TÂCHE : {consigne}\n\nDOSSIER (seule source des chiffres) :\n"
                  f"{json.dumps(dossier, ensure_ascii=False, indent=1, default=C.iso)}\n")
        s = self.systeme(tache, budget, reserve=tokens(entree))
        return dict(s, entree=entree, tokens=s["tokens"] + tokens(entree))


def construire():
    cv = Cerveau()
    systemes = {t: cv.systeme(t, cv.budget, cv.reserve) for t in cv.taches}
    complet = cv.systeme("synthese_direction", None)
    corps = dict(budget_tokens=cv.budget, reserve_dossier_tokens=cv.reserve, taches=systemes,
                 complet=dict(tokens=complet["tokens"], sources=complet["sources"]))
    empreinte = hashlib.sha256(json.dumps(corps, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]
    return dict(commande="python3 data/cerveau/build.py", hash=empreinte, **corps)


def sans_brut(r):
    return {k: v for k, v in r.items() if k != "champs"}


class Historique:
    """A customer's past with Brévane, found by key: CRM email or customer id, never by similarity."""

    def __init__(self):
        self.clients = {c["id"]: c for c in C.clients()}
        self.par_email = {e: c["id"] for c in self.clients.values() for e in c["emails"]}
        self.mails = defaultdict(list)
        for m in C.courriels(""):
            for adresse in {m["de"].strip().lower(), m["a"].strip().lower()}:
                if adresse in self.par_email:
                    self.mails[self.par_email[adresse]].append(m)
        self.faits = {nom: defaultdict(list) for nom in ("contrats", "interventions", "factures", "devis", "appels")}
        for nom, lignes in (("contrats", C.contrats()), ("interventions", C.interventions()),
                            ("factures", C.factures()), ("devis", C.devis()), ("appels", C.appels())):
            for r in lignes:
                if r["client"]:
                    self.faits[nom][r["client"]].append(sans_brut(r))

    def client(self, cle):
        """Customer id from a customer id, one of its merged ids, or a CRM email."""
        cle = cle.strip()
        if "@" in cle:
            return self.par_email.get(cle.lower())
        cid = C.canonique(cle)
        return cid if cid in self.clients else None

    def de(self, cle):
        cid = self.client(cle)
        if cid is None:
            return None
        c = self.clients[cid]
        return dict(client=dict(id=cid, nom=c["nom"], site=c["site"], ville=c["ville"], emails=c["emails"],
                                fichier=c["fichier"], ligne=c["ligne"]),
                    mails=[dict(id=m["id"], fil=m["thread"], date=m["date"], boite=m["boite"], de=m["de"], a=m["a"],
                                objet=m["objet"], corps=m["corps"], fichier=C.rel(C.F["courriels"]),
                                ligne=m["ligne"]) for m in sorted(self.mails[cid], key=lambda m: m["date"])],
                    **{nom: self.faits[nom][cid] for nom in self.faits})
