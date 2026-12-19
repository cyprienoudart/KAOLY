import re
from collections import Counter
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recette"))

import charge as C  # noqa: E402
import grille as G  # noqa: E402
from chiffrage import Couverture, chiffrer, total  # noqa: E402

REF = date(2026, 12, 1)
HISTORIQUE_JOURS = 365
TYPE = "proposition_contrat"
MEMO = C.BRUT / "documents" / "memo_fluides_frigorigenes_2026.md"
CODIR = C.BRUT / "documents" / "cr_codir_2026-11-19.md"
COMMANDE = "python3 data/moteur/build.py"
OBJET_DEVIS_CONTRAT = "Contrat de maintenance"
ORIGINES_BREVANE = ("commercial", "prospection")
DEVIS_DECIDES = ("accepte", "refuse", "sans_reponse")
UNITE = "€ HT par an, chiffre d'affaires (jamais du résultat)"


def obligations_fluides(chemin=MEMO):
    texte = open(chemin, encoding="utf-8").read()
    liste = re.search(r"PRG retenus\s*:(.*?)\.\s*\n", texte, re.S).group(1)
    prg = {}
    for item in liste.split(","):
        m = re.fullmatch(r"\s*(R\d+[A-Za-z]?)\b(?:\s*\([^)]*\))?\s+(\d[\d\s\u202f]*?)\s*", item)
        prg[m.group(1).upper()] = C.nombre_fr(m.group(2))
    seuils = [(C.nombre_fr(t), 12 // int(mois)) for t, mois in re.findall(
        r"(?:dépasse|au-delà de)\s*\**(\d+)\s*(?:tonnes|t)\b.*?tous les \**(\d+) mois", texte, re.S)]
    if not prg or len(seuils) < 2:
        raise ValueError(f"PRG ou seuils introuvables dans {C.rel(chemin)}")
    return dict(prg=prg, seuils=sorted(seuils), source=C.rel(chemin))


def controles_par_an(equipement, obligations):
    fluide = (equipement["champs"]["fluide"] or "").strip().upper()
    charge = C.nombre_fr(equipement["champs"]["charge_kg"])
    if not fluide or charge is None or fluide not in obligations["prg"]:
        return None, None
    teq = round(charge * obligations["prg"][fluide] / 1000, 2)
    n = 0
    for seuil, par_an in obligations["seuils"]:
        if teq > seuil:
            n = par_an
    return teq, n


def taux_signature(devis, ref=REF):
    cohorte = [d for d in devis if d["objet"] == OBJET_DEVIS_CONTRAT and d["origine"] in ORIGINES_BREVANE
               and d["statut"] in DEVIS_DECIDES and d["envoi"] and d["envoi"] <= ref]
    if not cohorte:
        raise ValueError("aucun devis de contrat décidé : taux de signature non mesurable")
    acceptes = sum(d["statut"] == "accepte" for d in cohorte)
    return dict(valeur=round(acceptes / len(cohorte), 4), acceptes=acceptes, cohorte=len(cohorte),
                definition=f"devis « {OBJET_DEVIS_CONTRAT} » envoyés à l'initiative de Brévane "
                           f"(origine {' ou '.join(ORIGINES_BREVANE)}) et décidés au {ref:%d/%m/%Y} : "
                           f"{acceptes} acceptés sur {len(cohorte)}",
                source=C.rel(C.F["devis"]))


def prix_annuel(formule, nb_equipements, conditions):
    f = conditions["formules"][formule]
    return round(f["prix_base"] + f["prix_par_equipement"] * nb_equipements, 2)


def choisir_formule(visites, nb_equipements, conditions, grille, pieces, catalogue):
    comparaison = []
    for formule in conditions["formules"]:
        prix = prix_annuel(formule, nb_equipements, conditions)
        reste = round(sum(total(chiffrer(v, formule, grille, conditions, pieces.get(v["id"], []), catalogue))
                          for v in visites), 2)
        comparaison.append(dict(formule=formule, prix_annuel_ht=prix, reste_a_facturer_ht=reste,
                                cout_total_client_ht=round(prix + reste, 2)))
    choix = min(comparaison, key=lambda c: (c["cout_total_client_ht"], c["prix_annuel_ht"]))
    return choix, comparaison


class Parc:
    def __init__(self, contrats, parc, clients, interventions, ref=REF):
        self.ref = ref
        self.couverture = Couverture(contrats, parc, clients)
        self.clients = {c["id"]: c for c in clients}
        self.equipements = {}
        for e in parc.values():
            self.equipements.setdefault(e["client"], []).append(e)
        debut = ref - timedelta(days=HISTORIQUE_JOURS)
        self.visites = {}
        for v in interventions:
            if v["client"] and v["date"] and debut < v["date"] <= ref:
                self.visites.setdefault(v["client"], []).append(v)
        for vs in self.visites.values():
            vs.sort(key=lambda v: (v["date"], v["id"]))

    def sous_contrat(self, client):
        if self.couverture.contrat_client(client, self.ref) is not None:
            return True
        return any(self.couverture.contrat_equipement(None, e["id"], self.ref) for e in self.equipements[client])

    def candidats(self):
        return sorted(c for c in self.equipements if c in self.visites and not self.sous_contrat(c))


