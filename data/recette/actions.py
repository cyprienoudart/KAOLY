"""Turn detector hits into queue items (contract: actions.json)."""
from datetime import timedelta

import charge as C
import detecteurs as D
import export


def eur(x):
    s = f"{x:,.2f}".replace(",", " ").replace(".", ",")
    return f"{s} €"


def qte(x):
    return f"{x:g}".replace(".", ",")


def jj(d):
    return d.strftime("%d/%m/%Y")


CHAMPS_VISITE = ("intervention_id", "N° bon", "client_ref", "Code client", "type", "Type",
                 "debut_intervention", "Date interv", "statut", "Etat")


def preuve_visite(v):
    """Short proof of the linked visit (key fields only, the full line is in the file)."""
    return preuve(v, "id", {k: v["champs"][k] for k in CHAMPS_VISITE if k in v["champs"]})


def preuve(rec, cle_id, champs=None):
    return dict(fichier=rec["fichier"], ligne=rec["ligne"], id=rec[cle_id] if cle_id in rec else cle_id,
                champs=champs if champs is not None else dict(rec["champs"]))


class Annuaire:
    """Customer names; an invoice without customer id is resolved by its export label."""

    def __init__(self, clients):
        self.nom = {c["id"]: c["nom"] for c in clients}
        par_nom = {}
        for c in clients:
            par_nom.setdefault(normal(c["nom"]), []).append(c["id"])
        self.par_nom = par_nom

    def client(self, cid, libelle=None):
        if cid:
            return dict(id=cid, nom=self.nom.get(cid, cid))
        if libelle:
            ids = self.par_nom.get(normal(libelle), [])
            if len(ids) == 1:
                return dict(id=ids[0], nom=self.nom[ids[0]])
            return dict(id="", nom=f"{libelle} (id client absent de l'export)")
        return dict(id="", nom="Client non renseigné dans l'export")


def normal(nom):
    return " ".join(nom.lower().split())


def client_de(cid, noms, libelle=None):
    return noms.client(cid, libelle)


def action_bon(v, noms, pieces, tva, cloture):
    limite = v["date"] + timedelta(days=cloture)
    reste = (limite - D.REF).days
    m = round(sum(l["total"] for l in v["calcul"]), 2)
    nom = client_de(v["client"], noms)
    lib = {"depannage": "dépannage", "revisite": "retour", "controle_etancheite": "contrôle d'étanchéité"}.get(v["type"], v["type"])
    pr = [preuve(v, "id")] + [dict(fichier=p["fichier"], ligne=p["ligne"], id=p["ref"], champs=dict(p["champs"]))
                             for p in pieces.get(v["id"], [])]
    corps = (f"Pré-facture — {nom['nom']} ({v['client']})\n"
             f"Intervention {v['id']} du {jj(v['date'])} ({lib}).\n" +
             "\n".join(f"- {l['libelle']} : {qte(l['quantite'])} × {eur(l['prix_unitaire'])} = {eur(l['total'])}"
                       for l in v["calcul"]) +
             f"\nTotal HT : {eur(m)} · TVA {tva * 100:g} % · Total TTC : {eur(round(m * (1 + tva), 2))}\n"
             f"À émettre avant le {jj(limite)} (règle de clôture : {cloture} jours après l'intervention).")
    return dict(
        id=f"BON-{v['id']}", type="bon", site=v["site"], client=nom, montant=m, montant_base="HT",
        nature="a_facturer", date_limite=limite.isoformat(), jours_restants=reste, regle="R-BON-1",
        titre=f"Facturer le {lib} {v['id']} ({eur(m)} HT)",
        raison=(f"Visite terminée le {jj(v['date'])} chez un client sans contrat, aucune facture ne porte ce bon "
                f"ni ne peut le couvrir ; il reste {reste} jours avant la clôture ({cloture} jours après l'intervention)."),
        calcul=v["calcul"], preuves=pr,
        brouillon=dict(objet=f"Facture intervention {v['id']} du {jj(v['date'])}", corps=corps),
        export=export.ligne(v["site"], D.REF, "VE", v["client"], v["id"],
                            f"Intervention {v['id']} {jj(v['date'])}", round(m * (1 + tva), 2)),
    )


