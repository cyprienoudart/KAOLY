"""Render pitch/coulisses.html, Weaver's backstage: the whole data path, from the raw exports to the
human decision, with the real figures read from data/out/. No figure is typed by hand.
Run: python3 pitch/coulisses.py
"""
import hashlib
import html
import json
import os
import re
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
OUT = RACINE / "data" / "out"
SORTIE = RACINE / "pitch" / "coulisses.html"
GENESE = "0" * 64


class DonneeManquante(Exception):
    pass


def lire(relatif):
    chemin = OUT / relatif
    if not chemin.is_file():
        raise DonneeManquante(f"data/out/{relatif} absent : relancer la commande data qui l'écrit")
    with open(chemin, encoding="utf-8") as f:
        return json.load(f)


def e(texte):
    return html.escape(str(texte), quote=True)


def n(x):
    return f"{x:,}"


def eur(x):
    return f"€{round(x):,}"


def pct(x, d=1):
    return f"{x * 100:.{d}f}%"


def src(chemin):
    return f'<code class="src">{e(chemin)}</code>'


def motifs_personnels():
    return [re.compile(m) for m in lire("moteur/repertoire.json")["motifs"].values()]


MOTIFS = None


def sans_donnee_personnelle(*textes):
    return not any(m.search(t or "") for t in textes for m in MOTIFS)


def premier(elements, condition, quoi):
    for x in elements:
        if condition(x):
            return x
    raise DonneeManquante(f"aucun exemple pour : {quoi}")


def canonique(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (int, float, str)):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, list):
        return "[" + ",".join(canonique(x) for x in v) + "]"
    if isinstance(v, dict):
        cles = sorted(v)
        return "{" + ",".join(f"{json.dumps(k)}:{canonique(v[k])}" for k in cles) + "}"
    raise TypeError(type(v))


def sha256(texte):
    return hashlib.sha256(texte.encode("utf-8")).hexdigest()


def chainer(precedente, acteur, action, decision, horodatage):
    corps = {
        "seq": precedente["seq"] + 1 if precedente else 1,
        "horodatage": horodatage,
        "acteur": acteur,
        "action_id": action["id"],
        "decision": decision,
        "montant": action["montant"],
        "payload_hash": sha256(canonique({"titre": action["titre"]})),
        "prev_hash": precedente["hash"] if precedente else GENESE,
    }
    return {**corps, "hash": sha256(corps["prev_hash"] + canonique(corps))}


def montant(x, base):
    return f"{eur(x)} {e(base)}" if x and base else "—"


def tableau(entetes, lignes, num=()):
    tete = "".join(f'<th{" class=n" if i in num else ""}>{e(h)}</th>' for i, h in enumerate(entetes))
    corps = "".join(
        "<tr>" + "".join(f'<td{" class=n" if i in num else ""}>{c}</td>' for i, c in enumerate(l)) + "</tr>"
        for l in lignes)
    return f'<div class="tab"><table><thead><tr>{tete}</tr></thead><tbody>{corps}</tbody></table></div>'


def etape(num, genre, titre, chiffre, legende, sources, corps, exemple):
    return f"""
<section class="step {genre}">
  <div class="rail"><span class="dot">{num}</span></div>
  <div class="card">
    <p class="kind">{ {"data": "Code", "ai": "AI", "human": "Person"}[genre] }</p>
    <h2>{e(titre)}</h2>
    <p class="big">{chiffre}</p>
    <p class="lead">{legende}</p>
    {corps}
    <details open><summary>Real example</summary><div class="ex">{exemple}</div></details>
    <p class="from">Read from {" ".join(src(s) for s in sources)}</p>
  </div>
</section>"""


def etape_bruts(qualite, actions):
    fichiers = sorted(qualite["fichiers"], key=lambda f: -f["lues"])
    total = sum(f["lues"] for f in fichiers)
    grille = "".join(
        f'<li>{src(f["fichier"].replace("data/raw/data/", ""))}<span class="n">{n(f["lues"])}</span></li>'
        for f in fichiers)
    bon = premier(actions, lambda a: a["type"] == "bon" and a["preuves"], "bon avec preuve")
    preuve = bon["preuves"][0]
    champs = "".join(f"<dt>{e(k)}</dt><dd>{e(v)}</dd>" for k, v in preuve["champs"].items())
    return etape(
        1, "data", "The raw exports", f"{len(fichiers)} files · {n(total)} records",
        "Paris and Lyon export everything differently: Sage and EBP invoices, Sellsy and EBP customers, "
        "two intervention logs, Aircall calls, mails, Teams, stock and staff. Weaver reads them as they are, "
        "untouched.",
        ["data/out/qualite.json", "data/out/recette/actions.json"],
        f'<ul class="files">{grille}</ul>',
        f'<p>One raw record, {src(preuve["fichier"])} line {n(preuve["ligne"])}:</p><dl class="kv">{champs}</dl>')


