from sqlalchemy.exc import OperationalError

from app.api.v1.health import DETALLE_GENERICO_DB
from app.core.database import get_db
from config import settings


def _sesion_caida_override():
    from main import app

    class SesionCaida:
        def execute(self, *args, **kwargs):
            raise OperationalError("SELECT 1", {}, Exception("sin conexión"))

    app.dependency_overrides[get_db] = lambda: SesionCaida()


def test_health_no_toca_la_base(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_health_db_ok(client):
    r = client.get("/api/v1/health/db")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "database": "ok"}


def test_health_db_caida(client):
    _sesion_caida_override()
    r = client.get("/api/v1/health/db")
    assert r.status_code == 503
    cuerpo = r.json()
    assert cuerpo["status"] == "degraded" and cuerpo["database"] == "error"
    assert "sin conexión" in cuerpo["detalle"]


def test_health_db_caida_en_produccion_no_expone_el_error(client, monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production")
    _sesion_caida_override()
    r = client.get("/api/v1/health/db")
    assert r.status_code == 503
    cuerpo = r.json()
    assert cuerpo == {"status": "degraded", "database": "error", "detalle": DETALLE_GENERICO_DB}
    assert "sin conexión" not in r.text


def test_swagger_disponible_fuera_de_produccion(client):
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_openapi_documenta_la_zona_horaria_de_las_fechas(client):
    descripcion = client.get("/openapi.json").json()["info"]["description"]
    assert settings.TIMEZONE in descripcion
    assert "UTC-03:00" in descripcion
    assert "sin zona horaria" in descripcion
