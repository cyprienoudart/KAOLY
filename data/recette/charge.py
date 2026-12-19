"""The single clean layer over the raw Paris (Sage / Sellsy) and Lyon (EBP / Excel) exports.

Every export is read once here, checked against data/raw/data/SCHEMA.json (columns, separator),
washed (exact duplicate rows dropped, duplicate customer ids merged into the account kept, Lyon
initials resolved to a staff id when only one person fits) and parsed (French numbers, mixed dates).
An export that does not fit fails loudly with ExportInvalide, naming the file and the line.
`qualite()` counts what was read, dropped, merged and flagged, file by file and reason by reason.

Standard library only. Every record keeps `fichier`, `ligne` (1-based, header = 1) and the raw
`champs` so that any figure can be traced back to the line it comes from.
"""
import csv
import json
import math
import re
import unicodedata
from collections import Counter, namedtuple
from datetime import date, datetime
from functools import cache
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
BRUT = RACINE / "data" / "raw" / "data"
SCHEMA = BRUT / "SCHEMA.json"


class ExportInvalide(ValueError):
    """An export that does not match SCHEMA.json, or a cell that cannot be read."""


@cache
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


@cache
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


def horodatage(texte):
    """ISO date and time ('2024-12-01 08:19:00', '2024-12-01T08:49:00')."""
    return datetime.fromisoformat(str(texte).strip())


def duree_min(texte):
    """Lyon 'Durée' column: '1h16' -> 76, '0h34' -> 34, '45' -> 45 (minutes). None if empty."""
    if texte is None or str(texte).strip() == "":
        return None
    t = str(texte).strip().lower()
    m = re.match(r"^(\d+)\s*h\s*(\d{0,2})$", t)
    if m:
        return int(m.group(1)) * 60 + (int(m.group(2)) if m.group(2) else 0)
    return float(t.replace(",", "."))


def compter_lignes(chemin):
    with open(chemin, "rb") as f:
        return sum(1 for _ in f)


# ---------------------------------------------------------------- sources

F = {
    "fact_idf": BRUT / "finance/factures_idf_sage.csv",
    "fact_ly": BRUT / "finance/factures_lyon_ebp.csv",
    "int_idf": BRUT / "interventions/interventions_idf.csv",
    "int_ly": BRUT / "interventions/interventions_lyon.csv",
    "planifiees": BRUT / "interventions/interventions_planifiees.csv",
    "pieces": BRUT / "interventions/pieces_utilisees.csv",
    "contrats": BRUT / "contrats/contrats_maintenance.csv",
    "cli_idf": BRUT / "crm/clients_idf_sellsy.csv",
    "cli_ly": BRUT / "crm/clients_lyon_ebp.csv",
    "parc": BRUT / "parc/parc_equipements.csv",
    "catalogue": BRUT / "stock/catalogue_pieces.csv",
    "garanties": BRUT / "stock/garanties_constructeur.csv",
    "courriels": BRUT / "messagerie/courriels.jsonl",
    "teams": BRUT / "messagerie/teams.jsonl",
    "appels": BRUT / "telephonie/appels_aircall.csv",
    "salaries": BRUT / "rh/salaries.csv",
    "grille": BRUT / "documents/grille_tarifaire_2026.md",
    "conditions": BRUT / "documents/conditions_contrats_2026.md",
    "garanties_doc": BRUT / "documents/garanties_fabricants.md",
    "devis": BRUT / "commerce/devis.csv",
}

IDENTIFIANT = {
    "factures_idf_sage.csv": "numero", "factures_lyon_ebp.csv": "N° pièce",
    "interventions_idf.csv": "intervention_id", "interventions_lyon.csv": "N° bon",
    "interventions_planifiees.csv": "planif_id", "contrats_maintenance.csv": "contrat_id",
    "clients_idf_sellsy.csv": "id_client", "clients_lyon_ebp.csv": "Code",
    "parc_equipements.csv": "equipement_id", "catalogue_pieces.csv": "ref",
    "garanties_constructeur.csv": "demande_id", "devis.csv": "devis_id", "salaries.csv": "matricule",
    "courriels.jsonl": "id", "teams.jsonl": "id",
}

