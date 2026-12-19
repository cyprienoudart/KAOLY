"""Search the passage index built by construire.py (SQLite FTS5, BM25).

    python3 data/index/chercher.py "texte" [--client CLI-…] [--depuis AAAA-MM-JJ] [--jusqua AAAA-MM-JJ]
                                          [--sources mail,facture] [--limite 10] [--budget 2000]

Returns the best passages, each with its source file, line and id, until the token budget is spent.
Passages are never cut: one that would overflow the budget is left out.
"""
import argparse
import json
import re
import sqlite3
import sys
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import construire  # noqa: E402

MOT = re.compile(r"\w{2,}")
POIDS_IDS = 5.0


def requete(texte):
    """FTS5 query: every id cited as an exact phrase, every other word as an alternative."""
    ids = construire.ids_cites(texte)
    reste = construire.ID_CITE.sub(" ", texte)
    termes = ['"' + " ".join(MOT.findall(i)) + '"' for i in ids]
    termes += ['"' + m + '"' for m in dict.fromkeys(m.lower() for m in MOT.findall(reste))]
    return " OR ".join(termes)


def _borne(valeur):
    if valeur is None:
        return None, None
    if isinstance(valeur, datetime):
        return "date", valeur.isoformat()
    if isinstance(valeur, date):
        return "jour", valeur.isoformat()
    valeur = str(valeur)
    return ("jour" if len(valeur) == 10 else "date"), valeur


def chercher(texte, client_id=None, depuis=None, jusqua=None, sources=None, limite=10, budget_tokens=None,
             base=construire.BASE):
    """Best passages for `texte`, filtered by customer (duplicate accounts merged), by date (inclusive,
    a day or a moment; undated reference documents always pass) and by source, at most `limite` of them
    and at most `budget_tokens` tokens together."""
    expression = requete(texte)
    if not expression:
        return []
    conditions, valeurs = ["recherche MATCH ?"], [expression]
    if client_id:
        conditions.append("p.client_id = ?")
        valeurs.append(construire.C.canonique(client_id))
    for borne, operateur in ((depuis, ">="), (jusqua, "<=")):
        genre, valeur = _borne(borne)
        if genre:
            colonne = "substr(p.date, 1, 10)" if genre == "jour" else "p.date"
            conditions.append(f"(p.date IS NULL OR {colonne} {operateur} ?)")
            valeurs.append(valeur)
    if sources:
        conditions.append(f"p.source IN ({', '.join('?' for _ in sources)})")
        valeurs.extend(sources)
    colonnes = ", ".join(f"p.{c}" for c in construire.COLONNES)
    sql = (f"SELECT {colonnes}, bm25(recherche, 1.0, {POIDS_IDS}) AS score FROM recherche "
           f"JOIN passages p ON p.rowid = recherche.rowid WHERE {' AND '.join(conditions)} ORDER BY score")
    connexion = sqlite3.connect(f"file:{Path(base)}?mode=ro", uri=True)
    connexion.row_factory = sqlite3.Row
    out, depense = [], 0
    try:
        for ligne in connexion.execute(sql, valeurs):
            if len(out) >= limite:
                break
            p = dict(ligne)
            if budget_tokens is not None and depense + p["tokens"] > budget_tokens:
                continue
            p["ids"] = p["ids"].split()
            depense += p["tokens"]
            out.append(p)
    finally:
        connexion.close()
    return out


def main():
    lecteur = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    lecteur.add_argument("texte")
    lecteur.add_argument("--client")
    lecteur.add_argument("--depuis")
    lecteur.add_argument("--jusqua")
    lecteur.add_argument("--sources", type=lambda s: s.split(","))
    lecteur.add_argument("--limite", type=int, default=10)
    lecteur.add_argument("--budget", type=int)
    a = lecteur.parse_args()
    resultats = chercher(a.texte, a.client, a.depuis, a.jusqua, a.sources, a.limite, a.budget)
    json.dump(resultats, sys.stdout, ensure_ascii=False, indent=1)
    print(f"\n{len(resultats)} passages · {sum(p['tokens'] for p in resultats)} tokens", file=sys.stderr)


if __name__ == "__main__":
    main()
