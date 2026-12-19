"""Render pitch/offre.html, the commercial offer for Brévane, from data/out/recette/*.json.

Every data figure on the page is read here from the JSON contract written by
`python3 data/recette/build.py`; nothing is typed by hand. Only the offer's own prices
(the PRIX dict) are set in this file. Run: python3 pitch/offre.py
"""
import json
import os
import tempfile
from datetime import date
from pathlib import Path
from string import Template

RACINE = Path(__file__).resolve().parent.parent
RECETTE = RACINE / "data" / "out" / "recette"
# Written twice: the pitch copy, and the one the deployed app serves at /offre.html (app/public).
SORTIES = (RACINE / "pitch" / "offre.html", RACINE / "app" / "public" / "offre.html")

# The offer's own parameters (prices, not data).
PRIX = {
    "forfait": 4900,          # one-off, Sécuriser, below the 10 k€ court threshold
    "mensuel": 390,           # per month from go-live
    "taux_variable": 0.04,    # share of the attributable cash actually collected, HT
    "plafond_mensuel": 1000,  # cap of the variable part per month, HT
    "plafond_cumul": 9900,    # nothing invoiced beyond this cumulated total without the administrator's written consent
    "seuil_tribunal": 10000,  # cr_codir_2026-11-19: no investment above 10 k€ without her consent
    "sortie_semaines": 8,
}
MOIS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
           "septembre", "octobre", "novembre", "décembre"]
NBSP = "\u202f"


def lire(nom):
    with open(RECETTE / nom, encoding="utf-8") as f:
        return json.load(f)


def euros(x):
    """12345.6 -> '12 346 €' (narrow no-break space, typographic minus)."""
    return f"{round(x):,}".replace("-", "\u2212").replace(",", NBSP) + NBSP + "€"


def keuros(x):
    """129942.94 -> '130 k€'."""
    return f"{round(x / 1000):,}".replace(",", NBSP) + NBSP + "k€"


def entier(n):
    return f"{n:,}".replace(",", NBSP)


def pct(x, d=1):
    """0.9081 -> '90,8 %'."""
    return f"{x * 100:.{d}f}".replace(".", ",") + NBSP + "%"


def jour(iso):
    d = date.fromisoformat(iso)
    return f"{'1er' if d.day == 1 else d.day} {MOIS_FR[d.month - 1]} {d.year}"


def constat(fuites, cid):
    for c in fuites["constats"]:
        if c["id"] == cid:
            return c
    raise KeyError(f"fuites.json: constat {cid} absent")


def premier_entier(texte):
    """The count a constat's definition opens with ('613 visites Lyon terminées…' -> 613)."""
    tete = texte.split()[0]
    if not tete.isdigit():
        raise ValueError(f"définition sans compte en tête : {texte[:60]}")
    return int(tete)


def ratio(c):
    """Rate constats carry their percentage in `chiffre`."""
    if c["unite"] != "%":
        raise ValueError(f"{c['id']} n'est pas un taux")
    return c["chiffre"] / 100


