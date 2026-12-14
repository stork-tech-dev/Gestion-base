import sys
import types
from contextlib import contextmanager
from decimal import Decimal
from io import BytesIO

import pytest
from openpyxl import Workbook, load_workbook
from sqlalchemy import event, func, select

from app.core.errores import DatoInvalido, ReglaDeNegocio
from app.models import Auditoria, EstadoProveedor, OrigenCambioDolar, ProveedorDolarHistorial
from app.schemas.proveedores import ModalidadMasiva, ProveedorCrear
from app.services import proveedores as servicio


@pytest.fixture
def admin(crear_usuario):
    return crear_usuario("admin")


def _prov(db, admin, nombre, moneda="usd", dolar="1000"):
    datos = {"nombre": nombre, "moneda": moneda}
    if moneda == "usd":
        datos["dolar_actual"] = dolar
    return servicio.crear_proveedor(db, admin, ProveedorCrear(**datos), None)


def _historial(db, proveedor):
    return db.scalars(select(ProveedorDolarHistorial).where(ProveedorDolarHistorial.proveedor_id == proveedor.id)).all()


def test_cambio_individual_registra_historial_y_auditoria(db, admin, monkeypatch):
    recalculados = []
    monkeypatch.setattr(servicio, "_recalcular_precios", lambda db, pid: recalculados.append(pid))
    p = _prov(db, admin, "Importadora")
    servicio.cambiar_dolar(db, admin, p, Decimal("1100.005"), None)
    assert p.dolar_actual == Decimal("1100.01")
    (fila,) = _historial(db, p)
    assert (fila.valor_anterior, fila.valor_nuevo, fila.origen) == (Decimal("1000"), Decimal("1100.01"), OrigenCambioDolar.MANUAL)
    registro = db.scalar(select(Auditoria).where(Auditoria.accion == "dolar.cambio", Auditoria.entidad_id == p.id))
    assert registro.estado_anterior == {"dolar_actual": "1000.00"} and registro.estado_nuevo["origen"] == "manual"
    assert recalculados == [p.id]


def test_mismo_valor_no_genera_nada(db, admin, monkeypatch):
    recalculados = []
    monkeypatch.setattr(servicio, "_recalcular_precios", lambda db, pid: recalculados.append(pid))
    p = _prov(db, admin, "Sin cambios")
    servicio.cambiar_dolar(db, admin, p, Decimal("1000.00"), None)
    assert _historial(db, p) == [] and recalculados == []
    assert db.scalar(select(func.count()).select_from(Auditoria).where(Auditoria.accion == "dolar.cambio", Auditoria.entidad_id == p.id)) == 0


def test_dolar_de_proveedor_en_pesos_da_409(db, admin):
    p = _prov(db, admin, "En pesos", moneda="ars")
    with pytest.raises(ReglaDeNegocio) as error:
        servicio.cambiar_dolar(db, admin, p, Decimal("100"), None)
    assert error.value.mensaje == "El proveedor trabaja en pesos: no tiene valor de dólar."


def test_dolar_no_positivo(db, admin):
    p = _prov(db, admin, "Cero")
    with pytest.raises(DatoInvalido):
        servicio.cambiar_dolar(db, admin, p, Decimal("0"), None)


def test_historial_mas_reciente_primero(db, admin):
    p = _prov(db, admin, "Con historial")
    servicio.cambiar_dolar(db, admin, p, Decimal("1100"), None)
    servicio.cambiar_dolar(db, admin, p, Decimal("1200"), None)
    historial = servicio.historial_dolar(db, p.id)
    assert [h["valor_nuevo"] for h in historial] == [Decimal("1200.00"), Decimal("1100.00")]
    assert historial[0]["usuario_nombre"] == admin.nombre


