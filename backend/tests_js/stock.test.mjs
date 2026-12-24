// Tests de la lógica de estado de Stock (backend/app/static/js/stock.js):
// window.stockListado, sin DOM. Mismos stubs que caja.test.mjs: se carga
// app.js (window.pedir, ultimaRespuesta, toast…) y después stock.js en un
// contexto vm, y se reemplazan window.pedir / window.toast por dobles de prueba.
// Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const RUTA_APP = new URL('../app/static/js/app.js', import.meta.url);
const RUTA_STOCK = new URL('../app/static/js/stock.js', import.meta.url);

function cargar() {
  const document = {
    addEventListener: () => {},
    documentElement: { classList: { contains: () => false } },
    createElement: () => ({}),
  };
  const toasts = [];
  const window = {
    document,
    addEventListener: () => {},
    dispatchEvent: () => {},
    localStorage: {},
    fetch: () => Promise.resolve({ status: 204 }),
  };
  const contexto = {
    window,
    document,
    CustomEvent: function CustomEvent(tipo, opciones) { this.type = tipo; this.detail = opciones && opciones.detail; },
    Event: function Event(tipo) { this.type = tipo; },
    URLSearchParams,
    fetch: () => Promise.reject(new Error('sin red')),
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  vm.runInNewContext(readFileSync(RUTA_APP, 'utf8'), contexto);
  vm.runInNewContext(readFileSync(RUTA_STOCK, 'utf8'), contexto);
  window.toast = (mensaje, tipo) => toasts.push({ mensaje, tipo });
  return { window, toasts };
}

// Los objetos creados dentro del vm tienen otro prototipo: se comparan por JSON.
const plano = (x) => JSON.parse(JSON.stringify(x));

// Deja correr los callbacks pendientes (las llamadas no esperadas de cargar()).
const esperar = () => new Promise((r) => setImmediate(r));

// Doble de window.pedir que registra cada llamada. `responder(url, opciones)`
// devuelve la respuesta (o lanza). Por defecto responde un listado vacío.
function dobleDePedir(window, responder = () => ({ resultados: [], total: 0 })) {
  const llamadas = [];
  window.pedir = async (url, opciones) => {
    llamadas.push({ url, opciones });
    return responder(url, opciones);
  };
  return llamadas;
}

// Crea la pantalla de stock con permisos completos salvo lo que se indique.
function pantalla(window, opciones = {}) {
  return window.stockListado({ puedeIngresar: true, puedeMinimos: true, puedeBaja: true, ...opciones });
}

// ---------- Listado: armado de la URL y filtros (C2) ----------

test('C2 cargar arma la URL con los filtros que tienen valor (busqueda recortada)', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.filtros = { busqueda: '  Remera  ', categoria_id: 3, proveedor_id: 7, solo_bajo_minimo: true };
  await p.cargar(2);
  const url = new URL(llamadas[0].url, 'http://app.test');
  assert.equal(url.pathname, '/api/v1/stock');
  assert.equal(url.searchParams.get('pagina'), '2');
  assert.equal(url.searchParams.get('tamano'), '10');
  assert.equal(url.searchParams.get('busqueda'), 'Remera');
  assert.equal(url.searchParams.get('categoria_id'), '3');
  assert.equal(url.searchParams.get('proveedor_id'), '7');
  assert.equal(url.searchParams.get('solo_bajo_minimo'), 'true');
});

test('C2 cargar no manda los filtros vacíos (ni busqueda en blanco ni filtros en null/false)', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.filtros = { busqueda: '   ', categoria_id: null, proveedor_id: null, solo_bajo_minimo: false };
  await p.cargar();
  const url = new URL(llamadas[0].url, 'http://app.test');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['pagina', 'tamano']);
});

test('C2 limpiarFiltros restaura los filtros vacíos y vuelve a la página 1', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.filtros = { busqueda: 'x', categoria_id: 3, proveedor_id: 7, solo_bajo_minimo: true };
  p.pagina = 4;
  p.limpiarFiltros();
  assert.deepEqual(plano(p.filtros), { busqueda: '', categoria_id: null, proveedor_id: null, solo_bajo_minimo: false });
  assert.equal(p.pagina, 1);
  await esperar();
  const url = new URL(llamadas[0].url, 'http://app.test');
  assert.equal(url.searchParams.get('pagina'), '1');
  assert.equal(url.searchParams.has('busqueda'), false);
});

