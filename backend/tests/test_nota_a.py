"""Tests de la tarea «nota A»: docs/nota-a.md con una única línea."""
import shutil
import subprocess
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
NOTA = RAIZ / "docs" / "nota-a.md"


def test_nota_a_existe():
    # C1
    assert NOTA.is_file()


def test_nota_a_contenido_exacto():
    # C2: una sola línea, exactamente «Nota A» (con o sin salto final)
    contenido = NOTA.read_text(encoding="utf-8")
    assert contenido.rstrip("\n") == "Nota A"
    assert len(contenido.splitlines()) == 1


def test_nota_a_no_toca_otros_archivos():
    # C3: el cambio solo agrega docs/nota-a.md (más su test)
    if shutil.which("git") is None or not (RAIZ / ".git").exists():
        pytest.skip("no hay repositorio git disponible")
    def git(*args):
        return subprocess.run(
            ["git", *args], cwd=RAIZ, capture_output=True, text=True, check=True,
        ).stdout.split()

    # Ningún archivo versionado se modifica y los únicos nuevos son la nota y
    # este test (se ignoran los marcadores del entorno fuera de docs/ y backend/).
    assert git("diff", "--name-only", "HEAD") == []
    nuevos = {
        n for n in git("ls-files", "--others", "--exclude-standard")
        if n.startswith(("docs/", "backend/"))
    }
    assert nuevos <= {"docs/nota-a.md", "backend/tests/test_nota_a.py"}
