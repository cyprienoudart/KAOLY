"""Full-text search index over every Brévane export: python3 data/index/construire.py

One passage per mail, Teams message, call, intervention report, quote line, invoice line, and per
section of a document or interview. A passage keeps the exact text of its source line (raw cells,
numbers untouched) and its provenance: file, line, stable id, sender, kind of information, date of
the event, date of ingestion and hash of its content. Rows are read through data/recette/charge.py;
customer ids go through its merge of duplicate accounts.

The base is SQLite with an FTS5 table ranked by BM25 (standard library only), in
data/out/index/brevane.db, ignored by git. A rebuild is incremental: a passage whose hash did not
change is left untouched, a new one is added, a changed one updated, a vanished one removed, and the
run is logged file by file in the table `ingestions`. A passage is dated by the moment its whole
content was known (the latest event its line records), so a search bounded by a date shows no later fact.
"""
import hashlib
import json
import math
import os
import re
import shutil
import sqlite3
import sys
import time
from collections import namedtuple
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402

BASE = C.RACINE / "data" / "out" / "index" / "brevane.db"
DOCUMENTS = (C.BRUT / "documents", C.BRUT / "entretiens")
TOKENS_MAX_SECTION = 400

ID_CITE = re.compile(r"\b(?:FA\d{4}-\d{6}|LY-F\d{4}-\d{5}|DV\d{2}-\d{5}|DLY-\d{6}|CT-(?:IDF|LY)-\d{4}"
                     r"|EQ-\d+|GAR-\d{5}|INT-IDF-\d{4}-\d{5}|LY\d{2}-\d{4}|CLI-\d+|411LY\d+)\b")
CLIENT_CITE = re.compile(r"^(?:CLI-\d+|411LY\d+)$")

CONTENU = ("id", "source", "type", "fichier", "ligne", "fin", "date", "evenement_le", "site", "client_id", "emetteur",
           "ids", "boite", "canal", "tokens", "texte")