def etape_qualite(qualite):
    lues = sum(f["lues"] for f in qualite["fichiers"])
    gardees = sum(f["gardees"] for f in qualite["fichiers"])
    cl = qualite["clients"]
    raisons = ", ".join(f"« {e(k)} » {n(v)}" for k, v in cl["par_raison"].items())
    signal = [[src(s["fichier"].replace("data/raw/data/", "")), e(s["raison"]), n(s["lignes"])]
              for s in qualite["signalees"]]
    ancien, nouveau = next(iter(cl["correspondance"].items()))
    return etape(
        2, "data", "One clean layer", f"{n(gardees)} of {n(lues)} records kept",
        f"Duplicates removed, customer accounts merged across files: {n(cl['comptes_lus'])} accounts read, "
        f"{n(cl['comptes_gardes'])} kept, {n(cl['ids_fusionnes'])} merged ({raisons}). "
        "Gaps are flagged, never silently filled.",
        ["data/out/qualite.json"],
        tableau(["File", "Flagged gap", "Rows"], signal, num=(2,)),
        f"<p>Customer <b>{e(ancien)}</b> is the same company as <b>{e(nouveau)}</b>: every invoice, quote and "
        "intervention of the first now counts for the second.</p>")


def etape_regles(actions):
    par_regle = defaultdict(lambda: {"n": 0, "montant": 0.0, "base": set(), "type": None})
    for a in actions:
        r = par_regle[a["regle"]]
        r["n"] += 1
        r["montant"] += a["montant"] or 0
        r["base"].add(a["montant_base"])
        r["type"] = a["type"]
    familles = {k.rsplit("-", 1)[0] for k in par_regle}
    lignes = [[f"<b>{e(k)}</b>", e(r["type"]), n(r["n"]), montant(r["montant"], "/".join(sorted(b for b in r["base"] if b)))]
              for k, r in sorted(par_regle.items(), key=lambda kv: -kv[1]["n"])]
    bon = premier(actions, lambda a: a["type"] == "bon" and a["calcul"], "bon chiffré")
    calcul = tableau(["Line", "Qty", "Unit", "Total"],
                     [[e(c["libelle"]), e(c["quantite"]), eur(c["prix_unitaire"]), eur(c["total"])]
                      for c in bon["calcul"]], num=(1, 2, 3))
    return etape(
        3, "data", "Business rules, in code", f"{len(familles)} rule families · {n(len(actions))} actions",
        "Deterministic rules find what is owed or at risk: unbilled jobs, expiring contracts, unpaid invoices, "
        "unsent quotes, warranty claims, broken records. Every euro is computed by code from the price list, "
        "never by a model.",
        ["data/out/recette/actions.json"],
        tableau(["Rule", "Type", "Actions", "Amount"], lignes, num=(2, 3)),
        f'<p><b>{e(bon["regle"])}</b> · {e(bon["titre"])}</p><p class="quote">{e(bon["raison"])}</p>{calcul}')


def etape_equipes(equipes):
    total = sum(q["nb_actions"] for q in equipes)
    lignes = [[e(q["equipe"]), e(q["poste"]), e(q["site"]), n(q["nb_actions"]),
               montant(q["montant"], q["montant_base"])]
              for q in sorted(equipes, key=lambda q: -q["nb_actions"])]
    q = max(equipes, key=lambda q: q["euros_attendus"])
    return etape(
        4, "data", "Routed to the right desk", f"{n(total)} actions · {len(equipes)} desks",
        f"Each action lands with the team and job title that can close it, across "
        f"{len({q['equipe'] for q in equipes})} teams and both sites.",
        ["data/out/recette/equipes.json"],
        tableau(["Team", "Desk", "Site", "Actions", "Amount"], lignes, num=(3, 4)),
        f'<p>The desk with the most cash expected: <b>{e(q["poste"])}</b> ({e(q["site"])}, team {e(q["equipe"])}), '
        f'{n(q["nb_actions"])} actions, {eur(q["euros_attendus"])} expected.</p>')


