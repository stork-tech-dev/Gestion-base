// Tests de la paginación de la pantalla de roles (backend/app/static/js/roles.js):
// manda pagina/tamano, vuelve a la página 1 al filtrar y salta a la última
// página válida si una página llega vacía.
// Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const RUTA_APP = new URL('../app/static/js/app.js', import.meta.url);
const RUTA_ROLES = new URL('../app/static/js/roles.js', import.meta.url);

// Carga app.js y roles.js en el mismo contexto vm, con los stubs mínimos de usuarios.test.mjs.
function cargarComponente() {
  const document = {
    addEventListener: () => {},
    documentElement: { classList: { contains: () => false } },
  };
  const window = {
    document,
    addEventListener: () => {},
    dispatchEvent: () => {},
    localStorage: {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    fetch: () => Promise.resolve({ status: 204 }),
  };
  const contexto = {
    window,
    document,
    CustomEvent: function CustomEvent(tipo, opciones) { this.type = tipo; this.detail = opciones && opciones.detail; },
    Event: function Event(tipo) { this.type = tipo; },
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(readFileSync(RUTA_APP, 'utf8'), contexto);
  vm.runInNewContext(readFileSync(RUTA_ROLES, 'utf8'), contexto);
  return window;
}

// Stub de pedir(): registra las URLs y responde con la cola de respuestas dada.
function crear(respuestas) {
  const window = cargarComponente();
  const urls = [];
  window.pedir = (url) => {
    urls.push(url);
    return Promise.resolve(respuestas.shift());
  };
  window.toast = () => {};
  return { c: window.rolesListado(), urls };
}

const parametros = (url) => new URLSearchParams(url.split('?')[1]);

test('cargar() manda pagina y tamano y guarda total y filas', async () => {
  const { c, urls } = crear([{ total: 25, pagina: 1, tamano: 10, resultados: [{ id: 1 }, { id: 2 }] }]);
  await c.cargar();
  const p = parametros(urls[0]);
  assert.equal(p.get('pagina'), '1');
  assert.equal(p.get('tamano'), '10');
  assert.equal(c.total, 25);
  assert.equal(c.filas.length, 2);
});

test('cambiarFiltro() vuelve a la página 1', async () => {
  const { c, urls } = crear([{ total: 30, resultados: [{ id: 1 }] }]);
  c.pagina = 3;
  await c.cambiarFiltro();
  assert.equal(parametros(urls[0]).get('pagina'), '1');
  assert.equal(c.pagina, 1);
});

test('página vacía con total > 0: salta a la última página válida', async () => {
  const { c, urls } = crear([
    { total: 12, resultados: [] },
    { total: 12, resultados: [{ id: 11 }, { id: 12 }] },
  ]);
  c.pagina = 3;
  await c.cargar();
  assert.equal(urls.length, 2);
  assert.equal(parametros(urls[1]).get('pagina'), '2');
  assert.equal(c.pagina, 2);
  assert.equal(c.filas.length, 2);
});

test('total 0: queda en la página 1 sin pedidos de más', async () => {
  const { c, urls } = crear([{ total: 0, resultados: [] }]);
  await c.cargar();
  assert.equal(urls.length, 1);
  assert.equal(c.pagina, 1);
  assert.equal(c.total, 0);
});

// C3: filtrar() espera 400 ms antes de pedir; al dispararse vuelve a la página 1 y pide pagina=1.
test('filtrar() tras la espera de 400 ms deja pagina en 1 y pide pagina=1', async () => {
  const { c, urls } = crear([{ total: 3, resultados: [{ id: 1 }] }]);
  c.pagina = 3;
  c.filtros.nombre = 'dep';
  c.filtrar();
  assert.equal(urls.length, 0, 'no debe pedir antes de la espera');
  await new Promise((resolver) => setTimeout(resolver, 450));
  assert.equal(urls.length, 1);
  assert.equal(parametros(urls[0]).get('pagina'), '1');
  assert.equal(c.pagina, 1);
});

// C4: limpiarFiltros() vuelve a la página 1 y pide pagina=1 de inmediato.
test('limpiarFiltros() deja pagina en 1 y pide pagina=1', async () => {
  const { c, urls } = crear([{ total: 3, resultados: [{ id: 1 }] }]);
  c.pagina = 2;
  c.filtros = { nombre: 'x', tipo: 'sistema', estado: 'activos' };
  await c.limpiarFiltros();
  assert.equal(urls.length, 1);
  assert.equal(parametros(urls[0]).get('pagina'), '1');
  assert.equal(c.pagina, 1);
});
