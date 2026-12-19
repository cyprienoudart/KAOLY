"""Read the 2026 rate card, the contract conditions and the warranty memo from the data room.

The prices are parsed from the markdown tables, never typed in the code.
"""
import re

from charge import F, catalogue, nombre_fr, rel


def tableaux(chemin):
    """Return every markdown table of a file as a list of rows (lists of stripped cells)."""
    tabs, cur = [], []
    for ligne in open(chemin, encoding="utf-8"):
        l = ligne.strip()
        if l.startswith("|"):
            cells = [c.strip() for c in l.strip("|").split("|")]
            if not all(re.fullmatch(r":?-+:?", c) for c in cells if c):
                cur.append(cells)
        elif cur:
            tabs.append(cur)
            cur = []
    if cur:
        tabs.append(cur)
    return tabs


def euros(cellule):
    m = re.search(r"(\d[\d\s\u202f]*(?:,\d+)?)\s*€", cellule)
    return nombre_fr(m.group(1)) if m else None


def grille_tarifaire():
    """{'Paris': {'deplacement': 79.0, 'main_oeuvre_h': 92.0, 'controle_etancheite': 145.0}, 'Lyon': {...}}"""
    tab = tableaux(F["grille"])[0]
    entete = tab[0]
    cles = {"Déplacement": "deplacement", "Main-d'œuvre": "main_oeuvre_h", "étanchéité": "controle_etancheite"}
    sites = {"Île-de-France": "Paris", "Lyon": "Lyon"}
    out = {sites[c]: {} for c in entete[1:]}
    for row in tab[1:]:
        for mot, cle in cles.items():
            if mot in row[0]:
                for col, cell in zip(entete[1:], row[1:]):
                    out[sites[col]][cle] = euros(cell)
    texte = open(F["grille"], encoding="utf-8").read()
    pas = 30 if "demi-heure entamée" in texte else 60
    minimum = 60 if "une heure minimum" in texte else pas
    for s in out.values():
        s["pas_min"] = pas
        s["minimum_min"] = minimum
    return out


NOMBRES = {"un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "six": 6, "sept": 7,
           "huit": 8, "neuf": 9, "dix": 10}


def delai_cloture(texte):
    """Closing rule of the accounts, in days, read from the sentence of conditions_contrats_2026.md:
    « un rapport qui n'est pas facturé six semaines après l'intervention ne l'est plus jamais »."""
    m = re.search(r"n'est pas factur\w* (\w+) (semaines?|jours?) après l'intervention", texte)
    if not m:
        raise ValueError("règle de clôture introuvable dans conditions_contrats_2026.md")
    n = int(m.group(1)) if m.group(1).isdigit() else NOMBRES[m.group(1).lower()]
    return n * 7 if m.group(2).startswith("semaine") else n


def conditions_contrats():
    """Per formula: what a breakdown visit includes, and the catalogue price (base + per machine)."""
    tab = tableaux(F["conditions"])[0]
    formules = tab[0][1:]
    out = {f: {} for f in formules}
    lignes = {"Prix annuel": "prix", "déplacement": "deplacement_inclus",
              "main-d'œuvre": "main_oeuvre_incluse", "pièces": "pieces_incluses",
              "étanchéité": "controle_inclus"}
    for row in tab[1:]:
        for mot, cle in lignes.items():
            if mot in row[0]:
                for f, cell in zip(formules, row[1:]):
                    if cle == "prix":
                        m = re.findall(r"(\d[\d\s\u202f]*)\s*€", cell)
                        out[f]["prix_base"], out[f]["prix_par_equipement"] = (nombre_fr(x) for x in m[:2])
                    else:
                        out[f][cle] = cell.lower().startswith("inclu")
    texte = open(F["conditions"], encoding="utf-8").read()
    return dict(formules=out, cloture_jours=delai_cloture(texte),
                retour="Le déplacement d'un retour n'est jamais refacturé ; la main-d'œuvre du retour seulement hors contrat.",
                client_absent="Un client hors contrat absent paie le déplacement ; sous contrat, rien.",
                source=rel(F["conditions"]))


def garanties_fabricants():
    """{'durees_mois': {'Polarys': 24, ...}, 'delai_jours': 60, 'forfait_mo': 65.0, 'consommables': [...], 'source': ...}"""
    tab = tableaux(F["garanties_doc"])[0]
    durees = {row[0]: int(re.search(r"(\d+)\s*mois", row[1]).group(1)) for row in tab[1:]}
    texte = open(F["garanties_doc"], encoding="utf-8").read()
    delai = int(re.search(r"dans les \**(\d+) jours", texte).group(1))
    forfait = nombre_fr(re.search(r"forfait main-d'œuvre de (\d+) €", texte).group(1))
    conso = re.search(r"consommables \(([^)]*)\)", texte).group(1)
    mots = [re.sub(r"s$", "", w.strip().split()[0]) for w in conso.split(",")]
    return dict(durees_mois=durees, delai_jours=delai, forfait_mo=forfait, consommables=mots,
                source=rel(F["garanties_doc"]))


def familles_consommables(cat, mots):
    """Catalogue families whose label contains, as a whole word, a consumable named in the memo."""
    motifs = [re.compile(rf"\b{re.escape(m.lower())}\b") for m in mots]
    return {p["famille"] for p in cat.values() if any(r.search(p["libelle"].lower()) for r in motifs)}


def grille_json(cat=None):
    cat = cat or catalogue()
    return dict(
        main_oeuvre={s: dict(taux_horaire_ht=v["main_oeuvre_h"], pas_min=v["pas_min"], minimum_min=v["minimum_min"])
                     for s, v in grille_tarifaire().items()},
        deplacement={s: v["deplacement"] for s, v in grille_tarifaire().items()},
        forfaits=[dict(libelle="Contrôle d'étanchéité réglementaire", site=s, prix_ht=v["controle_etancheite"])
                  for s, v in grille_tarifaire().items()],
        pieces=[dict(ref=p["ref"], libelle=p["libelle"], prix_vente_ht=p["vente"]) for p in cat.values()],
        regles_contrat=conditions_contrats(),
        sources=[rel(F["grille"]), rel(F["conditions"]), rel(F["catalogue"])],
    )
