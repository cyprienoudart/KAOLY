import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import contexte as CX  # noqa: E402

SORTIE = CX.C.RACINE / "data" / "out" / "cerveau"


def main():
    ctx = CX.construire()
    SORTIE.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=SORTIE, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(ctx, f, ensure_ascii=False, indent=1)
    os.chmod(tmp, 0o644)
    os.replace(tmp, SORTIE / "contexte.json")
    print(f"contexte {ctx['hash']}, budget {ctx['budget_tokens']} tokens, complet {ctx['complet']['tokens']} tokens")
    for nom, t in ctx["taches"].items():
        print(f"  {nom:<20} {t['tokens']:>5} tokens  {len(t['sources'])} textes  {len(t['ecartes'])} écartés")


if __name__ == "__main__":
    main()