def etape_rattrapage(ratt):
    evts = ratt["evenements"]
    accord = sum(1 for x in evts if x.get("llm", {}).get("type") == x["type_regle"])
    fournisseurs = Counter(x["llm"]["fournisseur"] for x in evts if x.get("llm"))
    lignes = [[e(t["type_regle"]), n(t["nb"]), n(t["nb_chiffres"]), eur(t["euros_en_jeu"])]
              for t in ratt["totaux"]["par_type"]]
    ex = premier(
        evts,
        lambda x: x["type_regle"] == "demande_devis" and x["verification"]["ok"] and x.get("llm")
        and sans_donnee_personnelle(x["texte"], x["llm"]["demande"], x["llm"]["action_preparee"]),
        "demande de devis vérifiée sans donnée personnelle")
    return etape(
        5, "ai", "The AI catch-up", f"{n(len(evts))} events · {n(accord)}/{n(len(evts))} agree",
        f"Out of {n(ratt['volumes']['evenements'])} calls, mails and Teams messages, the last "
        f"{ratt['fenetre_jours']} days left {n(len(evts))} unanswered. The model "
        f"({e(ratt['modele'])}, batch {e(', '.join(fournisseurs))}) reads each one with its customer file and "
        f"prepares the next step; its category matches the rule's on {n(accord)} of {n(len(evts))}.",
        ["data/out/moteur/rattrapage.json"],
        tableau(["Category", "Events", "With an amount", "At stake HT"], lignes, num=(1, 2, 3)),
        f'<p><b>{e(ex["id"])}</b> · {e(ex["source"])} · {e(ex["site"])} · {e(ex["date"][:10])}</p>'
        f'<p class="quote">{e(ex["texte"])}</p>'
        f'<p><b>What the model understood</b></p><p class="quote ai">{e(ex["llm"]["demande"])}</p>'
        f'<p><b>What it prepared</b></p><p class="quote ai">{e(ex["llm"]["action_preparee"])}</p>')


GENRES_REJET = {"nombre": "a number not in the customer file", "date": "a date not in the customer file",
                "id": "an id not in the customer file"}


def genre_rejet(r):
    if "≠" in r:
        return "AI category differs from the rule's, sent to a person"
    mot = r.partition(" : ")[2].split()[0]
    return GENRES_REJET.get(mot, mot)


def etape_verificateur(ratt, props, quinzaine):
    evts = ratt["evenements"]
    rejetes = [x for x in evts if not x["verification"]["ok"]]
    motifs = Counter(genre_rejet(r) for x in rejetes for r in x["verification"]["rejets"])
    props_ok = sum(1 for p in props["propositions"] if p["verification"]["ok"])
    lignes = [[e(k), n(v)] for k, v in motifs.most_common()]
    lignes.append(["<i>Contract proposals</i>", f'{props_ok}/{len(props["propositions"])} passed'])
    lignes.append(["<i>Fortnight summary</i>", "passed" if quinzaine["verification"]["ok"] else "rejected"])
    ex = premier(rejetes, lambda x: sans_donnee_personnelle(*x["verification"]["rejets"]), "rejet sans donnée personnelle")
    return etape(
        6, "data", "The verifier", f"{n(len(rejetes))} rejected · {pct(len(rejetes) / len(evts))}",
        "Code checks every number, date and id the model wrote against the customer file. "
        "One figure that is not in the file and the draft is held back: nothing invented reaches a desk.",
        ["data/out/moteur/rattrapage.json", "data/out/moteur/propositions.json", "data/out/cerveau/quinzaine.json"],
        tableau(["Held back because of", "Count"], lignes, num=(1,)),
        f'<p><b>{e(ex["id"])}</b> held back:</p>'
        + "".join(f'<p class="quote bad">{e(r)}</p>' for r in ex["verification"]["rejets"]))