def test_masivo_por_valor_y_porcentaje(db, admin):
    a = _prov(db, admin, "A dólares", dolar="1000")
    b = _prov(db, admin, "B dólares", dolar="1500")
    pesos = _prov(db, admin, "C pesos", moneda="ars")
    inactivo = _prov(db, admin, "D inactivo")
    servicio.cambiar_estado(db, admin, inactivo, EstadoProveedor.DESACTIVADO, False, None)

    vista = servicio.preview_masivo(db, None, ModalidadMasiva.PORCENTAJE, Decimal("10"))
    assert [(v["nombre"], v["valor_nuevo"]) for v in vista] == [("A dólares", Decimal("1100.00")), ("B dólares", Decimal("1650.00"))]
    assert a.dolar_actual == Decimal("1000")  # la vista previa no aplica nada

    servicio.aplicar_masivo(db, admin, [a.id, pesos.id, inactivo.id], ModalidadMasiva.VALOR, Decimal("1300"), None)
    assert a.dolar_actual == Decimal("1300.00") and b.dolar_actual == Decimal("1500")
    assert _historial(db, a)[0].origen is OrigenCambioDolar.MASIVO_VALOR

    with pytest.raises(ReglaDeNegocio):
        servicio.aplicar_masivo(db, admin, [pesos.id, inactivo.id], ModalidadMasiva.VALOR, Decimal("1300"), None)
    with pytest.raises(DatoInvalido):
        servicio.preview_masivo(db, None, ModalidadMasiva.PORCENTAJE, Decimal("-100"))
    with pytest.raises(DatoInvalido):
        servicio.preview_masivo(db, None, ModalidadMasiva.VALOR, Decimal("0"))


def test_plantilla_solo_activos_en_dolares(db, admin):
    a = _prov(db, admin, "Plantilla A", dolar="1000")
    _prov(db, admin, "Plantilla pesos", moneda="ars")
    libro = load_workbook(BytesIO(servicio.generar_plantilla_dolar(db)))
    hoja = libro["Dolar"]
    assert [c.value for c in hoja[1]] == ["proveedor_id", "nombre", "dolar_nuevo"]
    filas = [[c.value for c in fila] for fila in hoja.iter_rows(min_row=2)]
    assert [a.id, "Plantilla A", 1000] in [[f[0], f[1], int(f[2])] for f in filas]
    assert all(f[1] != "Plantilla pesos" for f in filas)
    assert "Instrucciones" in libro.sheetnames


def _xlsx(filas):
    libro = Workbook()
    for fila in filas:
        libro.active.append(fila)
    buffer = BytesIO()
    libro.save(buffer)
    return buffer.getvalue()


def test_importar_todo_o_nada(db, admin):
    a = _prov(db, admin, "Excel A", dolar="1000")
    b = _prov(db, admin, "Excel B", dolar="1000")
    pesos = _prov(db, admin, "Excel pesos", moneda="ars")
    contenido = _xlsx([
        ["proveedor_id", "dolar_nuevo"],
        [a.id, 1100],
        [b.id, "abc"],
        [a.id, 1200],
        [pesos.id, 900],
        [999999, 900],
        ["x", 900],
    ])
    resultado = servicio.importar_dolar(db, admin, contenido, None)
    assert resultado["aplicados"] == 0 and resultado["sin_cambios"] == 0
    assert [e["fila"] for e in resultado["errores"]] == [3, 4, 5, 6, 7]
    assert a.dolar_actual == Decimal("1000")  # no se aplicó nada


def test_importar_aplica_y_cuenta_sin_cambios(db, admin):
    a = _prov(db, admin, "Excel OK A", dolar="1000")
    b = _prov(db, admin, "Excel OK B", dolar="1000")
    resultado = servicio.importar_dolar(db, admin, _xlsx([["dolar_nuevo", "proveedor_id"], ["1.150,50", a.id], [1000, b.id]]), None)
    assert resultado == {"aplicados": 1, "sin_cambios": 1, "errores": []}
    assert a.dolar_actual == Decimal("1150.50")
    assert _historial(db, a)[0].origen is OrigenCambioDolar.IMPORTACION_EXCEL


def test_la_plantilla_se_puede_volver_a_subir_tal_cual(db, admin):
    _prov(db, admin, "Ida y vuelta", dolar="1000")
    resultado = servicio.importar_dolar(db, admin, servicio.generar_plantilla_dolar(db), None)
    assert resultado["errores"] == [] and resultado["aplicados"] == 0


