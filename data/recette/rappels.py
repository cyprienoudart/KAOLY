"""Dated "you forgot" reminders for the replay (rappels.json).

Over the replay period (rejeu.DEBUT to the last month end of rejeu.fins_de_mois), each reminder fires on
the very day a forgotten item crosses its threshold, as seen with the same detectors as the daily queue and
only the data dated up to that day:
- R-BON: a visit still not invoiced PREAVIS_BON days before the closing rule (cloture_jours of
  conditions_contrats, i.e. J+35 for 42 days), known to the office that day (detecteurs.bons_a_facturer);
- R-REL: an invoice SEUIL_RELANCE + 1 days past due (J+31), open that day, without any reminder recorded
  (detecteurs.echues_sans_relance; the export's reminder counter is undated, so only invoices never reminded
  at all qualify);
- R-REN: an express contract PREAVIS_REN days before its term (J-30) without any renewal proposal
  (detecteurs.renouvellements_sans_proposition).
Each reminder carries its proof (file, line), the post that handles it (equipes) and the outcome measured
on the final export. Amounts are measures; euros_attendus applies measured rates and is an estimate.
"""
from datetime import timedelta

import actions as A
import detecteurs as D
import equipes as EQ
import rejeu as RJ

PREAVIS_BON = 7      # days before the closing rule: the bon reminder fires at J + (cloture_jours - 7)
PREAVIS_REN = 30     # days before the term of an express contract
MAX_PAR_TYPE = 5     # reminders kept per type and per month, the largest by euros_attendus


def periode():
    """First and last day of the replay (rejeu.json covers the month ends of the same span)."""
    return RJ.DEBUT, RJ.fins_de_mois()[-1]


def jours(debut, fin):
    d = debut
    while d <= fin:
        yield d
        d += timedelta(days=1)


def bons_oublies(X, debut, fin):
    """[(day, visit)]: visits queued by bons_a_facturer on the day they reach cloture - PREAVIS_BON days."""
    cloture = X["cond"]["cloture_jours"]
    age = cloture - PREAVIS_BON
    dates = sorted({v["date"] + timedelta(days=age) for v in X["visites"]
                    if v["date"] and v["statut"] == "terminee" and v["attendu"] > 0 and v["contrat_client"] is None
                    and debut <= v["date"] + timedelta(days=age) <= fin})
    out = []
    for r in dates:
        file, _ = D.bons_a_facturer(X["visites"], X["facts"], cloture, r)
        out += [(r, v) for v in file if (r - v["date"]).days == age]
    return out


def relances_oubliees(X, debut, fin):
    """[(day, invoice)]: invoices open and never reminded on the day they reach SEUIL_RELANCE + 1 days past due."""
    a_tort = D.factures_a_tort(X["visites"], X["facts"])
    out = []
    for f in X["facts"]:
        if not f["echeance"]:
            continue
        r = f["echeance"] + timedelta(days=D.SEUIL_RELANCE + 1)
        if debut <= r <= fin and D.echues_sans_relance([f], a_tort, r):
            out.append((r, f))
    return out


def renouvellements_oublies(X, debut, fin):
    """[(day, contract, term)]: express contracts with no proposal on the day their term is PREAVIS_REN days away."""
    out = []
    for r in jours(debut, fin):
        t = r + timedelta(days=PREAVIS_REN)
        out += [(r, c, t) for c, tt in D.renouvellements_sans_proposition(X["ctrs"], X["mails"], r, t) if tt == t]
    return out


def issue_bon(v, cloture, jamais):
    """(code, text) of what really happened to the visit, read on the final export."""
    if (v["site"], v["id"]) not in jamais:
        return "facture", "facturé ensuite"
    if D.dans_fenetre(v["date"], cloture):
        return "en_cours", "pas encore facturé, encore dans la fenêtre au 01/12/2026"
    return "jamais_facture", "jamais facturé, clôture dépassée"


def issue_facture(f):
    if f["reglement"] and f["reglement"] <= D.REF:
        return "payee", f"payée le {A.jj(f['reglement'])}"
    return "impayee", "impayée au 01/12/2026"


