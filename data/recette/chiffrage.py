"""Price a visit with the 2026 rate card and the contract conditions.

`chiffrer` returns the breakdown lines; the amount is always their sum, so the two can never drift.
Rules (grille_tarifaire_2026.md, conditions_contrats_2026.md):
- travel flat fee, unless the formula includes it or the visit is a return (never re-billed);
- labour by started half hour, one hour minimum, unless the formula includes it; a return's labour
  is billed only outside a contract;
- parts at catalogue sale price, unless the formula includes them;
- leak test flat fee outside a contract;
- absent customer: travel outside a contract, nothing under contract;
- preventive visit, pre-quote visit, installation: 0 here (contract or quote).
"""
import math


class Couverture:
    """Which contract covers a visit, at the date of the visit."""

    def __init__(self, contrats, parc, clients=()):
        self.par_id = {c["id"]: c for c in contrats}
        # customers sharing the same SIRET are one company filed under several ids (CRM duplicates)
        par_siret = {}
        for c in clients:
            if c.get("siret"):
                par_siret.setdefault(c["siret"], []).append(c["id"])
        self.jumeaux = {i: ids for ids in par_siret.values() if len(ids) > 1 for i in ids}
        self.par_client = {}
        for c in contrats:
            self.par_client.setdefault(c["client"], []).append(c)
        self.eq2ct = {e: p["contrat"] for e, p in parc.items() if p["contrat"]}

    @staticmethod
    def actif(c, d):
        return d is not None and c["debut"] <= d and (c["fin"] is None or d <= c["fin"])

    def contrat_client(self, client, d, contrat_visite=None):
        """Contract under which the customer is served at date d (used by R-BON, fuites, clients.json):
        the contract written on the visit if active, else any contract of the customer, else any
        contract of a customer with the same SIRET."""
        c = self.par_id.get(contrat_visite)
        if c and self.actif(c, d):
            return c
        for cid in [client] + [j for j in self.jumeaux.get(client, []) if j != client]:
            for c in self.par_client.get(cid, []):
                if self.actif(c, d):
                    return c
        return None

    def contrat_equipement(self, contrat_visite, equipement, d):
        """Contract that covers this machine at date d (visit's contract, else the machine's in the parc)."""
        c = self.par_id.get(contrat_visite)
        if c and self.actif(c, d):
            return c
        c = self.par_id.get(self.eq2ct.get(equipement))
        if c and self.actif(c, d):
            return c
        return None


def main_oeuvre(minutes, taux_h, pas_min, minimum_min):
    """Number of billed half-hours (as hours) and amount: started steps, with a minimum."""
    if minutes is None or minutes <= 0:
        return 0.0, 0.0
    pas = max(math.ceil(minimum_min / pas_min), math.ceil(minutes / pas_min))
    heures = pas * pas_min / 60
    return heures, round(heures * taux_h, 2)


def chiffrer(visite, formule, grille, conditions, pieces_visite, catalogue):
    """Breakdown lines of the amount due for a visit. `formule` is None outside a contract."""
    g = grille[visite["site"]]
    f = conditions["formules"].get(formule) if formule else None
    src_g = "data/raw/data/documents/grille_tarifaire_2026.md"
    lignes = []
    typ, statut = visite["type"], visite["statut"]
    if statut == "annulee":
        return lignes
    if statut == "client_absent":
        if f is None:
            lignes.append(dict(libelle="Déplacement (client absent)", quantite=1,
                               prix_unitaire=g["deplacement"], total=g["deplacement"], source=src_g))
        return lignes
    if typ in ("preventive", "visite_devis", "installation"):
        return lignes
    if typ == "controle_etancheite":
        if f is None or not f["controle_inclus"]:
            lignes.append(dict(libelle="Contrôle d'étanchéité réglementaire (forfait)", quantite=1,
                               prix_unitaire=g["controle_etancheite"], total=g["controle_etancheite"], source=src_g))
        return lignes
    if typ not in ("depannage", "revisite"):
        return lignes
    retour = typ == "revisite"
    if not retour and (f is None or not f["deplacement_inclus"]):
        lignes.append(dict(libelle="Déplacement (forfait)", quantite=1, prix_unitaire=g["deplacement"],
                           total=g["deplacement"], source=src_g))
    mo_due = f is None if retour else (f is None or not f["main_oeuvre_incluse"])
    if mo_due:
        h, montant = main_oeuvre(visite["minutes"], g["main_oeuvre_h"], g["pas_min"], g["minimum_min"])
        if montant:
            lignes.append(dict(libelle=f"Main-d'œuvre ({visite['minutes']:g} min sur site, par demi-heure entamée)",
                               quantite=h, prix_unitaire=g["main_oeuvre_h"], total=montant, source=src_g))
    if f is None or not f["pieces_incluses"]:
        for p in pieces_visite:
            c = catalogue.get(p["ref"])
            if c is None:
                continue
            lignes.append(dict(libelle=f"{c['libelle']} ({p['ref']})", quantite=p["quantite"],
                               prix_unitaire=c["vente"], total=round(p["quantite"] * c["vente"], 2),
                               source="data/raw/data/stock/catalogue_pieces.csv"))
    return lignes


def total(lignes):
    return round(sum(l["total"] for l in lignes), 2)