// ---------- Ingreso, mínimo y baja: body de la API y errores (C3) ----------

test('C3 guardarBaja sin motivo no llama a la API y muestra un toast de error', async () => {
  const { window, toasts } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.baja = { producto: { producto_id: 5 }, cantidad: 1, motivo_baja_id: '', notas: '' };
  p.bajaAbierta = true;
  await p.guardarBaja();
  assert.equal(llamadas.length, 0);
  assert.deepEqual(toasts, [{ mensaje: 'Elegí un motivo.', tipo: 'error' }]);
  assert.equal(p.guardandoBaja, false);
  assert.equal(p.bajaAbierta, true);
});

test('C3 guardarBaja manda cantidad y motivo numéricos, y notas vacías como null', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.baja = { producto: { producto_id: 5 }, cantidad: '2', motivo_baja_id: '3', notas: '   ' };
  await p.guardarBaja();
  const post = llamadas.find((c) => c.opciones && c.opciones.method === 'POST');
  assert.equal(post.url, '/api/v1/stock/bajas');
  assert.deepEqual(plano(post.opciones.body), { producto_id: 5, cantidad: 2, motivo_baja_id: 3, notas: null });
});

test('C3 guardarIngreso manda la cantidad como número y las notas recortadas o null', async () => {
  const { window, toasts } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.ingreso = { producto: { producto_id: 12 }, cantidad: '5', notas: '  Compra semanal  ' };
  p.ingresoAbierto = true;
  await p.guardarIngreso();
  const post = llamadas.find((c) => c.opciones && c.opciones.method === 'POST');
  assert.equal(post.url, '/api/v1/stock/ingresos');
  assert.deepEqual(plano(post.opciones.body), { producto_id: 12, cantidad: 5, notas: 'Compra semanal' });
  assert.deepEqual(toasts, [{ mensaje: 'Ingreso registrado.', tipo: undefined }]);
  assert.equal(p.ingresoAbierto, false);
  assert.equal(p.guardandoIngreso, false);

  p.ingreso = { producto: { producto_id: 12 }, cantidad: 1, notas: '' };
  await p.guardarIngreso();
  const segundo = llamadas.filter((c) => c.opciones && c.opciones.method === 'POST')[1];
  assert.equal(segundo.opciones.body.notas, null);
});

test('C3 guardarMinimo manda stock_minimo numérico al endpoint del producto', async () => {
  const { window, toasts } = cargar();
  const llamadas = dobleDePedir(window);
  const p = pantalla(window);
  p.minimo = { producto: { producto_id: 12 }, stock_minimo: '4' };
  p.minimoAbierto = true;
  await p.guardarMinimo();
  const put = llamadas.find((c) => c.opciones && c.opciones.method === 'PUT');
  assert.equal(put.url, '/api/v1/stock/minimos/12');
  assert.deepEqual(plano(put.opciones.body), { stock_minimo: 4 });
  assert.deepEqual(toasts, [{ mensaje: 'Mínimo actualizado.', tipo: undefined }]);
  assert.equal(p.minimoAbierto, false);
});

// C3 (error): si la API falla, toast de error y el flag de guardado vuelve a false.
test('C3 si la API falla, guardarIngreso muestra toast de error, deja el modal abierto y guardandoIngreso en false', async () => {
  const { window, toasts } = cargar();
  dobleDePedir(window, (url, opciones) => {
    if (opciones && opciones.method === 'POST') throw new Error('Cantidad fuera de rango');
    return { resultados: [], total: 0 };
  });
  const p = pantalla(window);
  p.ingreso = { producto: { producto_id: 12 }, cantidad: 1, notas: '' };
  p.ingresoAbierto = true;
  await p.guardarIngreso();
  assert.deepEqual(toasts, [{ mensaje: 'Cantidad fuera de rango', tipo: 'error' }]);
  assert.equal(p.guardandoIngreso, false);
  assert.equal(p.ingresoAbierto, true);
});