def etape_journal(actions, meta):
    choisies = [premier(actions, lambda a, t=t: a["type"] == t, t) for t in ("bon", "renouvellement", "relance")]
    chaine, prec = [], None
    for a, d in zip(choisies, ("valider", "valider", "ecarter")):
        prec = chainer(prec, "demo", a, d, meta["genere_le"])
        chaine.append(prec)
    maillons = "".join(
        f'<div class="link"><p><b>#{c["seq"]}</b> {e(c["decision"])} · {e(c["action_id"])}</p>'
        f'<p class="hash">prev {c["prev_hash"][:16]}…</p><p class="hash">hash {c["hash"][:16]}…</p></div>'
        for c in chaine)
    return etape(
        7, "human", "A person decides, the journal remembers", "SHA-256 chain",
        "Nothing leaves without a person: validate, dismiss with a reason, or export. Each decision is "
        "appended to a hash-chained journal; changing or deleting one entry breaks every hash after it. "
        "A dismissal with a reason becomes a rule the brain learns.",
        ["data/out/recette/actions.json", "app/lib/journal-chain.ts"],
        "",
        f"<p>Three real actions chained by this script with the app's rule "
        f"(hash = SHA-256 of the previous hash and the canonical entry):</p><div class=chain>{maillons}</div>")


def etape_croissance(croissance, props, quinzaine):
    t, tc = croissance["totaux"], croissance["taux_conversion"]
    lignes = [[e(f["formule"]), n(f["clients"]), n(f["equipements"]), eur(f["potentiel_ht"]), eur(f["attendu_ht"])]
              for f in t["par_formule"]]
    p = premier(props["propositions"], lambda p: p["verification"]["ok"], "proposition vérifiée")
    mail = p["redaction"]["mail"].split("\n\n")
    return etape(
        8, "ai", "Growth and documents", f'{eur(t["attendu_ht"])} HT a year expected',
        f'{n(t["clients"])} customers without a contract own {n(t["equipements"])} machines: '
        f'{eur(t["potentiel_ht"])} HT a year if all signed, {eur(t["attendu_ht"])} at the measured '
        f'{pct(tc["valeur"])} conversion ({n(tc["acceptes"])} of {n(tc["cohorte"])} past offers). '
        f'The brain drafts the contract offer ({n(len(props["propositions"]))} so far, model '
        f'{e(props["modele"])}) and the fortnight summary for the administrator ({n(len(quinzaine["lignes"]))} '
        f'figures, each tied to its source).',
        ["data/out/moteur/croissance.json", "data/out/moteur/propositions.json", "data/out/cerveau/quinzaine.json"],
        tableau(["Plan", "Customers", "Machines", "Potential HT", "Expected HT"], lignes, num=(1, 2, 3, 4)),
        f'<p><b>{e(p["client_nom"])}</b> · {e(p["proposition"]["formule"])} · '
        f'{eur(p["proposition"]["prix_annuel_ht"])} HT a year · verified</p>'
        f'<p class="quote ai"><b>{e(p["redaction"]["objet"])}</b><br>{e(mail[1] if len(mail) > 1 else mail[0])}</p>')


