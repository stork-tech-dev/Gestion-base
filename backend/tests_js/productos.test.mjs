// Tests del listado de productos (backend/app/static/js/productos.js) y de la
// cámara compartida (webcamCapture en app.js): ficha que no muestra el
// producto anterior, catálogos que cargan por separado, ventana de etiquetas
// abierta en el mismo click, leyenda de inactivos y cámara que se apaga.
// Mismos stubs mínimos que producto_form.test.mjs. Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const RUTA_APP = new URL('../app/static/js/app.js', import.meta.url);
const RUTA_PRODUCTOS = new URL('../app/static/js/productos.js', import.meta.url);

function cargarComponente({ fetch, open, navigator } = {}) {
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
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    fetch: () => Promise.resolve({ status: 204 }),
    open: open || (() => null),
  };
  const revocadas = [];
  const temporizadores = [];
  const contexto = {
    window,
    document,
    CustomEvent: function CustomEvent(tipo, opciones) { this.type = tipo; this.detail = opciones && opciones.detail; },
    Event: function Event(tipo) { this.type = tipo; },
    URLSearchParams,
    URL: { createObjectURL: () => 'blob:etiquetas', revokeObjectURL: (u) => revocadas.push(u) },
    fetch: fetch || (() => Promise.reject(new Error('sin red'))),
    setTimeout: (fn, ms) => { temporizadores.push({ fn, ms }); return temporizadores.length; },
    clearTimeout: () => {},
    navigator: navigator || { mediaDevices: {} },
  };
  vm.runInNewContext(readFileSync(RUTA_APP, 'utf8'), contexto);
  vm.runInNewContext(readFileSync(RUTA_PRODUCTOS, 'utf8'), contexto);
  window.toast = (mensaje, tipo) => toasts.push({ mensaje, tipo });
  return { window, toasts, revocadas, temporizadores, contexto };
}

function pedirDiferido() {
  const pendientes = [];
  const pedir = (url) => new Promise((resolver, rechazar) => { pendientes.push({ url, resolver, rechazar }); });
  return { pedir, pendientes };
}

const TEMPORADAS = [['atemporal', 'Atemporal'], ['otoño_invierno', 'Otoño-Invierno']];

function crear(window) {
  return window.productosListado({ puedeEditar: true, temporadas: TEMPORADAS });
}

test('temporadas: llegan del servidor como [valor, texto] y alimentan filtro y ficha', () => {
  const { window } = cargarComponente();
  const c = crear(window);
  assert.deepEqual(c.temporadas.map((t) => [t.id, t.texto]), TEMPORADAS);
  assert.equal(c.temporadaTexto('otoño_invierno'), 'Otoño-Invierno');
});

test('catálogos: si falla el árbol, los proveedores igual cargan (y piden la ruta de productos)', async () => {
  const { window, toasts } = cargarComponente();
  const { pedir, pendientes } = pedirDiferido();
  window.pedir = pedir;
  const c = crear(window);
  c._cargarCatalogos();
  const arbol = pendientes.find((p) => p.url === '/api/v1/categorias/arbol');
  const proveedores = pendientes.find((p) => p.url === '/api/v1/productos/proveedores');
  assert.ok(arbol && proveedores);
  arbol.rechazar(new Error('falló el árbol'));
  proveedores.resolver([{ id: 1, nombre: 'Prov', moneda: 'ars', activo: false }]);
  await new Promise((r) => setImmediate(r));
  assert.equal(c.proveedores.length, 1);
  assert.deepEqual(toasts.map((t) => t.mensaje), ['falló el árbol']);
});

test('abrirFicha: no muestra el producto anterior mientras carga ni si falla', async () => {
  const { window } = cargarComponente();
  const { pedir, pendientes } = pedirDiferido();
  window.pedir = pedir;
  const c = crear(window);
  c.ficha = { id: 1, descripcion: 'Anterior' };
  const promesa = c.abrirFicha({ id: 2 });
  assert.equal(c.ficha, null);
  pendientes[0].rechazar(new Error('no se pudo'));
  await promesa;
  assert.equal(c.ficha, null);
});

test('etiquetas: ventana bloqueada → aviso y no se pide el PDF', async () => {
  let pedidos = 0;
  const { window, toasts } = cargarComponente({ open: () => null, fetch: () => { pedidos++; return Promise.reject(); } });
  const c = crear(window);
  c.ficha = { id: 7 };
  await c.imprimir('colita');
  assert.equal(pedidos, 0);
  assert.equal(toasts[0].mensaje, 'El navegador bloqueó la ventana; habilitá las ventanas emergentes.');
});