COLONNE_CLIENT = {
    "factures_idf_sage.csv": "client_ref", "factures_lyon_ebp.csv": "Code client",
    "interventions_idf.csv": "client_ref", "interventions_lyon.csv": "Code client",
    "interventions_planifiees.csv": "client_ref", "contrats_maintenance.csv": "client_ref",
    "parc_equipements.csv": "client_ref", "devis.csv": "client_ref", "appels_aircall.csv": "client_ref",
}

AGENCES = {"Gennevilliers": "Paris", "Vénissieux": "Lyon"}

TYPES_LY = {"DEP": "depannage", "RETOUR": "revisite", "CTRL FLUIDE": "controle_etancheite",
            "PREV": "preventive", "INSTAL": "installation", "VISITE": "visite_devis"}
ETATS_LY = {"TERMINEE": "terminee", "CLIENT ABSENT": "client_absent", "ANNULEE": "annulee"}
OUI_NON = {"oui": True, "non": False}
EQ_ID = re.compile(r"^EQ-\d+$")


# ---------------------------------------------------------------- reading and washing

@cache
def schema():
    """File name -> its entry in SCHEMA.json (separator, columns in order)."""
    with open(SCHEMA, encoding="utf-8") as f:
        return {Path(e["path"]).name: e for e in json.load(f)["files"]}


def modele(chemin):
    nom = Path(chemin).name
    if nom not in schema():
        raise ExportInvalide(f"{nom} : fichier absent de {rel(SCHEMA)}")
    return schema()[nom]


Lecture = namedtuple("Lecture", "lignes lues doublons")


def _lignes_brutes(chemin, m):
    colonnes = list(m["columns_fr_to_en"])
    with open(chemin, encoding="utf-8-sig", newline="") as f:
        if m["format"] == "jsonl":
            for n, l in enumerate(f, start=1):
                try:
                    r = json.loads(l)
                except json.JSONDecodeError as e:
                    raise ExportInvalide(f"{Path(chemin).name}, ligne {n} : JSON illisible ({e})") from e
                if sorted(r) != sorted(colonnes):
                    raise ExportInvalide(f"{Path(chemin).name}, ligne {n} : clés {sorted(r)} ≠ {sorted(colonnes)}")
                yield n, r
            return
        lecteur = csv.DictReader(f, delimiter=m["delimiter"])
        if lecteur.fieldnames != colonnes:
            raise ExportInvalide(f"{Path(chemin).name} : colonnes {lecteur.fieldnames} ≠ {colonnes} "
                                 f"(séparateur attendu {m['delimiter']!r})")
        for r in lecteur:
            if None in r or None in r.values():
                raise ExportInvalide(f"{Path(chemin).name}, ligne {lecteur.line_num} : "
                                     f"nombre de champs ≠ {len(colonnes)}")
            yield lecteur.line_num, r


def lecture(chemin):
    """Rows of an export checked against SCHEMA.json, exact duplicate rows dropped (first one kept).

    Two different rows sharing the id of a file whose id must be unique make the export invalid.
    """
    m = modele(chemin)
    cle_id = IDENTIFIANT.get(Path(chemin).name)
    vues, par_id, lignes, lues = set(), {}, [], 0
    for n, r in _lignes_brutes(chemin, m):
        lues += 1
        empreinte = json.dumps(r, sort_keys=True, ensure_ascii=False)
        if empreinte in vues:
            continue
        vues.add(empreinte)
        if cle_id:
            if r[cle_id] in par_id:
                raise ExportInvalide(f"{Path(chemin).name}, ligne {n} : {cle_id} {r[cle_id]!r} déjà vu "
                                     f"ligne {par_id[r[cle_id]]} avec un autre contenu")
            par_id[r[cle_id]] = n
        lignes.append((n, r))
    return Lecture(lignes, lues, lues - len(lignes))


def lire(chemin):
    return lecture(chemin).lignes


def construire(chemin, fabrique):
    """fabrique(line_number, row) for every clean row; a cell that cannot be read names its line."""
    out = []
    for n, r in lire(chemin):
        try:
            out.append(fabrique(n, r))
        except (ValueError, KeyError) as e:
            raise ExportInvalide(f"{Path(chemin).name}, ligne {n} : {e!r}") from e
    return out


