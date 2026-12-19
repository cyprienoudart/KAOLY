import html
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from offre import PRIX

RACINE = Path(__file__).resolve().parent.parent
OUT = RACINE / "data" / "out"
PITCH = RACINE / "pitch"
HTML = PITCH / "apercu.html"
PDF = PITCH / "apercu.pdf"
CAPTURE = PITCH / "apercu-coulisses.png"
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
MOIS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
GLOBALS = RACINE / "app" / "app" / "globals.css"
FRIMAS = RACINE / "app" / "components" / "Frimas.tsx"
POLICE = RACINE / "app" / "node_modules" / "@fontsource-variable" / "archivo" / "files" / "archivo-latin-wdth-normal.woff2"


def palette():
    jetons = dict(re.findall(r"--color-([a-z]+):\s*(#[0-9a-fA-F]{6});", GLOBALS.read_text(encoding="utf-8")))
    corps = re.search(r'<circle cx="146" cy="144" r="84" fill="(#[0-9A-Fa-f]{6})"', FRIMAS.read_text(encoding="utf-8"))
    if corps is None:
        raise ValueError("couleur du corps de Frimas introuvable dans app/components/Frimas.tsx")
    jetons["frimas"] = corps.group(1)
    return jetons


T = palette()
VERT, ROUGE, BLEU, VIOLET, GRIS = T["billet"], T["vermillon"], T["froid"], T["frimas"], T["filet"]


def lire(relatif):
    with open(OUT / relatif, encoding="utf-8") as f:
        return json.load(f)


def e(texte):
    return html.escape(str(texte), quote=True)


def eur(x):
    return f"{x:,.0f}\u202f€"


def keur(x):
    return f"{x / 1000:,.1f}\u202fk€"


def keur_rond(x):
    return f"{x / 1000:,.0f}\u202fk€"


def meur(x):
    return f"{x / 1e6:,.2f}\u202fM€"


def n(x):
    return f"{x:,}"


def pct(x):
    return f"{x:.1f}\u202f%"


def constat(fuites, cid):
    trouves = [c for c in fuites["constats"] if c["id"] == cid]
    if len(trouves) != 1:
        raise KeyError(f"constat {cid} absent de data/out/recette/fuites.json")
    return trouves[0]


def mois_court(iso):
    return f"{MOIS_EN[int(iso[5:7]) - 1]} {iso[2:4]}"


def comparaison(lignes, largeur=330):
    hauteur_ligne, marge = 46, 150
    utile = largeur - marge - 50
    morceaux = []
    for i, (libelle, avant, apres, l_avant, l_apres) in enumerate(lignes):
        y = i * hauteur_ligne
        morceaux.append(f'<text x="0" y="{y + 12}" class="lab">{e(libelle)}</text>')
        for j, (valeur, legende, couleur) in enumerate(((avant, l_avant, ROUGE), (apres, l_apres, VERT))):
            yy = y + 18 + j * 13
            w = max(utile * valeur / 100, 1.5)
            morceaux.append(
                f'<text x="{marge - 6}" y="{yy + 9}" class="sm" text-anchor="end">{e(legende)}</text>'
                f'<rect x="{marge}" y="{yy}" width="{w:.1f}" height="10" rx="2" fill="{couleur}"/>'
                f'<text x="{marge + w + 4:.1f}" y="{yy + 9}" class="sm b">{pct(valeur)}</text>')
    h = len(lignes) * hauteur_ligne
    return f'<svg viewBox="0 0 {largeur} {h}" class="graphe">{"".join(morceaux)}</svg>'


def barres(points, couleur, largeur=680, hauteur=150, format_valeur=keur):
    haut, bas, gauche = 16, 22, 4
    maxi = max(v for _, v in points)
    pas = (largeur - gauche) / len(points)
    morceaux = []
    for i, (libelle, v) in enumerate(points):
        h = (hauteur - haut - bas) * v / maxi
        x = gauche + i * pas
        morceaux.append(f'<rect x="{x + 2:.1f}" y="{hauteur - bas - h:.1f}" width="{pas - 4:.1f}" '
                        f'height="{h:.1f}" rx="2" fill="{couleur}"/>')
        if i % 3 == 0 or i == len(points) - 1:
            morceaux.append(f'<text x="{x + pas / 2:.1f}" y="{hauteur - 6}" class="sm" '
                            f'text-anchor="middle">{e(libelle)}</text>')
        if v == maxi or i == len(points) - 1:
            morceaux.append(f'<text x="{x + pas / 2:.1f}" y="{hauteur - bas - h - 4:.1f}" class="sm b" '
                            f'text-anchor="middle">{format_valeur(v)}</text>')
    morceaux.append(f'<line x1="0" x2="{largeur}" y1="{hauteur - bas}" y2="{hauteur - bas}" stroke="{GRIS}"/>')
    return f'<svg viewBox="0 0 {largeur} {hauteur}" class="graphe">{"".join(morceaux)}</svg>'