test('etiquetas: la ventana se abre ANTES del fetch y después recibe la URL del PDF (revocada a los 60 s)', async () => {
  const eventos = [];
  const ventana = { location: null, close: () => eventos.push('close') };
  const { window, revocadas, temporizadores } = cargarComponente({
    open: () => { eventos.push('open'); return ventana; },
    fetch: () => { eventos.push('fetch'); return Promise.resolve({ ok: true, blob: () => Promise.resolve('pdf') }); },
  });
  const c = crear(window);
  c.ficha = { id: 7 };
  await c.imprimir('rectangular');
  assert.deepEqual(eventos, ['open', 'fetch']);
  assert.equal(ventana.location, 'blob:etiquetas');
  const revocar = temporizadores.find((t) => t.ms === 60000);
  assert.ok(revocar);
  revocar.fn();
  assert.deepEqual(revocadas, ['blob:etiquetas']);
  assert.equal(c.imprimiendo, false);
});

test('etiquetas: si el pedido falla se cierra la ventana y se avisa', async () => {
  const ventana = { location: null, cerrada: false, close() { this.cerrada = true; } };
  const { window, toasts } = cargarComponente({
    open: () => ventana,
    fetch: () => Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve({ detail: 'Demasiadas' }) }),
  });
  const c = crear(window);
  c.ficha = { id: 7 };
  await c.imprimir('rectangular');
  assert.equal(ventana.cerrada, true);
  assert.equal(toasts[0].tipo, 'error');
});

test('leyenda de inactivos: solo con el switch en Activos, una búsqueda y cero resultados', () => {
  const { window } = cargarComponente();
  const c = crear(window);
  c.total = 0;
  assert.equal(c.sugerirInactivos, false);                  // sin búsqueda
  c.filtros.busqueda = 'remera';
  assert.equal(c.sugerirInactivos, true);
  c.cargando = true;
  assert.equal(c.sugerirInactivos, false);                  // mientras carga
  c.cargando = false;
  c.filtros.activos = false;
  assert.equal(c.sugerirInactivos, false);                  // ya está en Inactivos
  c.filtros.activos = true;
  c.total = 3;
  assert.equal(c.sugerirInactivos, false);
});

// ---------- Stock (columna, "Stock 0" y desactivación masiva) ----------

function elementoCheckbox(id, checked) {
  const el = { checked, dataset: { productoId: String(id) } };
  el.closest = () => el;
  return el;
}
const elementoNoCheckbox = { closest: () => null };

test('stockHtml (window.stockHtml, app.js): infinito, negativo y bajo mínimo', () => {
  const { window } = cargarComponente();
  assert.match(window.stockHtml({ stock_infinito: true, stock: 0, bajo_minimo: false }), /∞/);
  assert.match(window.stockHtml({ stock_infinito: false, stock: -3, bajo_minimo: false }), /text-danger/);
  assert.match(window.stockHtml({ stock_infinito: false, stock: 5, bajo_minimo: false }), />5</);
  assert.match(window.stockHtml({ stock_infinito: false, stock: 5, bajo_minimo: true }), /Bajo mínimo/);
});

test('selección por delegación: agrega y quita según el checkbox clickeado; fuera de un checkbox no hace nada', () => {
  const { window } = cargarComponente();
  const c = crear(window);
  c.alternarSeleccionClick({ target: elementoCheckbox(5, true) });
  assert.deepEqual([...c.seleccionados], [5]);
  c.alternarSeleccionClick({ target: elementoCheckbox(7, true) });
  assert.deepEqual([...c.seleccionados].sort(), [5, 7]);
  c.alternarSeleccionClick({ target: elementoCheckbox(5, false) });
  assert.deepEqual([...c.seleccionados], [7]);
  c.alternarSeleccionClick({ target: elementoNoCheckbox });
  assert.deepEqual([...c.seleccionados], [7]);
});

test('todosSeleccionadosDeLaPagina y alternarTodos: marcan/desmarcan toda la página actual', () => {
  const { window } = cargarComponente();
  const c = crear(window);
  c.filas = [{ id: 1 }, { id: 2 }, { id: 3 }];
  assert.equal(c.todosSeleccionadosDeLaPagina, false);
  c.alternarTodos(true);
  assert.deepEqual([...c.seleccionados].sort(), [1, 2, 3]);
  assert.equal(c.todosSeleccionadosDeLaPagina, true);
  c.alternarTodos(false);
  assert.deepEqual([...c.seleccionados], []);
});

test('alternarStockCero: cambiar el filtro invalida la selección', () => {
  const { window } = cargarComponente();
  const { pedir } = pedirDiferido();
  window.pedir = pedir;
  const c = crear(window);
  c.seleccionados = new Set([1, 2]);
  c.alternarStockCero();
  assert.equal(c.seleccionados.size, 0);
});