def action_relance(f, noms, visite):
    retard = D.retard(f)
    nom = client_de(f["client"], noms, f["libelle"])
    pr = [preuve(f, "numero")]
    justif = ""
    if visite:
        pr.append(preuve_visite(visite))
        justif = f" Pièce justificative : bon d'intervention {visite['id']} du {jj(visite['date'])}."
    elif f["ref"]:
        justif = f" Référence d'intervention : {f['ref']}."
    corps = (f"Bonjour,\n\nSauf erreur de notre part, la facture {f['numero']} du {jj(f['date'])}, "
             f"d'un montant de {eur(f['ttc'])} TTC, arrivée à échéance le {jj(f['echeance'])}, "
             f"reste à ce jour impayée.{justif}\n\n"
             "Pourriez-vous nous indiquer la date de règlement prévue ? Si le paiement est déjà parti, "
             "merci de ne pas tenir compte de ce message.\n\nNous restons à votre disposition pour toute question.\n\n"
             "Bien cordialement,\nService comptabilité")
    return dict(
        id=f"REL-{f['numero']}", type="relance", site=f["site"], client=nom, montant=round(f["ttc"], 2),
        montant_base="TTC", nature="a_encaisser", date_limite=None, jours_restants=None, regle="R-REL-1",
        titre=f"Relancer {nom['nom']} : {f['numero']} ({eur(f['ttc'])} TTC)",
        raison=f"Facture échue depuis {retard} jours, impayée au 01/12/2026, aucune relance enregistrée.",
        calcul=[dict(libelle=f"Reste dû facture {f['numero']}", quantite=1, prix_unitaire=round(f["ttc"], 2),
                     total=round(f["ttc"], 2), source=f["fichier"])],
        preuves=pr,
        brouillon=dict(objet=f"Facture {f['numero']} du {jj(f['date'])} — relance", corps=corps),
        export=export.ligne(f["site"], D.REF, "VE", nom["id"], f["numero"],
                            f"Relance 1 {f['numero']} échue {jj(f['echeance'])}", round(f["ttc"], 2)),
        _tranche=D.tranche(retard),
    )


def action_contentieux(f, noms, visite, proba, cohorte):
    """R-CTX: a receivable more than 180 days past due — a decision for the CFO, not a reminder."""
    retard = D.retard(f)
    nom = client_de(f["client"], noms, f["libelle"])
    pr = [preuve(f, "numero")] + ([preuve_visite(visite)] if visite else [])
    corps = (f"Note pour la DAF — créance {f['numero']} ({nom['nom']}, {nom['id'] or 'id client absent'})\n\n"
             f"- Facture du {jj(f['date'])}, échue le {jj(f['echeance'])} : {retard} jours de retard au 01/12/2026.\n"
             f"- Reste dû : {eur(f['ttc'])} TTC ({eur(f['ht'])} HT). Relances enregistrées : {int(f['relances'] or 0)}.\n"
             f"- Historique : sur {cohorte} factures encore impayées {D.SEUIL_CONTENTIEUX} jours après échéance, "
             f"{100 * proba:.1f} % ont été payées dans les 6 mois suivants. Une relance de plus ne changera rien.\n\n"
             "Décision à prendre :\n"
             "1. Injonction de payer (procédure simplifiée devant le tribunal de commerce), si le client est solvable.\n"
             "2. Passage en perte (créance irrécouvrable, avec l'expert-comptable), sinon.\n"
             + (f"Pièce justificative : bon d'intervention {visite['id']} du {jj(visite['date'])}.\n" if visite else ""))
    return dict(
        id=f"CTX-{f['numero']}", type="contentieux", site=f["site"], client=nom, montant=round(f["ttc"], 2),
        montant_base="TTC", nature="a_decider", date_limite=None, jours_restants=None, regle="R-CTX-1",
        titre=f"Décider : {f['numero']} ({eur(f['ttc'])} TTC, {retard} j de retard)",
        raison=(f"Échue depuis {retard} jours : au-delà de {D.SEUIL_CONTENTIEUX} jours, aucune facture de "
                "l'historique n'a été payée ; injonction de payer ou passage en perte."),
        calcul=[dict(libelle=f"Reste dû facture {f['numero']}", quantite=1, prix_unitaire=round(f["ttc"], 2),
                     total=round(f["ttc"], 2), source=f["fichier"])],
        preuves=pr,
        brouillon=dict(objet=f"Créance {f['numero']} — injonction de payer ou passage en perte ?", corps=corps),
        export=export.ligne(f["site"], D.REF, "OD", nom["id"], f["numero"],
                            f"Créance douteuse {f['numero']} échue {jj(f['echeance'])}", round(f["ttc"], 2)),
        _tranche=D.tranche(retard),
    )


