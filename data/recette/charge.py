"""Load the Paris (Sage / Sellsy) and Lyon (EBP / Excel) exports into one normalised shape.

Standard library only. Every record keeps `fichier`, `ligne` (1-based, header = 1) and the raw
`champs` so that any figure can be traced back to the line it comes from.
"""
import csv
import json
import math
import re
from datetime import date, datetime
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
BRUT = RACINE / "data" / "raw" / "data"


def rel(chemin):
    """Path relative to the repository root, as written in the proofs."""
    return str(Path(chemin).resolve().relative_to(RACINE))


# ---------------------------------------------------------------- parsers

def nombre_fr(texte):
    """Parse a French-formatted number ('1 140,00', '1\u202f140,5', '-69,00', '320.0').

    Returns None for an empty cell. Raises ValueError on anything else that is not a number.
    """
    if texte is None:
        return None
    t = str(texte).strip()
    if t == "":
        return None
    t = t.replace("\u00a0", "").replace("\u202f", "").replace(" ", "")
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    return float(t)


_FORMATS_DATE = ("%d/%m/%Y %H:%M", "%d/%m/%Y", "%d/%m/%y %H:%M", "%d/%m/%y",
                 "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d")


def date_fr(texte):
    """Parse the date formats found in both exports; None for an empty cell."""
    if texte is None or str(texte).strip() == "":
        return None
    t = str(texte).strip()
    for fmt in _FORMATS_DATE:
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            pass
    raise ValueError(f"date illisible : {t!r}")


def duree_min(texte):
    """Lyon 'Durée' column: '1h16' -> 76, '0h34' -> 34, '45' -> 45 (minutes). None if empty."""
    if texte is None or str(texte).strip() == "":
        return None
    t = str(texte).strip().lower()
    m = re.match(r"^(\d+)\s*h\s*(\d{0,2})$", t)
    if m:
        return int(m.group(1)) * 60 + (int(m.group(2)) if m.group(2) else 0)
    return float(t.replace(",", "."))


def lire_csv(chemin, lyon=False):
    """Yield (line_number, row) — line_number is 1-based with the header on line 1."""
    with open(chemin, encoding="utf-8-sig" if lyon else "utf-8", newline="") as f:
        lecteur = csv.DictReader(f, delimiter=";" if lyon else ",")
        for row in lecteur:
            yield lecteur.line_num, row


def compter_lignes(chemin):
    with open(chemin, "rb") as f:
        return sum(1 for _ in f)


# ---------------------------------------------------------------- sources

F = {
    "fact_idf": BRUT / "finance/factures_idf_sage.csv",
    "fact_ly": BRUT / "finance/factures_lyon_ebp.csv",
    "int_idf": BRUT / "interventions/interventions_idf.csv",
    "int_ly": BRUT / "interventions/interventions_lyon.csv",
    "pieces": BRUT / "interventions/pieces_utilisees.csv",
    "contrats": BRUT / "contrats/contrats_maintenance.csv",
    "cli_idf": BRUT / "crm/clients_idf_sellsy.csv",
    "cli_ly": BRUT / "crm/clients_lyon_ebp.csv",
    "parc": BRUT / "parc/parc_equipements.csv",
    "catalogue": BRUT / "stock/catalogue_pieces.csv",
    "garanties": BRUT / "stock/garanties_constructeur.csv",
    "courriels": BRUT / "messagerie/courriels.jsonl",
    "grille": BRUT / "documents/grille_tarifaire_2026.md",
    "conditions": BRUT / "documents/conditions_contrats_2026.md",
    "garanties_doc": BRUT / "documents/garanties_fabricants.md",
    "devis": BRUT / "commerce/devis.csv",
}

AGENCES = {"Gennevilliers": "Paris", "Vénissieux": "Lyon"}

TYPES_LY = {"DEP": "depannage", "RETOUR": "revisite", "CTRL FLUIDE": "controle_etancheite",
            "PREV": "preventive", "INSTAL": "installation", "VISITE": "visite_devis"}
ETATS_LY = {"TERMINEE": "terminee", "CLIENT ABSENT": "client_absent", "ANNULEE": "annulee"}
EQ_ID = re.compile(r"^EQ-\d+$")


def interventions():
    out = []
    for n, r in lire_csv(F["int_idf"]):
        debut = date_fr(r["debut_intervention"])
        out.append(dict(site="Paris", id=r["intervention_id"], client=r["client_ref"],
                        date=debut, type=r["type"], statut=r["statut"], resultat=r["resultat"],
                        equipement=r["equipement_id"] or None, contrat=r["contrat_id"] or None,
                        minutes=nombre_fr(r["duree_sur_site_min"]), rapport=r["rapport"],
                        # the office knows an app report the day of the visit; paper (no typing date) idem
                        connu_le=debut,
                        fichier=rel(F["int_idf"]), ligne=n, champs=r))
    for n, r in lire_csv(F["int_ly"], lyon=True):
        mat = r["Matériel"].strip()
        out.append(dict(site="Lyon", id=r["N° bon"], client=r["Code client"],
                        date=date_fr(r["Date interv"]), type=TYPES_LY.get(r["Type"], r["Type"]),
                        statut=ETATS_LY.get(r["Etat"], r["Etat"]), resultat=r["Résultat"],
                        equipement=mat if EQ_ID.match(mat) else None, contrat=None,
                        minutes=duree_min(r["Durée"]), rapport="papier",
                        # a Lyon paper slip exists for the office only once typed in ('Saisi le')
                        connu_le=date_fr(r["Saisi le"]),
                        fichier=rel(F["int_ly"]), ligne=n, champs=r))
    return out