def valeurs():
    meta, fuites, actions = lire("meta.json"), lire("fuites.json"), lire("actions.json")
    treso, rejeu = lire("tresorerie.json"), lire("rejeu.json")
    if treso["nature"] != "estimation":
        raise ValueError("tresorerie.json n'est plus marqué estimation : relire la page avant de la régénérer")

    par_type = {}
    for a in actions:
        t = par_type.setdefault(a["type"], {"n": 0, "montant": 0.0, "attendu": 0.0, "fin": None})
        t["n"] += 1
        t["montant"] += a["montant"]
        t["attendu"] += a["euros_attendus"]
        if a["date_limite"] and (t["fin"] is None or a["date_limite"] > t["fin"]):
            t["fin"] = a["date_limite"]
    renouv, bons, relances, contentieux = (par_type[k] for k in ("renouvellement", "bon", "relance", "contentieux"))

    lyon = constat(fuites, "lyon_non_facturees")
    papier, app = constat(fuites, "paris_non_facturees_papier"), constat(fuites, "paris_non_facturees_app")
    sans_prop, avec_prop = (constat(fuites, k) for k in ("contrats_perdus_sans_proposition",
                                                         "contrats_perdus_avec_proposition"))
    rel, non_rel = constat(fuites, "paiement_30j_relancees"), constat(fuites, "paiement_30j_non_relancees")
    apres180 = constat(fuites, "paiement_apres_180j")

    # Semester 1 2027: estimated cash attributable to Recette (TTC), from tresorerie.json.
    mois = treso["mois"]
    s1 = {k: sum(m[k] for m in mois) for k in ("relances", "bons", "renouvellements")}
    s1_total = sum(s1.values())
    tva = meta["taux"]["tva"]
    # Variable part: 4 % of the HT actually collected, times the share of it that would not have come in
    # without Recette, both shares measured:
    # - renewals: contracts renewed after a proposal (1 - loss with proposal); without one, (1 - loss
    #   without) would have renewed anyway, so the attributable share is (loss without - loss with) /
    #   (1 - loss with);
    # - bons: of the bons the replay flagged before the 42-day cut-off, the share never invoiced in the
    #   end (the others were invoiced anyway).
    perte_sans, perte_avec = ratio(sans_prop), ratio(avec_prop)
    part_renouv = (perte_sans - perte_avec) / (1 - perte_avec)
    tot = rejeu["totaux"]
    part_bons = tot["bons_jamais_factures"] / tot["bons_signales"]
    # Worked example on the tresorerie.json scenario (an estimate): the renewals column is the incremental
    # cash (annual x (1 + VAT) x (loss without - loss with) x paid), so the cash collected on renewed
    # contracts is that column / (loss without - loss with) x (1 - loss with); the bons column is the
    # cash collected on the flagged bons.
    variable_mois = []
    for m in mois:
        encaisse_renouv_ht = m["renouvellements"] / (perte_sans - perte_avec) * (1 - perte_avec) / (1 + tva)
        encaisse_bons_ht = m["bons"] / (1 + tva)
        v = PRIX["taux_variable"] * (encaisse_renouv_ht * part_renouv + encaisse_bons_ht * part_bons)
        variable_mois.append(min(v, PRIX["plafond_mensuel"]))
    # Cumulated invoicing (one-off + monthly fee from month 1 + variable) month by month over 12 months;
    # the first month it would pass the cap needs the administrator's written consent.
    cumul, mois_plafond = PRIX["forfait"], None
    for k in range(1, 13):
        cumul += PRIX["mensuel"] + (variable_mois[k - 1] if k <= len(variable_mois) else 0)
        if cumul > PRIX["plafond_cumul"] and mois_plafond is None:
            mois_plafond = k
        if k == 6:
            cumul_6m = cumul
    if mois_plafond is None:
        raise ValueError("le scénario n'atteint pas le plafond en 12 mois : relire le texte de la clause")
    premier, dernier = mois[0]["mois"], mois[-1]["mois"]

    fixe_an1 = PRIX["forfait"] + 12 * PRIX["mensuel"]
    fixe_6m = PRIX["forfait"] + 6 * PRIX["mensuel"]
    imp = {i["levier"]: i for i in rejeu["impact"]}

    lignes_treso = "\n".join(
        f'<tr><td>{MOIS_FR[int(m["mois"][5:]) - 1]} {m["mois"][:4]}</td>'
        f'<td class="n">{euros(m["bons"])}</td><td class="n">{euros(m["renouvellements"])}</td>'
        f'<td class="n">{euros(m["relances"])}</td>'
        f'<td class="n">{euros(m["bons"] + m["renouvellements"] + m["relances"])}</td></tr>'
        for m in mois)

    return {
        "date_ref": jour(meta["date_reference"]),
        "genere_le": meta["genere_le"].replace("T", " à ")[:-3],
        "commande": meta["commande"],
        # prices
        "forfait": euros(PRIX["forfait"]), "mensuel": euros(PRIX["mensuel"]),
        "taux_var": pct(PRIX["taux_variable"], 0), "plafond_mois": euros(PRIX["plafond_mensuel"]),
        "plafond_cumul": euros(PRIX["plafond_cumul"]), "seuil": keuros(PRIX["seuil_tribunal"]),
        "fixe_an1": euros(fixe_an1), "fixe_6m": euros(fixe_6m), "sortie": PRIX["sortie_semaines"],
        # measured (fuites.json)
        "lyon_n": entier(premier_entier(lyon["definition"])),
        "lyon_ht": euros(lyon["chiffre"]), "lyon_k": keuros(lyon["chiffre"]),
        "papier": pct(ratio(papier)), "app": pct(ratio(app)),
        "sans_prop": pct(ratio(sans_prop)), "avec_prop": pct(ratio(avec_prop)),
        "ecart_prop": f"{(sans_prop['chiffre'] - avec_prop['chiffre']):.1f}".replace(".", ","),
        "rel": pct(ratio(rel)), "non_rel": pct(ratio(non_rel)), "apres180": pct(ratio(apres180)),
        # today's queue (actions.json)
        "renouv_n": entier(renouv["n"]), "renouv_ht": euros(renouv["montant"]), "renouv_fin": jour(renouv["fin"]),
        "renouv_att": euros(renouv["attendu"]),
        "bons_n": entier(bons["n"]), "bons_ht": euros(bons["montant"]), "bons_att": euros(bons["attendu"]),
        "rel_n": entier(relances["n"]), "rel_ttc": euros(relances["montant"]), "rel_att": euros(relances["attendu"]),
        "cont_n": entier(contentieux["n"]), "cont_ttc": euros(contentieux["montant"]),
        # semester 1 cash (tresorerie.json, estimate)
        "s1_debut": f"{MOIS_FR[int(premier[5:]) - 1]} {premier[:4]}",
        "s1_fin": f"{MOIS_FR[int(dernier[5:]) - 1]} {dernier[:4]}",
        "s1_total": euros(s1_total), "s1_bons": euros(s1["bons"]), "s1_renouv": euros(s1["renouvellements"]),
        "s1_rel": euros(s1["relances"]), "lignes_treso": lignes_treso,
        "s1_variable": euros(sum(variable_mois)),
        "part_renouv": pct(part_renouv), "part_bons": pct(part_bons),
        "bons_sig": entier(tot["bons_signales"]), "bons_jf": entier(tot["bons_jamais_factures"]),
        "perte_sans_txt": pct(perte_sans), "perte_avec_txt": pct(perte_avec),
        "cumul_6m": euros(cumul_6m), "mois_plafond": mois_plafond,
        "papier_n": papier["titre"].split(":")[1].strip(), "app_n": app["titre"].split(":")[1].strip(),
        # Client's net gain on the clause's own base: renewals and reminder gap are already incremental
        # in tresorerie.json; bons count only for the share the replay shows would never have been invoiced.
        "s1_attrib": euros((s1["renouvellements"] + s1["relances"] + s1["bons"] * part_bons) / (1 + tva)),
        "s1_net": euros((s1["renouvellements"] + s1["relances"] + s1["bons"] * part_bons) / (1 + tva)
                        - fixe_6m - sum(variable_mois)),
        # replay (rejeu.json)
        "rj_bons_n": entier(tot["bons_jamais_factures"]), "rj_bons_ht": euros(tot["bons_jamais_factures_ht"]),
        "rj_bons_e": euros(imp["bons facturés à temps"]["valeur_ht"]),
        "rj_ctr_n": entier(tot["contrats_jamais_proposes"]), "rj_ctr_ht": euros(tot["contrats_jamais_proposes_ca_ht"]),
        "rj_ctr_e": euros(imp["renouvellements sauvés (CA annuel)"]["valeur_ht"]),
    }


PAGE = Template(Path(__file__).with_name("offre.template.html").read_text(encoding="utf-8"))


def main():
    html = PAGE.substitute(valeurs())
    for sortie in SORTIES:
        sortie.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=sortie.parent, prefix=".offre.", suffix=".html")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(html)
        os.replace(tmp, sortie)
        print(f"écrit {sortie.relative_to(RACINE)}")


if __name__ == "__main__":
    main()
