"""Detectors of the daily queue (R-BON, R-REL, R-CTX, R-REN) and the shared measures they rest on.

Reference date: the exports stop on 2026-12-01 ("today" of the data).
"""
import math
import re
from datetime import date, timedelta

from chiffrage import chiffrer, total

REF = date(2026, 12, 1)
HORIZON_REN = date(2027, 3, 1)
FENETRE_RAPPROCHEMENT = 90       # days: an unreferenced invoice of the same customer may bill the visit
FENETRE_PROPOSITION = 120        # days before the term: a renewal mail in that window counts as a proposal
SEUIL_RELANCE = 30               # days past due
SEUIL_CONTENTIEUX = 180          # days past due: no invoice that old was ever paid (fuites: paiement_apres_180j)
TRANCHES = (30, 90, SEUIL_CONTENTIEUX)   # age bands (days past due) of the payment probability


# ---------------------------------------------------------------- shared measures

def preparer_visites(visites, couv, grille, conditions, pieces, catalogue):
    """Add contract coverage and the expected amounts to each visit (in place)."""
    for v in visites:
        v["contrat_client"] = couv.contrat_client(v["client"], v["date"], v["contrat"])
        ce = couv.contrat_equipement(v["contrat"], v["equipement"], v["date"])
        v["formule_eq"] = ce["formule"] if ce else None
        v["contrat_eq"] = ce["id"] if ce else None
        v["calcul_eq"] = chiffrer(v, v["formule_eq"], grille, conditions, pieces.get(v["id"], []), catalogue)
        v["attendu_eq"] = total(v["calcul_eq"])
        if v["contrat_client"] is None:
            v["calcul"] = v["calcul_eq"] if v["formule_eq"] is None else \
                chiffrer(v, None, grille, conditions, pieces.get(v["id"], []), catalogue)
            v["attendu"] = total(v["calcul"])
        else:
            v["calcul"], v["attendu"] = [], 0.0
    return visites


def visites_sans_facture(visites, facts, ref=REF):
    """As seen on date `ref` (visits and invoices dated <= ref only):
    finished visits billable per the rate card, customer without any contract at the date, with
    no invoice carrying their number, and not absorbed by an unreferenced intervention invoice of the
    same customer issued 0-90 days later (any amount, one for one, closest first).

    Returns (list of visits, set of matched visit ids).
    """
    facts = [f for f in facts if f["date"] and f["date"] <= ref]
    refs = {(f["site"], f["ref"]) for f in facts if f["ref"]}
    cand = [v for v in visites if v["statut"] == "terminee" and v["attendu"] > 0 and v["date"]
            and v["date"] <= ref and v["contrat_client"] is None and (v["site"], v["id"]) not in refs]
    libres = {}
    for f in facts:
        if f["ref"] is None and f["nature"] == "intervention" and f["client"]:
            libres.setdefault((f["site"], f["client"]), []).append(f)
    paires = []
    for v in cand:
        for f in libres.get((v["site"], v["client"]), []):
            dd = (f["date"] - v["date"]).days
            if 0 <= dd <= FENETRE_RAPPROCHEMENT:
                paires.append((dd, v["id"], f["numero"]))
    paires.sort()
    pris_v, pris_f = set(), set()
    for dd, vid, num in paires:
        if vid in pris_v or num in pris_f:
            continue
        pris_v.add(vid)
        pris_f.add(num)
    return [v for v in cand if v["id"] not in pris_v], pris_v


def dans_fenetre(d, cloture_jours, ref=REF):
    """True while a visit of date d can still be invoiced: ref <= d + cloture_jours (6-week rule)."""
    return d <= ref and (ref - d).days <= cloture_jours