def action_renouvellement(c, terme, noms, tva, conditions):
    reste = (terme - D.REF).days
    nom = client_de(c["client"], noms)
    f = conditions["formules"].get(c["formule"], {})
    corps = (f"Bonjour,\n\nVotre contrat de maintenance {c['formule']} {c['id']} "
             f"({c['nb_equipements']:g} équipement(s)) arrive à échéance le {jj(terme)}. "
             "Depuis 2023, il ne se reconduit pas automatiquement : sans votre accord, "
             "vos équipements ne seront plus couverts à partir du lendemain.\n\n"
             f"Nous vous proposons de le renouveler aux mêmes conditions, pour {eur(c['prix'])} HT par an "
             f"({eur(round(c['prix'] * (1 + tva), 2))} TTC), "
             f"{'visites préventives et contrôle d’étanchéité compris' if f.get('controle_inclus') else 'visites préventives comprises'}.\n\n"
             "Il vous suffit de nous retourner cette proposition signée, ou de répondre à ce message.\n\n"
             "Bien cordialement,\nGestion des contrats")
    return dict(
        id=f"REN-{c['id']}", type="renouvellement", site=c["site"], client=nom, montant=c["prix"],
        montant_base="HT", nature="a_renouveler", date_limite=terme.isoformat(), jours_restants=reste,
        regle="R-REN-1",
        titre=f"Proposer le renouvellement de {c['id']} ({c['formule']}, {eur(c['prix'])} HT/an)",
        raison=(f"Contrat à reconduction expresse qui prend fin le {jj(terme)} ; aucune proposition envoyée "
                f"dans les {D.FENETRE_PROPOSITION} jours précédents (contrats@)."),
        calcul=[dict(libelle=f"Contrat {c['formule']} {c['id']}, prix annuel en cours", quantite=1,
                     prix_unitaire=c["prix"], total=c["prix"], source=c["fichier"])],
        preuves=[preuve(c, "id")],
        brouillon=dict(objet=f"Renouvellement de votre contrat {c['id']} — échéance du {jj(terme)}", corps=corps),
        export=export.ligne(c["site"], terme + timedelta(days=1), "VE", c["client"], c["id"],
                            f"Contrat {c['formule']} {c['id']} renouvellement", round(c["prix"] * (1 + tva), 2)),
    )


def delai_tranche(t):
    """Wording of a band of TRANCHES_DEVIS: 'moins de 7 jours', 'de 7 à 13 jours', '28 jours ou plus'."""
    i = D.TRANCHES_DEVIS.index(t)
    if i == len(D.TRANCHES_DEVIS) - 1:
        return f"{t} jours ou plus"
    fin = D.TRANCHES_DEVIS[i + 1]
    return f"moins de {fin} jours" if t == 0 else f"de {t} à {fin - 1} jours"


def action_devis(d, noms, tva, taux, fenetre):
    """R-DEV: a quote never sent (send it now) or sent and unanswered (follow it up)."""
    nom = client_de(d["client"], noms)
    a_envoyer = d["statut"] == "a_envoyer"
    if a_envoyer:
        attente = (D.REF - d["demande"]).days
        tranche = D.tranche_devis(attente)
        limite, reste = None, None
        raison = (f"Demande du {jj(d['demande'])}, devis jamais envoyé ({attente} jours d'attente). Historique : "
                  f"{qte(round(100 * taux[tranche][0], 1))} % des devis envoyés {delai_tranche(tranche)} après la "
                  f"demande sont acceptés ({taux[tranche][1]} devis) ; un devis jamais envoyé n'est jamais accepté.")
        titre = f"Envoyer le devis {d['id']} à {nom['nom']} ({eur(d['montant'])} HT)"
        objet = f"Devis {d['id']} — {d['objet']}"
        corps = (f"Bonjour,\n\nSuite à votre demande du {jj(d['demande'])}, veuillez trouver ci-joint notre proposition "
                 f"{d['id']} ({d['objet'].lower()}) d'un montant de {eur(d['montant'])} HT "
                 f"({eur(round(d['montant'] * (1 + tva), 2))} TTC).\n\nNous restons à votre disposition pour en parler.\n\n"
                 "Bien cordialement,\nAdministration des ventes")
    else:
        tranche = None
        limite = d["envoi"] + timedelta(days=fenetre)
        reste = (limite - D.REF).days
        raison = (f"Devis envoyé le {jj(d['envoi'])}, sans réponse ni relance enregistrée. Dans l'historique, aucun devis "
                  f"n'est accepté plus de {fenetre} jours après l'envoi. Gain de la relance non mesurable (aucune relance "
                  "de devis enregistrée) : 0 € attendu.")
        titre = f"Relancer {nom['nom']} : devis {d['id']} ({eur(d['montant'])} HT)"
        objet = f"Votre devis {d['id']} du {jj(d['envoi'])}"
        corps = (f"Bonjour,\n\nNous vous avons adressé le {jj(d['envoi'])} notre proposition {d['id']} "
                 f"({d['objet'].lower()}, {eur(d['montant'])} HT). Avez-vous pu en prendre connaissance ? "
                 "Nous pouvons l'ajuster ou passer en parler si besoin.\n\nBien cordialement,\nAdministration des ventes")
    return dict(
        id=f"DEV-{d['id']}", type="devis", site=d["site"], client=nom, montant=d["montant"], montant_base="HT",
        nature="a_vendre", date_limite=limite.isoformat() if limite else None, jours_restants=reste, regle="R-DEV-1",
        titre=titre, raison=raison,
        calcul=[dict(libelle=f"Devis {d['id']} — {d['objet']}", quantite=1, prix_unitaire=d["montant"],
                     total=d["montant"], source=d["fichier"])],
        preuves=[preuve(d, "id")],
        brouillon=dict(objet=objet, corps=corps),
        export=export.ligne(d["site"], D.REF, "VE", d["client"], d["id"],
                            f"Devis {d['id']} {d['objet']}", round(d["montant"] * (1 + tva), 2)),
        _tranche=tranche,
    )


