from sqlalchemy import select

from app.models import Auditoria, RolPermiso

URL = "/api/v1/roles"


def test_solo_admin(client, crear_usuario, headers_de):
    assert client.get(URL, headers=headers_de(crear_usuario("supervisor"))).status_code == 403


def test_crear_listar_y_permisos_vacios(client, crear_usuario, headers_de, db):
    h = headers_de(crear_usuario("admin"))
    r = client.post(URL, json={"nombre": "Cajero", "descripcion": "Solo caja"}, headers=h)
    assert r.status_code == 201
    rol = r.json()
    assert rol["es_sistema"] is False and rol["cantidad_usuarios"] == 0
    filas = db.scalars(select(RolPermiso).where(RolPermiso.rol_id == rol["id"])).all()
    assert filas and not any(f.puede_ver for f in filas)
    assert db.scalar(select(Auditoria).where(Auditoria.accion == "rol.crear", Auditoria.entidad_id == rol["id"]))
    nombres = [x["nombre"] for x in client.get(URL, params={"es_sistema": False}, headers=h).json()["resultados"]]
    assert "Cajero" in nombres and "admin" not in nombres
    assert client.post(URL, json={"nombre": "cajero"}, headers=h).status_code == 409  # duplicado sin importar mayúsculas


def test_roles_de_sistema_no_se_renombran_ni_eliminan(client, crear_usuario, headers_de, db):
    h = headers_de(crear_usuario("admin"))
    vendedor = next(x for x in client.get(URL, params={"tamano": 100}, headers=h).json()["resultados"] if x["nombre"] == "vendedor")
    r = client.put(f"{URL}/{vendedor['id']}", json={"nombre": "vendedores", "descripcion": "x"}, headers=h)
    assert r.status_code == 409
    r = client.put(f"{URL}/{vendedor['id']}", json={"nombre": "vendedor", "descripcion": "Nueva descripción"}, headers=h)
    assert r.status_code == 200 and r.json()["descripcion"] == "Nueva descripción"
    assert client.delete(f"{URL}/{vendedor['id']}", headers=h).status_code == 409


def test_no_se_desactiva_con_usuarios_activos(client, crear_usuario, headers_de, db):
    from app.models import Rol

    h = headers_de(crear_usuario("admin"))
    rol_id = client.post(URL, json={"nombre": "Temporal"}, headers=h).json()["id"]
    r = client.patch(f"{URL}/{rol_id}/estado", json={"activo": False}, headers=h)
    assert r.status_code == 200 and r.json()["activo"] is False
    client.patch(f"{URL}/{rol_id}/estado", json={"activo": True}, headers=h)
    crear_usuario(db.get(Rol, rol_id))
    r = client.patch(f"{URL}/{rol_id}/estado", json={"activo": False}, headers=h)
    assert r.status_code == 409 and "usuario(s) activo(s)" in r.json()["detail"]


def test_eliminar_rol(client, crear_usuario, headers_de, db):
    from app.models import Rol

    h = headers_de(crear_usuario("admin"))
    libre = client.post(URL, json={"nombre": "Libre"}, headers=h).json()["id"]
    assert client.delete(f"{URL}/{libre}", headers=h).status_code == 204
    assert db.get(Rol, libre) is None
    ocupado = client.post(URL, json={"nombre": "Ocupado"}, headers=h).json()["id"]
    crear_usuario(db.get(Rol, ocupado), activo=False)
    assert client.delete(f"{URL}/{ocupado}", headers=h).status_code == 409


def test_arbol_de_permisos_del_rol(client, crear_usuario, headers_de):
    h = headers_de(crear_usuario("admin"))
    rol_id = client.post(URL, json={"nombre": "Depósito"}, headers=h).json()["id"]
    cuerpo = {"permisos": [{"modulo": "stock", "recurso": None, "puede_ver": True}]}
    r = client.put(f"{URL}/{rol_id}/permisos", json=cuerpo, headers=h)
    assert r.status_code == 200
    stock = next(n for n in r.json()["modulos"] if n["modulo"] == "stock")
    assert stock["puede_ver"] is True
    assert client.get(f"{URL}/{rol_id}/permisos", headers=h).json() == r.json()
    malo = {"permisos": [{"modulo": "inventado", "recurso": None}]}
    assert client.put(f"{URL}/{rol_id}/permisos", json=malo, headers=h).status_code == 400


