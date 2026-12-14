"""Healthchecks: /health no toca la base; /health/db sí."""
import logging

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from config import settings

log = logging.getLogger(__name__)
router = APIRouter(tags=["health"])

# En producción el detalle del error (host, usuario, driver) no sale al cliente;
# queda en el log del servidor.
DETALLE_GENERICO_DB = "No se pudo consultar la base de datos."


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/health/db")
def health_db(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        causa = exc.__cause__ or exc
        log.error("Healthcheck de base falló: %s", causa)
        if settings.APP_ENV == "production":
            detalle = DETALLE_GENERICO_DB
        else:
            detalle = str(causa)
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": "error", "detalle": detalle},
        )
    return {"status": "ok", "database": "ok"}