def empile(mois, series, largeur=330, hauteur=170):
    haut, bas = 14, 22
    hauts = [sum(max(m[k], 0) for k, _, _ in series) for m in mois]
    creux = [sum(min(m[k], 0) for k, _, _ in series) for m in mois]
    etendue = max(hauts) - min(creux)
    echelle = (hauteur - haut - bas) / etendue
    zero = haut + max(hauts) * echelle
    pas = largeur / len(mois)
    morceaux = []
    for i, m in enumerate(mois):
        x, dessus, dessous = i * pas, zero, zero
        for cle, _, couleur in series:
            v = m[cle]
            h = abs(v) * echelle
            if v >= 0:
                dessus -= h
                y = dessus
            else:
                y = dessous
                dessous += h
            morceaux.append(f'<rect x="{x + 6:.1f}" y="{y:.1f}" width="{pas - 12:.1f}" height="{h:.1f}" '
                            f'fill="{couleur}"/>')
        total = sum(m[k] for k, _, _ in series)
        morceaux.append(f'<text x="{x + pas / 2:.1f}" y="{dessus - 4:.1f}" class="sm b" '
                        f'text-anchor="middle">{keur(total)}</text>')
        morceaux.append(f'<text x="{x + pas / 2:.1f}" y="{hauteur - 6}" class="sm" '
                        f'text-anchor="middle">{mois_court(m["mois"])}</text>')
    morceaux.append(f'<line x1="0" x2="{largeur}" y1="{zero:.1f}" y2="{zero:.1f}" stroke="{GRIS}"/>')
    legende = "".join(f'<span><i style="background:{c}"></i>{e(l)}</span>' for _, l, c in series)
    return (f'<svg viewBox="0 0 {largeur} {hauteur}" class="graphe">{"".join(morceaux)}</svg>'
            f'<p class="legende">{legende}</p>')


def valeurs():
    fuites, rejeu, treso = lire("recette/fuites.json"), lire("recette/rejeu.json"), lire("recette/tresorerie.json")
    meta, actions, qualite = lire("recette/meta.json"), lire("recette/actions.json"), lire("qualite.json")
    ratt, croiss = lire("moteur/rattrapage.json"), lire("moteur/croissance.json")
    if treso["nature"] != "estimation":
        raise ValueError("tresorerie.json n'est plus marqué estimation : relire le texte de l'aperçu")
    c = {k: constat(fuites, k) for k in (
        "lyon_non_facturees", "paris_non_facturees_papier", "paris_non_facturees_app", "creances_90j_nettes",
        "contrats_perdus_sans_proposition", "contrats_perdus_avec_proposition", "paiement_30j_relancees",
        "paiement_30j_non_relancees", "paiement_apres_180j", "garanties_non_reclamees", "clients_en_double",
        "bons_lyon_initiales_ambigues", "devis_acceptation_selon_delai")}
    return {
        "c": c, "rejeu": rejeu, "treso": treso, "meta": meta, "actions": actions,
        "qualite": qualite, "ratt": ratt, "croiss": croiss,
    }


