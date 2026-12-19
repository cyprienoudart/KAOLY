import charge as C

SALARIES = C.BRUT / "rh" / "salaries.csv"

EQUIPES = {
    "Cash": ("R-BON", "R-REL", "R-CTX", "R-TROP"),
    "Contrats et clients": ("R-REN", "R-DEV", "R-GAR"),
    "Données": ("R-DON",),
}

POSTES = {
    "R-BON": {"Paris": "Assistante facturation", "Lyon": "Assistante d'exploitation (saisie des rapports)"},
    "R-REL": "Chargée de recouvrement",
    "R-CTX": "Directeur administratif et financier",
    "R-TROP": "Comptable (agence Lyon)",
    "R-REN": "Gestionnaire contrats de maintenance",
    "R-DEV": "Assistante administration des ventes (devis)",
    "R-GAR": "Acheteuse pièces et garanties",
    "R-DON": "Contrôleur de gestion",
}


def famille(regle):
    return regle.rsplit("-", 1)[0]


def equipe_de(fam):
    for nom, regles in EQUIPES.items():
        if fam in regles:
            return nom
    raise KeyError(f"règle {fam} rattachée à aucune équipe")


def poste_de(fam, site):
    if fam not in POSTES:
        raise KeyError(f"règle {fam} sans poste")
    p = POSTES[fam]
    return p[site] if isinstance(p, dict) else p


def postes_en_poste(salaries=SALARIES):
    sites = {}
    for _, r in C.lire_csv(salaries):
        if not r["date_sortie"]:
            sites.setdefault(r["poste"], set()).add(r["site"])
    return sites


def table(salaries=SALARIES):
    existants = postes_en_poste(salaries)
    lignes = []
    for fam, p in POSTES.items():
        equipe = equipe_de(fam)
        for site, poste in (p.items() if isinstance(p, dict) else [(None, p)]):
            if poste not in existants:
                raise ValueError(f"poste « {poste} » ({fam}) absent de {C.rel(salaries)}")
            lignes.append(dict(regle=fam, site_action=site, equipe=equipe, poste=poste,
                               site=", ".join(sorted(existants[poste]))))
    sans_poste = [fam for regles in EQUIPES.values() for fam in regles if fam not in POSTES]
    if sans_poste:
        raise KeyError(f"règles sans poste : {', '.join(sans_poste)}")
    return lignes


def router(actions):
    for a in actions:
        fam = famille(a["regle"])
        a["equipe"] = equipe_de(fam)
        a["poste"] = poste_de(fam, a["site"])
    return actions


def equipes_json(actions, salaries=SALARIES):
    out = {}
    for l in table(salaries):
        out.setdefault((l["equipe"], l["poste"]), dict(
            equipe=l["equipe"], poste=l["poste"], site=l["site"], regles=[], nb_actions=0, montant=0.0,
            montant_base=None, euros_attendus=0.0, actions=[]))
        e = out[(l["equipe"], l["poste"])]
        if l["regle"] not in e["regles"]:
            e["regles"].append(l["regle"])
    for a in actions:
        e = out[(a["equipe"], a["poste"])]
        if e["montant_base"] not in (None, a["montant_base"]):
            raise ValueError(f"{e['poste']} : montants HT et TTC mêlés ({a['id']})")
        e["montant_base"] = a["montant_base"]
        e["nb_actions"] += 1
        e["montant"] += a["montant"]
        e["euros_attendus"] += a["euros_attendus"]
        e["actions"].append(a["id"])
    ordre = list(EQUIPES)
    res = sorted(out.values(), key=lambda e: (ordre.index(e["equipe"]), -e["euros_attendus"], e["poste"]))
    for e in res:
        e["montant"] = round(e["montant"], 2)
        e["euros_attendus"] = round(e["euros_attendus"], 2)
    return res