def factures():
    out = []
    for n, r in lire_csv(F["fact_idf"]):
        out.append(dict(site="Paris", numero=r["numero"], client=r["client_ref"] or None,
                        libelle=r["client_libelle"] or None,
                        nature=r["nature"].lower(), ref=r["intervention_id"] or None,
                        contrat=r["contrat_id"] or None,
                        date=date_fr(r["date_facture"]), echeance=date_fr(r["date_echeance"]),
                        reglement=date_fr(r["date_reglement"]),
                        ht=nombre_fr(r["montant_ht"]), ttc=nombre_fr(r["montant_ttc"]),
                        tva=nombre_fr(r["tva"]), relances=nombre_fr(r["nb_relances"]),
                        fichier=rel(F["fact_idf"]), ligne=n, champs=r))
    for n, r in lire_csv(F["fact_ly"], lyon=True):
        ht, ttc = nombre_fr(r["Total HT"]), nombre_fr(r["Total TTC"])
        out.append(dict(site="Lyon", numero=r["N° pièce"], client=r["Code client"] or None, libelle=None,
                        nature=r["Nature"].lower(), ref=r["Réf. bon"] or None, contrat=None,
                        date=date_fr(r["Date"]), echeance=date_fr(r["Echéance"]),
                        reglement=date_fr(r["Réglée le"]), ht=ht, ttc=ttc,
                        tva=None if ht is None or ttc is None else round(ttc - ht, 2),
                        # Lyon never writes 0: an empty 'Relances' cell is the only way to say "none".
                        relances=nombre_fr(r["Relances"]) or 0.0,
                        fichier=rel(F["fact_ly"]), ligne=n, champs=r))
    return out


def contrats():
    out = []
    for n, r in lire_csv(F["contrats"]):
        out.append(dict(id=r["contrat_id"], client=r["client_ref"], formule=r["formule"],
                        debut=date_fr(r["date_debut"]), fin=date_fr(r["date_fin"]),
                        reconduction=r["reconduction"], prix=nombre_fr(r["prix_annuel_ht"]),
                        nb_equipements=nombre_fr(r["nb_equipements"]), statut=r["statut"],
                        site="Lyon" if r["contrat_id"].startswith("CT-LY") else "Paris",
                        fichier=rel(F["contrats"]), ligne=n, champs=r))
    return out


def clients():
    out = []
    for n, r in lire_csv(F["cli_idf"]):
        out.append(dict(id=r["id_client"], nom=r["raison_sociale"], site="Paris", ville=r["ville"],
                        siret=re.sub(r"\D", "", r["siret"]) or None,
                        fichier=rel(F["cli_idf"]), ligne=n))
    for n, r in lire_csv(F["cli_ly"], lyon=True):
        out.append(dict(id=r["Code"], nom=r["Nom"], site="Lyon", ville=r["Ville"],
                        siret=re.sub(r"\D", "", r["Siret"]) or None,
                        fichier=rel(F["cli_ly"]), ligne=n))
    return out


def catalogue():
    return {r["ref"]: dict(ref=r["ref"], libelle=r["libelle"].strip(), famille=r["famille"],
                           marque=r["marque"], achat=nombre_fr(r["prix_achat_ht"]),
                           vente=nombre_fr(r["prix_vente_ht"]),
                           fichier=rel(F["catalogue"]), ligne=n, champs=r)
            for n, r in lire_csv(F["catalogue"])}


def pieces():
    """intervention id -> list of parts lines (with their line number)."""
    out = {}
    for n, r in lire_csv(F["pieces"]):
        out.setdefault(r["intervention_id"], []).append(
            dict(ref=r["ref_piece"], quantite=nombre_fr(r["quantite"]), origine=r["origine"],
                 fichier=rel(F["pieces"]), ligne=n, champs=r))
    return out


def parc():
    return {r["equipement_id"]: dict(id=r["equipement_id"], client=r["client_ref"],
                                     marque=r["marque"], contrat=r["contrat_id"] or None,
                                     mise_en_service=date_fr(r["date_mise_en_service"]),
                                     fichier=rel(F["parc"]), ligne=n, champs=r)
            for n, r in lire_csv(F["parc"])}


def garanties():
    return [dict(id=r["demande_id"], intervention=r["intervention_id"], statut=r["statut"],
                 fichier=rel(F["garanties"]), ligne=n)
            for n, r in lire_csv(F["garanties"])]


def devis():
    return [dict(id=r["devis_id"], site=AGENCES[r["agence"]], client=r["client_ref"], objet=r["objet"],
                 origine=r["origine"], statut=r["statut"], montant=nombre_fr(r["montant_ht"]),
                 demande=date_fr(r["date_demande"]), envoi=date_fr(r["date_envoi"]),
                 reponse=date_fr(r["date_reponse"]), intervention=r["intervention_liee"] or None,
                 fichier=rel(F["devis"]), ligne=n, champs=r)
            for n, r in lire_csv(F["devis"])]


def courriels(boite_prefixe):
    out = []
    with open(F["courriels"], encoding="utf-8") as f:
        for n, l in enumerate(f, start=1):
            m = json.loads(l)
            if m["boite"].startswith(boite_prefixe):
                m["ligne"] = n
                out.append(m)
    return out


def taux_tva(facts):
    """VAT rate measured on the Paris invoices (tva / ht, most frequent value)."""
    compte = {}
    for f in facts:
        if f["site"] == "Paris" and f["ht"] and f["tva"] is not None and f["ht"] > 0:
            t = round(f["tva"] / f["ht"], 3)
            compte[t] = compte.get(t, 0) + 1
    return max(compte, key=compte.get)


def arrondi(x, n=2):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(x + 0.0, n)


def iso(d):
    return d.isoformat() if isinstance(d, (date, datetime)) else d