CSS = """
@page{size:A4;margin:14mm 14mm 12mm}
*{box-sizing:border-box}
body{margin:0;color:var(--encre);font:10.2pt/1.45 "Archivo",Arial,sans-serif;
-webkit-print-color-adjust:exact;print-color-adjust:exact}
main{max-width:182mm;margin:0 auto}
.page{break-after:page}
.page:last-child{break-after:auto}
h1{font-size:25pt;line-height:1.05;margin:0 0 4px;letter-spacing:-.02em}
h2{font-size:14pt;margin:14px 0 6px;letter-spacing:-.01em}
h3{font-size:11pt;margin:0 0 4px}
p{margin:0 0 7px}
.mute{color:var(--gris)}
.kicker{font-size:8.5pt;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--froid);margin:0 0 6px}
.lead{font-size:11.5pt;color:var(--encre);margin:6px 0 12px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0}
.tile{border:1px solid var(--filet);border-radius:8px;padding:8px 10px;background:var(--papier)}
.tile b{display:block;font-size:16pt;line-height:1.1;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.tile span{font-size:8.6pt;color:var(--gris);display:block;margin-top:3px}
.bad b{color:var(--vermillon)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}
.box{border:1px solid var(--filet);border-radius:8px;padding:10px 12px}
.graphe{width:100%;height:auto;display:block;margin:4px 0}
.graphe .lab{font-size:9.5px;font-weight:600;fill:var(--encre)}
.graphe .sm{font-size:8px;fill:var(--gris)}
.graphe .b{font-weight:700;fill:var(--encre)}
.legende{font-size:8pt;color:var(--gris);display:flex;gap:12px;flex-wrap:wrap;margin:2px 0 0}
.legende i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.src{font-size:7.6pt;color:var(--gris);margin:4px 0 0}
.phases{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:8px 0}
.phase{border-radius:8px;padding:10px 12px;border-top:4px solid var(--c);background:var(--papier)}
.phase .num{font-size:8.5pt;font-weight:700;color:var(--c);text-transform:uppercase;letter-spacing:.08em}
.phase b.big{display:block;font-size:14pt;margin:4px 0 2px;font-variant-numeric:tabular-nums}
.phase ul{margin:6px 0 0;padding-left:16px;font-size:9pt}
.rule{display:grid;grid-template-columns:repeat(3,1fr);gap:0;margin:10px 0;border-radius:8px;overflow:hidden}
.rule div{padding:10px 12px;color:#fff}
.rule b{display:block;font-size:12.5pt}
.rule span{font-size:8.8pt;opacity:.95}
figure{margin:6px 0}
figure img{width:100%;display:block;border:1px solid var(--filet);border-radius:6px}
figcaption{font-size:8pt;color:var(--gris);margin-top:3px}
.offer{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0}
.offer div{border:1px solid var(--filet);background:var(--papier);border-radius:8px;padding:8px 10px}
.offer b{display:block;font-size:14pt;color:var(--billet)}
.offer span{font-size:8.6pt;color:var(--encre)}
ul.tight{margin:4px 0 8px;padding-left:16px}
ul.tight li{margin:2px 0}
footer{font-size:7.6pt;color:var(--gris);border-top:1px solid var(--filet);padding-top:5px;margin-top:10px}
h1,h2,h3,.tile b,.phase b.big,.offer b,.rule b,.kicker,.phase .num{font-stretch:125%;font-weight:800}
.tile b,.phase b.big,.offer b,.graphe text{font-variant-numeric:tabular-nums}
.graphe text{font-family:"Archivo",Arial,sans-serif}
.entete{display:grid;grid-template-columns:1fr 34mm;gap:10px;align-items:center}
.entete img{width:100%}
.frimas-bulle{display:grid;grid-template-columns:15mm 1fr;gap:10px;align-items:center;background:var(--jaune);
border-radius:10px;padding:5px 12px;margin:6px 0}
.frimas-bulle img{width:100%}
"""