# ---------------------------------------------------------------- customers

FORMES = {"sarl", "sas", "sasu", "eurl", "sa", "snc"}


def normal(texte):
    """Name or address as compared: no accent, no case, no parenthesis, no legal form."""
    t = unicodedata.normalize("NFKD", texte).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\(.*?\)", " ", t)
    return " ".join(w for w in re.sub(r"[^a-z0-9]+", " ", t).split() if w not in FORMES)


def _comptes():
    out = []
    for site, chemin, cles in (("Paris", F["cli_idf"], ("id_client", "raison_sociale", "adresse",
                                                         "code_postal", "ville", "siret", "email")),
                               ("Lyon", F["cli_ly"], ("Code", "Nom", "Adresse 1", "CP", "Ville", "Siret", None))):
        for n, r in lire(chemin):
            i, nom, adresse, cp, ville, siret, email = (r[c] if c else "" for c in cles)
            out.append(dict(id=i, nom=nom, site=site, adresse=adresse, cp=cp, ville=ville,
                            siret=re.sub(r"\D", "", siret) or None, email=email.strip().lower() or None,
                            remplis=sum(1 for v in r.values() if v.strip()) / len(r),
                            fichier=rel(chemin), ligne=n, champs=r))
    return out


@cache
def correspondance_clients():
    """Duplicate customer id -> id of the account kept, with the reason of the merge.

    Two accounts are one customer when they share a SIRET, or the same name and address (postcode
    included). The account kept is the one that holds contracts and machines, then the most filled
    in, then the smallest id.
    """
    comptes = _comptes()
    parent = {c["id"]: c["id"] for c in comptes}

    def racine(i):
        while parent[i] != i:
            i = parent[i]
        return i

    raisons = {}
    for raison, cle in (("même SIRET", lambda c: c["siret"]),
                        ("même nom et adresse", lambda c: (normal(c["nom"]), normal(c["adresse"]), c["cp"])
                         if normal(c["nom"]) and normal(c["adresse"]) else None)):
        premier = {}
        for c in comptes:
            k = cle(c)
            if k is None:
                continue
            if k in premier:
                a, b = racine(c["id"]), racine(premier[k])
                if a != b:
                    parent[a] = b
                    raisons.setdefault(c["id"], raison)
                    raisons.setdefault(premier[k], raison)
            else:
                premier[k] = c["id"]
    porte = Counter()
    for chemin in (F["contrats"], F["parc"]):
        porte.update(r[COLONNE_CLIENT[chemin.name]] for _, r in lire(chemin))
    groupes = {}
    for c in comptes:
        groupes.setdefault(racine(c["id"]), []).append(c)
    out = {}
    for g in groupes.values():
        if len(g) < 2:
            continue
        garde = sorted(g, key=lambda c: (-porte[c["id"]], -c["remplis"], c["id"]))[0]
        for c in g:
            if c is not garde:
                out[c["id"]] = dict(garde=garde["id"], raison=raisons[c["id"]])
    return out


def renvois_doubles():
    """Duplicate customer id -> number of rows of the exports (every file with a customer column) that
    still cite it rather than the account kept."""
    corr = correspondance_clients()
    out = Counter()
    for nom, col in COLONNE_CLIENT.items():
        out.update(r[col] for _, r in lire(BRUT / modele(nom)["path"]) if r[col] in corr)
    return out


def comptes():
    """Every customer account of both CRMs as read (duplicates included), with its line."""
    return _comptes()


def canonique(client_id):
    """The id of the account kept for this customer id (itself when it is not a duplicate)."""
    if not client_id:
        return None
    m = correspondance_clients().get(client_id)
    return m["garde"] if m else client_id


