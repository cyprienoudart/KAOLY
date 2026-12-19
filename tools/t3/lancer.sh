#!/bin/sh
# Lance une session KAOLY en fil T3 Code, sur la machine où tourne ce script :
#   sh tools/t3/lancer.sh master                 le fil « master », épinglé, avec l'agent .claude/agents/master.md
#   sh tools/t3/lancer.sh simulateur             le fil « simulateur », épinglé, avec l'agent .claude/agents/simulateur.md
#                                                (seulement si le projet a cet agent : module simulateur)
#   sh tools/t3/lancer.sh session [CU-<id>]      une session de travail : « prends CU-<id> », sinon « prends une tâche »
# T3 n'a pas d'équivalent de `claude --agent` par fil : le premier message porte le corps de l'agent, en entier,
# et lui demande de s'épingler (t3_thread_organize). Le titre exact (`master`, `simulateur`) est le rang du fil :
# tools/simulateur/garde.sh ne laisse le simulateur qu'au fil titré `simulateur`.
# Refuse un second fil master ou simulateur actif (non settled, non archivé) sur cette machine ; les autres machines,
# le fil les vérifie lui-même au démarrage (t3_environment_links).
# Modèle : KAOLY_T3_PROVIDER (claudeAgent) et KAOLY_T3_MODEL (claude-opus-5-5), le projet n'ayant pas de défaut.
# Code 2 = refusé. Bouton T3 : actions de t3.json. Table de cas : tools/t3/lancer.test.sh.
set -eu
ici=$(cd "$(dirname "$0")" && pwd)
t3=${T3CODE_CLI_PATH:-$(command -v t3 || true)}
[ -n "$t3" ] || { echo "Refusé : la commande t3 est introuvable (T3 Code installé sur cette machine ?)." >&2; exit 2; }
racine=$(cd "$(git -C "$ici" rev-parse --path-format=absolute --git-common-dir)/.." && pwd)

T3="$t3" RACINE="$racine" exec python3 - "$@" <<'PY'
import json, os, re, subprocess, sys

t3, racine = os.environ["T3"], os.environ["RACINE"]
projet = "KAOLY"
provider = os.environ.get("KAOLY_T3_PROVIDER", "claudeAgent")
modele = os.environ.get("KAOLY_T3_MODEL", "claude-opus-5-5")

def refus(m):
    print(f"Refusé : {m}", file=sys.stderr); sys.exit(2)

def lancer(titre, message):
    r = subprocess.run([t3, "thread", "start", racine, "-", "--title", titre, "--provider", provider, "--model", modele],
                       input=message, capture_output=True, text=True)
    fil = r.stdout.strip()
    if r.returncode or not re.fullmatch(r"\S+:\S+", fil):
        refus(f"t3 thread start a échoué : {(r.stderr or r.stdout).strip()}")
    print(f"Fil « {titre} » lancé : {fil}")

args = sys.argv[1:]
role = args[0] if args else ""

if role in ("master", "simulateur") and len(args) == 1:
    chemin = os.path.join(racine, ".claude", "agents", f"{role}.md")
    if not os.path.isfile(chemin):
        refus(f"pas d'agent {role} dans ce projet ({chemin} absent).")
    fils = json.loads(subprocess.run([t3, "thread", "list", "--project", racine, "--json"], capture_output=True, text=True, check=True).stdout)
    actifs = [f for f in fils if f["title"].strip().lower() == role and not f.get("settled") and not f.get("archived")]
    if actifs:
        refus(f"un fil « {role} » est déjà actif sur cette machine ({actifs[0]['link']}). Le settle d'abord pour en lancer un neuf.")
    corps = re.sub(r"\A---\n.*?\n---\n", "", open(chemin).read(), flags=re.S).strip()
    lancer(role,
        f"Tu es la session {role} de {projet}, lancée par `sh tools/t3/lancer.sh {role}`. Tes consignes de rôle sont celles de "
        f"l'agent `.claude/agents/{role}.md`, reproduites ci-dessous : applique-les comme si tu avais été lancée par "
        f"`claude --agent {role}`, en plus de CLAUDE.md. Premier geste : épingle ton fil (t3_thread_organize, action pin) "
        f"et ne change jamais son titre.\n\n{corps}\n")
elif role == "session" and len(args) <= 2:
    tache = args[1] if len(args) == 2 else ""
    if tache and not re.fullmatch(r"(CU-)?[0-9a-z]+", tache):
        refus(f"« {tache} » n'est pas un id de tâche (CU-<id>).")
    tache = tache and "CU-" + tache.removeprefix("CU-")
    lancer(f"session · {tache or 'prends une tâche'}",
        (f"Prends {tache}" if tache else "Prends une tâche") +
        " : mène-la de bout en bout selon CLAUDE.md (section « Une session, du début à la fin »), fil T3 compris : "
        "renomme ton fil dès la prise, finis par le bloc de fin, et pose tes questions à master d'abord.\n")
else:
    refus("usage : sh tools/t3/lancer.sh master | simulateur | session [CU-<id>]")
PY
