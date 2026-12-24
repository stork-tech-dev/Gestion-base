"""Tests de la tarea «nota B»: docs/nota-b.md con una única línea."""
import shutil
import subprocess
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
NOTA = RAIZ / "docs" / "nota-b.md"


def test_nota_b_existe():
    # C1
    assert NOTA.is_file()


def test_nota_b_contenido_exacto():
    # C2: exactamente una línea «Nota B», terminada en salto de línea (como nota-a.md)
    contenido = NOTA.read_text(encoding="utf-8")
    assert contenido == "Nota B\n"
    assert len(contenido.splitlines()) == 1


def test_nota_b_no_toca_otros_archivos():
    # C3: el cambio solo agrega docs/nota-b.md (más su test)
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
    assert nuevos <= {"docs/nota-b.md", "backend/tests/test_nota_b.py"}