def test_recalcular_precios_sin_modulo_productos_no_hace_nada(db, admin, monkeypatch):
    """El módulo app.services.productos ya existe en disco (llegó en el módulo 04):
    sacarlo de sys.modules ya no alcanza para simular su ausencia, porque Python
    lo volvería a encontrar y a importar de verdad. Se bloquea la búsqueda con
    un finder en sys.meta_path, como si el archivo no estuviera, y se comprueba
    con un producto real que el recálculo NO corrió (si hubiera corrido, el
    precio reflejaría el dólar nuevo en vez de quedarse con el viejo)."""
    from app.schemas.categorias import CategoriaCrear
    from app.schemas.productos import ProductoCrear
    from app.services import categorias as servicio_categorias
    from app.services import productos as servicio_productos

    p = _prov(db, admin, "Sin módulo de productos")
    categoria = servicio_categorias.crear_categoria(db, admin, CategoriaCrear(nombre="Sin módulo"), None)
    producto = servicio_productos.crear_producto(
        db, admin, ProductoCrear(categoria_id=categoria.id, proveedor_id=p.id, costo="10", descripcion="Testigo"), None)
    precio_previo = producto.precio_venta
    p.dolar_actual = Decimal("2000.00")   # se muta directo, sin pasar por cambiar_dolar (no debe disparar nada)
    db.flush()

    class _SinModuloDeProductos:
        """Meta path finder que hace que 'app.services.productos' no se
        pueda encontrar, como si el módulo no existiera en disco."""

        def find_spec(self, name, path, target=None):
            if name == "app.services.productos":
                raise ModuleNotFoundError("simulado: sin módulo de productos", name=name)
            return None

    monkeypatch.delitem(sys.modules, "app.services.productos", raising=False)
    finder = _SinModuloDeProductos()
    sys.meta_path.insert(0, finder)
    try:
        assert servicio._recalcular_precios(db, p.id) is None
    finally:
        sys.meta_path.remove(finder)
    db.refresh(producto)
    assert producto.precio_venta == precio_previo  # no se recalculó: quedó con el precio viejo


def test_recalcular_precios_con_modulo_incompleto_no_esconde_el_error(db, monkeypatch):
    # Un módulo app.services.productos que EXISTE pero no tiene la función
    # esperada (ej. le cambiaron el nombre) tiene que romper, no tragarse el error.
    falso = types.ModuleType("app.services.productos")
    monkeypatch.setitem(sys.modules, "app.services.productos", falso)
    with pytest.raises(ImportError):
        servicio._recalcular_precios(db, 1)


def _auditorias_dolar(db, proveedor):
    return db.scalar(select(func.count()).select_from(Auditoria).where(
        Auditoria.accion == "dolar.cambio", Auditoria.entidad_id == proveedor.id))


def test_masivo_porcentaje_enorme_da_dato_invalido(db, admin):
    _prov(db, admin, "Porcentaje enorme", dolar="1000")
    with pytest.raises(DatoInvalido) as error:
        servicio.aplicar_masivo(db, admin, None, ModalidadMasiva.PORCENTAJE, Decimal("9999999"), None)
    assert error.value.mensaje == "El valor del dólar es demasiado grande."


def test_masivo_marca_aplicado_y_registra_solo_los_que_cambian(db, admin, monkeypatch):
    recalculados = []
    monkeypatch.setattr(servicio, "_recalcular_precios", lambda db, pid: recalculados.append(pid))
    cambia = _prov(db, admin, "Masivo cambia", dolar="1000")
    igual = _prov(db, admin, "Masivo igual", dolar="1300")
    vista = servicio.preview_masivo(db, [cambia.id, igual.id], ModalidadMasiva.VALOR, Decimal("1300"))
    assert all(f["aplicado"] is False for f in vista)

    vista = servicio.aplicar_masivo(db, admin, [cambia.id, igual.id], ModalidadMasiva.VALOR, Decimal("1300"), None)
    assert {f["proveedor_id"]: f["aplicado"] for f in vista} == {cambia.id: True, igual.id: False}
    assert len(_historial(db, cambia)) == 1 and _historial(db, igual) == []
    assert _auditorias_dolar(db, cambia) == 1 and _auditorias_dolar(db, igual) == 0
    assert recalculados == [cambia.id]