test('desactivarSeleccionados: confirma, va en serie, cuenta éxitos/fallos y recarga la página', async () => {
  const { window, toasts } = cargarComponente();
  const llamadas = [];
  window.pedir = (url) => {
    llamadas.push(url);
    return url.endsWith('/2/estado') ? Promise.reject(new Error('No se pudo')) : Promise.resolve({});
  };
  window.confirmar = () => Promise.resolve(true);
  const c = crear(window);
  c.filas = [{ id: 1, descripcion: 'Uno' }, { id: 2, descripcion: 'Dos' }];
  c.seleccionados = new Set([1, 2]);
  let recargadaEnPagina = null;
  c.cargar = (pagina) => { recargadaEnPagina = pagina; };
  await c.desactivarSeleccionados();
  assert.deepEqual(llamadas, ['/api/v1/productos/1/estado', '/api/v1/productos/2/estado']);
  assert.equal(c.seleccionados.size, 0);
  assert.ok(toasts.some((t) => /1 producto desactivado/.test(t.mensaje)));
  assert.ok(toasts.some((t) => t.tipo === 'error' && /No se pudo desactivar: Dos/.test(t.mensaje)));
  assert.equal(recargadaEnPagina, c.pagina);
});

test('desactivarSeleccionados: sin confirmar no llama a la API ni toca la selección', async () => {
  const { window } = cargarComponente();
  let llamado = false;
  window.pedir = () => { llamado = true; return Promise.resolve({}); };
  window.confirmar = () => Promise.resolve(false);
  const c = crear(window);
  c.seleccionados = new Set([1]);
  await c.desactivarSeleccionados();
  assert.equal(llamado, false);
  assert.equal(c.seleccionados.size, 1);
});

// ---------- webcamCapture (app.js) ----------

function pista() {
  const t = { detenida: false, stop() { t.detenida = true; } };
  return t;
}

function camara(window, vigilar) {
  const c = window.webcamCapture(vigilar ? { vigilar } : undefined);
  c.$refs = { video: {} };
  const vigilancias = [];
  c.$watch = (expresion, fn) => vigilancias.push({ expresion, fn });
  c.init();
  return { c, vigilancias };
}

test('webcamCapture: si se detiene mientras el navegador pide permiso, el stream no queda abierto', async () => {
  let resolver;
  const track = pista();
  const { window } = cargarComponente({
    navigator: { mediaDevices: { getUserMedia: () => new Promise((r) => { resolver = r; }) } },
  });
  const { c } = camara(window);
  const iniciando = c.iniciar();
  c.detener();                                            // se cerró el modal
  resolver({ getTracks: () => [track] });
  await iniciando;
  assert.equal(track.detenida, true);
  assert.equal(c.activa, false);
  assert.equal(c.stream, null);
});

test('webcamCapture: `vigilar` apaga la cámara cuando cambia la expresión, y destroy también', async () => {
  let track = pista();
  const { window } = cargarComponente({
    navigator: { mediaDevices: { getUserMedia: () => Promise.resolve({ getTracks: () => [track] }) } },
  });
  const { c, vigilancias } = camara(window, 'fichaAbierta && ficha ? ficha.id : null');
  assert.equal(vigilancias[0].expresion, 'fichaAbierta && ficha ? ficha.id : null');
  await c.iniciar();
  assert.equal(c.activa, true);
  vigilancias[0].fn(null);                                // se cerró la ficha
  assert.equal(track.detenida, true);
  assert.equal(c.activa, false);

  track = pista();
  await c.iniciar();
  c.destroy();                                            // salió del DOM (x-if)
  assert.equal(track.detenida, true);
});

test('webcamCapture: sin `vigilar` no registra ningún $watch', () => {
  const { window } = cargarComponente();
  assert.equal(camara(window).vigilancias.length, 0);
});

// --- Total de productos junto al título ---------------------------------

const respuesta = (total, filas = 0) => ({
  resultados: Array.from({ length: filas }, (_, i) => ({ id: i + 1 })),
  total,
});

// C1: el texto del total y su plural (pura, sin componente).
test('C1: textoTotalProductos: 25 → "25 productos"; 1 → "1 producto" (sin plural)', () => {
  const { window } = cargarComponente();
  const { textoTotalProductos } = window.productosUtil;
  assert.equal(textoTotalProductos({ total: 25, cargando: false, cargado: true }), '25 productos');
  assert.equal(textoTotalProductos({ total: 1, cargando: false, cargado: true }), '1 producto');
});

// C2: con cero productos dice «Sin productos», nunca «0 productos».
test('C2: textoTotalProductos: 0 → "Sin productos"', () => {
  const { window } = cargarComponente();
  const texto = window.productosUtil.textoTotalProductos({ total: 0, cargando: false, cargado: true });
  assert.equal(texto, 'Sin productos');
  assert.notEqual(texto, '0 productos');
});

