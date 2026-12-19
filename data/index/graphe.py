"""Company graph over the Brévane exports: python3 data/index/graphe.py [CLI-…]

Nodes are the things the company deals with (site, customer, equipment, contract, visit, invoice,
quote, mail, call, employee); edges are typed links between two of them. Every node and every edge
carries its proof: the file and line of the source row that states it, the same provenance as the
passages of the search index. Rows are read through data/recette/charge.py, customer ids through its
merge of duplicate accounts.

The tables `noeuds` and `aretes` live in data/out/index/brevane.db next to the passages, rewritten as
a whole on each run through a copy renamed in place. An edge whose target is not a known node is an
orphan: it is kept, and counted by site. A few customers' neighbourhoods are exported as JSON to
data/out/graphe/<customer>.json.
"""
import json
import os
import shutil
import sqlite3
import sys
import time
from collections import Counter, namedtuple
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import construire as I  # noqa: E402

C = I.C
EXPORTS = C.RACINE / "data" / "out" / "graphe"
DEMO = ("CLI-15472", "CLI-14679", "CLI-18427", "411LY1096", "411LY2230")

Noeud = namedtuple("Noeud", "id type libelle site fichier ligne")
Arete = namedtuple("Arete", "source type cible site fichier ligne")

SCHEMA = """
DROP TABLE IF EXISTS noeuds;
DROP TABLE IF EXISTS aretes;
CREATE TABLE noeuds (id TEXT PRIMARY KEY, type TEXT NOT NULL, libelle TEXT, site TEXT,
    fichier TEXT NOT NULL, ligne INTEGER NOT NULL, ingere_le TEXT NOT NULL);
CREATE TABLE aretes (source TEXT NOT NULL, type TEXT NOT NULL, cible TEXT NOT NULL, site TEXT,
    fichier TEXT NOT NULL, ligne INTEGER NOT NULL, ingere_le TEXT NOT NULL);
CREATE INDEX aretes_source ON aretes (source);
CREATE INDEX aretes_cible ON aretes (cible);
"""


class Graphe:
    def __init__(self):
        self.noeuds, self.aretes, self.manques = {}, [], Counter()

    def noeud(self, ident, genre, libelle, site, fichier, ligne):
        if ident in self.noeuds:
            raise ValueError(f"id {ident} déjà pris par un {self.noeuds[ident].type}, {fichier} ligne {ligne}")
        self.noeuds[ident] = Noeud(ident, genre, libelle, site, fichier, ligne)

    def lien(self, source, genre, cible, site, fichier, ligne, attendu=False):
        """An edge from source to cible; an `attendu` one whose end is missing is counted as an orphan."""
        if source and cible:
            self.aretes.append(Arete(source, genre, cible, site, fichier, ligne))
        elif attendu:
            self.manques[(genre, site)] += 1

    def orphelines(self):
        """Expected edges with an end missing or not a known node, counted by (edge type, site)."""
        hors = Counter((a.type, a.site) for a in self.aretes
                       if a.cible not in self.noeuds or a.source not in self.noeuds)
        return hors + self.manques

    def comptes(self):
        return Counter(n.type for n in self.noeuds.values()), Counter(a.type for a in self.aretes)


def construire_graphe():
    g, ctx = Graphe(), I.Contexte()
    for c in C.clients():
        if c["site"] not in g.noeuds:
            g.noeud(c["site"], "site", c["site"], c["site"], c["fichier"], c["ligne"])
        g.noeud(c["id"], "client", c["nom"], c["site"], c["fichier"], c["ligne"])
        g.lien(c["id"], "situe_a", c["site"], c["site"], c["fichier"], c["ligne"])
    for s in C.salaries():
        g.noeud(s["matricule"], "salarie", f"{s['prenom']} {s['nom']} ({s['poste']})", s["site"], s["fichier"], s["ligne"])
    for c in C.contrats():
        g.noeud(c["id"], "contrat", c["formule"], c["site"], c["fichier"], c["ligne"])
        g.lien(c["client"], "signe", c["id"], c["site"], c["fichier"], c["ligne"])
    for e in C.parc().values():
        site = ctx.site.get(e["client"])
        g.noeud(e["id"], "equipement", e["marque"], site, e["fichier"], e["ligne"])
        g.lien(e["client"], "possede", e["id"], site, e["fichier"], e["ligne"])
        g.lien(e["id"], "couvert_par", e["contrat"], site, e["fichier"], e["ligne"])
    for v in C.interventions():
        g.noeud(v["id"], "intervention", v["type"], v["site"], v["fichier"], v["ligne"])
        g.lien(v["client"], "demande", v["id"], v["site"], v["fichier"], v["ligne"])
        g.lien(v["id"], "sur", v["equipement"], v["site"], v["fichier"], v["ligne"], attendu=True)
        g.lien(v["technicien"], "traite", v["id"], v["site"], v["fichier"], v["ligne"])
    for f in C.factures():
        g.noeud(f["numero"], "facture", f["nature"], f["site"], f["fichier"], f["ligne"])
        g.lien(f["numero"], "adressee_a", f["client"], f["site"], f["fichier"], f["ligne"], attendu=True)
        g.lien(f["numero"], "de", f["ref"], f["site"], f["fichier"], f["ligne"])
        g.lien(f["numero"], "sous", f["contrat"], f["site"], f["fichier"], f["ligne"])
    for d in C.devis():
        g.noeud(d["id"], "devis", d["objet"], d["site"], d["fichier"], d["ligne"])
        g.lien(d["client"], "demande", d["id"], d["site"], d["fichier"], d["ligne"])
        g.lien(d["id"], "suite_a", d["intervention"], d["site"], d["fichier"], d["ligne"])
    chemin = C.rel(C.F["courriels"])
    for n, m in C.lire(C.F["courriels"]):
        ids = I.ids_cites(m["objet"], m["corps"], ", ".join(m["pieces_jointes"]))
        client = ctx.client(emails=(m["de"], m["a"]), ids=ids)
        site = "Lyon" if "lyon" in m["boite"] else ctx.site.get(client)
        g.noeud(m["id"], "mail", m["objet"], site, chemin, n)
        g.lien(m["id"], "echange_avec", client, site, chemin, n)
        for i in ids:
            g.lien(m["id"], "cite", C.canonique(i) if I.CLIENT_CITE.match(i) else i, site, chemin, n)
    chemin = C.rel(C.F["appels"])
    for n, r in C.lire(C.F["appels"]):
        ident, ids = f"APPEL-{n}", I.ids_cites(r["client_ref"], r["note"])
        client = ctx.client(r["client_ref"], ids=ids)
        site = "Lyon" if "Lyon" in r["file"] else "Paris" if "IDF" in r["file"] else ctx.site.get(client)
        g.noeud(ident, "appel", r["motif"] or r["file"], site, chemin, n)
        g.lien(client, "appelle", ident, site, chemin, n)
    return g