def test_importar_registra_solo_los_que_cambian_y_audita_la_importacion(db, admin, monkeypatch):
    recalculados = []
    monkeypatch.setattr(servicio, "_recalcular_precios", lambda db, pid: recalculados.append(pid))
    cambia = _prov(db, admin, "Excel cambia", dolar="1000")
    igual = _prov(db, admin, "Excel igual", dolar="1000")
    resultado = servicio.importar_dolar(db, admin, _xlsx([["proveedor_id", "dolar_nuevo"], [cambia.id, 1200], [igual.id, 1000]]), None)
    assert resultado == {"aplicados": 1, "sin_cambios": 1, "errores": []}
    assert len(_historial(db, cambia)) == 1 and _historial(db, igual) == []
    assert _auditorias_dolar(db, cambia) == 1 and _auditorias_dolar(db, igual) == 0
    assert recalculados == [cambia.id]
    (registro,) = db.scalars(select(Auditoria).where(Auditoria.accion == "dolar.importar")).all()
    assert registro.entidad == "proveedor" and registro.entidad_id is None and registro.usuario_id == admin.id
    assert registro.estado_nuevo == {"aplicados": 1, "sin_cambios": 1}


def test_importar_con_errores_no_audita_la_importacion(db, admin):
    _prov(db, admin, "Excel con error", dolar="1000")
    resultado = servicio.importar_dolar(db, admin, _xlsx([["proveedor_id", "dolar_nuevo"], [999999, 10]]), None)
    assert resultado["errores"]
    assert db.scalar(select(func.count()).select_from(Auditoria).where(Auditoria.accion == "dolar.importar")) == 0


@pytest.mark.parametrize("valor, mensaje", [
    (0.001, "El valor del dólar debe ser mayor a cero."),
    (1e12, "El valor del dólar es demasiado grande."),
])
def test_importar_valores_fuera_de_rango_son_error_de_fila(db, admin, valor, mensaje):
    a = _prov(db, admin, "Excel rango A", dolar="1000")
    b = _prov(db, admin, "Excel rango B", dolar="1000")
    resultado = servicio.importar_dolar(db, admin, _xlsx([["proveedor_id", "dolar_nuevo"], [a.id, 1100], [b.id, valor]]), None)
    assert resultado["aplicados"] == 0 and resultado["errores"] == [{"fila": 3, "error": mensaje}]
    assert a.dolar_actual == Decimal("1000") and _historial(db, a) == []


def test_importar_fila_sin_modificar_de_proveedor_desactivado_es_sin_cambios(db, admin):
    """Se bajó el Excel, después se desactivó un proveedor y se sube el Excel
    sin tocar su fila: no es un error, cuenta como sin cambios."""
    activo = _prov(db, admin, "Excel sigue activo", dolar="1000")
    desactivado = _prov(db, admin, "Excel desactivado", dolar="1000")
    contenido = servicio.generar_plantilla_dolar(db)
    servicio.cambiar_estado(db, admin, desactivado, EstadoProveedor.DESACTIVADO, False, None)
    resultado = servicio.importar_dolar(db, admin, contenido, None)
    assert resultado["errores"] == [] and resultado["aplicados"] == 0 and resultado["sin_cambios"] >= 2

    # Si la fila del desactivado SÍ cambia el dólar, sigue siendo un error.
    resultado = servicio.importar_dolar(db, admin, _xlsx([["proveedor_id", "dolar_nuevo"], [activo.id, 1000], [desactivado.id, 1100]]), None)
    assert resultado["errores"] == [{"fila": 3, "error": "El proveedor no está activo"}]


@contextmanager
def _sentencias(db):
    """Captura el SQL que ejecuta la sesión (para verificar los locks tomados)."""
    conexion = db.connection()
    capturadas = []

    def capturar(_conn, _cursor, statement, _parameters, _context, _executemany):
        capturadas.append(statement)

    event.listen(conexion, "before_cursor_execute", capturar)
    try:
        yield capturadas
    finally:
        event.remove(conexion, "before_cursor_execute", capturar)


def _bloqueos_de_proveedores(sql: list[str]) -> list[str]:
    return [s for s in sql if "FROM proveedores" in s and "FOR UPDATE" in s]