def action_garantie(x, noms, gdoc, taux, cohorte):
    """R-GAR: a part replaced under the manufacturer warranty, never claimed, still within the claim delay."""
    v, eq, p, c = x["visite"], x["equipement"], x["piece"], x["article"]
    limite = v["date"] + timedelta(days=gdoc["delai_jours"])
    reste = (limite - D.REF).days
    nom = client_de(v["client"], noms)
    achat = round(p["quantite"] * c["achat"], 2)
    corps = (f"Bonjour,\n\nNous sollicitons la prise en garantie de la pièce {c['ref']} ({c['libelle']}), "
             f"remplacée le {jj(v['date'])} (intervention {v['id']}) sur l'équipement {eq['id']} {eq['marque']}, "
             f"mis en service le {jj(eq['mise_en_service'])}, soit dans la garantie de "
             f"{gdoc['durees_mois'][eq['marque']]} mois.\n\n"
             f"Montant demandé : {eur(achat)} HT de pièce ({qte(p['quantite'])} × {eur(c['achat'])}) "
             f"et {eur(gdoc['forfait_mo'])} HT de forfait main-d'œuvre, soit {eur(x['montant'])} HT, par avoir.\n\n"
             "Bien cordialement,\nService achats")
    return dict(
        id=f"GAR-{v['id']}-{c['ref']}", type="garantie", site=v["site"], client=nom, montant=x["montant"],
        montant_base="HT", nature="a_reclamer", date_limite=limite.isoformat(), jours_restants=reste, regle="R-GAR-1",
        titre=f"Réclamer la garantie {eq['marque']} : {c['ref']} ({eur(x['montant'])} HT)",
        raison=(f"Pièce {eq['marque']} remplacée le {jj(v['date'])} sur un équipement mis en service le "
                f"{jj(eq['mise_en_service'])} (garantie {gdoc['durees_mois'][eq['marque']]} mois), aucune demande au "
                f"fichier garanties ; il reste {reste} jours avant le refus systématique ({gdoc['delai_jours']} jours). "
                f"{100 * taux:.0f} % des demandes faites dans le délai sont acceptées ({cohorte} demandes)."),
        calcul=[dict(libelle=f"Pièce {c['ref']} au prix d'achat", quantite=p["quantite"], prix_unitaire=c["achat"],
                     total=achat, source=c["fichier"]),
                dict(libelle="Forfait main-d'œuvre fabricant", quantite=1, prix_unitaire=gdoc["forfait_mo"],
                     total=gdoc["forfait_mo"], source=gdoc["source"])],
        preuves=[preuve_visite(v), preuve(p, "ref"), preuve(eq, "id"), preuve(c, "ref")],
        brouillon=dict(objet=f"Demande de garantie {eq['marque']} — {c['ref']}, intervention {v['id']}", corps=corps),
        export=export.ligne(v["site"], D.REF, "AC", eq["marque"], f"GAR-{v['id']}",
                            f"Avoir garantie {eq['marque']} {c['ref']}", x["montant"]),
    )


CRM = {"Paris": "Sellsy (Paris)", "Lyon": "EBP (Lyon)"}