test('C3 si la API falla, guardarMinimo muestra toast de error y guardandoMinimo vuelve a false', async () => {
  const { window, toasts } = cargar();
  dobleDePedir(window, (url, opciones) => {
    if (opciones && opciones.method === 'PUT') throw new Error('Mínimo inválido');
    return { resultados: [], total: 0 };
  });
  const p = pantalla(window);
  p.minimo = { producto: { producto_id: 12 }, stock_minimo: 4 };
  p.minimoAbierto = true;
  await p.guardarMinimo();
  assert.deepEqual(toasts, [{ mensaje: 'Mínimo inválido', tipo: 'error' }]);
  assert.equal(p.guardandoMinimo, false);
  assert.equal(p.minimoAbierto, true);
});

test('C3 si la API falla, guardarBaja muestra toast de error y guardandoBaja vuelve a false', async () => {
  const { window, toasts } = cargar();
  dobleDePedir(window, (url, opciones) => {
    if (opciones && opciones.method === 'POST') throw new Error('Stock insuficiente');
    return { resultados: [], total: 0 };
  });
  const p = pantalla(window);
  p.baja = { producto: { producto_id: 5 }, cantidad: 1, motivo_baja_id: '3', notas: '' };
  p.bajaAbierta = true;
  await p.guardarBaja();
  assert.deepEqual(toasts, [{ mensaje: 'Stock insuficiente', tipo: 'error' }]);
  assert.equal(p.guardandoBaja, false);
  assert.equal(p.bajaAbierta, true);
});

// ---------- Celdas y filtro inicial (C4) ----------

test('C4 tipoTexto devuelve el texto del tipo de movimiento, o el valor crudo si no se conoce', () => {
  const { window } = cargar();
  const p = pantalla(window);
  assert.equal(p.tipoTexto('venta'), 'Venta');
  assert.equal(p.tipoTexto('ajuste_auditoria'), 'Ajuste de auditoría');
  assert.equal(p.tipoTexto('tipo_nuevo'), 'tipo_nuevo');
});

test('C4 cantidadTexto pone + solo en positivos (0 y negativos sin signo extra)', () => {
  const { window } = cargar();
  const p = pantalla(window);
  assert.equal(p.cantidadTexto({ cantidad: 5 }), '+5');
  assert.equal(p.cantidadTexto({ cantidad: 0 }), '0');
  assert.equal(p.cantidadTexto({ cantidad: -3 }), '-3');
});

test('C4 minimoHtml muestra "Reponer" solo si el producto está bajo mínimo', () => {
  const { window } = cargar();
  const p = pantalla(window);
  assert.equal(p.minimoHtml({ stock_minimo: 4, bajo_minimo: false }), '4');
  assert.equal(p.minimoHtml({ stock_minimo: 4, bajo_minimo: true }),
    '4 <span class="font-semibold text-danger">Reponer</span>');
});

test('C4 soloBajoMinimoInicial deja el filtro aplicado; por defecto arranca apagado', () => {
  const { window } = cargar();
  const conFiltro = pantalla(window, { soloBajoMinimoInicial: true });
  assert.deepEqual(plano(conFiltro.filtros), { busqueda: '', categoria_id: null, proveedor_id: null, solo_bajo_minimo: true });
  const sinFiltro = pantalla(window);
  assert.equal(sinFiltro.filtros.solo_bajo_minimo, false);
});

// ---------- Movimientos y errores de listado (C1: caso de error extra) ----------

test('cargarMovimientos ignora la respuesta si mientras tanto se abrió otro producto', async () => {
  const { window } = cargar();
  let liberar;
  window.pedir = () => new Promise((resolver) => { liberar = resolver; });
  const p = pantalla(window);
  p.movimientosProducto = { producto_id: 1 };
  const pendiente = p.cargarMovimientos(1);
  p.movimientosProducto = { producto_id: 2 };
  liberar({ resultados: [{ id: 99 }], total: 1 });
  await pendiente;
  assert.deepEqual(plano(p.movimientosFilas), []);
});

test('cargar: si el listado falla, muestra toast de error y deja de cargar', async () => {
  const { window, toasts } = cargar();
  dobleDePedir(window, () => { throw new Error('Sin permiso'); });
  const p = pantalla(window);
  await p.cargar(1);
  assert.deepEqual(toasts, [{ mensaje: 'Sin permiso', tipo: 'error' }]);
  assert.equal(p.cargando, false);
});
