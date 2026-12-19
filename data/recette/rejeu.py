"""Replay: "what if Recette had run since December 2024" (rejeu.json).

At the end of every month, the queue is rebuilt as it would have been seen on that day, with the very
same detectors (detecteurs.bons_a_facturer, renouvellements_sans_proposition, contentieux) and only the
data dated up to that day. Each item counts in the first month it would have been flagged.
Volumes are measures; the impact applies measured rates and is an estimate.
"""
from datetime import date, timedelta

import detecteurs as D

DEBUT = date(2024, 12, 1)
PREAVIS_REN = 90   # days: express contracts flagged 90 days before their term


def fins_de_mois(debut=DEBUT, fin=D.REF):
    """Last day of each month from `debut`'s month up to the month before `fin`."""
    out, d = [], debut
    while True:
        nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        if nxt > fin:
            return out
        out.append(nxt - timedelta(days=1))
        d = nxt


def rejouer(X, dates):
    """Per snapshot date: newly flagged bons, express contracts at J-90, receivables turned litigation."""
    cloture = X["cond"]["cloture_jours"]
    a_tort = D.factures_a_tort(X["visites"], X["facts"])
    vus_b, vus_c, vus_x = set(), set(), set()
    out = []
    for r in dates:
        file, _ = D.bons_a_facturer(X["visites"], X["facts"], cloture, r)
        bons = [v for v in file if (v["site"], v["id"]) not in vus_b]
        vus_b.update((v["site"], v["id"]) for v in bons)
        ren = [(c, t) for c, t in D.renouvellements_sans_proposition(X["ctrs"], X["mails"], r, r + timedelta(days=PREAVIS_REN))
               if (c["id"], t) not in vus_c]
        vus_c.update((c["id"], t) for c, t in ren)
        ctx = [f for f in D.contentieux(X["facts"], a_tort, r) if f["numero"] not in vus_x]
        vus_x.update(f["numero"] for f in ctx)
        out.append(dict(date=r, bons=bons, ren=ren, ctx=ctx))
    return out


def rejeu(X, taux):
    final, _ = D.visites_sans_facture(X["visites"], X["facts"])
    jamais = {(v["site"], v["id"]) for v in final}
    mois, tb, tbh, tj, tjh = [], 0, 0.0, 0, {"Paris": 0.0, "Lyon": 0.0}
    tot_c, tot_ca, tot_x, tot_xt, tot_rj, tot_carj = 0, 0.0, 0, 0.0, 0, 0.0
    for m in rejouer(X, fins_de_mois()):
        bj = [v for v in m["bons"] if (v["site"], v["id"]) in jamais]
        ca = sum(c["prix"] for c, _ in m["ren"])
        # flagged contracts that, in reality, never got a proposal before their term
        rj = [(c, t) for c, t in m["ren"] if D.renouvellements_sans_proposition([c], X["mails"], t, t)]
        ca_rj = sum(c["prix"] for c, _ in rj)
        mois.append(dict(
            mois=f"{m['date'].year}-{m['date'].month:02d}", date_rejeu=m["date"].isoformat(),
            bons_signales=len(m["bons"]), bons_signales_ht=round(sum(v["attendu"] for v in m["bons"]), 2),
            bons_jamais_factures=len(bj), bons_jamais_factures_ht=round(sum(v["attendu"] for v in bj), 2),
            contrats_signales_j90=len(m["ren"]), contrats_signales_ca_ht=round(ca, 2),
            contrats_jamais_proposes=len(rj), contrats_jamais_proposes_ca_ht=round(ca_rj, 2),
            contentieux_nouveaux=len(m["ctx"]), contentieux_ttc=round(sum(f["ttc"] for f in m["ctx"]), 2),
            exemples=dict(bons=[v["id"] for v in bj[:3]], contrats=[c["id"] for c, _ in m["ren"][:3]],
                          contentieux=[f["numero"] for f in m["ctx"][:3]]),
            nature="mesure"))
        tb += len(m["bons"]); tbh += sum(v["attendu"] for v in m["bons"]); tj += len(bj)
        for v in bj:
            tjh[v["site"]] += v["attendu"]
        tot_rj += len(rj); tot_carj += ca_rj
        tot_c += len(m["ren"]); tot_ca += ca; tot_x += len(m["ctx"]); tot_xt += sum(f["ttc"] for f in m["ctx"])
    pb = taux["paiement_bons"]
    impact = [
        dict(levier="bons facturés à temps", valeur_ht=round(sum(tjh[s] * pb[s] for s in tjh), 2),
             formule=(f"Σ par site (€ HT des bons signalés avant la clôture de {X['cond']['cloture_jours']} j "
                      "et jamais facturés × taux de paiement observé)"),
             taux=[dict(nom=f"taux de paiement des factures d'intervention {s}", valeur=round(pb[s], 3),
                        source="detecteurs.taux_paiement (factures d'intervention observables 210 j)") for s in pb],
             nature="estimation"),
        dict(levier="renouvellements sauvés (CA annuel)", valeur_ht=round(tot_carj * taux["delta_perte"], 2),
             formule=(f"CA annuel des contrats signalés à J-{PREAVIS_REN} et qui n'ont en réalité reçu aucune proposition "
                      "avant leur terme × (perte sans proposition − perte avec). Les contrats signalés qui ont reçu une "
                      f"proposition plus tard ne comptent pas (borne haute si on les comptait tous : "
                      f"{tot_ca * taux['delta_perte']:.0f} € HT)."),
             taux=[dict(nom="perte sans proposition", valeur=round(taux["perte_sans"], 3),
                        source="detecteurs.perte_contrats, fuites.json contrats_perdus_sans_proposition"),
                   dict(nom="perte avec proposition", valeur=round(taux["perte_avec"], 3),
                        source="detecteurs.perte_contrats, fuites.json contrats_perdus_avec_proposition")],
             nature="estimation"),
        dict(levier="contentieux décidés plus tôt", valeur_ht=0.0,
             formule="Aucun cash attendu : l'historique ne paie aucune facture au-delà de 180 j ; le gain est une "
                     "décision (injonction ou perte) prise au 181e jour au lieu de jamais.",
             taux=[dict(nom="paiement après 180 j", valeur=round(taux["proba"][D.SEUIL_CONTENTIEUX], 3),
                        source="detecteurs.courbe_paiement")], nature="estimation"),
    ]
    return dict(
        titre="Si Recette avait tourné depuis décembre 2024",
        methode=("À la fin de chaque mois, la file est reconstruite avec les mêmes détecteurs que la file du jour, "
                 "sur les seules données datées de ce jour ou avant ; chaque élément compte au premier mois signalé. "
                 "« Jamais facturés » : bons toujours sans facture au 01/12/2026."),
        commande="python3 data/recette/build.py  # puis data/out/recette/rejeu.json",
        mois=mois,
        totaux=dict(bons_signales=tb, bons_signales_ht=round(tbh, 2), bons_jamais_factures=tj,
                    bons_jamais_factures_ht=round(sum(tjh.values()), 2), contrats_signales_j90=tot_c,
                    contrats_signales_ca_ht=round(tot_ca, 2), contrats_jamais_proposes=tot_rj,
                    contrats_jamais_proposes_ca_ht=round(tot_carj, 2), contentieux=tot_x, contentieux_ttc=round(tot_xt, 2),
                    nature="mesure"),
        impact=impact)