CSS = """
:root{--bg:#f6f8fb;--card:#fff;--ink:#0f172a;--mute:#5b6475;--line:#e3e8ef;--data:#1d4ed8;--data-bg:#dbeafe;
--ai:#6d28d9;--ai-bg:#ede9fe;--human:#15803d;--human-bg:#dcfce7;--bad:#b91c1c;--bad-bg:#fee2e2;--code:#eef2f7}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0b1020;--card:#121a2e;--ink:#e6eaf2;
--mute:#9aa4b8;--line:#243049;--data:#7aa2ff;--data-bg:#17264a;--ai:#b59bff;--ai-bg:#2a1f4d;--human:#5fd38a;
--human-bg:#123323;--bad:#ff8a8a;--bad-bg:#3a1717;--code:#1a2440}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1120px;margin:0 auto;padding:48px 16px 64px}
header h1{font-size:40px;line-height:1.1;margin:0 0 12px;letter-spacing:-.02em}
header p{color:var(--mute);max-width:760px;margin:0 0 8px}
.legend{display:flex;gap:16px;flex-wrap:wrap;margin:20px 0 32px;font-size:13px;color:var(--mute)}
.legend span:before{content:"";display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;
vertical-align:-1px;background:var(--c)}
.step{display:grid;grid-template-columns:56px minmax(0,1fr);gap:0}
.rail{position:relative;display:flex;justify-content:center}
.rail:before{content:"";position:absolute;top:0;bottom:0;width:2px;background:var(--line)}
.dot{position:relative;margin-top:24px;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;
font-weight:700;background:var(--c-bg);color:var(--c);border:2px solid var(--c)}
.data{--c:var(--data);--c-bg:var(--data-bg)}.ai{--c:var(--ai);--c-bg:var(--ai-bg)}
.human{--c:var(--human);--c-bg:var(--human-bg)}
.card{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--c);border-radius:12px;
padding:20px 24px;margin:12px 0;min-width:0}
.kind{margin:0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--c)}
h2{margin:4px 0 6px;font-size:22px}
.big{margin:0 0 8px;font-size:30px;font-weight:750;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.lead{margin:0 0 14px;color:var(--mute);max-width:820px}
.tab{overflow-x:auto;margin:0 0 12px}
table{border-collapse:collapse;width:100%;font-size:13.5px}
th,td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;color:var(--mute);font-size:12.5px}
.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
details{margin:6px 0 10px}
summary{cursor:pointer;font-weight:600;color:var(--c)}
.ex{margin-top:8px;padding:12px 14px;background:var(--bg);border-radius:8px;font-size:14px;overflow-wrap:anywhere}
.ex p{margin:0 0 8px}
.quote{border-left:3px solid var(--line);padding:4px 10px;white-space:pre-line}
.quote.ai{border-color:var(--ai);background:var(--ai-bg)}
.quote.bad{border-color:var(--bad);background:var(--bad-bg)}
.kv{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:0;font-size:13px}
.kv dt{color:var(--mute)}.kv dd{margin:0}
code{overflow-wrap:anywhere;font:12.5px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--code);padding:1px 5px;border-radius:4px}
.from{margin:8px 0 0;font-size:12.5px;color:var(--mute)}
.files{list-style:none;margin:0 0 12px;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;font-size:13.5px}
.files li{min-width:0;display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid var(--line)}
.chain{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.link{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px}
.link p{margin:0 0 4px}
.hash{font:12px ui-monospace,Menlo,monospace;color:var(--mute)}
footer{margin-top:32px;color:var(--mute);font-size:13px}
@media (max-width:640px){header h1{font-size:30px}.step{grid-template-columns:36px minmax(0,1fr)}
.dot{width:28px;height:28px;font-size:13px}.card{padding:16px}.big{font-size:24px}.chain,.files{grid-template-columns:minmax(0,1fr)}
.kv{grid-template-columns:1fr}.kv dd{margin-bottom:4px}}
"""


def page():
    global MOTIFS
    MOTIFS = motifs_personnels()
    meta, qualite = lire("recette/meta.json"), lire("qualite.json")
    actions, equipes = lire("recette/actions.json"), lire("recette/equipes.json")
    ratt, croissance = lire("moteur/rattrapage.json"), lire("moteur/croissance.json")
    props, quinzaine = lire("moteur/propositions.json"), lire("cerveau/quinzaine.json")
    etapes = [
        etape_bruts(qualite, actions),
        etape_qualite(qualite),
        etape_regles(actions),
        etape_equipes(equipes),
        etape_rattrapage(ratt),
        etape_verificateur(ratt, props, quinzaine),
        etape_journal(actions, meta),
        etape_croissance(croissance, props, quinzaine),
    ]
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Weaver backstage</title><style>{CSS}</style></head>
<body><main>
<header>
<h1>Weaver, backstage</h1>
<p>Every step from Brévane's raw exports to a person's decision, with the real figures. Nothing on this page is
typed by hand: <code>python3 pitch/coulisses.py</code> reads <code>data/out/</code> and writes it.</p>
<p>Reference date {e(meta["date_reference"])} · data generated {e(meta["genere_le"].replace("T", " "))} ·
customer and people names pseudonymised.</p>
</header>
<div class="legend"><span style="--c:var(--data)">Code, data, rules</span><span style="--c:var(--ai)">AI</span>
<span style="--c:var(--human)">A person</span></div>
{"".join(etapes)}
<footer>Pipeline commands: <code>{e(meta["commande"])}</code> · <code>{e(ratt["commande"])}</code> ·
<code>{e(props["commande"])}</code></footer>
</main></body></html>
"""


def main():
    contenu = page()
    fd, tmp = tempfile.mkstemp(dir=SORTIE.parent, prefix=".coulisses.", suffix=".html")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(contenu)
    os.replace(tmp, SORTIE)
    print(f"écrit {SORTIE.relative_to(RACINE)}")


if __name__ == "__main__":
    main()
