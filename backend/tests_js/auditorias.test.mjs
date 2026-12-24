// Tests de la lógica de estado de Auditorías de inventario
// (backend/app/static/js/auditorias.js), sin DOM: window.auditoriasListado y
// window.auditoriaConteo. Mismos stubs que caja.test.mjs: se carga app.js y
// después auditorias.js en un contexto vm, y se reemplazan window.pedir,
// window.toast, window.confirmar y window.location por dobles de prueba.
// Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const RUTA_APP = new URL('../app/static/js/app.js', import.meta.url);
const RUTA_AUDITORIAS = new URL('../app/static/js/auditorias.js', import.meta.url);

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
  vm.runInNewContext(readFileSync(RUTA_AUDITORIAS, 'utf8'), contexto);
  window.toast = (mensaje, tipo) => toasts.push({ mensaje, tipo });
  return { window, toasts };
}

// Los objetos creados dentro del vm tienen otro prototipo: se comparan por JSON.
const plano = (x) => JSON.parse(JSON.stringify(x));

// Deja correr los callbacks pendientes (las recargas no esperadas).
const esperar = () => new Promise((r) => setImmediate(r));

// Doble de window.pedir que registra cada llamada. Por defecto responde un listado vacío.
function dobleDePedir(window, responder = () => ({ resultados: [], total: 0 })) {
  const llamadas = [];
  window.pedir = async (url, opciones) => {
    llamadas.push({ url, opciones });
    return responder(url, opciones);
  };
  return llamadas;
}

// Doble de window.confirmar: responde con la secuencia de valores dada y registra las opciones.
function dobleDeConfirmar(window, respuestas) {
  const preguntas = [];
  window.confirmar = async (opciones) => {
    preguntas.push(opciones);
    return respuestas.shift();
  };
  return preguntas;
}

const listado = (window, opciones = {}) => window.auditoriasListado({ puedeAuditar: true, ...opciones });
const conteo = (window, opciones = {}) => window.auditoriaConteo({ id: 1, puedeAuditar: true, ...opciones });

// ---------- Listado: filtros y URL (C5) ----------

test('C5 cargar incluye estado, desde y hasta solo si están cargados', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = listado(window);
  p.filtros = { estado: 'en_curso', desde: '2026-01-01', hasta: '' };
  await p.cargar(1);
  const url = new URL(llamadas[0].url, 'http://app.test');
  assert.equal(url.pathname, '/api/v1/auditorias-inventario');
  assert.equal(url.searchParams.get('estado'), 'en_curso');
  assert.equal(url.searchParams.get('desde'), '2026-01-01');
  assert.equal(url.searchParams.has('hasta'), false);
  assert.equal(url.searchParams.get('pagina'), '1');
  assert.equal(url.searchParams.get('tamano'), '10');
});

test('C5 cargar sin filtros no manda estado, desde ni hasta', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = listado(window);
  await p.cargar(1);
  const url = new URL(llamadas[0].url, 'http://app.test');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['pagina', 'tamano']);
});

test('C5 limpiarFiltros restaura los filtros vacíos y vuelve a la página 1', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = listado(window);
  p.filtros = { estado: 'cerrada', desde: '2026-01-01', hasta: '2026-01-31' };
  p.pagina = 3;
  p.limpiarFiltros();
  assert.deepEqual(plano(p.filtros), { estado: '', desde: '', hasta: '' });
  assert.equal(p.pagina, 1);
  await esperar();
  assert.equal(new URL(llamadas[0].url, 'http://app.test').searchParams.get('pagina'), '1');
});

// ---------- Listado: conteo en curso (C5) ----------

test('C5 _revisarEnCurso pone hayEnCurso en true si hay conteos en curso', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window, () => ({ resultados: [{ id: 4 }], total: 2 }));
  const p = listado(window);
  await p._revisarEnCurso();
  assert.equal(p.hayEnCurso, true);
  assert.equal(llamadas[0].url, '/api/v1/auditorias-inventario?estado=en_curso&pagina=1&tamano=1');
});

test('C5 _revisarEnCurso pone hayEnCurso en false si no hay conteos en curso', async () => {
  const { window } = cargar();
  dobleDePedir(window, () => ({ resultados: [], total: 0 }));
  const p = listado(window);
  p.hayEnCurso = true;
  await p._revisarEnCurso();
  assert.equal(p.hayEnCurso, false);
});

test('C5 _revisarEnCurso con error de API muestra toast y no cambia hayEnCurso', async () => {
  const { window, toasts } = cargar();
  dobleDePedir(window, () => { throw new Error('Sin conexión con la base'); });
  const p = listado(window);
  await p._revisarEnCurso();
  assert.equal(p.hayEnCurso, false);
  assert.deepEqual(toasts, [{ mensaje: 'Sin conexión con la base', tipo: 'error' }]);
});

