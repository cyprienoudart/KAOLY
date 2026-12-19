"""The brain's context: system prompt, tone examples by mailbox and type, customer history by key.

cerveau.md is the only source of the system prompt; the company documents and interviews are appended
whole, in French. Every input is read through data/recette/charge.py.
"""
import hashlib
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402

CERVEAU = Path(__file__).resolve().with_name("cerveau.md")
DOSSIERS = {"documents": "Documents de l'entreprise", "entretiens": "Entretiens des salariés"}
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


def sources():
    return {d: C.textes(d) for d in DOSSIERS}


def prompt_systeme(textes=None):
    textes = textes or sources()
    parties = [CERVEAU.read_text(encoding="utf-8").rstrip()]
    for dossier, titre in DOSSIERS.items():
        parties.append(f"## {titre}")
        parties += [f"### {t['nom']}\n\n{t['texte'].strip()}" for t in textes[dossier]]
    return "\n\n".join(parties) + "\n"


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


def construire():
    textes = sources()
    prompt = prompt_systeme(textes)
    ex = exemples()
    empreinte = hashlib.sha256(json.dumps([prompt, ex], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    return dict(
        commande="python3 data/cerveau/build.py", hash=empreinte[:16],
        sources=[dict(nom=t["nom"], fichier=t["fichier"]) for d in DOSSIERS for t in textes[d]],
        caracteres=len(prompt), tokens_estimes=round(len(prompt) / CARACTERES_PAR_TOKEN), prompt_systeme=prompt, exemples=ex)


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
