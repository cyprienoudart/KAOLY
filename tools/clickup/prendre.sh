#!/bin/sh
# Prendre une tâche ClickUp (CLAUDE.md, « Une session ») :
#   sh tools/clickup/prendre.sh                 les tâches libres, dans l'ordre où les prendre
#   sh tools/clickup/prendre.sh suivante        prend la première tâche libre et imprime sa fiche
#   sh tools/clickup/prendre.sh <id>            prend cette tâche, quel que soit son type (refus si elle n'est pas
#                                               libre : statut, assigné, dépendances) et imprime sa fiche
#   sh tools/clickup/prendre.sh lire <id> [--tout]  imprime la fiche sans rien prendre
# La fiche montre les [DECISION], les [CHANGES] et les 8 derniers commentaires du journal ; --tout montre le journal entier.
# Libre : `to do` sans assigné, ou `changes requested` (à reprendre par n'importe quelle session) ; tag `agent-ok` ;
# aucun tag `info`, `pilote`, `humain`, `décision` ; palier en cours ou en retard, ou `anticipable` ;
# dépendances toutes `complete`. Ordre : changes requested d'abord, puis priorité, palier, numéro.
# Toutes les sessions sont le même utilisateur ClickUp : l'assigné ne distingue pas deux sessions.
# La prise passe donc par deux verrous, puis relit le statut juste avant d'écrire :
#   - local (mkdir atomique) : deux sessions de la même machine ne postent pas deux [PRISE] ;
#   - entre machines (fils T3 sur plusieurs Mac) : un commentaire `[PRISE] <machine> · <fil> · <jeton>`, relu
#     KAOLY_PRISE_ATTENTE secondes (4 par défaut) après l'écriture ; parmi les [PRISE] de la dernière minute,
#     le plus ancien (date du serveur ClickUp, puis id) gagne ; le perdant efface le sien et s'arrête.
# VERROUS remplace le dossier du verrou local (deux dossiers = deux machines, pour l'épreuve).
set -eu
ici=$(cd "$(dirname "$0")" && pwd)
CU="$ici/cu.sh" CONFIG="$ici/config.json" VERROUS="${VERROUS:-/private/tmp/claude-$(id -u)/kaoly-prises}" exec python3 - "$@" <<'PY'
import json, os, re, secrets, socket, subprocess, sys, time

c = json.load(open(os.environ["CONFIG"]))
def cu(*a):
    r = subprocess.run(["sh", os.environ["CU"], *a], capture_output=True, text=True)
    try:
        return json.loads(r.stdout)
    except ValueError:
        sys.exit(f"ClickUp : réponse illisible pour {a[:2]} : {r.stdout[:200]} {r.stderr[:200]}")

EXCLUS = {"info", "pilote", "humain", "décision"}
MOI = []
def moi():
    if not MOI: MOI.append(cu("GET", "/user")["user"]["id"])
    return MOI[0]

def palier_en_cours():
    p = cu("GET", f"/v3/workspaces/{c['team']}/docs/{c['doc']}/pages/{c['pages']['Paliers']}?content_format=text/md")
    n = None
    for l in p.get("content", "").split("\n"):
        m = re.match(r"#+\s*palier-(\d+)", l)
        if m: n = int(m.group(1))
        elif n and re.search(r"État\W*:\s*En cours", l): return n
    sys.exit("Page « Paliers » : aucun palier « En cours ». Demander au pilote.")

def palier(t):
    for g in t["tags"]:
        m = re.fullmatch(r"palier-(\d+)", g["name"])
        if m: return int(m.group(1))
    return 99

def numero(t):
    m = re.match(r"(\d+)\.(\d+)\.(\d+)", t["name"])
    return tuple(int(x) for x in m.groups()) if m else (9, 99, 999)

def statut(t): return t["status"]["status"]

