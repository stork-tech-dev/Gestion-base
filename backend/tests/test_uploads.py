import asyncio
import logging
import os
import subprocess
import sys
from pathlib import Path

from config import settings

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _importar_main_en_subproceso(uploads_dir: str) -> subprocess.CompletedProcess:
    """Importa `main` en un proceso aparte, con `UPLOADS_DIR` dado.

    Un subproceso evita que el módulo `main` ya cargado en la sesión de tests
    oculte lo que pasa al importarlo de cero."""
    entorno = {**os.environ, "UPLOADS_DIR": uploads_dir}
    return subprocess.run(
        [sys.executable, "-c", "import main"],
        cwd=BACKEND_DIR,
        env=entorno,
        capture_output=True,
        text=True,
        timeout=120,
    )


def test_importar_main_con_uploads_no_escribible_no_falla(tmp_path):
    # C1 y C6: el padre de UPLOADS_DIR es un archivo, así que no se puede crear
    # la carpeta (aun siendo root). Importar `main` no tiene que lanzar.
    bloqueo = tmp_path / "bloqueo"
    bloqueo.write_text("no soy carpeta", encoding="utf-8")

    resultado = _importar_main_en_subproceso(str(bloqueo / "uploads"))

    assert resultado.returncode == 0, resultado.stderr


def test_importar_main_no_crea_la_carpeta_de_uploads(tmp_path):
    # C2: importar `main` no crea UPLOADS_DIR aunque no exista.
    destino = tmp_path / "nueva" / "uploads"

    resultado = _importar_main_en_subproceso(str(destino))

    assert resultado.returncode == 0, resultado.stderr
    assert not destino.exists()


def test_lifespan_crea_la_carpeta_de_uploads(monkeypatch, tmp_path):
    # C3: al arrancar la app se crea UPLOADS_DIR si no existe.
    from main import app, lifespan

    destino = tmp_path / "subidas"
    monkeypatch.setattr(settings, "UPLOADS_DIR", str(destino))

    async def _arrancar():
        async with lifespan(app):
            pass

    asyncio.run(_arrancar())

    assert destino.is_dir()


def test_lifespan_registra_error_y_sigue_si_no_puede_crear(monkeypatch, tmp_path, caplog):
    # C4: si no se puede crear UPLOADS_DIR, el arranque registra el error y no se cae.
    from main import app, lifespan

    bloqueo = tmp_path / "bloqueo"
    bloqueo.write_text("no soy carpeta", encoding="utf-8")
    destino = bloqueo / "uploads"
    monkeypatch.setattr(settings, "UPLOADS_DIR", str(destino))
    caplog.set_level(logging.ERROR)

    async def _arrancar():
        async with lifespan(app):
            pass

    asyncio.run(_arrancar())  # no debe lanzar

    errores = [r for r in caplog.records if r.levelno >= logging.ERROR]
    assert any(str(destino) in r.getMessage() for r in errores)


def test_archivos_de_uploads_se_sirven(client):
    carpeta = Path(settings.UPLOADS_DIR) / "productos"
    carpeta.mkdir(parents=True, exist_ok=True)
    (carpeta / "prueba.txt").write_text("hola", encoding="utf-8")

    r = client.get("/uploads/productos/prueba.txt")
    assert r.status_code == 200
    assert r.text == "hola"


def test_uploads_inexistente_da_404(client):
    assert client.get("/uploads/no-existe.jpg").status_code == 404
