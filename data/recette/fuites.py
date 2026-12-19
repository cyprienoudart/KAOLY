"""What the data proves (history, NOT actionable, never to be added to the cash): fuites.json."""
import statistics
from datetime import timedelta

import detecteurs as D

CMD = "python3 data/recette/build.py  # puis lire data/out/recette/fuites.json, constat "


def _somme(xs, cle):
    return round(sum(x[cle] or 0 for x in xs), 2)


def fuites(X, ctx):
    cut = D.REF - timedelta(days=X["cond"]["cloture_jours"])
    nf = ctx["non_fact"]
    ly = sorted([v for v in nf if v["site"] == "Lyon" and v["date"] < cut], key=lambda v: -v["attendu"])
    ly12 = [v for v in ly if v["date"] >= cut - timedelta(days=365)]
    constats = []

    def ajoute(id_, titre, chiffre, unite, definition, exemples):
        constats.append(dict(id=id_, titre=titre, chiffre=chiffre, unite=unite, definition=definition,
                             commande=CMD + id_, exemples=exemples[:5], nature="mesure"))

    ajoute("lyon_non_facturees", f"Lyon : {len(ly)} visites jamais facturées",
           _somme(ly, "attendu"), "€ HT",
           f"{len(ly)} visites Lyon terminées avant le {cut:%d/%m/%Y} (clôture de {X['cond']['cloture_jours']} jours échue), facturables selon la grille 2026, "
           "client sans aucun contrat à la date, aucune facture portant le n° de bon, aucune facture d'intervention "
           f"sans référence du même client dans les 90 jours (tout montant, 1 pour 1). Dont 12 derniers mois : "
           f"{len(ly12)} visites, {_somme(ly12, 'attendu'):.0f} € HT.",
           [v["id"] for v in ly])

    # Paris before / after the field app (rapport = papier / app)
    cand = [v for v in X["visites"] if v["site"] == "Paris" and v["statut"] == "terminee" and v["attendu"] > 0
            and v["contrat_client"] is None and v["date"] and v["date"] < cut]
    ids_nf = {v["id"] for v in nf}
    for mode, lib in (("papier", "avant l'appli (bons papier)"), ("app", "depuis l'appli terrain")):
        c = [v for v in cand if v["rapport"] == mode]
        n = [v for v in c if v["id"] in ids_nf]
        ajoute(f"paris_non_facturees_{mode}", f"Paris {lib} : {len(n)} visites non facturées sur {len(c)}",
               round(100 * len(n) / len(c), 1) if c else 0.0, "%",
               f"Même définition qu'à Lyon, visites Paris dont le rapport est « {mode} » : {len(n)} / {len(c)} "
               f"visites facturables hors contrat, {_somme(n, 'attendu'):.0f} € HT.",
               [v["id"] for v in sorted(n, key=lambda v: -v["attendu"])])

    a_tort = ctx["a_tort"]
    ouv = D.ouvertes(X["facts"])
    o90 = [f for f in ouv if f["echeance"] and (D.REF - f["echeance"]).days > 90 and f["numero"] not in a_tort]
    ajoute("creances_90j_nettes", f"{len(o90)} factures échues depuis plus de 90 jours",
           _somme(o90, "ttc"), "€ TTC",
           f"Factures émises au plus tard le 01/12/2026, non réglées à cette date, échéance dépassée de plus de 90 jours ; "
           f"hors factures Lyon émises à tort à des clients sous contrat. HT : {_somme(o90, 'ht'):.0f} €.",
           [f["numero"] for f in sorted(o90, key=lambda f: -(f["ttc"] or 0))])

    o30 = [f for f in ouv if f["echeance"] and (D.REF - f["echeance"]).days > D.SEUIL_RELANCE
           and f["numero"] not in a_tort]
    z = [f for f in o30 if not f["relances"]]
    ajoute("echues_30j_sans_relance", f"{len(z)} factures échues sur {len(o30)} sans aucune relance enregistrée",
           round(100 * len(z) / len(o30), 1), "%",
           f"Échues depuis plus de 30 jours, non réglées au 01/12/2026, compteur de relances à 0 (Lyon : case vide = 0) ; "
           f"{_somme(z, 'ttc'):.0f} € TTC. Le compteur n'a pas de date : on ne sait pas quand une relance a eu lieu.",
           [f["numero"] for f in sorted(z, key=lambda f: -(f["ttc"] or 0))])

    ajoute("factures_lyon_a_tort", f"Lyon : {len(a_tort)} factures au-dessus du contrat du client",
           round(sum(a_tort.values()), 2), "€ HT",
           "Factures Lyon d'intervention dont le HT dépasse de plus de 1 € le montant dû selon la formule du contrat "
           "qui couvre l'équipement (parc) : un passif (avoirs, litiges), pas de l'encours à relancer.",
           sorted(a_tort, key=lambda k: -a_tort[k]))

    # express contracts at term: lapse rate with / without a renewal proposal
    for avec in (False, True):
        nperdus, ng, perdus = ctx["taux"]["perte"][avec]
        lib = "avec" if avec else "sans"
        ajoute(f"contrats_perdus_{lib}_proposition",
               f"Contrats exprès arrivés à terme {lib} proposition : {nperdus} perdus sur {ng}",
               round(100 * nperdus / ng, 1) if ng else 0.0, "%",
               f"Contrats à reconduction expresse dont le premier terme est passé au 01/12/2026, {lib} courriel de "
               f"renouvellement de contrats@ qui les cite ; part « échu non renouvelé ». Prix annuel perdu : "
               f"{_somme(perdus, 'prix'):.0f} € HT.",
               [c["id"] for c in sorted(perdus, key=lambda c: -c["prix"])])

    # what a reminder changes, measured: payment within 6 months of invoices unpaid 30 days past due
    for avec, lib in ((True, "relancees"), (False, "non_relancees")):
        c, n = D.courbe_paiement(X["facts"], D.SEUIL_RELANCE, avec_relance=avec)
        ajoute(f"paiement_30j_{lib}",
               f"Factures impayées 30 j après échéance, {lib.replace('_', ' ')} : {100 * sum(c):.1f} % payées sous 6 mois",
               round(100 * sum(c), 1), "%",
               f"Cohorte de {n} factures encore impayées 30 jours après échéance, observables 6 mois de plus, "
               f"{'avec au moins une' if avec else 'sans aucune'} relance enregistrée. L'écart entre relancées et non "
               "relancées est quasi nul : la relance telle qu'elle est faite aujourd'hui ne change pas le paiement.", [])
    c, n = D.courbe_paiement(X["facts"], D.SEUIL_CONTENTIEUX)
    vieux = D.contentieux(X["facts"], a_tort)
    ajoute("paiement_apres_180j", f"Factures impayées 180 j après échéance : {100 * sum(c):.1f} % payées ensuite",
           round(100 * sum(c), 1), "%",
           f"Sur {n} factures historiques encore impayées 180 jours après échéance, part payée dans les 6 mois "
           f"suivants. Aujourd'hui {len(vieux)} factures ({_somme(vieux, 'ttc'):.0f} € TTC) sont dans ce cas : "
           "elles passent en contentieux (injonction de payer ou perte), plus en relance.",
           [f["numero"] for f in sorted(vieux, key=lambda f: -f["ttc"])])
    med, seuil, n = D.delai_app(X["visites"], X["facts"])
    sv = ctx["surveiller"]
    ajoute("bons_app_a_surveiller", f"{len(sv)} bons de l'appli trop récents pour être en retard",
           float(len(sv)), "visites",
           f"Bons envoyés par l'appli terrain, pas encore facturés au 01/12/2026, mais datés de {seuil} jours ou moins : "
           f"le délai visite → facture de l'appli est de {med} j en médiane et {seuil} j au 99e centile ({n} factures). "
           f"Ils sortent de la file (à surveiller) ; ils n'y entrent qu'après {seuil} jours. {_somme(sv, 'attendu'):.0f} € HT.",
           [v["id"] for v in sv])

    gar, gdoc = X["remplacements"], X["gdoc"]
    nr = [x for x in gar if not x["deposee"]]
    ajoute("garanties_non_reclamees", f"{len(nr)} remplacements sous garantie jamais réclamés sur {len(gar)}",
           _somme(nr, "montant"), "€ HT",
           "Pièce de la marque de l'équipement, hors consommables du mémo achats, équipement dans sa durée de garantie "
           f"à la date de la visite, aucune demande au fichier garanties ; valeur = prix d'achat + {gdoc['forfait_mo']:g} € "
           f"de main-d'œuvre. Dont encore dans les {gdoc['delai_jours']} jours au 01/12/2026 : "
           f"{len(D.garanties_a_reclamer(gar, gdoc['delai_jours']))}.",
           [x["visite"]["id"] for x in sorted(nr, key=lambda x: -x["montant"])])

    acc = ctx["taux"]["acceptation_devis"]
    t0, tn = D.TRANCHES_DEVIS[0], D.TRANCHES_DEVIS[-1]
    env, rel = ctx["dev_envoyer"], ctx["dev_relancer"]
    ajoute("devis_acceptation_selon_delai",
           f"Devis envoyés sous {D.TRANCHES_DEVIS[1]} jours : {100 * acc[t0][0]:.1f} % acceptés, "
           f"contre {100 * acc[tn][0]:.1f} % après {tn} jours",
           round(100 * acc[t0][0], 1), "%",
           "Devis décidés (accepté, refusé, sans réponse) de commerce/devis.csv, taux d'acceptation selon le délai "
           "demande → envoi : " + " ; ".join(f"{t} j et plus : {100 * a:.1f} % ({n})" for t, (a, n) in acc.items()) +
           f". Au 01/12/2026 : {len(env)} devis jamais envoyés ({_somme(env, 'montant'):.0f} € HT) et {len(rel)} envoyés "
           f"sans réponse depuis {ctx['taux']['fenetre_devis']} jours ou moins ({_somme(rel, 'montant'):.0f} € HT ; "
           "au-delà, aucun devis de l'historique n'est accepté). Aucune relance de devis n'est enregistrée (un seul "
           "courriel par devis dans devis@, appels entrants seulement) : l'effet d'une relance n'est pas mesurable.",
           [d["id"] for d in sorted(env, key=lambda d: -d["montant"])])

    dbl = X["doubles"]
    croises = [x for x in dbl if x["double"]["site"] != x["garde"]["site"]]
    actifs = [x for x in dbl if x["renvois"]]
    raisons = {}
    for x in dbl:
        raisons[x["raison"]] = raisons.get(x["raison"], 0) + 1
    ajoute("clients_en_double", f"{len(dbl)} comptes clients en double, dont {len(croises)} entre Paris et Lyon",
           float(len(dbl)), "comptes",
           "Comptes des deux CRM (Sellsy Paris, EBP Lyon) qui désignent un client déjà présent : "
           + ", ".join(f"{n} par {r}" for r, n in sorted(raisons.items())) + f". {len(croises)} clients de Lyon "
           f"ont aussi un compte dans le CRM de Paris ; {len(actifs)} doublons sont encore cités par "
           f"{sum(x['renvois'] for x in actifs)} lignes des exports. La couche propre les fusionne dans les "
           "chiffres ; chaque doublon est une action R-DON-1 (fermer le compte dans son CRM). "
           "Exemples : doublon → compte gardé.",
           [f"{x['double']['id']} → {x['garde']['id']}" for x in croises + [x for x in dbl if x not in croises]])
    amb = ctx["ambigues"]
    nb = sum(len(g["visites"]) for g in amb)
    ajoute("bons_lyon_initiales_ambigues", f"Lyon : {nb} bons sans technicien certain (initiales partagées)",
           float(nb), "visites",
           "Bons Lyon signés d'initiales que portent plusieurs techniciens en poste le jour de la visite : "
           + " ; ".join(f"« {g['initiales']} » {len(g['visites'])} bons ({', '.join(g['candidats'])})" for g in amb)
           + ". Une action R-DON-2 par paire d'initiales.",
           [v["id"] for g in amb for v in g["visites"]])

    return dict(constats=constats, entretiens=entretiens(X, ctx, ly, o30, gar, cand, ids_nf),
                avertissement="Historique mesuré, non actionnable : ne jamais additionner à la trésorerie.")