def clients():
    """One record per customer: duplicate accounts are merged into the account kept (`alias`)."""
    corr = correspondance_clients()
    comptes = _comptes()
    alias = {}
    for c in comptes:
        if c["id"] in corr:
            alias.setdefault(corr[c["id"]]["garde"], []).append(c)
    out = []
    for c in comptes:
        if c["id"] in corr:
            continue
        doubles = alias.get(c["id"], [])
        emails = [e for e in dict.fromkeys([c["email"]] + [d["email"] for d in doubles]) if e]
        out.append(dict(id=c["id"], nom=c["nom"], site=c["site"], ville=c["ville"], siret=c["siret"],
                        emails=emails, alias=sorted(d["id"] for d in doubles),
                        fichier=c["fichier"], ligne=c["ligne"]))
    return out


# ---------------------------------------------------------------- staff

def salaries():
    return construire(F["salaries"], lambda n, r: dict(
        matricule=r["matricule"], prenom=r["prenom"], nom=r["nom"], initiales=r["initiales"],
        poste=r["poste"], service=r["service"], agence=r["site"], site=AGENCES[r["site"]],
        manager=r["manager"] or None, entree=date_fr(r["date_entree"]), sortie=date_fr(r["date_sortie"]),
        email=r["email"].strip().lower() or None, fichier=rel(F["salaries"]), ligne=n, champs=r))


class Initiales:
    """Lyon slips name the technician by 3 letters, not unique in the company. They resolve to a staff
    id only when one single person of the site, in a service that goes on site (the services of the
    Paris technicians), was employed that day."""

    def __init__(self, equipe, terrain):
        self.par_initiales = {}
        for s in equipe:
            if s["service"] in terrain:
                self.par_initiales.setdefault((s["initiales"], s["site"]), []).append(s)

    def candidats(self, initiales, site, jour):
        """Staff ids of the site's field people with these initials employed that day."""
        return [s["matricule"] for s in self.par_initiales.get((initiales, site), [])
                if jour is not None and s["entree"] <= jour and (s["sortie"] is None or jour <= s["sortie"])]

    def matricule(self, initiales, site, jour):
        presents = self.candidats(initiales, site, jour)
        return presents[0] if len(presents) == 1 else None


# ---------------------------------------------------------------- visits, invoices, contracts

def interventions():
    paris = construire(F["int_idf"], lambda n, r: dict(
        site="Paris", id=r["intervention_id"], client=canonique(r["client_ref"]),
        date=date_fr(r["debut_intervention"]), type=r["type"], statut=r["statut"], resultat=r["resultat"],
        equipement=r["equipement_id"] or None, contrat=r["contrat_id"] or None,
        minutes=nombre_fr(r["duree_sur_site_min"]), rapport=r["rapport"],
        technicien=r["technicien"] or None, initiales=None, candidats=None,
        # the office knows an app report the day of the visit; paper (no typing date) idem
        connu_le=date_fr(r["debut_intervention"]),
        fichier=rel(F["int_idf"]), ligne=n, champs=r))
    equipe = salaries()
    poste_terrain = {s["matricule"]: s["service"] for s in equipe}
    initiales = Initiales(equipe, {poste_terrain[v["technicien"]] for v in paris if v["technicien"] in poste_terrain})

    def lyon(n, r):
        mat, jour = r["Matériel"].strip(), date_fr(r["Date interv"])
        return dict(site="Lyon", id=r["N° bon"], client=canonique(r["Code client"]),
                    date=jour, type=TYPES_LY[r["Type"]], statut=ETATS_LY[r["Etat"]], resultat=r["Résultat"],
                    equipement=mat if EQ_ID.match(mat) else None, contrat=None,
                    minutes=duree_min(r["Durée"]), rapport="papier",
                    technicien=initiales.matricule(r["Tech"], "Lyon", jour), initiales=r["Tech"],
                    candidats=initiales.candidats(r["Tech"], "Lyon", jour),
                    # a Lyon paper slip exists for the office only once typed in ('Saisi le')
                    connu_le=date_fr(r["Saisi le"]),
                    fichier=rel(F["int_ly"]), ligne=n, champs=r)

    return paris + construire(F["int_ly"], lyon)