def issue_contrat(c, t, mails):
    """Export status of the contract, and whether any proposal was sent before its term."""
    proposee = not D.renouvellements_sans_proposition([c], mails, t, t)
    suite = "proposition envoyée plus tard" if proposee else "aucune proposition avant le terme"
    code = {"actif": "actif", "échu non renouvelé": "perdu", "résilié": "resilie"}[c["statut"]]
    return f"{code}_{'proposee' if proposee else 'sans_proposition'}", f"statut « {c['statut']} », {suite}"


def rappel(r, type_, regle, site, montant, base, euros, client, action, texte, issue, preuves, seuil):
    code, issue = issue
    return dict(id=f"{action}@{r.isoformat()}", issue_code=code, date=r.isoformat(), mois=f"{r.year}-{r.month:02d}", type=type_, regle=regle, site=site,
                client=client, montant=round(montant, 2), montant_base=base, euros_attendus=round(euros, 2),
                euros_attendus_nature="estimation", action=action, texte=texte, seuil=seuil, issue=issue,
                preuves=preuves, nature="mesure")


def tous(X, taux):
    """Every reminder of the period, before the monthly bound."""
    debut, fin = periode()
    noms = A.Annuaire(X["clients"])
    cloture = X["cond"]["cloture_jours"]
    final, _ = D.visites_sans_facture(X["visites"], X["facts"])
    jamais = {(v["site"], v["id"]) for v in final}
    out = []
    for r, v in bons_oublies(X, debut, fin):
        limite = v["date"] + timedelta(days=cloture)
        m = v["attendu"]
        cl = noms.client(v["client"])
        out.append(rappel(
            r, "bon", "R-BON-1", v["site"], m, "HT",
            D.euros_attendus(dict(type="bon", montant=m, site=v["site"]), taux), cl, f"BON-{v['id']}",
            f"Tu as oublié : le bon {v['id']} du {A.jj(v['date'])} ({cl['nom']}) n'est pas facturé, "
            f"{A.eur(m)} HT. Clôture le {A.jj(limite)}, dans {PREAVIS_BON} jours.",
            issue_bon(v, cloture, jamais), [A.preuve_visite(v)],
            f"J+{cloture - PREAVIS_BON} après l'intervention (clôture de {cloture} jours − {PREAVIS_BON})"))
    for r, f in relances_oubliees(X, debut, fin):
        cl = noms.client(f["client"], f["libelle"])
        out.append(rappel(
            r, "relance", "R-REL-1", f["site"], f["ttc"], "TTC",
            D.euros_attendus(dict(type="relance", montant=f["ttc"], _tranche=D.tranche(D.retard(f, r))), taux),
            cl, f"REL-{f['numero']}",
            f"Tu as oublié : la facture {f['numero']} ({cl['nom']}, {A.eur(f['ttc'])} TTC) est échue depuis le "
            f"{A.jj(f['echeance'])}, aucune relance.",
            issue_facture(f), [A.preuve(f, "numero")],
            f"J+{D.SEUIL_RELANCE + 1} après l'échéance, sans relance"))
    for r, c, t in renouvellements_oublies(X, debut, fin):
        cl = noms.client(c["client"])
        out.append(rappel(
            r, "renouvellement", "R-REN-1", c["site"], c["prix"], "HT",
            D.euros_attendus(dict(type="renouvellement", montant=c["prix"]), taux), cl, f"REN-{c['id']}",
            f"Tu as oublié : le contrat {c['id']} ({cl['nom']}, {A.eur(c['prix'])} HT/an) prend fin le "
            f"{A.jj(t)} sans proposition de renouvellement.",
            issue_contrat(c, t, X["mails"]), [A.preuve(c, "id")],
            f"J-{PREAVIS_REN} avant le terme du contrat à reconduction expresse, sans proposition"))
    EQ.router(out)
    out.sort(key=lambda x: (x["date"], -x["euros_attendus"], x["action"]))
    return out