def site_du_parc(equipements):
    return C.AGENCES[equipements[0]["champs"]["agence"]]


def objectif_sauvegarde(chemin=CODIR):
    texte = open(chemin, encoding="utf-8").read()
    m = re.search(r"\**(\d+(?:,\d+)?) M€ de résultat par an", texte)
    if m is None:
        raise ValueError(f"objectif de résultat introuvable dans {C.rel(chemin)}")
    return dict(objectif_ht=round(C.nombre_fr(m.group(1)) * 1_000_000, 2), source=C.rel(chemin))


def reglementaire(eqs, obligations, forfait):
    soumis, controles, inconnus = 0, 0, 0
    lignes = []
    for e in eqs:
        teq, n = controles_par_an(e, obligations)
        if n is None:
            inconnus += 1
        elif n:
            soumis += 1
            controles += n
            lignes.append(dict(id=e["id"], type=e["champs"]["type"], fluide=e["champs"]["fluide"],
                               charge_kg=C.nombre_fr(e["champs"]["charge_kg"]), t_eq_co2=teq, controles_par_an=n,
                               ligne=e["ligne"]))
    return lignes, dict(equipements_soumis=soumis, par_an=controles, forfait_ht=forfait,
                        valeur_hors_contrat_ht=round(controles * forfait, 2), fluide_ou_charge_inconnus=inconnus)


def calcul_prix(formule, nb_equipements, conditions):
    f = conditions["formules"][formule]
    return [dict(libelle=f"{formule} : prix de base annuel", quantite=1, prix_unitaire=f["prix_base"],
                 total=f["prix_base"], source=conditions["source"]),
            dict(libelle=f"{formule} : par équipement au parc", quantite=nb_equipements,
                 prix_unitaire=f["prix_par_equipement"], total=round(f["prix_par_equipement"] * nb_equipements, 2),
                 source=conditions["source"])]


def par_type(visites, montants):
    out = {}
    for v in visites:
        t = out.setdefault(v["type"], dict(type=v["type"], nb=0, montant_hors_contrat_ht=0.0, ids=[]))
        t["nb"] += 1
        t["montant_hors_contrat_ht"] = round(t["montant_hors_contrat_ht"] + montants[v["id"]], 2)
        t["ids"].append(v["id"])
    return sorted(out.values(), key=lambda t: (-t["nb"], t["type"]))


def evenement(client, parc, conditions, grille, pieces, catalogue, obligations, taux, postes, equipes):
    eqs = sorted(parc.equipements[client], key=lambda e: e["id"])
    visites = parc.visites[client]
    site = site_du_parc(eqs)
    choix, comparaison = choisir_formule(visites, len(eqs), conditions, grille, pieces, catalogue)
    lignes_parc, controles = reglementaire(eqs, obligations, grille[site]["controle_etancheite"])
    montants = {v["id"]: total(chiffrer(v, None, grille, conditions, pieces.get(v["id"], []), catalogue))
                for v in visites}
    hors_contrat = round(sum(montants.values()), 2)
    client_nom = parc.clients[client]["nom"] if client in parc.clients else None
    raison = (f"{len(eqs)} équipements au parc, aucun contrat en vigueur au {parc.ref:%d/%m/%Y}, "
              f"{len(visites)} interventions en 12 mois ({hors_contrat:.2f} € HT hors contrat). "
              f"{choix['formule']} est la formule au coût annuel le plus bas pour le client "
              f"({choix['cout_total_client_ht']:.2f} € HT : contrat + reste facturé sur ces interventions).")
    if controles["equipements_soumis"]:
        raison += (f" {controles['equipements_soumis']} équipements soumis au contrôle d'étanchéité réglementaire, "
                   f"{controles['par_an']} contrôles par an inclus dans le contrat.")
    return dict(
        id=f"PROP-{client}", source="parc", date=parc.ref.isoformat(), site=site, fil=None,
        client_id=client, client_nom=client_nom, ids_cites=[],
        texte=f"{client_nom or client} : proposition {choix['formule']}, {choix['prix_annuel_ht']:.2f} € HT par an "
              f"pour {len(eqs)} équipements.",
        type_regle=TYPE, poste=postes[site], equipe=equipes[site],
        proposition=dict(formule=choix["formule"], prix_annuel_ht=choix["prix_annuel_ht"], equipements=len(eqs),
                         controles_obligatoires=controles,
                         calcul=calcul_prix(choix["formule"], len(eqs), conditions), raison=raison),
        dossier=dict(
            contrat=None, facture=None, devis=None, fil=[],
            interventions=par_type(visites, montants), hors_contrat_12_mois_ht=hors_contrat,
            interventions_fichiers=sorted({v["fichier"] for v in visites}),
            parc=dict(par_type=dict(sorted(Counter(e["champs"]["type"] for e in eqs).items())),
                      soumis_au_controle=lignes_parc, fichier=eqs[0]["fichier"]),
            comparaison_formules=comparaison),
        euros_en_jeu=round(choix["prix_annuel_ht"] * taux["valeur"], 2),
        euros_detail=dict(formule="prix annuel HT de la formule proposée × taux_conversion",
                          prix_annuel_ht=choix["prix_annuel_ht"], taux=taux["valeur"], base="chiffre_affaires"),
        llm=None, verification=None, pre_calcule=True,
        preuve=dict(fichier=eqs[0]["fichier"], ligne=eqs[0]["ligne"]))