def page(v):
    c, rejeu, treso, meta = v["c"], v["rejeu"], v["treso"], v["meta"]
    ratt, croiss, qualite, actions = v["ratt"], v["croiss"], v["qualite"], v["actions"]
    lyon_n = int(c["lyon_non_facturees"]["titre"].split(":")[1].split()[0])
    nb_sources = len(meta["sources"])
    enregistrements = sum(f["lues"] for f in qualite["fichiers"])
    tot = rejeu["totaux"]
    impact = {i["levier"]: i for i in rejeu["impact"]}
    ratt_euros = sum(t["euros_en_jeu"] for t in ratt["totaux"]["par_type"])
    ct, tc = croiss["totaux"], croiss["taux_conversion"]
    s1 = sum(m["bons"] + m["renouvellements"] + m["relances"] for m in treso["mois"])
    devis_vite, devis_lent = (f"{float(x):.1f}\u202f%" for x in re.findall(r"([\d.]+) %", c["devis_acceptation_selon_delai"]["titre"]))
    debut_rejeu = f'{MOIS_EN[int(rejeu["mois"][0]["mois"][5:7]) - 1]} {rejeu["mois"][0]["mois"][:4]}'
    par_type = {}
    for a in actions:
        par_type[a["type"]] = par_type.get(a["type"], 0) + 1

    graphe_preuves = comparaison([
        ("Paris visits never billed", c["paris_non_facturees_papier"]["chiffre"],
         c["paris_non_facturees_app"]["chiffre"], "paper slips", "field app"),
        ("Fixed-term contracts lost at term", c["contrats_perdus_sans_proposition"]["chiffre"],
         c["contrats_perdus_avec_proposition"]["chiffre"], "no proposal", "with proposal"),
        ("Overdue invoices paid within 6 months", c["paiement_30j_non_relancees"]["chiffre"],
         c["paiement_30j_relancees"]["chiffre"], "not reminded", "reminded"),
    ])
    graphe_rejeu = barres([(mois_court(m["mois"]), m["bons_jamais_factures_ht"]) for m in rejeu["mois"]], ROUGE,
                          hauteur=190)
    graphe_treso = empile(treso["mois"], [("bons", "unbilled visits billed", BLEU),
                                          ("renouvellements", "contracts renewed", VERT),
                                          ("relances", "smarter dunning", VIOLET)])
    premier, dernier = treso["mois"][0]["mois"], treso["mois"][-1]["mois"]

    racine_css = ":root{" + "".join(f"--{k}:{c};" for k, c in T.items()) + "}"
    police = ("@font-face{font-family:Archivo;font-style:normal;font-weight:100 900;font-stretch:62% 125%;"
              f"src:url({os.path.relpath(POLICE, PITCH)}) format('woff2')}}")
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Weaver, overview</title><style>{police}{racine_css}{CSS}</style></head>
<body><main>

<section class="page">
<p class="kicker">KAOLY · Overview · {e(meta["date_reference"])}</p>
<div class="entete"><div><h1>Weaver, the right hand of a cold-chain SME</h1>
<p class="lead">Brévane Froid &amp; Cuisine services commercial refrigeration in Paris and Lyon and is under court
safeguard. Weaver reads its own exports every morning and hands each person the next action worth money, with its
amount, its proof and a one-click decision. No new software to learn, no hire, no investment above the court's
{keur_rond(PRIX["seuil_tribunal"])} threshold.</p></div>
<img src="frimas.svg" alt="Frimas, Weaver's mascot"></div>

<h2>The problem, measured in Brévane's own data</h2>
<p>We read {n(nb_sources)} raw files ({n(enregistrements)} records: invoices, interventions, contracts, mails, calls,
Teams). Three beliefs of the management team do not survive the data.</p>
<div class="tiles">
<div class="tile bad"><b>{n(lyon_n)}</b><span>Lyon visits completed and never billed: {keur(c["lyon_non_facturees"]["chiffre"])} excl. VAT</span></div>
<div class="tile bad"><b>{pct(c["contrats_perdus_sans_proposition"]["chiffre"])}</b><span>of fixed-term contracts lost when nobody proposes a renewal</span></div>
<div class="tile bad"><b>{meur(c["creances_90j_nettes"]["chiffre"])}</b><span>{n(int(c["creances_90j_nettes"]["titre"].split()[0]))} invoices overdue by more than 90 days (incl. VAT)</span></div>
<div class="tile bad"><b>{pct(c["paiement_apres_180j"]["chiffre"])}</b><span>of invoices still unpaid after 180 days were ever paid</span></div>
</div>