def entretiens(X, ctx, ly, o30, gar, cand, ids_nf):
    V, facts = X["visites"], X["facts"]
    out = []
    # 1. President
    ids_cand = {v["id"] for v in cand}
    pa = [v for v in ctx["non_fact"] if v["site"] == "Paris" and v["id"] in ids_cand]
    out.append(dict(qui="Présidente", affirmation="« Je suis sûre qu'on facture tout ce qu'on fait. »", verdict="faux",
                    preuve=f"Lyon : {len(ly)} visites jamais facturées ({_somme(ly, 'attendu'):.0f} € HT) ; "
                           f"Paris : {len(pa)} ({_somme(pa, 'attendu'):.0f} € HT), surtout avant l'appli. Constat lyon_non_facturees."))
    # 2. Operations director: J+2 instead of ~J+15
    ref_v = {v["id"]: v for v in V if v["site"] == "Paris"}
    delais = {"papier": [], "app": []}
    for f in facts:
        v = ref_v.get(f["ref"]) if f["site"] == "Paris" and f["ref"] else None
        if v and v["date"]:
            delais[v["rapport"]].append((f["date"] - v["date"]).days)
    mp, ma = statistics.median(delais["papier"]), statistics.median(delais["app"])
    out.append(dict(qui="Directeur des opérations (note appli terrain)",
                    affirmation="« La facturation part à J+2 au lieu de J+15 environ. »", verdict="vrai",
                    preuve=f"Délai médian visite → facture à Paris : {mp:g} j sur bon papier, {ma:g} j avec l'appli "
                           f"(max {max(delais['app'])} j) ; {len(delais['papier']) + len(delais['app'])} factures liées."))
    # 3. Lyon agency director: half as many returns
    def ratio(site):
        dep = sum(1 for v in V if v["site"] == site and v["type"] == "depannage")
        ret = sum(1 for v in V if v["site"] == site and v["type"] == "revisite")
        return ret / dep, ret, dep
    rl, rp = ratio("Lyon"), ratio("Paris")
    out.append(dict(qui="Directeur de l'agence de Lyon",
                    affirmation="« On a deux fois moins de revisites qu'à Paris. »",
                    verdict="faux" if rl[0] > rp[0] * 0.75 else "vrai",
                    preuve=f"Retours / dépannages : Lyon {rl[1]}/{rl[2]} = {rl[0]:.3f}, Paris {rp[1]}/{rp[2]} = {rp[0]:.3f}."))
    # 4. Lyon planner: travel billed to Confort customers
    a_tort = ctx["a_tort"]
    out.append(dict(qui="Planificatrice Lyon",
                    affirmation="« On facture parfois le déplacement à des clients Confort et ils râlent. »",
                    verdict="vrai",
                    preuve=f"{len(a_tort)} factures Lyon au-dessus du contrat de l'équipement, {sum(a_tort.values()):.0f} € HT "
                           "de trop-facturé, toutes formules confondues. Constat factures_lyon_a_tort."))
    # 5. Buyer: we miss half the warranties
    nr = sum(1 for x in gar if not x["deposee"])
    out.append(dict(qui="Acheteuse (garanties)", affirmation="« J'ai l'impression qu'on en rate la moitié. »",
                    verdict="vrai" if nr / len(gar) >= 0.5 else "à moitié",
                    preuve=f"{nr} remplacements éligibles sur {len(gar)} jamais réclamés ({100 * nr / len(gar):.0f} %). "
                           "Constat garanties_non_reclamees."))
    # 6. CFO: DSO around 50 days
    payees = [(f["reglement"] - f["date"]).days for f in facts if f["reglement"] and f["date"] and f["reglement"] <= D.REF]
    encours = sum(f["ttc"] or 0 for f in D.ouvertes(facts))
    ca12 = sum(f["ttc"] or 0 for f in facts if f["date"] and D.REF - timedelta(days=365) < f["date"] <= D.REF)
    dso = encours / ca12 * 365
    out.append(dict(qui="DAF", affirmation="« Notre DSO tourne autour de 50 jours. »", verdict="à moitié",
                    preuve=f"Délai moyen de paiement des factures réglées : {statistics.mean(payees):.1f} j ; "
                           f"DSO par l'encours ({encours:.0f} € TTC / {ca12:.0f} € TTC facturés sur 12 mois × 365) : {dso:.0f} j."))
    # 7. Collections: big amounts first
    par = [f for f in o30 if f["site"] == "Paris"]
    def part0(xs):
        return sum(1 for f in xs if not f["relances"]) / len(xs) if xs else 0.0
    gros = [f for f in par if (f["ttc"] or 0) > 5000]
    petits = [f for f in par if 0 < (f["ttc"] or 0) < 300]
    out.append(dict(qui="Chargée de recouvrement",
                    affirmation="« Je relance d'abord les gros montants. »",
                    verdict="faux" if part0(gros) >= part0(petits) else "vrai",
                    preuve=f"Paris, échues > 30 j : {100 * part0(gros):.0f} % des factures > 5 000 € TTC sans aucune relance, "
                           f"contre {100 * part0(petits):.0f} % des < 300 € ({len(gros)} et {len(petits)} factures)."))
    return out
