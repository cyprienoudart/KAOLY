"""The CEO's daily brief (contract: brief.json).

Every figure is computed here from the raw exports or taken from the other outputs of build.py:
- decisions: at most MAX_DECISIONS cards, only what needs the CEO, sorted by stake;
- equipes: what each team carries today (from equipes.json), HT and TTC never added together;
- fuites: the measured findings of fuites.json, history only (never added to cash).
The potential of the installed base without contract is computed once by data/moteur (task 1.1.11).
"""
import calendar
import re
from datetime import date

import charge as C
import detecteurs as D
import grille as G

MAX_DECISIONS = 3
PRESIDENTE = C.BRUT / "entretiens" / "01_presidente.md"


def seuil_devis_ceo(chemin=PRESIDENTE):
    """Quote amount (EUR HT) above which the CEO reads and signs the quote herself, read from her interview:
    « Relire et signer les devis > 20 k€ | hebdo | 2 h | oui »."""
    for n, l in enumerate(open(chemin, encoding="utf-8"), start=1):
        m = re.search(r"signer les devis > (\d+) k€", l)
        if m:
            return dict(valeur=int(m.group(1)) * 1000, base="HT", fichier=C.rel(chemin), ligne=n,
                        justification=("La présidente relit et signe elle-même les devis au-delà de ce montant "
                                       f"(entretien, « {l.strip().strip('|').split('|')[0].strip()} »)."))
    raise ValueError(f"seuil de signature des devis introuvable dans {C.rel(chemin)}")


SEUIL_DEVIS_CEO = seuil_devis_ceo()


def delai_proposition_mois(texte):
    """Months before the term by which the contract manager must send the renewal proposal, read from
    conditions_contrats_2026.md: « envoyer la proposition au moins un mois avant l'échéance »."""
    m = re.search(r"envoyer la proposition au moins (\w+) mois avant l'échéance", texte)
    if not m:
        raise ValueError("délai d'envoi de la proposition de renouvellement introuvable dans conditions_contrats_2026.md")
    return int(m.group(1)) if m.group(1).isdigit() else G.NOMBRES[m.group(1).lower()]


def mois_avant(d, n):
    """Same day n months earlier (clamped to the last day of that month)."""
    y, mo = divmod(d.month - 1 - n, 12)
    y, mo = d.year + y, mo + 1
    return date(y, mo, min(d.day, calendar.monthrange(y, mo)[1]))


def montant_ht(a, tva):
    """Stake of an action in EUR HT, to sort decisions on one scale (TTC / (1 + measured VAT))."""
    return a["montant"] if a["montant_base"] == "HT" else a["montant"] / (1 + tva)


def ligne_action(a):
    p = a["preuves"][0]
    return dict(id=a["id"], titre=a["titre"], montant=a["montant"], montant_base=a["montant_base"],
                raison=a["raison"], poste=a["poste"], source=dict(fichier=p["fichier"], ligne=p["ligne"]))


def decision(id_, regle, titre, question, acts, tva):
    bases = {a["montant_base"] for a in acts}
    if len(bases) != 1:
        raise ValueError(f"décision {id_} : montants HT et TTC mêlés")
    return dict(id=id_, regle=regle, titre=titre, question=question, nb_actions=len(acts),
                montant=round(sum(a["montant"] for a in acts), 2), montant_base=bases.pop(),
                enjeu_ht=round(sum(montant_ht(a, tva) for a in acts), 2),
                actions=[ligne_action(a) for a in acts])


def trier_decisions(cands, n=MAX_DECISIONS):
    """Decisions with at least one action, by decreasing stake (EUR HT), then id; at most n."""
    return sorted((d for d in cands if d["nb_actions"]), key=lambda d: (-d["enjeu_ht"], d["id"]))[:n]


def decisions_ceo(actions, tva, conditions_texte, seuil=SEUIL_DEVIS_CEO, ref=D.REF):
    eur = lambda x: f"{x:,.0f}".replace(",", " ")  # noqa: E731
    cands = []

    dev = sorted((a for a in actions if a["type"] == "devis" and a["montant"] > seuil["valeur"]),
                 key=lambda a: (-a["montant"], a["id"]))
    cands.append(decision(
        "devis_a_signer", "R-DEV", f"{len(dev)} devis au-dessus de {eur(seuil['valeur'])} € HT à signer ou à relancer",
        (f"Ces devis dépassent le seuil où la présidente signe elle-même ({C.rel(PRESIDENTE)}, ligne {seuil['ligne']}) : "
         "les jamais envoyés attendent sa signature, les envoyés sans réponse sa relance."), dev, tva))

    ctx = sorted((a for a in actions if a["type"] == "contentieux"), key=lambda a: (-a["montant"], a["id"]))[:1]
    cands.append(decision(
        "plus_gros_contentieux", "R-CTX", "Plus grosse créance de plus de 180 jours : injonction de payer ou perte",
        ("Aucune facture de l'historique n'a été payée au-delà de 180 jours de retard : une relance n'y changera rien. "
         "C'est une décision, pas de l'argent à encaisser."), ctx, tva))

    mois = delai_proposition_mois(conditions_texte)
    ren = sorted((a for a in actions if a["type"] == "renouvellement"
                  and ref > mois_avant(date.fromisoformat(a["date_limite"]), mois)),
                 key=lambda a: (a["jours_restants"], -a["montant"], a["id"]))
    cands.append(decision(
        "renouvellements_en_retard", "R-REN",
        f"{len(ren)} contrats à échéance dans moins de {mois} mois, sans proposition de renouvellement",
        (f"Les conditions 2026 imposent la proposition au moins {mois} mois avant l'échéance ; ce délai est passé. "
         "Sans signature, le contrat s'arrête à l'échéance (reconduction expresse)."), ren, tva))
    return trier_decisions(cands)


def par_equipe(equipes):
    """Totals per team from equipes.json: one amount per base (HT, TTC) and the expected euros, never mixed."""
    out = {}
    for e in equipes:
        t = out.setdefault(e["equipe"], dict(equipe=e["equipe"], nb_actions=0, montant_ht=0.0, montant_ttc=0.0,
                                             euros_attendus=0.0, postes=[]))
        t["nb_actions"] += e["nb_actions"]
        if e["montant_base"] == "HT":
            t["montant_ht"] += e["montant"]
        elif e["montant_base"] == "TTC":
            t["montant_ttc"] += e["montant"]
        t["euros_attendus"] += e["euros_attendus"]
        t["postes"].append(dict(poste=e["poste"], site=e["site"], nb_actions=e["nb_actions"], montant=e["montant"],
                                montant_base=e["montant_base"], euros_attendus=e["euros_attendus"]))
    for t in out.values():
        for k in ("montant_ht", "montant_ttc", "euros_attendus"):
            t[k] = round(t[k], 2)
    return list(out.values())


def brief(X, actions, equipes, fuites, commande):
    texte = open(C.F["conditions"], encoding="utf-8").read()
    return dict(
        date_reference=D.REF.isoformat(), commande=commande,
        seuil_devis=SEUIL_DEVIS_CEO, max_decisions=MAX_DECISIONS,
        decisions=decisions_ceo(actions, X["tva"], texte),
        equipes=par_equipe(equipes),
        fuites=dict(avertissement=fuites["avertissement"],
                    constats=[dict(id=c["id"], titre=c["titre"], chiffre=c["chiffre"], unite=c["unite"])
                              for c in fuites["constats"]]),
    )