COLONNES = CONTENU + ("hash", "ingere_le")
DOUBLON_EXACT = "ligne en double exact"

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS passages (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, type TEXT, fichier TEXT NOT NULL, ligne INTEGER NOT NULL,
    fin INTEGER NOT NULL, date TEXT, evenement_le TEXT, site TEXT, client_id TEXT, emetteur TEXT, ids TEXT NOT NULL,
    boite TEXT, canal TEXT, tokens INTEGER NOT NULL, texte TEXT NOT NULL, hash TEXT NOT NULL,
    ingere_le TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS passages_client ON passages (client_id);
CREATE INDEX IF NOT EXISTS passages_fichier ON passages (fichier);
CREATE VIRTUAL TABLE IF NOT EXISTS recherche USING fts5(texte, ids, content = 'passages',
    content_rowid = 'rowid', tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS ingestions (
    date TEXT NOT NULL, fichier TEXT NOT NULL, lues INTEGER NOT NULL, ajoutees INTEGER NOT NULL,
    modifiees INTEGER NOT NULL, retirees INTEGER NOT NULL, rejetees INTEGER NOT NULL, raisons TEXT NOT NULL);
"""

Lot = namedtuple("Lot", "fichier lues rejets passages")
Bilan = namedtuple("Bilan", "fichier lues ajoutees modifiees retirees rejetees raisons")


def tokens(texte):
    """Upper estimate of the tokens of a French text (3 characters per token)."""
    return math.ceil(len(texte) / 3)


def ids_cites(*textes):
    return list(dict.fromkeys(m for t in textes for m in ID_CITE.findall(t or "")))


def _jour(texte):
    return C.date_fr(texte) if texte and texte.strip() else None


def _iso(valeur):
    return valeur.isoformat() if isinstance(valeur, (date, datetime)) else None


def _plus_tard(*dates):
    connues = [d for d in dates if d is not None]
    return max(connues) if connues else None


def en_phrase(titre, ligne):
    """A CSV row as one sentence: its non-empty cells, raw, in file order."""
    return titre + " — " + " ; ".join(f"{k} : {v.strip()}" for k, v in ligne.items() if v.strip()) + "."


def empreinte(p):
    return hashlib.sha256(json.dumps([p[c] for c in CONTENU], ensure_ascii=False).encode()).hexdigest()


class Contexte:
    """What a row alone does not say: the customer of a passage (its own column, else the CRM email it
    was sent from or to, else the customer of the first id it cites) and the staff id of a visit."""

    def __init__(self):
        self.site = {c["id"]: c["site"] for c in C.clients()}
        self.par_email = {e: c["id"] for c in C.clients() for e in c["emails"]}
        self.par_piece, self.technicien = {}, {}
        for f in C.factures():
            self.par_piece[f["numero"]] = f["client"]
        for d in C.devis():
            self.par_piece[d["id"]] = d["client"]
        for c in C.contrats():
            self.par_piece[c["id"]] = c["client"]
        for v in C.interventions():
            self.par_piece[v["id"]] = v["client"]
            self.technicien[v["id"]] = v["technicien"] or v["initiales"]
        for e in C.parc().values():
            self.par_piece[e["id"]] = e["client"]

    def client(self, colonne=None, emails=(), ids=()):
        if colonne:
            return C.canonique(colonne)
        for e in emails:
            if e and e.strip().lower() in self.par_email:
                return self.par_email[e.strip().lower()]
        for i in ids:
            client = C.canonique(i) if CLIENT_CITE.match(i) else self.par_piece.get(i)
            if client:
                return client
        return None


def passage(source, fichier, ligne, ident, texte, date_connue=None, site=None, client=None, ids=(),
            emetteur=None, type_info=None, boite=None, canal=None, fin=None, evenement=None):
    return dict(id=ident, source=source, type=type_info or source, fichier=fichier, ligne=ligne,
                fin=fin or ligne, date=_iso(date_connue), evenement_le=_iso(evenement or date_connue), site=site, client_id=client,
                emetteur=(emetteur or "").strip() or None, ids=" ".join(ids), boite=boite, canal=canal,
                tokens=tokens(texte), texte=texte)


def mails(ctx):
    chemin = C.F["courriels"]
    for n, m in C.lire(chemin):
        pj = ", ".join(m["pieces_jointes"])
        texte = (f"Mail {m['id']} (boîte {m['boite']}, fil {m['thread']}) du {m['date']}, de {m['de']} "
                 f"à {m['a']}. Objet : {m['objet']}\n{m['corps'].strip()}" + (f"\nPièces jointes : {pj}" if pj else ""))
        ids = ids_cites(m["objet"], m["corps"], pj)
        client = ctx.client(emails=(m["de"], m["a"]), ids=ids)
        site = "Lyon" if "lyon" in m["boite"] else ctx.site.get(client)
        yield passage("mail", C.rel(chemin), n, m["id"], texte, C.horodatage(m["date"]), site, client, ids,
                      emetteur=m["de"], type_info=m["boite"].split("@")[0], boite=m["boite"], canal=m["thread"])


def messages_teams(ctx):
    chemin = C.F["teams"]
    for n, m in C.lire(chemin):
        texte = (f"Teams {m['canal']} {m['id']} du {m['date']}, {m['auteur']}"
                 + (f" en réponse à {m['reponse_a']}" if m["reponse_a"] else "") + f" : {m['texte']}")
        ids = ids_cites(m["texte"])
        client = ctx.client(ids=ids)
        site = "Lyon" if "lyon" in m["canal"] else "Paris" if "idf" in m["canal"] else ctx.site.get(client)
        yield passage("teams", C.rel(chemin), n, m["id"], texte, C.horodatage(m["date"]), site, client, ids,
                      emetteur=m["auteur"], type_info=m["canal"], canal=m["canal"])


def appels(ctx):
    chemin = C.F["appels"]
    for n, r in C.lire(chemin):
        ident = f"APPEL-{n}"
        ids = ids_cites(r["client_ref"], r["note"])
        client = ctx.client(r["client_ref"], ids=ids)
        site = "Lyon" if "Lyon" in r["file"] else "Paris" if "IDF" in r["file"] else ctx.site.get(client)
        yield passage("appel", C.rel(chemin), n, ident, en_phrase(f"Appel {ident}", r), C.horodatage(r["date_heure"]),
                      site, client, ids, emetteur=r["numero_appelant"], type_info=r["motif"] or r["file"],
                      canal=r["file"])


def interventions(ctx):
    for chemin, site, cles in ((C.F["int_idf"], "Paris", ("intervention_id", "client_ref", "type", "canal",
                                                           ("debut_intervention", "date_demande"))),
                               (C.F["int_ly"], "Lyon", ("N° bon", "Code client", "Type", "Canal",
                                                        ("Date interv", "Date demande", "Saisi le")))):
        ident, client, genre, canal, dates = cles
        for n, r in C.lire(chemin):
            jours = [_jour(r[d]) for d in dates]
            yield passage("intervention", C.rel(chemin), n, r[ident], en_phrase(f"Intervention {r[ident]} ({site})", r),
                          _plus_tard(*jours), site, ctx.client(r[client]), ids_cites(*r.values()),
                          emetteur=ctx.technicien.get(r[ident]), type_info=r[genre], canal=r[canal],
                          evenement=jours[0] or jours[1])


def factures(ctx):
    for chemin, site, cles in ((C.F["fact_idf"], "Paris", ("numero", "client_ref", "nature", "date_facture", "date_reglement")),
                               (C.F["fact_ly"], "Lyon", ("N° pièce", "Code client", "Nature", "Date", "Réglée le"))):
        numero, client, nature, emise, reglee = cles
        for n, r in C.lire(chemin):
            client_id = ctx.client(r[client])
            yield passage("facture", C.rel(chemin), n, r[numero], en_phrase(f"Facture {r[numero]} ({site})", r),
                          _plus_tard(_jour(r[emise]), _jour(r[reglee])), site, client_id, ids_cites(*r.values()),
                          emetteur=client_id, type_info=r[nature].lower(), evenement=_jour(r[emise]))


def devis(ctx):
    chemin = C.F["devis"]
    for n, r in C.lire(chemin):
        site = C.AGENCES[r["agence"]]
        connue = _plus_tard(_jour(r["date_demande"]), _jour(r["date_envoi"]), _jour(r["date_reponse"]))
        yield passage("devis", C.rel(chemin), n, r["devis_id"], en_phrase(f"Devis {r['devis_id']} ({site})", r),
                      connue, site, ctx.client(r["client_ref"]), ids_cites(*r.values()),
                      emetteur=r["redige_par"], type_info=r["origine"], evenement=_jour(r["date_demande"]))


def date_document(chemin, lignes):
    """The date a document is known from: its name (YYYY-MM-DD, YYYY-MM, YYYY: first day), else the
    first dd/mm/yyyy of its text, else None (reference document, valid at any date)."""
    m = re.search(r"(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$", chemin.stem)
    if m:
        return date(int(m[1]), int(m[2] or 1), int(m[3] or 1))
    for ligne in lignes:
        d = re.search(r"\b\d{2}/\d{2}/\d{4}\b", ligne)
        if d:
            return C.date_fr(d[0])
    return None


def sections(lignes):
    """(first line, last line) of each section: cut at every heading, then into blocks of at most
    TOKENS_MAX_SECTION tokens at line boundaries. Line numbers are 1-based."""
    bornes, debut = [], None
    for i, ligne in enumerate(lignes, start=1):
        if ligne.startswith("#") and debut is not None:
            bornes.append((debut, i - 1))
            debut = None
        if debut is None:
            debut = i
    if debut is not None:
        bornes.append((debut, len(lignes)))
    out = []
    for debut, fin in bornes:
        bloc = debut
        for i in range(debut, fin + 1):
            if i > bloc and tokens("\n".join(lignes[bloc - 1:i])) > TOKENS_MAX_SECTION:
                out.append((bloc, i - 1))
                bloc = i
        out.append((bloc, fin))
    return [(a, b) for a, b in out if "\n".join(lignes[a - 1:b]).strip()]


def documents():
    for dossier in DOCUMENTS:
        source = "entretien" if dossier.name == "entretiens" else "document"
        for chemin in sorted(dossier.glob("*.md")):
            lignes = chemin.read_text(encoding="utf-8").splitlines()
            titre = next((l.lstrip("# ").strip() for l in lignes if l.startswith("# ")), chemin.stem)
            connue = date_document(chemin, lignes)
            site = "Lyon" if "lyon" in chemin.stem else "Paris" if "idf" in chemin.stem else None
            for debut, fin in sections(lignes):
                corps = "\n".join(lignes[debut - 1:fin]).strip()
                texte = f"{titre} ({chemin.name}, lignes {debut}-{fin})\n{corps}"
                yield passage(source, C.rel(chemin), debut, f"{chemin.stem}#{debut}", texte, connue, site,
                              None, ids_cites(corps), type_info=chemin.stem, fin=fin)


FICHIERS_LIGNES = ("courriels", "teams", "appels", "int_idf", "int_ly", "fact_idf", "fact_ly", "devis")


def lots():
    """Every source file with its rows read, its rows rejected by reason, and its passages."""
    ctx = Contexte()
    par_fichier = {}
    for producteur in (mails, messages_teams, appels, interventions, factures, devis):
        for p in producteur(ctx):
            par_fichier.setdefault(p["fichier"], []).append(p)
    out = []
    for cle in FICHIERS_LIGNES:
        lu = C.lecture(C.F[cle])
        out.append(Lot(C.rel(C.F[cle]), lu.lues, {DOUBLON_EXACT: lu.doublons} if lu.doublons else {},
                       par_fichier.get(C.rel(C.F[cle]), [])))
    docs = {}
    for p in documents():
        docs.setdefault(p["fichier"], []).append(p)
    out += [Lot(f, len(ps), {}, ps) for f, ps in docs.items()]
    return out


def _ecrire_fts(base, rowid, texte, ids, retirer=False):
    if retirer:
        base.execute("INSERT INTO recherche (recherche, rowid, texte, ids) VALUES ('delete', ?, ?, ?)",
                     (rowid, texte, ids))
    else:
        base.execute("INSERT INTO recherche (rowid, texte, ids) VALUES (?, ?, ?)", (rowid, texte, ids))


def ingerer(base, lot, maintenant):
    """Bring the passages of one file in line with `lot`, by hash. Returns its Bilan."""
    anciens = {i: (rowid, h, t, ids) for rowid, i, h, t, ids in base.execute(
        "SELECT rowid, id, hash, texte, ids FROM passages WHERE fichier = ?", (lot.fichier,))}
    rejets, vus = dict(lot.rejets), set()
    ajoutees = modifiees = 0
    placeholders = ", ".join("?" for _ in COLONNES)
    for p in lot.passages:
        if p["id"] in vus:
            rejets["id déjà vu dans le fichier"] = rejets.get("id déjà vu dans le fichier", 0) + 1
            continue
        vus.add(p["id"])
        h = empreinte(p)
        ancien = anciens.get(p["id"])
        if ancien and ancien[1] == h:
            continue
        valeurs = [p[c] for c in CONTENU] + [h, maintenant]
        if ancien:
            _ecrire_fts(base, ancien[0], ancien[2], ancien[3], retirer=True)
            base.execute(f"UPDATE passages SET ({', '.join(COLONNES)}) = ({placeholders}) WHERE rowid = ?",
                         valeurs + [ancien[0]])
            _ecrire_fts(base, ancien[0], p["texte"], p["ids"])
            modifiees += 1
        else:
            rowid = base.execute(f"INSERT INTO passages ({', '.join(COLONNES)}) VALUES ({placeholders})",
                                 valeurs).lastrowid
            _ecrire_fts(base, rowid, p["texte"], p["ids"])
            ajoutees += 1
    disparus = [v for i, v in anciens.items() if i not in vus]
    for rowid, _, texte, ids in disparus:
        _ecrire_fts(base, rowid, texte, ids, retirer=True)
        base.execute("DELETE FROM passages WHERE rowid = ?", (rowid,))
    bilan = Bilan(lot.fichier, lot.lues, ajoutees, modifiees, len(disparus), sum(rejets.values()), rejets)
    base.execute("INSERT INTO ingestions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                 (maintenant, *bilan[:-1], json.dumps(rejets, ensure_ascii=False, sort_keys=True)))
    return bilan


def construire(destination=BASE, sources=None, maintenant=None):
    """Update the base at `destination` from `sources` (default: lots() over the raw exports), through a
    copy renamed in place at the end. Files no longer among the sources lose their passages."""
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    maintenant = maintenant or datetime.now().isoformat(timespec="seconds")
    sources = lots() if sources is None else sources
    provisoire = destination.with_name(f"{destination.name}.{os.getpid()}.tmp")
    provisoire.unlink(missing_ok=True)
    if destination.exists():
        shutil.copyfile(destination, provisoire)
    base = sqlite3.connect(provisoire)
    try:
        base.executescript(SCHEMA)
        bilans = [ingerer(base, lot, maintenant) for lot in sources]
        connus = {lot.fichier for lot in sources}
        for (fichier,) in base.execute("SELECT DISTINCT fichier FROM passages").fetchall():
            if fichier not in connus:
                bilans.append(ingerer(base, Lot(fichier, 0, {}, []), maintenant))
        base.commit()
        base.execute("INSERT INTO recherche (recherche) VALUES ('optimize')")
        base.commit()
    finally:
        base.close()
    os.replace(provisoire, destination)
    return bilans


def couverture(base, sources):
    """Per file: lines that must be found (rows kept, or non-empty lines of a document) and lines found."""
    out = []
    for lot in sources:
        lignes = base.execute("SELECT ligne, fin FROM passages WHERE fichier = ?", (lot.fichier,)).fetchall()
        if lot.fichier.endswith(".md"):
            texte = (C.RACINE / lot.fichier).read_text(encoding="utf-8").splitlines()
            pleines = {i for i, l in enumerate(texte, start=1) if l.strip()}
            couvertes = {i for a, b in lignes for i in range(a, b + 1)}
            out.append((lot.fichier, len(pleines), len(pleines & couvertes)))
        else:
            out.append((lot.fichier, lot.lues - sum(lot.rejets.values()), len(lignes)))
    return out


def main():
    debut = time.monotonic()
    sources = lots()
    bilans = construire(sources=sources)
    with sqlite3.connect(BASE) as base:
        n = base.execute("SELECT count(*) FROM passages").fetchone()[0]
        lignes = couverture(base, sources)
    for b in bilans:
        print(f"{b.fichier} : {b.lues} lues, +{b.ajoutees} ~{b.modifiees} -{b.retirees}, {b.rejetees} rejetées {b.raisons or ''}")
    for fichier, attendues, trouvees in lignes:
        if trouvees != attendues:
            print(f"INCOMPLET {fichier} : {trouvees}/{attendues}")
    print(f"{n} passages · {sum(t for _, _, t in lignes)}/{sum(a for _, a, _ in lignes)} lignes couvertes · "
          f"{BASE.stat().st_size / 1e6:.1f} Mo · {time.monotonic() - debut:.1f} s · {C.rel(BASE)}")


if __name__ == "__main__":
    main()
