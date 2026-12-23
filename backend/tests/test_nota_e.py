"""Tests de la tarea «nota E»: docs/nota-e.md con una única línea."""
import shutil
import subprocess
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
NOTA = RAIZ / "docs" / "nota-e.md"


def test_nota_e_existe():
    # C1
    assert NOTA.is_file()


def test_nota_e_contenido_exacto():
    # C2: exactamente «Nota E» con salto final, igual que nota-d.md
    assert NOTA.read_bytes() == b"Nota E\n"


def test_nota_e_no_toca_otros_archivos():
    # C3: el cambio solo agrega docs/nota-e.md (más su test)
    if shutil.which("git") is None or not (RAIZ / ".git").exists():
        pytest.skip("no hay repositorio git disponible")

    def git(*args):
        return subprocess.run(
            ["git", *args], cwd=RAIZ, capture_output=True, text=True, check=True,
        ).stdout.split()

    assert git("diff", "--name-only", "HEAD") == []
    nuevos = {
        n for n in git("ls-files", "--others", "--exclude-standard")
        if n.startswith(("docs/", "backend/"))
    }
    # nota-e.md puede estar ya versionada o aún sin agregar
    assert nuevos <= {"docs/nota-e.md", "backend/tests/test_nota_e.py"}
