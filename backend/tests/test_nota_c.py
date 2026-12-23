"""Tests de la nota C (docs/nota-c.md)."""
from pathlib import Path

# backend/tests/test_nota_c.py -> raíz del proyecto
NOTA_C = Path(__file__).resolve().parents[2] / "docs" / "nota-c.md"


def test_nota_c_existe():
    # C1: el archivo existe
    assert NOTA_C.is_file()


def test_nota_c_una_sola_linea_con_el_texto():
    # C2: exactamente una línea con el texto "Nota C"
    assert NOTA_C.read_text(encoding="utf-8").splitlines() == ["Nota C"]