def planifiees():
    return construire(F["planifiees"], lambda n, r: dict(
        id=r["planif_id"], date=date_fr(r["date_prevue"]), creneau=r["creneau_prevu"], site=AGENCES[r["agence"]],
        client=canonique(r["client_ref"]), client_nom=r["client_nom"], equipement=r["equipement_id"] or None,
        type=r["type"], priorite=r["priorite"], technicien=r["technicien"] or None, statut=r["statut"],
        piece_attendue=r["piece_attendue"] or None, origine=r["intervention_origine"] or None,
        notes=r["notes_dispatch"], fichier=rel(F["planifiees"]), ligne=n, champs=r))


def factures():
    paris = construire(F["fact_idf"], lambda n, r: dict(
        site="Paris", numero=r["numero"], client=canonique(r["client_ref"]),
        libelle=r["client_libelle"] or None,
        nature=r["nature"].lower(), ref=r["intervention_id"] or None,
        contrat=r["contrat_id"] or None,
        date=date_fr(r["date_facture"]), echeance=date_fr(r["date_echeance"]),
        reglement=date_fr(r["date_reglement"]),
        ht=nombre_fr(r["montant_ht"]), ttc=nombre_fr(r["montant_ttc"]),
        tva=nombre_fr(r["tva"]), relances=nombre_fr(r["nb_relances"]),
        fichier=rel(F["fact_idf"]), ligne=n, champs=r))

    def lyon(n, r):
        ht, ttc = nombre_fr(r["Total HT"]), nombre_fr(r["Total TTC"])
        return dict(site="Lyon", numero=r["N° pièce"], client=canonique(r["Code client"]), libelle=None,
                    nature=r["Nature"].lower(), ref=r["Réf. bon"] or None, contrat=None,
                    date=date_fr(r["Date"]), echeance=date_fr(r["Echéance"]),
                    reglement=date_fr(r["Réglée le"]), ht=ht, ttc=ttc,
                    tva=None if ht is None or ttc is None else round(ttc - ht, 2),
                    # Lyon never writes 0: an empty 'Relances' cell is the only way to say "none".
                    relances=nombre_fr(r["Relances"]) or 0.0,
                    fichier=rel(F["fact_ly"]), ligne=n, champs=r)

    return paris + construire(F["fact_ly"], lyon)


def contrats():
    return construire(F["contrats"], lambda n, r: dict(
        id=r["contrat_id"], client=canonique(r["client_ref"]), formule=r["formule"],
        debut=date_fr(r["date_debut"]), fin=date_fr(r["date_fin"]),
        reconduction=r["reconduction"], prix=nombre_fr(r["prix_annuel_ht"]),
        nb_equipements=nombre_fr(r["nb_equipements"]), statut=r["statut"],
        site="Lyon" if r["contrat_id"].startswith("CT-LY") else "Paris",
        fichier=rel(F["contrats"]), ligne=n, champs=r))


def catalogue():
    return {c["ref"]: c for c in construire(F["catalogue"], lambda n, r: dict(
        ref=r["ref"], libelle=r["libelle"].strip(), famille=r["famille"], marque=r["marque"],
        achat=nombre_fr(r["prix_achat_ht"]), vente=nombre_fr(r["prix_vente_ht"]),
        fichier=rel(F["catalogue"]), ligne=n, champs=r))}


def pieces():
    """intervention id -> list of parts lines (with their line number)."""
    out = {}
    for p in construire(F["pieces"], lambda n, r: dict(
            intervention=r["intervention_id"], ref=r["ref_piece"], quantite=nombre_fr(r["quantite"]),
            origine=r["origine"], fichier=rel(F["pieces"]), ligne=n, champs=r)):
        out.setdefault(p.pop("intervention"), []).append(p)
    return out


def parc():
    return {e["id"]: e for e in construire(F["parc"], lambda n, r: dict(
        id=r["equipement_id"], client=canonique(r["client_ref"]), marque=r["marque"],
        contrat=r["contrat_id"] or None, mise_en_service=date_fr(r["date_mise_en_service"]),
        fichier=rel(F["parc"]), ligne=n, champs=r))}


def garanties():
    return construire(F["garanties"], lambda n, r: dict(
        id=r["demande_id"], intervention=r["intervention_id"], statut=r["statut"],
        fichier=rel(F["garanties"]), ligne=n))