def test_importar_precarga_proveedores_con_un_solo_select_for_update_en_orden_de_id(db, admin):
    """Una sola consulta con FOR UPDATE para toda la planilla, ordenada por id
    (no un db.get por fila) y el resultado no cambia."""
    c = _prov(db, admin, "Lock Excel C", dolar="1000")
    a = _prov(db, admin, "Lock Excel A", dolar="1000")
    b = _prov(db, admin, "Lock Excel B", dolar="1000")
    contenido = _xlsx([["proveedor_id", "dolar_nuevo"], [c.id, 1100], [a.id, 1200], [b.id, 1300]])
    with _sentencias(db) as sql:
        resultado = servicio.importar_dolar(db, admin, contenido, None)
    assert resultado == {"aplicados": 3, "sin_cambios": 0, "errores": []}
    bloqueos = _bloqueos_de_proveedores(sql)
    assert len(bloqueos) == 1
    assert "ORDER BY proveedores.id" in bloqueos[0] and "IN" in bloqueos[0]
    assert (a.dolar_actual, b.dolar_actual, c.dolar_actual) == (Decimal("1200"), Decimal("1300"), Decimal("1100"))


def test_importar_con_errores_igual_bloquea_en_orden_de_id_y_no_aplica(db, admin):
    a = _prov(db, admin, "Lock Excel error A", dolar="1000")
    with _sentencias(db) as sql:
        resultado = servicio.importar_dolar(db, admin, _xlsx([["proveedor_id", "dolar_nuevo"], [a.id, 1100], [999999, 10]]), None)
    assert resultado["aplicados"] == 0 and resultado["errores"] == [{"fila": 3, "error": "El proveedor no existe"}]
    assert len(_bloqueos_de_proveedores(sql)) == 1 and a.dolar_actual == Decimal("1000")


def test_masivo_bloquea_en_orden_de_id_pero_muestra_por_nombre(db, admin, monkeypatch):
    """Mismo orden de locks que la importación (por id), aunque la vista siga
    ordenada alfabéticamente."""
    monkeypatch.setattr(servicio, "_recalcular_precios", lambda db, pid: None)
    z = _prov(db, admin, "Z lock masivo", dolar="1000")  # id menor, nombre último
    m = _prov(db, admin, "M lock masivo", dolar="1000")
    with _sentencias(db) as sql:
        vista = servicio.aplicar_masivo(db, admin, [m.id, z.id], ModalidadMasiva.VALOR, Decimal("1300"), None)
    bloqueos = _bloqueos_de_proveedores(sql)
    assert len(bloqueos) == 1 and "ORDER BY proveedores.id" in bloqueos[0]
    assert [f["nombre"] for f in vista] == ["M lock masivo", "Z lock masivo"]
    assert z.dolar_actual == Decimal("1300.00") and m.dolar_actual == Decimal("1300.00")


def test_masivo_no_modifica_un_proveedor_que_no_quedo_bloqueado(db, admin, monkeypatch):
    """Si un proveedor pasa a cumplir el filtro entre el lock y la lectura, queda
    afuera: modificarlo sin lock rompería el orden de bloqueo."""
    monkeypatch.setattr(servicio, "_recalcular_precios", lambda db, pid: None)
    a = _prov(db, admin, "Lock tardio A", dolar="1000")
    bloquear_original = servicio._bloquear_proveedores
    tardio = []

    def bloquear_y_luego_aparece_otro(db, consulta):
        bloqueados = bloquear_original(db, consulta)
        tardio.append(_prov(db, admin, "Lock tardio B", dolar="1000"))
        return bloqueados

    monkeypatch.setattr(servicio, "_bloquear_proveedores", bloquear_y_luego_aparece_otro)
    vista = servicio.aplicar_masivo(db, admin, None, ModalidadMasiva.VALOR, Decimal("1300"), None)
    nombres = [f["nombre"] for f in vista]
    assert "Lock tardio A" in nombres and "Lock tardio B" not in nombres
    assert tardio[0].dolar_actual == Decimal("1000.00")
    assert a.dolar_actual == Decimal("1300.00")