// C1 + C2 sobre el componente: el total sale del `total` de la respuesta de la API.
test('C1/C2: el componente muestra el total de la API (25 y luego "Sin productos")', async () => {
  const { window } = cargarComponente();
  const c = crear(window);
  window.pedir = async () => respuesta(25, 10);
  await c.cargar(1);
  assert.equal(c.textoTotal, '25 productos');
  window.pedir = async () => respuesta(0);
  await c.cargar(1);
  assert.equal(c.textoTotal, 'Sin productos');
});

// C4: el total se actualiza al cambiar filtros o paginar, y viene de la API
// (no se recalcula en el frontend a partir de `resultados`).
test('C4: el total se actualiza al filtrar y al paginar, tomado del `total` de la API', async () => {
  const { window } = cargarComponente();
  const c = crear(window);
  const pedidos = [];
  window.pedir = async (url) => {
    pedidos.push(url);
    return url.includes('busqueda=') ? respuesta(3, 3) : respuesta(25, 10);
  };
  await c.cargar(1);
  assert.equal(c.textoTotal, '25 productos');  // 10 filas en pantalla, total 25 de la API
  c.filtros.busqueda = 'remera';
  await c.cargar(1);
  assert.equal(c.textoTotal, '3 productos');
  assert.match(pedidos.at(-1), /busqueda=remera/);  // el filtro se resuelve en el backend
  window.pedir = async (url) => { pedidos.push(url); return respuesta(3, 0); };
  await c.cargar(2);  // paginar
  assert.match(pedidos.at(-1), /pagina=2/);
  assert.equal(c.textoTotal, '3 productos');
});

// C5: mientras la lista carga no se muestra un «Sin productos» falso.
test('C5: no muestra total antes de la primera respuesta ni mientras recarga', async () => {
  const { window } = cargarComponente();
  const { pedir, pendientes } = pedirDiferido();
  window.pedir = pedir;
  const c = crear(window);
  const primera = c.cargar(1);
  assert.equal(c.textoTotal, '', 'antes de la primera respuesta no hay texto');
  pendientes[0].resolver(respuesta(0));
  await primera;
  assert.equal(c.textoTotal, 'Sin productos');
  const recarga = c.cargar(1);  // recarga con el total anterior en 0
  assert.equal(c.textoTotal, '', 'mientras recarga no se muestra "Sin productos" viejo');
  pendientes[1].resolver(respuesta(7, 7));
  await recarga;
  assert.equal(c.textoTotal, '7 productos');
});

// C4: total con activos.
test('C4: textoTotalProductos: 25 con 20 activos → "25 productos (20 activos)"', () => {
  const { window } = cargarComponente();
  assert.equal(window.productosUtil.textoTotalProductos({ total: 25, activos: 20, cargando: false, cargado: true }),
    '25 productos (20 activos)');
});

// C5: ninguno activo y singular.
test('C5: «ninguno activo» con activos 0 y singular con un activo', () => {
  const { textoTotalProductos } = cargarComponente().window.productosUtil;
  assert.equal(textoTotalProductos({ total: 3, activos: 0, cargando: false, cargado: true }), '3 productos (ninguno activo)');
  assert.equal(textoTotalProductos({ total: 1, activos: 1, cargando: false, cargado: true }), '1 producto (1 activo)');
});

// C6: se mantienen «Sin productos» y el texto vacío.
test('C6: «Sin productos» con total 0 y vacío mientras carga o antes de la respuesta', () => {
  const { textoTotalProductos } = cargarComponente().window.productosUtil;
  assert.equal(textoTotalProductos({ total: 0, activos: 0, cargando: false, cargado: true }), 'Sin productos');
  assert.equal(textoTotalProductos({ total: 5, activos: 2, cargando: true, cargado: true }), '');
  assert.equal(textoTotalProductos({ total: 5, activos: 2, cargando: false, cargado: false }), '');
});

// C7: el componente guarda `activos` de la API (no cuenta las filas de la página).
test('C7: el componente toma `activos` de la respuesta y no lo recalcula con las filas', async () => {
  const { window } = cargarComponente();
  const c = crear(window);
  window.pedir = async () => ({ ...respuesta(25, 10), activos: 20 });
  await c.cargar(1);
  assert.equal(c.activos, 20);
  assert.equal(c.textoTotal, '25 productos (20 activos)');
  window.pedir = async () => ({ ...respuesta(4, 4), activos: 0 });
  await c.cargar(1);
  assert.equal(c.textoTotal, '4 productos (ninguno activo)');
});
