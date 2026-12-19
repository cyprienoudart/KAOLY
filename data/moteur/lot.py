import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import llm as L  # noqa: E402
import verificateur as V  # noqa: E402

SORTIE = Path(__file__).resolve().parents[1] / "out" / "moteur"
ECRIRE_TOUS = 20


def lire(chemin):
    with open(chemin, encoding="utf-8") as f:
        return json.load(f)


def ecrire(chemin, contenu):
    temporaire = chemin.with_name(f".{chemin.name}.{os.getpid()}.tmp")
    with open(temporaire, "w", encoding="utf-8") as f:
        json.dump(contenu, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(temporaire, chemin)


def extraire(evenement, playbook, appel):
    try:
        return L.extraire(playbook, evenement, appel), None
    except L.SortieInvalide as e:
        return None, f"sortie LLM invalide : {e}"


def appliquer(evenement, sortie, erreur, postes, source, regles):
    evenement["llm"] = {**sortie, **source} if sortie else None
    evenement["verification"] = V.verifier(evenement, sortie, postes, regles) if sortie else {"ok": False, "rejets": [erreur]}
    evenement["pre_calcule"] = True


def bilan(evenements):
    lus = [e for e in evenements if e.get("llm")]
    accord = sum(e["llm"]["type"] == e["type_regle"] for e in lus)
    rejetes = sum(not e["verification"]["ok"] for e in lus)
    hors_type = sum(any(not r.startswith("type LLM") for r in e["verification"]["rejets"]) for e in lus)
    invalides = sum(1 for e in evenements if not e.get("llm") and e.get("verification"))
    pct = lambda n: f"{100 * n / len(lus):.1f} %" if lus else "n/a"
    return (f"{len(lus)}/{len(evenements)} événements lus par le LLM · accord type LLM/règle {accord}/{len(lus)} "
            f"({pct(accord)}) · rejetés {rejetes} ({pct(rejetes)}), dont {hors_type} ({pct(hors_type)}) pour un "
            f"nombre, id, date ou poste · sorties invalides {invalides}")


def executer(dossier, source, appel, postes, limite=None, tout=False, parallele=1):
    playbook = lire(dossier / "playbook.json")
    if playbook["sortie"] != list(L.CHAMPS):
        raise ValueError(f"playbook.json sortie {playbook['sortie']} ≠ champs validés {list(L.CHAMPS)}")
    chemin = dossier / "rattrapage.json"
    stock = lire(chemin)
    empreinte = L.hash_prompt(playbook["prompt_systeme"])
    if tout or stock.get("prompt_hash") != empreinte or any(stock.get(k) != v for k, v in source.items()):
        for e in stock["evenements"]:
            e["llm"] = None
            e["verification"] = None
    stock.update(source)
    stock["prompt_hash"] = empreinte
    regles = V.faits(playbook["prompt_systeme"])
    for e in stock["evenements"]:
        if e.get("llm"):
            e["verification"] = V.verifier(e, e["llm"], postes, regles)
    a_faire = [e for e in stock["evenements"] if e.get("llm") is None][:limite]
    with ThreadPoolExecutor(max_workers=parallele) as pool:
        futurs = {pool.submit(extraire, e, playbook, appel): e for e in a_faire}
        try:
            for i, futur in enumerate(as_completed(futurs), 1):
                appliquer(futurs[futur], *futur.result(), postes, source, regles)
                if i % ECRIRE_TOUS == 0:
                    ecrire(chemin, stock)
                    print(f"{i}/{len(a_faire)}", file=sys.stderr)
        except BaseException:
            pool.shutdown(cancel_futures=True)
            ecrire(chemin, stock)
            raise
    ecrire(chemin, stock)
    return bilan(stock["evenements"])


def main():
    p = argparse.ArgumentParser(description="Fill llm and verification on the catch-up stock.")
    p.add_argument("--limite", type=int, help="process at most N events still without llm")
    p.add_argument("--tout", action="store_true", help="recompute every event")
    p.add_argument("--dossier", type=Path, default=SORTIE, help="folder holding playbook.json and rattrapage.json")
    p.add_argument("--parallele", type=int, default=1, help="number of LLM calls in flight")
    args = p.parse_args()
    source, appel = L.fournisseur()
    try:
        print(executer(args.dossier, source, appel, V.postes_salaries(), args.limite, args.tout, args.parallele))
    except L.QuotaEpuise as e:
        stock = lire(args.dossier / "rattrapage.json")
        sys.exit(f"Arrêt : {e}. Cache gardé, relancer la même commande plus tard. {bilan(stock['evenements'])}")


if __name__ == "__main__":
    main()
