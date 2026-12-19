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
    nb = sum(len(v) for b in ctx["exemples"].values() for v in b.values())
    print(f"contexte {ctx['hash']} : {len(ctx['sources'])} textes, {ctx['caracteres']} caractères (~{ctx['tokens_estimes']} tokens), {nb} exemples de ton")


if __name__ == "__main__":
    main()
