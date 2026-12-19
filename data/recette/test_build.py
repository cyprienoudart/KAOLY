import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build  # noqa: E402


def test_genere_le_identique_entre_deux_builds():
    premier = build.genere_le()
    time.sleep(1.1)
    assert build.genere_le() == premier