def libre(t, courant, motif=False, choisie=False):
    tags = {g["name"] for g in t["tags"]}
    raisons = []
    if statut(t) == "to do":
        if t["assignees"]: raisons.append("déjà assignée")
    elif statut(t) == "changes requested":
        if any(x["id"] != moi() for x in t["assignees"]): raisons.append("assignée à quelqu'un d'autre")
    else: raisons.append(f"statut {statut(t)}")
    if tags & {"info"}: raisons.append("tag info")
    # Une tâche nommée par l'humain se prend quel que soit son type ; seule la file automatique trie.
    if not choisie and "agent-ok" not in tags: raisons.append("pas agent-ok")
    if not choisie and tags & EXCLUS - {"info"}: raisons.append("tag " + ", ".join(sorted(tags & EXCLUS - {"info"})))
    if not choisie and palier(t) > courant and "anticipable" not in tags: raisons.append(f"palier-{palier(t)} > palier en cours ({courant}), pas anticipable")
    if not raisons:
        for d in t.get("dependencies") or []:
            if d.get("task_id") == t["id"]:
                s = cu("GET", f"/task/{d['depends_on']}")
                if s.get("status", {}).get("status") != "complete":
                    raisons.append(f"attend CU-{d['depends_on']} ({s.get('status', {}).get('status', '?')})")
    return raisons if motif else not raisons

def candidates():
    courant = palier_en_cours()
    taches = []
    for liste in c["lists"].values():
        page = 0
        while True:
            r = cu("GET", f"/list/{liste}/task?subtasks=true&page={page}&statuses[]=to%20do&statuses[]=changes%20requested")
            if "tasks" not in r: sys.exit(f"ClickUp : {r}")
            taches += r["tasks"]
            if r.get("last_page", True): break
            page += 1
    ordre = lambda t: (statut(t) != "changes requested", int((t.get("priority") or {}).get("id") or 4), palier(t), numero(t))
    return courant, [t for t in sorted(taches, key=ordre) if libre(t, courant)]

DERNIERS = 8  # à la prise, le journal se résume : [DECISION] et [CHANGES] plus anciens, puis les 8 derniers

def fiche(tid, tout=False):
    t = cu("GET", f"/task/{tid}?include_markdown_description=true&include_subtasks=true")
    if "id" not in t: sys.exit(f"ClickUp : {t}")
    p = (t.get("priority") or {}).get("priority", "aucune")
    print(f"# {t['name']}  (CU-{t['id']})\n{t['url']}")
    print(f"statut : {statut(t)} · priorité : {p} · tags : {', '.join(g['name'] for g in t['tags'])} · assignés : {', '.join(a['username'] for a in t['assignees']) or 'personne'}")
    if t.get("parent"):
        par = cu("GET", f"/task/{t['parent']}?include_markdown_description=true")
        print(f"\n## Parente : {par.get('name')} (CU-{t['parent']}) : sa fiche vaut pour cette sous-tâche\n{par.get('markdown_description') or ''}")
    print("\n## Fiche\n" + (t.get("markdown_description") or "(vide)"))
    for cl in t.get("checklists", []):
        print(f"\n## Checklist « {cl['name']} »")
        for it in cl["items"]:  # orderindex vaut None : l'API rend déjà l'ordre
            print(f"- [{'x' if it['resolved'] else ' '}] {it['name']}")
    for d in t.get("dependencies") or []:
        autre = d["depends_on"] if d["task_id"] == t["id"] else d["task_id"]
        s = cu("GET", f"/task/{autre}")
        sens = "attend" if d["task_id"] == t["id"] else "bloque"
        print(f"\nDépendance : {sens} CU-{autre} — {s.get('name')} [{s.get('status', {}).get('status')}]")
    for s in (t.get("subtasks") or []):
        print(f"Sous-tâche : CU-{s['id']} — {s['name']} [{s['status']['status']}]")
    com = sorted(cu("GET", f"/task/{tid}/comment").get("comments", []), key=lambda m: int(m["date"]))
    print(f"\n## Journal ({len(com)} commentaires, du plus ancien au plus récent)")
    montres = com
    if not tout and len(com) > DERNIERS:
        # Résumé : décisions et demandes de reprise plus anciennes ([DECISION], [CHANGES]), puis les derniers.
        anciens = com[:-DERNIERS]
        decisions = [m for m in anciens if "[DECISION]" in m["comment_text"] or "[CHANGES]" in m["comment_text"]]
        print(f"({len(anciens) - len(decisions)} commentaires plus anciens omis : sh tools/clickup/prendre.sh lire {tid} --tout)")
        montres = decisions + com[-DERNIERS:]
    for m in montres:
        print("- " + m["comment_text"].strip().replace("\n", "\n  "))

FENETRE_MS = 60_000  # une course dure le temps d'une relecture et d'un PUT : quelques secondes

