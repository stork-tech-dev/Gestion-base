"""Punto de entrada de la aplicación FastAPI."""
import importlib
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.pages import registrar_manejadores_paginas
from app.api.pages import router as pages_router
from app.api.v1 import api_router
from app.core.errores import registrar_manejadores
from app.middleware.auth_refresh_middleware import AuthRefreshMiddleware
from config import settings

BASE_DIR = Path(__file__).resolve().parent
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Registra todos los modelos en el metadata de SQLAlchemy.
    importlib.import_module("app.models")
    # Carpeta de archivos subidos (volumen persistente en Docker). Se crea acá y
    # no al importar el módulo: si no se puede crear, el arranque lo registra y
    # sigue (las fotos fallarán al guardarse, no la app entera al iniciar).
    carpeta_uploads = Path(settings.UPLOADS_DIR)
    try:
        carpeta_uploads.mkdir(parents=True, exist_ok=True)
    except OSError:
        log.exception("No se pudo crear la carpeta de uploads %s", carpeta_uploads)
    yield


docs_habilitadas = settings.APP_ENV != "production"

# Descripción de OpenAPI. Las fechas de la API son hora del negocio y salen sin
# zona horaria (las columnas TIMESTAMP son naive, ver core/utils.ahora_db): el
# cliente tiene que interpretarlas en la zona del negocio.
DESCRIPCION_API = (
    "API REST del sistema de gestión.\n\n"
    "**Zona horaria de las fechas.** Todas las fechas y horas de la API son hora "
    f"del negocio, zona `{settings.TIMEZONE}` (UTC-03:00 en Argentina), y salen "
    "**sin zona horaria**: por ejemplo `2026-12-14T18:30:00`, sin `Z` ni desfase. "
    "Interpretarlas como hora local del negocio; no convertirlas desde UTC."
)

app = FastAPI(
    title=settings.APP_NAME,
    description=DESCRIPCION_API,
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if docs_habilitadas else None,
    redoc_url="/redoc" if docs_habilitadas else None,
    openapi_url="/openapi.json" if docs_habilitadas else None,
)

registrar_manejadores(app)
registrar_manejadores_paginas(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS_LIST,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(AuthRefreshMiddleware)

app.mount("/static", StaticFiles(directory=BASE_DIR / "app" / "static"), name="static")

# Archivos subidos: volumen persistente, fuera del código y del contenedor.
# check_dir=False: la carpeta la crea el lifespan, no hace falta que exista al importar.
app.mount(
    "/uploads",
    StaticFiles(directory=settings.UPLOADS_DIR, check_dir=False),
    name="uploads",
)

# La API tiene prioridad: las páginas HTML se montan al final.
app.include_router(api_router, prefix=settings.API_V1_PREFIX)
app.include_router(pages_router)