// ---------- Listado: iniciar conteo (C5) ----------

test('C5 iniciarConteo con error de API deja guardandoInicio en false y muestra un toast', async () => {
  const { window, toasts } = cargar();
  dobleDePedir(window, () => { throw new Error('Ya hay un conteo en curso'); });
  window.location = { href: '' };
  const p = listado(window);
  p.abrirIniciar();
  await p.iniciarConteo();
  assert.equal(p.guardandoInicio, false);
  assert.deepEqual(toasts, [{ mensaje: 'Ya hay un conteo en curso', tipo: 'error' }]);
  assert.equal(window.location.href, '');
});

test('C5 iniciarConteo manda la categoría y las notas recortadas, y redirige a la pantalla de conteo', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window, () => ({ id: 7 }));
  window.location = { href: '' };
  const p = listado(window);
  p.nuevoConteo = { filtro_categoria_id: 4, notas: '  Depósito 2  ' };
  await p.iniciarConteo();
  const post = llamadas.find((c) => c.opciones && c.opciones.method === 'POST');
  assert.equal(post.url, '/api/v1/auditorias-inventario');
  assert.deepEqual(plano(post.opciones.body), { filtro_categoria_id: 4, notas: 'Depósito 2' });
  assert.equal(window.location.href, '/auditorias-inventario/7');
});

test('C5 iniciarConteo sin categoría ni notas manda null en ambos campos', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window, () => ({ id: 8 }));
  window.location = { href: '' };
  const p = listado(window);
  p.abrirIniciar();
  await p.iniciarConteo();
  const post = llamadas.find((c) => c.opciones && c.opciones.method === 'POST');
  assert.deepEqual(plano(post.opciones.body), { filtro_categoria_id: null, notas: null });
});

// ---------- Conteo: edición y búsqueda de ítems (C6) ----------

test('C6 puedeEditar es true solo con permiso y con el conteo en curso', () => {
  const { window } = cargar();
  const p = conteo(window);
  assert.equal(p.puedeEditar, false, 'sin auditoría cargada');
  p.auditoria = { id: 1, estado: 'en_curso', items: [] };
  assert.equal(p.puedeEditar, true);
  p.auditoria = { id: 1, estado: 'cerrada', items: [] };
  assert.equal(p.puedeEditar, false, 'conteo cerrado');
  p.auditoria = { id: 1, estado: 'en_curso', items: [] };
  const sinPermiso = conteo(window, { puedeAuditar: false });
  sinPermiso.auditoria = { id: 1, estado: 'en_curso', items: [] };
  assert.equal(sinPermiso.puedeEditar, false, 'sin permiso de auditar');
});

test('C6 _upsertItem inserta un ítem nuevo y reemplaza uno existente por id', () => {
  const { window } = cargar();
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [{ id: 1, codigo: 'AB1234', cantidad_contada: 2 }] };
  p._upsertItem({ id: 2, codigo: 'CD5678', cantidad_contada: 1 });
  assert.equal(p.auditoria.items.length, 2);
  p._upsertItem({ id: 1, codigo: 'AB1234', cantidad_contada: 9 });
  assert.equal(p.auditoria.items.length, 2);
  assert.deepEqual(plano(p.auditoria.items), [
    { id: 1, codigo: 'AB1234', cantidad_contada: 9 },
    { id: 2, codigo: 'CD5678', cantidad_contada: 1 },
  ]);
});

test('C6 _itemPorCodigo coincide por código completo o por SKU de 5 caracteres, sin distinguir mayúsculas', () => {
  const { window } = cargar();
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [{ id: 1, codigo: 'AB123C', cantidad_contada: 2 }] };
  assert.equal(p._itemPorCodigo('AB123C').id, 1, 'código completo');
  assert.equal(p._itemPorCodigo('ab123c').id, 1, 'código completo en minúsculas');
  assert.equal(p._itemPorCodigo('  AB123  ').id, 1, 'SKU de 5 caracteres con espacios');
  assert.equal(p._itemPorCodigo('ab123').id, 1, 'SKU en minúsculas');
  assert.equal(p._itemPorCodigo('AB124'), null, 'SKU distinto');
  assert.equal(p._itemPorCodigo(''), null, 'vacío');
});

// ---------- Conteo: recontado y guardado (C7) ----------

test('C7 _resolverRecontado devuelve la suma si el usuario confirma "Sumar"', async () => {
  const { window } = cargar();
  const preguntas = dobleDeConfirmar(window, [true]);
  const p = conteo(window);
  const cantidad = await p._resolverRecontado({ descripcion: 'Remera', cantidad_contada: 2 }, 3);
  assert.equal(cantidad, 5);
  assert.equal(preguntas.length, 1);
  assert.equal(preguntas[0].textoConfirmar, 'Sumar');
});