def devis():
    return construire(F["devis"], lambda n, r: dict(
        id=r["devis_id"], site=AGENCES[r["agence"]], client=canonique(r["client_ref"]), objet=r["objet"],
        origine=r["origine"], statut=r["statut"], montant=nombre_fr(r["montant_ht"]),
        demande=date_fr(r["date_demande"]), envoi=date_fr(r["date_envoi"]),
        reponse=date_fr(r["date_reponse"]), intervention=r["intervention_liee"] or None,
        fichier=rel(F["devis"]), ligne=n, champs=r))


# ---------------------------------------------------------------- messages and calls

def courriels(boite_prefixe):
    return [dict(m, ligne=n) for n, m in lire(F["courriels"]) if m["boite"].startswith(boite_prefixe)]


def textes(dossier):
    """The French Markdown files of a data room folder ('documents', 'entretiens'), by file name."""
    return [dict(nom=p.name, texte=p.read_text(encoding="utf-8"), fichier=rel(p))
            for p in sorted((BRUT / dossier).glob("*.md"))]


def teams():
    return construire(F["teams"], lambda n, m: dict(
        id=m["id"], canal=m["canal"], date=horodatage(m["date"]), auteur=m["auteur"], texte=m["texte"],
        reponse_a=m["reponse_a"] or None, fichier=rel(F["teams"]), ligne=n))


def appels():
    return construire(F["appels"], lambda n, r: dict(
        date=horodatage(r["date_heure"]), file=r["file"], numero=r["numero_appelant"],
        client=canonique(r["client_ref"]), attente_s=nombre_fr(r["attente_s"]), decroche=OUI_NON[r["decroche"]],
        duree_s=nombre_fr(r["duree_s"]), agent=r["agent"] or None, motif=r["motif"], note=r["note"],
        fichier=rel(F["appels"]), ligne=n, champs=r))


# ---------------------------------------------------------------- quality report

def qualite():
    """Rows read, dropped, merged and flagged, by file and by reason (data/out/recette/qualite.json)."""
    corr = correspondance_clients()
    fichiers = []
    for nom, m in schema().items():
        chemin = BRUT / m["path"]
        lu = lecture(chemin)
        col = COLONNE_CLIENT.get(nom)
        fusionnees = sum(1 for _, r in lu.lignes if col and r[col] in corr)
        fichiers.append(dict(fichier=rel(chemin), lues=lu.lues, gardees=len(lu.lignes),
                             ecartees={"ligne en double exact": lu.doublons},
                             fusionnees={"client en double remplacé par le compte gardé": fusionnees}))
    visites, facts, ctrs, eq = interventions(), factures(), {c["id"]: c for c in contrats()}, parc()

    def sous_contrat(v):
        c = ctrs.get((eq.get(v["equipement"]) or {}).get("contrat"))
        return c is not None and v["date"] is not None and c["debut"] <= v["date"] \
            and (c["fin"] is None or v["date"] <= c["fin"])

    signalees = [
        dict(fichier=rel(F["int_idf"]), raison="contrat_id vide alors que la machine est sous contrat ce jour-là",
             lignes=sum(1 for v in visites if v["site"] == "Paris" and not v["contrat"] and sous_contrat(v))),
        dict(fichier=rel(F["fact_idf"]), raison="client_ref vide",
             lignes=sum(1 for f in facts if f["site"] == "Paris" and not f["client"])),
        dict(fichier=rel(F["fact_ly"]), raison="facture d'intervention sans Réf. bon",
             lignes=sum(1 for f in facts if f["site"] == "Lyon" and f["nature"] == "intervention" and not f["ref"])),
        dict(fichier=rel(F["int_ly"]), raison="initiales du technicien sans matricule unique ce jour-là",
             lignes=sum(1 for v in visites if v["site"] == "Lyon" and v["technicien"] is None)),
    ]
    return dict(
        schema=rel(SCHEMA), fichiers=fichiers,
        clients=dict(comptes_lus=len(_comptes()), comptes_gardes=len(clients()), ids_fusionnes=len(corr),
                     par_raison=dict(sorted(Counter(m["raison"] for m in corr.values()).items())),
                     correspondance={i: m["garde"] for i, m in sorted(corr.items())}),
        signalees=signalees)


# ---------------------------------------------------------------- helpers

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