def test_rol_inexistente(client, crear_usuario, headers_de):
    h = headers_de(crear_usuario("admin"))
    assert client.get(f"{URL}/999999/permisos", headers=h).status_code == 404


def test_listar_roles_filtra_texto_sin_tildes_ni_mayusculas(client, crear_usuario, headers_de):
    h = headers_de(crear_usuario("admin"))
    client.post(URL, json={"nombre": "Depósito"}, headers=h)
    nombres = [x["nombre"] for x in client.get(URL, params={"nombre": "deposito"}, headers=h).json()["resultados"]]
    assert "Depósito" in nombres


def _crear(client, h, *nombres):
    return [client.post(URL, json={"nombre": n}, headers=h).json() for n in nombres]


def _todos(client, h, **params):
    return client.get(URL, params={"tamano": 100, **params}, headers=h).json()


def test_paginas_sin_repetidos_y_completas(client, crear_usuario, headers_de):  # página y tamaño
    h = headers_de(crear_usuario("admin"))
    _crear(client, h, *[f"Rol {i:02d}" for i in range(5)])
    completo = [x["id"] for x in _todos(client, h)["resultados"]]
    vistos, pagina = [], 1
    while True:
        r = client.get(URL, params={"tamano": 2, "pagina": pagina}, headers=h).json()
        assert len(r["resultados"]) <= 2 and r["pagina"] == pagina and r["tamano"] == 2
        if not r["resultados"]:
            break
        vistos += [x["id"] for x in r["resultados"]]
        pagina += 1
    assert len(vistos) == len(set(vistos)) and vistos == completo


def test_orden_por_nombre_sin_mayusculas_y_luego_id(client, crear_usuario, headers_de):  # orden
    h = headers_de(crear_usuario("admin"))
    _crear(client, h, "beta", "Alfa", "gamma")
    filas = _todos(client, h)["resultados"]
    assert filas == sorted(filas, key=lambda x: (x["nombre"].lower(), x["id"]))


def test_total_cuenta_solo_los_filtrados(client, crear_usuario, headers_de):  # total con filtros
    h = headers_de(crear_usuario("admin"))
    creados = _crear(client, h, "Zeta uno", "Zeta dos", "Zeta tres", "Otro")
    r = client.get(URL, params={"nombre": "zeta", "tamano": 2}, headers=h).json()
    assert r["total"] == 3 and len(r["resultados"]) == 2
    client.patch(f"{URL}/{creados[0]['id']}/estado", json={"activo": False}, headers=h)
    r = client.get(URL, params={"es_sistema": False, "activo": False, "tamano": 1}, headers=h).json()
    assert r["total"] == 1 and r["resultados"][0]["id"] == creados[0]["id"]
    r = client.get(URL, params={"es_sistema": False, "tamano": 1}, headers=h).json()
    assert r["total"] == 4


def test_limites_de_paginacion(client, crear_usuario, headers_de):  # límites
    h = headers_de(crear_usuario("admin"))
    for params in ({"tamano": 0}, {"tamano": 101}, {"pagina": 0}):
        assert client.get(URL, params=params, headers=h).status_code == 422


def test_listar_sin_parametros_usa_pagina_1_y_tamano_10(client, crear_usuario, headers_de):  # C5
    h = headers_de(crear_usuario("admin"))
    _crear(client, h, *[f"Defecto {i:02d}" for i in range(12)])  # hay más de 10: el tope se nota
    cuerpo = client.get(URL, headers=h).json()
    assert cuerpo["pagina"] == 1 and cuerpo["tamano"] == 10
    assert cuerpo["total"] > 10
    assert len(cuerpo["resultados"]) == 10


def test_pagina_mas_alla_del_final_devuelve_vacio_con_el_total(client, crear_usuario, headers_de):  # C6
    h = headers_de(crear_usuario("admin"))
    total = _todos(client, h)["total"]
    ultima_pagina = -(-total // 10)  # división hacia arriba: cantidad de páginas de tamaño 10
    cuerpo = client.get(URL, params={"pagina": ultima_pagina + 1, "tamano": 10}, headers=h).json()
    assert cuerpo["resultados"] == []
    assert cuerpo["total"] == total and cuerpo["pagina"] == ultima_pagina + 1