def borner(rappels, n=MAX_PAR_TYPE):
    """Keep the n largest reminders by euros_attendus per month and type (ties: earliest, then action id)."""
    groupes = {}
    for x in rappels:
        groupes.setdefault((x["mois"], x["type"]), []).append(x)
    garde = set()
    for g in groupes.values():
        g.sort(key=lambda x: (-x["euros_attendus"], x["date"], x["action"]))
        garde.update(id(x) for x in g[:n])
    return [x for x in rappels if id(x) in garde]


def rappels(X, taux):
    debut, fin = periode()
    cloture = X["cond"]["cloture_jours"]
    tout = tous(X, taux)
    gardes = borner(tout)
    mois = {}
    for d in RJ.fins_de_mois():
        mois[f"{d.year}-{d.month:02d}"] = dict(mois=f"{d.year}-{d.month:02d}", date_rejeu=d.isoformat(), types={})
    for x in tout:
        t = mois[x["mois"]]["types"].setdefault(x["type"], dict(rappels=0, montant=0.0, euros_attendus=0.0,
                                                                 montant_base=x["montant_base"], affiches=0))
        t["rappels"] += 1
        t["montant"] += x["montant"]
        t["euros_attendus"] += x["euros_attendus"]
    for x in gardes:
        mois[x["mois"]]["types"][x["type"]]["affiches"] += 1
    for m in mois.values():
        for t in m["types"].values():
            t["montant"] = round(t["montant"], 2)
            t["euros_attendus"] = round(t["euros_attendus"], 2)
    totaux = {}
    for x in tout:
        t = totaux.setdefault(x["type"], dict(rappels=0, montant=0.0, montant_base=x["montant_base"],
                                              euros_attendus=0.0, issues={}))
        t["rappels"] += 1
        t["montant"] += x["montant"]
        t["euros_attendus"] += x["euros_attendus"]
        t["issues"][x["issue_code"]] = t["issues"].get(x["issue_code"], 0) + 1
    for t in totaux.values():
        t["montant"] = round(t["montant"], 2)
        t["euros_attendus"] = round(t["euros_attendus"], 2)
    return dict(
        titre="Rappels « tu as oublié » si Recette avait tourné depuis décembre 2024",
        methode=(f"Chaque jour de la période, les détecteurs de la file du jour sont rejoués sur les seules données "
                 f"datées de ce jour ou avant (un bon de Lyon n'existe qu'à sa date de saisie). Un rappel part le jour "
                 f"où un élément oublié franchit son seuil : bon non facturé à J+{cloture - PREAVIS_BON} (clôture de "
                 f"{cloture} jours − {PREAVIS_BON}), facture échue à J+{D.SEUIL_RELANCE + 1} sans relance, contrat à "
                 f"reconduction expresse à J-{PREAVIS_REN} sans proposition. Le compteur de relances de l'export n'est "
                 "pas daté : seules les factures jamais relancées comptent. Montants mesurés ; euros_attendus applique "
                 f"les taux mesurés de la file du jour, au {D.REF.strftime('%d/%m/%Y')} (estimation). « action » renvoie à la file du jour et peut "
                 "revenir d'un terme à l'autre ; « id » (action@date) est unique. « issue » : ce qui s'est réellement passé, lu dans "
                 f"l'export au 01/12/2026. Par mois et par type, seuls les {MAX_PAR_TYPE} plus gros par euros_attendus "
                 "sont listés ; les totaux comptent tout."),
        commande="python3 data/recette/build.py  # puis data/out/recette/rappels.json",
        periode=dict(debut=debut.isoformat(), fin=fin.isoformat()),
        seuils=dict(cloture_jours=cloture, bon_jours_apres_intervention=cloture - PREAVIS_BON,
                    relance_jours_apres_echeance=D.SEUIL_RELANCE + 1, renouvellement_jours_avant_terme=PREAVIS_REN,
                    max_par_type_et_mois=MAX_PAR_TYPE),
        mois=list(mois.values()),
        totaux=totaux,
        rappels=gardes)
