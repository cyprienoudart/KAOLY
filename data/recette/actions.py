"""Turn detector hits into queue items (contract: actions.json)."""
from datetime import timedelta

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
