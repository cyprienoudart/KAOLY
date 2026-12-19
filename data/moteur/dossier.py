import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402
import detecteurs as D  # noqa: E402
from chiffrage import Couverture  # noqa: E402

PLANIFIEES = C.BRUT / "interventions" / "interventions_planifiees.csv"
AVANT = 3
APRES = 3
FENETRE_APPELS = 30
DEVIS_OUVERTS = ("a_envoyer", "en_attente")


def jour(iso):
    return date.fromisoformat(iso[:10])


def planifiees():
    return [dict(id=r["planif_id"], client=r["client_ref"], date=C.date_fr(r["date_prevue"]), type=r["type"],
                 statut=r["statut"], equipement=r["equipement_id"] or None, piece_attendue=r["piece_attendue"] or None,
                 origine=r["intervention_origine"] or None, notes=r["notes_dispatch"],
                 fichier=C.rel(PLANIFIEES), ligne=n)
            for n, r in C.lire_csv(PLANIFIEES)]


class Faits:
    def __init__(self, annuaire, factures, devis, evenements, contrats=None, parc=None, interventions=None):
        self.annuaire = annuaire
        self.factures = factures
        self.devis = devis
        self.couverture = Couverture(contrats if contrats is not None else C.contrats(),
                                     parc if parc is not None else C.parc(), annuaire.par_id.values())
        self.interventions = {}
        for v in (interventions if interventions is not None else C.interventions()):
            if v["client"] and v["date"]:
                self.interventions.setdefault(v["client"], []).append(v)
        for vs in self.interventions.values():
            vs.sort(key=lambda v: (v["date"], v["id"]))
        self.planifiees = {}
        for p in planifiees():
            self.planifiees.setdefault(p["client"], []).append(p)
        self.devis_client = {}
        for d in devis.values():
            self.devis_client.setdefault(d["client"], []).append(d)
        self.appels = {}
        for ev in evenements:
            if ev["source"] == "appel":
                self.appels.setdefault(ev["fil"], []).append(ev)
        self.fils_mail = fils_mail()
        self.taux_devis = D.acceptation_devis(list(devis.values()))

    def contrat(self, ev):
        c = self.couverture.contrat_client(ev["client_id"], jour(ev["date"])) if ev["client_id"] else None
        if c is None:
            return None
        return dict(id=c["id"], formule=c["formule"], debut=C.iso(c["debut"]), fin=C.iso(c["fin"]),
                    prix_annuel_ht=c["prix"], statut=c["statut"], fichier=c["fichier"], ligne=c["ligne"])

    def liste_interventions(self, ev):
        d = jour(ev["date"])
        vs = self.interventions.get(ev["client_id"], [])
        avant = [v for v in vs if v["date"] < d][-AVANT:]
        apres = [v for v in vs if d <= v["date"] <= D.REF][:APRES]
        out = [dict(id=v["id"], date=C.iso(v["date"]), type=v["type"], statut=v["statut"], resultat=v["resultat"],
                    equipement=v["equipement"], planifiee=False, fichier=v["fichier"], ligne=v["ligne"])
               for v in avant + apres]
        out += [dict(id=p["id"], date=C.iso(p["date"]), type=p["type"], statut=p["statut"], resultat=None,
                     equipement=p["equipement"], planifiee=True, piece_attendue=p["piece_attendue"],
                     origine=p["origine"], fichier=p["fichier"], ligne=p["ligne"])
                for p in self.planifiees.get(ev["client_id"], []) if p["date"] >= d]
        return out

    def facture(self, ev):
        f = next((self.factures[i] for i in ev["ids_cites"] if i in self.factures), None)
        if f is None:
            return None
        return dict(numero=f["numero"], date=C.iso(f["date"]), nature=f["nature"], montant_ht=f["ht"],
                    montant_ttc=f["ttc"], echeance=C.iso(f["echeance"]), reglement=C.iso(f["reglement"]),
                    intervention=f["ref"], fichier=f["fichier"], ligne=f["ligne"])

    def devis_lie(self, ev, fil):
        d = next((self.devis[i] for i in ev["ids_cites"] if i in self.devis), None)
        if d is None and ev["type_regle"] == "demande_devis" and ev["client_id"]:
            debut = jour(fil[0]["date"]) if fil else jour(ev["date"])
            proches = [x for x in self.devis_client.get(ev["client_id"], [])
                       if x["origine"] == "entrant" and abs((x["demande"] - debut).days) <= 1]
            d = min(proches, key=lambda x: (abs((x["demande"] - debut).days), x["id"])) if proches else None
        if d is None:
            return None
        return dict(id=d["id"], objet=d["objet"], statut=d["statut"], montant_ht=d["montant"],
                    date_demande=C.iso(d["demande"]), date_envoi=C.iso(d["envoi"]), fichier=d["fichier"],
                    ligne=d["ligne"])

    def fil(self, ev):
        if ev["source"] == "mail":
            return [dict(id=m["id"], date=m["date"], de=m["de"], objet=m["objet"], texte=m["texte"])
                    for m in self.fils_mail[ev["fil"]]]
        if ev["source"] == "teams":
            return [dict(id=ev["id"], date=ev["date"], auteur=ev["auteur"], texte=ev["texte"])] + ev["reponses"]
        if ev["source"] == "appel":
            debut = (jour(ev["date"]) - timedelta(days=FENETRE_APPELS)).isoformat()
            return [dict(id=a["id"], date=a["date"], file=a["file"], decroche=a["repondu"], texte=a["texte"])
                    for a in self.appels[ev["fil"]] if debut <= a["date"] <= ev["date"]]
        return []

    def dossier(self, ev):
        fil = self.fil(ev)
        return dict(contrat=self.contrat(ev), interventions=self.liste_interventions(ev), facture=self.facture(ev),
                    devis=self.devis_lie(ev, fil), fil=fil)

    def euros_en_jeu(self, ev, dossier):
        t = ev["type_regle"]
        if t == "demande_devis" and dossier["devis"] and dossier["devis"]["statut"] in DEVIS_OUVERTS:
            d = dossier["devis"]
            fin = date.fromisoformat(d["date_envoi"]) if d["date_envoi"] else D.REF
            tranche = D.tranche_devis((fin - date.fromisoformat(d["date_demande"])).days)
            taux, cohorte = self.taux_devis[tranche]
            return round(d["montant_ht"] * taux, 2), dict(
                formule="montant HT du devis × taux d'acceptation des devis envoyés au même délai",
                montant_ht=d["montant_ht"], taux=round(taux, 4), tranche_jours=tranche, cohorte=cohorte,
                sources=[dict(fichier=d["fichier"], ligne=d["ligne"])])
        if t == "relance_intervention" and dossier["contrat"]:
            c = dossier["contrat"]
            return c["prix_annuel_ht"], dict(formule="valeur annuelle HT du contrat actif du client mécontent",
                                             sources=[dict(fichier=c["fichier"], ligne=c["ligne"])])
        if t == "litige_facture" and dossier["facture"]:
            f = dossier["facture"]
            return f["montant_ht"], dict(formule="montant HT de la facture contestée",
                                         sources=[dict(fichier=f["fichier"], ligne=f["ligne"])])
        return None, None


def fils_mail():
    fils = {}
    for m in C.courriels(""):
        fils.setdefault(m["thread"], []).append(
            dict(id=m["id"], date=m["date"], de=m["de"], objet=m["objet"],
                 texte=f"{m['objet']}\n{m['corps'].strip()}"))
    for ms in fils.values():
        ms.sort(key=lambda m: (m["date"], m["id"]))
    return fils