test('C7 _resolverRecontado devuelve el reemplazo si rechaza sumar y confirma "Reemplazar"', async () => {
  const { window } = cargar();
  const preguntas = dobleDeConfirmar(window, [false, true]);
  const p = conteo(window);
  const cantidad = await p._resolverRecontado({ descripcion: 'Remera', cantidad_contada: 2 }, 3);
  assert.equal(cantidad, 3);
  assert.equal(preguntas[1].textoConfirmar, 'Reemplazar');
  assert.equal(preguntas[1].peligro, true);
});

test('C7 _resolverRecontado devuelve null si cancela los dos pasos', async () => {
  const { window } = cargar();
  dobleDeConfirmar(window, [false, false]);
  const p = conteo(window);
  assert.equal(await p._resolverRecontado({ descripcion: 'Remera', cantidad_contada: 2 }, 3), null);
});

test('C7 guardarContado normaliza el valor: no negativo y entero', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window, (url, opciones) => ({ id: 10, cantidad_contada: opciones.body.cantidad_contada }));
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [{ id: 10, cantidad_contada: 2 }] };
  const item = p.auditoria.items[0];
  await p.guardarContado(item, '-5');
  await p.guardarContado(item, '3.7');
  await p.guardarContado(item, 'abc');
  const valores = llamadas.filter((c) => c.opciones && c.opciones.method === 'PATCH')
    .map((c) => c.opciones.body.cantidad_contada);
  assert.deepEqual(valores, [0, 3, 0]);
  assert.equal(llamadas[0].url, '/api/v1/auditorias-inventario/1/items/10');
});

test('C7 guardarContado no llama a la API si el valor no cambió', async () => {
  const { window } = cargar();
  const llamadas = dobleDePedir(window);
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [{ id: 10, cantidad_contada: 2 }] };
  await p.guardarContado(p.auditoria.items[0], '2');
  assert.equal(llamadas.length, 0);
});

test('C7 guardarContado: si el guardado falla, muestra toast y recarga la auditoría', async () => {
  const { window, toasts } = cargar();
  const llamadas = dobleDePedir(window, (url, opciones) => {
    if (opciones && opciones.method === 'PATCH') throw new Error('El conteo ya está cerrado');
    return { id: 1, estado: 'cerrada', items: [] };
  });
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [{ id: 10, cantidad_contada: 2 }] };
  await p.guardarContado(p.auditoria.items[0], '7');
  await esperar();
  assert.deepEqual(toasts, [{ mensaje: 'El conteo ya está cerrado', tipo: 'error' }]);
  const recarga = llamadas.filter((c) => !c.opciones);
  assert.equal(recarga.length, 1);
  assert.equal(recarga[0].url, '/api/v1/auditorias-inventario/1');
});

test('C7 cerrarConteo ante un 409 agrega el aviso de volver a escanear', async () => {
  const { window, toasts } = cargar();
  dobleDeConfirmar(window, [true]);
  dobleDePedir(window, () => { throw Object.assign(new Error('El stock cambió después del conteo.'), { status: 409 }); });
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [] };
  await p.cerrarConteo();
  assert.deepEqual(toasts, [{
    mensaje: 'El stock cambió después del conteo. Volvé a escanear ese producto para tomar el stock actual.',
    tipo: 'error',
  }]);
  assert.equal(p.cerrando, false);
});

test('C7 cerrarConteo con otro error muestra el mensaje tal cual, sin el aviso', async () => {
  const { window, toasts } = cargar();
  dobleDeConfirmar(window, [true]);
  dobleDePedir(window, () => { throw Object.assign(new Error('Error interno'), { status: 500 }); });
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [] };
  await p.cerrarConteo();
  assert.deepEqual(toasts, [{ mensaje: 'Error interno', tipo: 'error' }]);
});

test('C7 cerrarConteo cancelado no llama a la API', async () => {
  const { window } = cargar();
  dobleDeConfirmar(window, [false]);
  const llamadas = dobleDePedir(window);
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [] };
  await p.cerrarConteo();
  assert.equal(llamadas.length, 0);
});

test('C7 cerrarConteo confirmado fusiona la respuesta en la auditoría y avisa el ajuste', async () => {
  const { window, toasts } = cargar();
  dobleDeConfirmar(window, [true]);
  dobleDePedir(window, () => ({ estado: 'cerrada', fecha_cierre: '2026-12-24T10:00:00' }));
  const p = conteo(window);
  p.auditoria = { id: 1, estado: 'en_curso', items: [{ id: 10, cantidad_contada: 2 }] };
  await p.cerrarConteo();
  assert.equal(p.auditoria.estado, 'cerrada');
  assert.equal(p.auditoria.items.length, 1);
  assert.deepEqual(toasts, [{ mensaje: 'Conteo cerrado; el stock quedó ajustado.', tipo: undefined }]);
});