def ecrire(g, destination=I.BASE, maintenant=None):
    """Rewrite the tables noeuds and aretes of the base at `destination`, through a copy renamed in place."""
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    maintenant = maintenant or datetime.now().isoformat(timespec="seconds")
    provisoire = destination.with_name(f"{destination.name}.{os.getpid()}.graphe.tmp")
    provisoire.unlink(missing_ok=True)
    if destination.exists():
        shutil.copyfile(destination, provisoire)
    base = sqlite3.connect(provisoire)
    try:
        base.executescript(SCHEMA)
        base.executemany("INSERT INTO noeuds VALUES (?, ?, ?, ?, ?, ?, ?)", [(*n, maintenant) for n in g.noeuds.values()])
        base.executemany("INSERT INTO aretes VALUES (?, ?, ?, ?, ?, ?, ?)", [(*a, maintenant) for a in g.aretes])
        base.commit()
    finally:
        base.close()
    os.replace(provisoire, destination)


def voisins(base, ident, profondeur=1, types=None):
    """Subgraph around `ident` up to `profondeur` hops, following only edges whose type is in `types`
    (all when None): its nodes, and its edges each with the file and line that prove it."""
    filtre = "" if types is None else f" AND type IN ({', '.join('?' * len(types))})"
    params = () if types is None else tuple(types)
    vus, frontiere, aretes = {ident}, {ident}, {}
    for _ in range(profondeur):
        suivante = set()
        for courant in frontiere:
            for a in base.execute(f"SELECT source, type, cible, site, fichier, ligne FROM aretes "
                                  f"WHERE (source = ? OR cible = ?){filtre}", (courant, courant, *params)):
                aretes[a] = Arete(*a)
                autre = a[2] if a[0] == courant else a[0]
                if autre not in vus:
                    vus.add(autre)
                    suivante.add(autre)
        frontiere = suivante
    noeuds = {}
    for i in vus:
        ligne = base.execute("SELECT id, type, libelle, site, fichier, ligne FROM noeuds WHERE id = ?", (i,)).fetchone()
        noeuds[i] = Noeud(*ligne)._asdict() if ligne else dict(id=i, type="inconnu")
    return dict(centre=ident, profondeur=profondeur, types=types,
                noeuds=sorted(noeuds.values(), key=lambda n: (n["type"], n["id"])),
                aretes=sorted((a._asdict() for a in aretes.values()), key=lambda a: (a["type"], a["source"], a["cible"])))


def exporter(base, clients, dossier=EXPORTS):
    dossier.mkdir(parents=True, exist_ok=True)
    for client in clients:
        sous_graphe = voisins(base, client, profondeur=2,
                              types=("possede", "couvert_par", "signe", "demande", "sur", "traite",
                                     "adressee_a", "de", "sous", "suite_a", "echange_avec", "appelle"))
        provisoire = dossier / f".{client}.json.tmp"
        provisoire.write_text(json.dumps(sous_graphe, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        os.replace(provisoire, dossier / f"{client}.json")


def main(clients):
    debut = time.monotonic()
    g = construire_graphe()
    ecrire(g)
    with sqlite3.connect(I.BASE) as base:
        exporter(base, clients)
    noeuds, aretes = g.comptes()
    print("noeuds :", dict(sorted(noeuds.items())), "·", sum(noeuds.values()))
    print("aretes :", dict(sorted(aretes.items())), "·", sum(aretes.values()))
    print("orphelines :", {f"{t} {s or 'site inconnu'}": n for (t, s), n in sorted(g.orphelines().items(), key=str)})
    print(f"{time.monotonic() - debut:.1f} s · {C.rel(I.BASE)} · {', '.join(clients)} -> {C.rel(EXPORTS)}")


if __name__ == "__main__":
    main(sys.argv[1:] or list(DEMO))