<div class="two">
<div class="box">
<h3>What actually moves money</h3>
{graphe_preuves}
<p class="mute" style="font-size:9pt">The field app closed the Paris billing leak; Lyon still writes paper slips.
A renewal proposal saves a contract. A reminder letter, as sent today, changes nothing.</p>
<p class="src">Source: data/out/recette/fuites.json, all measured.</p>
</div>
<div class="box">
<h3>If Weaver had run since {debut_rejeu}</h3>
<p style="font-size:9pt">Each month, the same rules rebuild the queue on the data of that day. Visits it would have
flagged and that were <b>never billed</b>, excl. VAT:</p>
{graphe_rejeu}
<p style="font-size:9pt"><b>{n(tot["bons_jamais_factures"])}</b> visits ({keur(tot["bons_jamais_factures_ht"])})
and <b>{n(tot["contrats_jamais_proposes"])}</b> contracts never offered a renewal
({keur(tot["contrats_jamais_proposes_ca_ht"])} a year) over {len(rejeu["mois"])} months.</p>
<p class="src">Source: data/out/recette/rejeu.json, measured.</p>
</div>
</div>

<h2>Why dashboards did not fix it</h2>
<p>Nobody at Brévane is paid to read a dashboard. The billing clerk needs the next bon to issue, the contracts
manager the next renewal to send, the CEO the three decisions only she can sign. Weaver turns the data into that
queue: {n(len(actions))} actions today ({n(par_type.get("bon", 0))} unbilled visits,
{n(par_type.get("relance", 0))} invoices to chase, {n(par_type.get("renouvellement", 0))} renewals,
{n(par_type.get("devis", 0))} quotes, {n(par_type.get("garantie", 0))} warranty claims,
{n(par_type.get("contentieux", 0))} disputes), ranked by the euros the action itself brings.</p>
<footer>Every figure is read from data/out, regenerated by <code>{e(meta["commande"])}</code> from Brévane's raw
exports (generated {e(meta["genere_le"].replace("T", " "))}); this document by <code>python3 pitch/apercu.py</code>.
Live app: see README.md.</footer>
</section>