def delai_app(visites, facts, ref=REF):
    """Grace period (days) of reports sent by the field app, measured on invoices dated <= ref:
    median delay visit -> invoice plus a margin up to the 99th percentile, i.e. the 99th percentile.
    Returns (median, threshold, number of invoices)."""
    par_id = {(v["site"], v["id"]): v for v in visites if v["rapport"] == "app"}
    d = sorted((f["date"] - v["date"]).days for f in facts
               if f["ref"] and f["date"] and f["date"] <= ref
               and (v := par_id.get((f["site"], f["ref"]))) and v["date"])
    if not d:
        return None, 0, 0
    return d[len(d) // 2], d[min(len(d) - 1, math.ceil(0.99 * len(d)) - 1)], len(d)


def bons_a_facturer(visites, facts, cloture_jours, ref=REF):
    """R-BON as seen on `ref`: visits not invoiced (visites_sans_facture) still inside the closing window,
    and known to the office on `ref` (connu_le: typing date of a Lyon paper slip, visit date otherwise);
    the countdown always starts at the visit. A report sent by the app is only queued once older than the app's measured grace period
    (delai_app); younger ones are returned apart, 'à surveiller'.
    Returns (queued, watched)."""
    nf, _ = visites_sans_facture(visites, facts, ref)
    _, seuil, _ = delai_app(visites, facts, ref)
    file, surveiller = [], []
    for v in nf:
        if not dans_fenetre(v["date"], cloture_jours, ref) or not (v["connu_le"] and v["connu_le"] <= ref):
            continue
        (surveiller if v["rapport"] == "app" and (ref - v["date"]).days <= seuil else file).append(v)
    return file, surveiller


def factures_a_tort(visites, facts):
    """Lyon invoices billed above the contract formula of the machine (customer under contract):
    invoiced HT exceeds the expected amount by more than 1 EUR. They are disputable, not receivables."""
    par_bon = {v["id"]: v for v in visites if v["site"] == "Lyon"}
    out = {}
    for f in facts:
        if f["site"] != "Lyon" or not f["ref"]:
            continue
        v = par_bon.get(f["ref"])
        if v and v["formule_eq"] and f["ht"] is not None and f["ht"] - v["attendu_eq"] > 1:
            out[f["numero"]] = round(f["ht"] - v["attendu_eq"], 2)
    return out


def ouvertes(facts, ref=REF):
    """Invoices issued by the reference date and not settled by it."""
    return [f for f in facts if f["date"] and f["date"] <= ref
            and not (f["reglement"] and f["reglement"] <= ref)]


def retard(f, ref=REF):
    return (ref - f["echeance"]).days


def echues_sans_relance(facts, a_tort, ref=REF):
    """R-REL: open invoices 31-180 days past due, amount due > 0, no reminder recorded (counter = 0),
    excluding the Lyon invoices wrongly issued to customers under contract. Beyond 180 days, see
    contentieux()."""
    return [f for f in ouvertes(facts, ref)
            if f["echeance"] and SEUIL_RELANCE < retard(f, ref) <= SEUIL_CONTENTIEUX
            and (f["ttc"] or 0) > 0 and not f["relances"] and f["numero"] not in a_tort]


def contentieux(facts, a_tort, ref=REF):
    """R-CTX: open invoices more than 180 days past due (any reminder count), amount due > 0, excluding
    the Lyon invoices wrongly issued. The history shows none of them gets paid (probabilite_paiement):
    a reminder is useless, the CFO must decide between a payment order and a write-off."""
    return [f for f in ouvertes(facts, ref)
            if f["echeance"] and retard(f, ref) > SEUIL_CONTENTIEUX
            and (f["ttc"] or 0) > 0 and f["numero"] not in a_tort]


# ---------------------------------------------------------------- measured rates

def courbe_paiement(facts, debut, ref=REF, avec_relance=None):
    """Monthly payment curve of invoices still unpaid `debut` days past due.

    Cohort: invoices with amount > 0, unpaid at due date + debut, observable 180 days after that
    (due + debut + 180 <= ref); optionally only those with (True) / without (False) a reminder.
    Returns ([share paid in month k for k = 1..6], cohort size)."""
    n, payes = 0, [0] * 6
    for f in facts:
        if not f["echeance"] or (f["ttc"] or 0) <= 0:
            continue
        t0 = f["echeance"] + timedelta(days=debut)
        if t0 + timedelta(days=180) > ref or (f["reglement"] and f["reglement"] <= t0):
            continue
        if avec_relance is not None and bool(f["relances"]) != avec_relance:
            continue
        n += 1
        if f["reglement"]:
            k = (f["reglement"] - t0).days // 30
            if 0 <= k < 6:
                payes[k] += 1
    return ([p / n for p in payes] if n else [0.0] * 6), n


def tranche(age):
    """Age band (days past due) whose start is used to measure the payment probability."""
    return max(t for t in TRANCHES if t <= age)


def probabilite_paiement(facts, age, ref=REF):
    """Share of historical invoices unpaid at the start of `age`'s band that got paid within 6 months."""
    c, _ = courbe_paiement(facts, tranche(age), ref)
    return sum(c)


def delais_paiement(facts, natures, site=None, ref=REF):
    """Delays invoice -> payment (days) of invoices observable for 210 days, and the cohort size."""
    obs = [f for f in facts if f["nature"] in natures and (site is None or f["site"] == site)
           and f["date"] and f["date"] + timedelta(days=210) <= ref and (f["ttc"] or 0) > 0]
    return [(f["reglement"] - f["date"]).days for f in obs if f["reglement"] and f["reglement"] <= ref], len(obs)


def taux_paiement(facts, natures, site=None, ref=REF):
    d, n = delais_paiement(facts, natures, site, ref)
    return len(d) / n if n else 0.0


# ---------------------------------------------------------------- contracts

def anniversaire(d, n):
    """Same day n years later (29 February -> 28 February)."""
    try:
        return d.replace(year=d.year + n)
    except ValueError:
        return date(d.year + n, 2, 28)


def premier_terme(c):
    """Eve of the first anniversary of the contract start."""
    return anniversaire(c["debut"], 1) - timedelta(days=1)


def terme_courant(c, ref=REF):
    """Term in force on `ref`: eve of the first anniversary of the start that is >= ref,
    or the end date if the contract ended before that."""
    n = 0
    while True:
        d = anniversaire(c["debut"], n) - timedelta(days=1)
        if d >= ref:
            return min(d, c["fin"]) if c["fin"] else d
        n += 1


RE_CT = re.compile(r"CT-(?:IDF|LY)-\d+")
RE_RENOUV = re.compile(r"renouvel|proposition|reconduction")


def propositions(mails, ref=REF):
    """contract id -> (date, mail) of the last renewal mail (contrats@) citing it, sent by `ref`."""
    der = {}
    for m in mails:
        d = m["date"][:10]
        if d > ref.isoformat():
            continue
        txt = m["objet"] + m["corps"]
        if not RE_RENOUV.search(txt.lower()):
            continue
        for cid in RE_CT.findall(txt):
            if d > der.get(cid, ("", None))[0]:
                der[cid] = (d, m)
    return der


def renouvellements_sans_proposition(ctrs, mails, ref=REF, horizon=HORIZON_REN):
    """R-REN as seen on `ref`: express contracts in force on `ref` whose term falls between ref and
    horizon, with no renewal mail sent within 120 days before that term. Returns [(contract, term)]."""
    der = propositions(mails, ref)
    out = []
    for c in ctrs:
        if c["reconduction"] != "expresse" or c["debut"] > ref or (c["fin"] and c["fin"] < ref):
            continue
        t = terme_courant(c, ref)
        if not (ref <= t <= horizon):
            continue
        last = der.get(c["id"])
        if last and date.fromisoformat(last[0]) >= t - timedelta(days=FENETRE_PROPOSITION):
            continue
        out.append((c, t))
    return out


def perte_contrats(ctrs, mails, ref=REF):
    """Lapse rate of express contracts past their first term, without / with a renewal mail citing them.
    Returns {False: (lost, total, lost list), True: (...)}."""
    der = propositions(mails, ref)
    out = {}
    for avec in (False, True):
        g = [c for c in ctrs if c["reconduction"] == "expresse" and premier_terme(c) < ref
             and (c["id"] in der) == avec]
        perdus = [c for c in g if c["statut"] == "échu non renouvelé"]
        out[avec] = (len(perdus), len(g), perdus)
    return out


# ---------------------------------------------------------------- priority (one euro scale)

def euros_attendus(action, r):
    """Expected cash (EUR TTC) if the action is done today — the common scale of all types.
    r carries the measured rates:
    - bon: amount HT x (1 + VAT) x observed payment rate of the site's intervention invoices
      (lost entirely after the 6-week cut-off, so the whole amount is at stake);
    - relance: amount due x (share paid within 6 months WITH a reminder - WITHOUT a reminder), measured on
      the history for the invoice's age band: only the gain the reminder brings, never the cash that
      comes in anyway;
    - renouvellement: annual amount HT x (1 + VAT) x (lapse rate without proposal - with proposal);
    - contentieux: the same reminder gain measured beyond 180 days (0 in the history).
    """
    t, m = action["type"], action["montant"]
    if t == "bon":
        return m * (1 + r["tva"]) * r["paiement_bons"][action["site"]]
    if t == "renouvellement":
        return m * (1 + r["tva"]) * r["delta_perte"]
    return m * r["gain_relance"][action["_tranche"]]


def priorites(actions, r):
    """euros_attendus on each action; priorite = round(100 x ln(1 + e) / ln(1 + e_max)) over the queue,
    and 0 when the measured gain is not positive (the action brings nothing measurable)."""
    for a in actions:
        a["euros_attendus"] = round(euros_attendus(a, r), 2)
    emax = max([a["euros_attendus"] for a in actions] + [1])
    for a in actions:
        e = a["euros_attendus"]
        a["priorite"] = int(round(100 * math.log1p(e) / math.log1p(emax))) if e > 0 else 0
    return actions