def action_compte_double(x):
    """R-DON-1: a duplicate customer account to close in its CRM, its history moved to the account kept."""
    d, g = x["double"], x["garde"]
    critere = f"même SIRET {d['siret']}" if x["raison"] == "même SIRET" else "même nom et même adresse"
    croise = d["site"] != g["site"]
    constat = (f"Le compte {d['id']} « {d['nom']} » de {CRM[d['site']]} et le compte {g['id']} « {g['nom']} » de "
               f"{CRM[g['site']]} sont le même client ({critere}, {g['adresse']} {g['cp']} {g['ville']}).")
    suite = (f" Client de l'agence de {g['site']} aussi ouvert dans le CRM de {d['site']} : à quelle agence "
             "est-il rattaché ?" if croise else "")
    renvois = (f" {x['renvois']} lignes des exports citent encore {d['id']} au lieu de {g['id']}."
               if x["renvois"] else " Aucune ligne des exports ne cite le doublon.")
    corps = (f"{constat}{suite}\n\n"
             f"À faire dans {CRM[d['site']]} : rattacher l'historique de {d['id']} à {g['id']} "
             f"(le compte qui porte contrats et parc, ou le mieux rempli), puis fermer {d['id']}."
             f"{renvois}\n\nLa couche de données fusionne déjà les deux comptes dans les chiffres ; "
             "tant que le CRM garde le doublon, chaque nouvel export le recrée.")
    return dict(
        id=f"DON-{d['id']}", type="donnees", site=d["site"], client=dict(id=g["id"], nom=g["nom"]),
        montant=0.0, montant_base="HT", nature="a_corriger", date_limite=None, jours_restants=None,
        regle="R-DON-1",
        titre=f"Fermer le compte en double {d['id']} ({d['nom']}), doublon de {g['id']}"
              + (f" ({g['site']})" if croise else ""),
        raison=constat + suite + renvois,
        calcul=[], preuves=[preuve(d, "id"), preuve(g, "id")],
        brouillon=dict(objet=f"Fusion de comptes clients : {d['id']} → {g['id']}", corps=corps),
        export=None,
    )


EXEMPLES_BONS = 10
PLANIFICATRICE_LYON = C.BRUT / "entretiens" / "07_planificatrice_lyon.md"


def citation(chemin, motif):
    """Proof of an interview line: the first line of the file that contains `motif`."""
    for n, l in enumerate(open(chemin, encoding="utf-8"), start=1):
        if motif in l:
            return dict(fichier=C.rel(chemin), ligne=n, id="entretien", champs=dict(citation=l.strip(" -\n")))
    raise ValueError(f"« {motif} » introuvable dans {C.rel(chemin)}")


def action_initiales(g, equipe):
    """R-DON-2: Lyon slips signed with initials shared by several technicians: who did the visit?"""
    n, cands = len(g["visites"]), [equipe[m] for m in g["candidats"]]
    noms = " ou ".join(f"{s['prenom']} {s['nom']} ({s['matricule']})" for s in cands)
    debut, fin = g["visites"][-1]["date"], g["visites"][0]["date"]
    exemples = g["visites"][:EXEMPLES_BONS]
    corps = (f"Bonjour,\n\n{n} bons d'intervention saisis entre le {jj(debut)} et le {jj(fin)} sont signés "
             f"« {g['initiales']} », ce qui peut désigner {noms}, en poste ces jours-là.\n\n"
             "Pour chacun, merci d'indiquer le technicien réellement intervenu (le planning et la tournée du jour "
             "aident), en commençant par les plus récents :\n" +
             "\n".join(f"- {v['id']} du {jj(v['date'])}, client {v['client']}" for v in exemples) +
             (f"\n(… et {n - len(exemples)} autres)" if n > len(exemples) else "") +
             "\n\nÀ l'avenir, le matricule sur le bon évite la confusion.\n\nMerci,\nExploitation Lyon")
    return dict(
        id=f"DON-INITIALES-{g['initiales']}", type="donnees", site="Lyon",
        client=dict(id="", nom=f"Bons signés « {g['initiales']} »"),
        montant=0.0, montant_base="HT", nature="a_corriger", date_limite=None, jours_restants=None,
        regle="R-DON-2",
        titre=f"Attribuer {n} bons Lyon signés « {g['initiales']} » : {noms}",
        raison=(f"Initiales partagées par {len(cands)} techniciens de Lyon en poste aux mêmes dates ({noms}) : "
                f"{n} bons du {jj(debut)} au {jj(fin)} n'ont pas de technicien certain (temps passé et "
                "retours par technicien faussés). La planificatrice de Lyon le dit en entretien."),
        calcul=[],
        preuves=[preuve(s, "matricule") for s in cands] + [citation(PLANIFICATRICE_LYON, "mêmes initiales")]
                + [preuve_visite(v) for v in exemples],
        brouillon=dict(objet=f"Bons signés « {g['initiales']} » : qui est intervenu ?", corps=corps),
        export=None,
    )