<section class="page">
<p class="kicker">What Weaver brings</p>
<h2 style="margin-top:0">Three phases</h2>
<div class="phases">
<div class="phase" style="--c:{ROUGE}"><span class="num">1 · Catch up</span>
<b class="big">{keur(impact["bons facturés à temps"]["valeur_ht"])}</b>
<span class="mute" style="font-size:8.6pt">excl. VAT, visits billed on time had Weaver run since {debut_rejeu} (estimate)</span>
<ul><li>Bill each visit before the 42-day cut-off ({n(par_type.get("bon", 0))} in today's queue), priced line by line from the contract grid: {n(lyon_n)} Lyon visits were lost this way.</li>
<li>Answer the {n(len(ratt["evenements"]))} calls, mails and Teams messages left unanswered in
{ratt["fenetre_jours"]} days ({keur(ratt_euros)} at stake): the AI drafts, a person sends.</li>
<li>Claim the {e(c["garanties_non_reclamees"]["titre"].split(" ")[0])} warranty replacements never claimed
({keur(c["garanties_non_reclamees"]["chiffre"])}).</li></ul></div>
<div class="phase" style="--c:{BLEU}"><span class="num">2 · Lay the foundation</span>
<b class="big">{n(qualite["clients"]["ids_fusionnes"])} accounts merged</b>
<span class="mute" style="font-size:8.6pt">one clean layer over Paris and Lyon exports</span>
<ul><li>Two sites, two software stacks, one customer view; gaps flagged, never silently filled.</li>
<li>Every action routed to the team and job that can close it.</li>
<li>Every decision written to a tamper-evident journal: the administrator can audit it in one click.</li>
<li>Paper replaced by a voice report on the phone for Lyon technicians.</li></ul></div>
<div class="phase" style="--c:{VERT}"><span class="num">3 · Grow</span>
<b class="big">{meur(ct["attendu_ht"])} a year</b>
<span class="mute" style="font-size:8.6pt">expected revenue excl. VAT from maintenance contracts (estimate)</span>
<ul><li>{n(ct["clients"])} customers own {n(ct["equipements"])} machines with no contract; at the measured
{pct(tc["valeur"] * 100)} acceptance rate, Weaver drafts the right plan for each.</li>
<li>Renewals proposed 90 days before term, not after the loss.</li>
<li>Quotes sent within 7 days are accepted {devis_vite}, against {devis_lent} after 28 days.</li></ul></div>
</div>

<h2>The rule: code computes, AI drafts, a human signs</h2>
<div class="rule">
<div style="background:{BLEU}"><b>Code computes</b><span>Every euro comes from deterministic Python rules and the
price list, with the source file and line. No model ever computes money.</span></div>
<div style="background:{VIOLET}"><b>AI drafts</b><span>The model reads the mail or the dictation and prepares the
reply, the bon or the offer. Code then rejects any number, id or date absent from the facts.</span></div>
<div style="background:{VERT}"><b>A human signs</b><span>Validate or dismiss with a reason. Each decision is
chained by SHA-256 into a journal anyone can verify.</span></div>
</div>

<figure><img src="{CAPTURE.name}" alt="Weaver backstage page" style="max-height:80mm;object-fit:cover;object-position:top">
<figcaption>Backstage (pitch/coulisses.html): the whole path from the raw exports to the person's decision, every
figure read from data/out.</figcaption></figure>
</section>

<section class="page">
<p class="kicker">Value for Brévane</p>
<h2 style="margin-top:0">Cash first, paid on results</h2>
<div class="two">
<div>
<p>If the queue of {e(meta["date_reference"])} is worked in December, Weaver's estimated attributable cash from
{e(mois_court(premier))} to {e(mois_court(dernier))} is <b>{keur(s1)}</b> incl. VAT. Disputes over 180 days are
not counted: history shows none is ever paid.</p>
{graphe_treso}
<p class="src">Source: data/out/recette/tresorerie.json, estimate from measured rates.</p>
</div>
<div>
<div class="offer" style="grid-template-columns:1fr 1fr">
<div><b>{eur(PRIX["forfait"])}</b><span>set-up, below the court's {keur_rond(PRIX["seuil_tribunal"])} threshold</span></div>
<div><b>{eur(PRIX["mensuel"])}</b><span>per month from go-live</span></div>
<div><b>{PRIX["taux_variable"] * 100:.0f}&nbsp;%</b><span>of cash collected only where it would not have come in
without Weaver, capped at {eur(PRIX["plafond_mensuel"])}/month</span></div>
<div><b>{PRIX["sortie_semaines"]} weeks</b><span>exit without cost if the targets are missed</span></div>
</div>
<p style="font-size:9pt">Nothing is invoiced beyond {eur(PRIX["plafond_cumul"])} in total without the court
administrator's written consent. Full offer: pitch/offre.html.</p>
</div>
</div>

<h2>How AI built it, and how AI runs it</h2>
<figure><img src="agent-built.png" alt="How AI built Weaver" style="max-height:48mm;object-fit:contain">
<figcaption>Built: one orchestrator, parallel agent sessions, one task, one branch, one pull request, merged on
green checks.</figcaption></figure>
<figure><img src="agent-run.png" alt="How Weaver runs">
<figcaption>Run: Brévane's exports, the rules, the AI drafts, the human decision.</figcaption></figure>

<div class="frimas-bulle"><img src="frimas.svg" alt="Frimas">
<p style="margin:0"><b>Frimas</b>, the blue spider on every screen, tells each person what they forgot today and
cheers each signed action with its amount and customer.</p></div>
<h2>Beyond Brévane</h2>
<ul class="tight">
<li>Every multi-site field-service SME (refrigeration, HVAC, lifts, fire safety) runs the same three exports:
accounting, CRM, work orders. The rules and the proof model carry over.</li>
<li>Weaver starts as the cash module and grows into a right hand for each manager: the next action, its amount,
its proof, one click.</li>
</ul>
</section>

</main></body></html>
"""


def ecrire(chemin, contenu):
    fd, tmp = tempfile.mkstemp(dir=chemin.parent, prefix=chemin.name, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(contenu)
    os.chmod(tmp, 0o644)
    os.replace(tmp, chemin)


def chrome(*args):
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", *args],
                   check=True, capture_output=True)


def main():
    if not POLICE.is_file():
        raise FileNotFoundError(f"{POLICE.relative_to(RACINE)} absent : la police Archivo vient des dépendances de app/")
    chrome(f"--screenshot={CAPTURE}", "--window-size=1120,700", "--force-device-scale-factor=1",
           (PITCH / "coulisses.html").as_uri())
    ecrire(HTML, page(valeurs()))
    chrome(f"--print-to-pdf={PDF}", "--no-pdf-header-footer", HTML.as_uri())
    print(f"écrit {HTML.relative_to(RACINE)}, {PDF.relative_to(RACINE)}, {CAPTURE.relative_to(RACINE)}")


if __name__ == "__main__":
    main()