def cumul(evs):
    return dict(clients=len(evs), equipements=sum(ev["proposition"]["equipements"] for ev in evs),
                potentiel_ht=round(sum(ev["proposition"]["prix_annuel_ht"] for ev in evs), 2),
                attendu_ht=round(sum(ev["euros_en_jeu"] for ev in evs), 2))


def groupes(evs, cle):
    out = {}
    for ev in evs:
        out.setdefault(cle(ev), []).append(ev)
    return {k: cumul(v) for k, v in sorted(out.items())}


def totaux(evs, conditions, obligations):
    minimale = min(conditions["formules"], key=lambda f: prix_annuel(f, 1, conditions))
    c = [ev["proposition"]["controles_obligatoires"] for ev in evs]
    return dict(
        **cumul(evs), base="chiffre_affaires", unite=UNITE,
        formule_minimale=minimale,
        potentiel_formule_minimale_ht=round(sum(prix_annuel(minimale, ev["proposition"]["equipements"], conditions)
                                                for ev in evs), 2),
        par_site=[dict(site=k, **v) for k, v in groupes(evs, lambda ev: ev["site"]).items()],
        par_formule=[dict(formule=k, **v) for k, v in groupes(evs, lambda ev: ev["proposition"]["formule"]).items()],
        controles_obligatoires=dict(equipements_soumis=sum(x["equipements_soumis"] for x in c),
                                    par_an=sum(x["par_an"] for x in c),
                                    valeur_hors_contrat_ht=round(sum(x["valeur_hors_contrat_ht"] for x in c), 2),
                                    fluide_ou_charge_inconnus=sum(x["fluide_ou_charge_inconnus"] for x in c),
                                    base="chiffre_affaires", inclus_dans_le_potentiel=True,
                                    source=obligations["source"]))


def compteur(tot, objectif, taux):
    return dict(objectif_ht=objectif["objectif_ht"], base="resultat", source=objectif["source"], lignes=[
        dict(libelle=f"Contrats proposés aux {tot['clients']} clients actifs sans contrat, si tous signent",
             montant_ht=tot["potentiel_ht"], nature="attendu", base="chiffre_affaires",
             source=f"{COMMANDE} · croissance.json totaux.potentiel_ht"),
        dict(libelle=f"Contrats attendus au taux de signature mesuré ({taux['valeur']:.1%})",
             montant_ht=tot["attendu_ht"], nature="attendu", base="chiffre_affaires",
             source=f"{COMMANDE} · croissance.json totaux.attendu_ht ; taux : {taux['source']}")])


def construire(postes, equipes, ref=REF, sources=None):
    s = sources or dict(contrats=C.contrats(), parc=C.parc(), clients=C.clients(), interventions=C.interventions(),
                        pieces=C.pieces(), catalogue=C.catalogue(), devis=C.devis(), grille=G.grille_tarifaire(),
                        conditions=G.conditions_contrats(), obligations=obligations_fluides(),
                        objectif=objectif_sauvegarde())
    parc = Parc(s["contrats"], s["parc"], s["clients"], s["interventions"], ref)
    taux = taux_signature(s["devis"], ref)
    evs = [evenement(c, parc, s["conditions"], s["grille"], s["pieces"], s["catalogue"], s["obligations"], taux,
                     postes, equipes) for c in parc.candidats()]
    evs.sort(key=lambda ev: (-ev["euros_en_jeu"], ev["id"]))
    tot = totaux(evs, s["conditions"], s["obligations"])
    return dict(genere_le=datetime.now().isoformat(timespec="seconds"), date_reference=ref.isoformat(),
                commande=COMMANDE, type=TYPE, taux_conversion=taux, totaux=tot,
                compteur=compteur(tot, s["objectif"], taux), evenements=evs)