def prise_gagnee(tid):
    """Verrou entre machines : chacun poste son [PRISE], attend, relit ; le plus ancien de la fenêtre gagne.
    Un concurrent qui a relu « libre » avant notre PUT poste forcément après nous, donc perd à sa relecture."""
    fil = os.environ.get("T3CODE_THREAD_ID") or "terminal " + os.environ.get("CLAUDE_CODE_SESSION_ID", str(os.getpid()))
    texte = f"[PRISE] {socket.gethostname()} · {fil} · {secrets.token_hex(4)}"
    mien = cu("POST", f"/task/{tid}/comment", json.dumps({"comment_text": texte, "notify_all": False}))
    if "id" not in mien: sys.exit(f"ClickUp : [PRISE] non posé : {mien}")
    time.sleep(float(os.environ.get("KAOLY_PRISE_ATTENTE", "4")))
    coms = cu("GET", f"/task/{tid}/comment").get("comments", [])
    prises = [m for m in coms if m["comment_text"].startswith("[PRISE] ")
              and int(m["date"]) >= int(mien["date"]) - FENETRE_MS]
    if not any(str(m["id"]) == str(mien["id"]) for m in prises):
        sys.exit(f"ClickUp : notre [PRISE] {mien['id']} n'est pas relu ; rien n'est pris, relancer.")
    gagnant = min(prises, key=lambda m: (int(m["date"]), int(m["id"])))
    if str(gagnant["id"]) == str(mien["id"]): return True
    cu("DELETE", f"/comment/{mien['id']}")
    print(f"CU-{tid} : une autre session l'a prise au même instant ({gagnant['comment_text'].strip()}).", file=sys.stderr)
    return False

def prendre(t, courant, choisie=False):
    raisons = libre(t, courant, motif=True, choisie=choisie)
    if raisons: sys.exit(f"Refusé : CU-{t['id']} n'est pas libre ({'; '.join(raisons)}).")
    # Le verrou ne couvre que l'instant entre la relecture et l'écriture ; ensuite le statut protège.
    # Plus vieux que 2 minutes, il vient d'une prise finie (ou ratée) : on le reprend.
    os.makedirs(os.environ["VERROUS"], exist_ok=True)
    v = os.path.join(os.environ["VERROUS"], t["id"])
    try:
        if time.time() - os.stat(v).st_mtime > 120: os.rmdir(v)
    except FileNotFoundError:
        pass
    try:
        os.mkdir(v)
    except FileExistsError:
        return False
    frais = cu("GET", f"/task/{t['id']}")
    if libre(frais, courant, motif=True, choisie=choisie): return False
    if not prise_gagnee(t["id"]): return False
    r = cu("PUT", f"/task/{t['id']}", json.dumps({"status": "in progress", "assignees": {"add": [moi()]}}))
    if r.get("status", {}).get("status") != "in progress": sys.exit(f"ClickUp : prise non confirmée : {r}")
    print(f"Prise : CU-{t['id']} — {t['name']} → in progress, assignée. Reste à poster [START].\n")
    return True

a = sys.argv[1:]
if not a:
    courant, ts = candidates()
    for t in ts:
        print(f"CU-{t['id']}  [{statut(t)}] p{(t.get('priority') or {}).get('id', '-')}  {t['name']}")
    print(f"{len(ts)} tâche(s) libre(s) · palier en cours : palier-{courant}.")
elif a[0] == "lire" and len(a) in (2, 3) and a[2:] in ([], ["--tout"]):
    fiche(a[1].removeprefix("CU-"), tout=a[2:] == ["--tout"])
elif a[0] == "suivante":
    courant, ts = candidates()
    for t in ts:
        if prendre(t, courant):
            fiche(t["id"]); break
    else:
        sys.exit("Aucune tâche libre : rien à prendre.")
elif len(a) == 1:
    tid = a[0].removeprefix("CU-")
    t = cu("GET", f"/task/{tid}")
    if "id" not in t: sys.exit(f"ClickUp : {t}")
    if not prendre(t, palier_en_cours(), choisie=True): sys.exit(f"Refusé : CU-{tid} vient d'être prise par une autre session.")
    fiche(tid)
else:
    sys.exit("usage : sh tools/clickup/prendre.sh [suivante | <id> | lire <id> [--tout]]")
PY
