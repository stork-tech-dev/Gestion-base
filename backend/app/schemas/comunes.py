"""Esquemas compartidos por todos los módulos."""
from typing import Generic, TypeVar

from pydantic import BaseModel

# tope de ?pagina= en todos los listados paginados
PAGINA_MAXIMA = 100_000

T = TypeVar("T")


class RespuestaPaginada(BaseModel, Generic[T]):
    """Envoltorio estándar de todos los listados paginados."""

    total: int
    pagina: int
    tamano: int
    resultados: list[T]


class RespuestaPaginadaProductos(RespuestaPaginada[T], Generic[T]):
    """Listado de productos: además del total, cuántos de ellos están activos
    (mismos filtros que el listado, sin depender de la página)."""

    activos: int


class MensajeResponse(BaseModel):
    mensaje: str
