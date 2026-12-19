"""Cash ATTRIBUTABLE to Recette, 2027-01 -> 2027-06 per lever (ESTIMATION), rates measured on the history.
Cash that comes in anyway is never counted.

- relances: for each queued reminder (31-180 days past due), amount due x (monthly payment curve of
  historical invoices of the same age band WITH a reminder - WITHOUT one) (detecteurs.courbe_paiement).
  Reminders are assumed sent at the end of December 2026, so month 1 = January 2027.
- contentieux (> 180 days): not projected — no such invoice was ever paid in the history.
- bons: without the action the bon is never invoiced (closing rule), so all its cash is attributable;
  invoices assumed issued on 2026-12-15; paid along the observed delay invoice -> payment of the
  site's intervention invoices (unpaid ones count as never paid). Amount TTC.
- renouvellements: gain = lapse rate without proposal - with proposal (express contracts at term),
  invoiced the day after the term, paid along the observed delay of contract invoices. Amount TTC.
"""
from datetime import date, timedelta

import detecteurs as D

MOIS = [f"2027-{m:02d}" for m in range(1, 7)]
EMISSION_BONS = date(2026, 12, 15)


def mois_de(d):
    return f"{d.year}-{d.month:02d}"


def ventiler(montant, emission, delais, n_obs, mois, levier):
    for d in delais:
        m = mois_de(emission + timedelta(days=d))
        if m in mois:
            mois[m][levier] += montant / n_obs


def tresorerie(X, ctx, acts):
    facts, tva, r = X["facts"], X["tva"], ctx["taux"]
    mois = {k: dict(mois=k, relances=0.0, bons=0.0, renouvellements=0.0) for k in MOIS}
    hyp = []

    courbes, sans_par = {}, {}
    for t in D.TRANCHES:
        avec, n1 = D.courbe_paiement(facts, t, avec_relance=True)
        sans, n0 = D.courbe_paiement(facts, t, avec_relance=False)
        tout, n = D.courbe_paiement(facts, t)
        courbes[t], sans_par[t] = avec, sans
        hyp.append(dict(levier="relances" if t < D.SEUIL_CONTENTIEUX else "contentieux", taux=round(sum(tout), 3),
                        justification=(f"Factures historiques encore impayées {t} j après échéance ({n}) : "
                                       f"{100 * sum(tout):.1f} % payées dans les 6 mois suivants ; relancées "
                                       f"{100 * sum(avec):.1f} % ({n1}), sans relance enregistrée {100 * sum(sans):.1f} % ({n0}).")))
    rel_by_id = {f"REL-{f['numero']}": f for f in ctx["rel"]}
    gain = du = 0.0
    for a in acts:
        if a["type"] != "relance":
            continue
        t = D.tranche(D.retard(rel_by_id[a["id"]]))
        du += a["montant"]
        for k, m in enumerate(MOIS):
            g = a["montant"] * (courbes[t][k] - sans_par[t][k])
            mois[m]["relances"] += g
            gain += g
    hyp.append(dict(levier="relances (écart relancées − non relancées)", taux=round(gain / du, 3) if du else 0.0,
                    justification=(f"Mois 1 après la relance = janvier 2027. La colonne « relances » ne compte que "
                                   f"l'écart mesuré : {gain:.0f} € TTC sur {du:.0f} € dus ; le reste serait encaissé "
                                   "sans relance et n'est pas attribué à Recette.")))

    for site in ("Paris", "Lyon"):
        delais, n = D.delais_paiement(facts, {"intervention"}, site)
        hyp.append(dict(levier="bons", taux=round(len(delais) / n, 3),
                        justification=(f"{site} : factures d'intervention émises le {EMISSION_BONS:%d/%m/%Y} (hypothèse), "
                                       f"payées selon le délai observé sur {n} factures d'intervention du site "
                                       f"({100 * len(delais) / n:.1f} % payées).")))
        for a in acts:
            if a["type"] == "bon" and a["site"] == site:
                ventiler(a["montant"] * (1 + tva), EMISSION_BONS, delais, n, mois, "bons")

    taux_ren = r["delta_perte"]
    delais, n = D.delais_paiement(facts, {"contrat"})
    hyp.append(dict(levier="renouvellements", taux=round(taux_ren, 3),
                    justification=(f"Renouvellements gagnés par la proposition : perte sans proposition "
                                   f"{100 * r['perte_sans']:.1f} % − avec {100 * r['perte_avec']:.1f} % = {100 * taux_ren:.1f} % "
                                   f"({r['perte'][False][1]} et {r['perte'][True][1]} contrats). Facture émise le "
                                   f"lendemain du terme, payée selon le délai observé sur {n} factures de contrat. Montant TTC.")))
    for a in acts:
        if a["type"] == "renouvellement":
            emission = date.fromisoformat(a["date_limite"]) + timedelta(days=1)
            ventiler(a["montant"] * (1 + tva) * taux_ren, emission, delais, n, mois, "renouvellements")

    hyp.append(dict(levier="tous", taux=round(tva, 3),
                    justification=f"TVA mesurée sur les factures Paris (TVA / HT le plus fréquent) : {100 * tva:g} %."))
    for m in mois.values():
        for k in ("relances", "bons", "renouvellements"):
            m[k] = round(m[k], 2)
    return dict(hypotheses=hyp, mois=list(mois.values()), nature="estimation",
                note=("Estimation, pas une mesure : encaissements attribuables à Recette (gain mesuré de chaque action) si "
                      "toute la file du 01/12/2026 est traitée en décembre. Les contentieux (> 180 j) ne sont pas projetés : l'historique n'en paie aucun."))
