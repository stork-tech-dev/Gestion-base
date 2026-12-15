// Tests de los helpers globales de app.js: textoONull, estadoActivoHtml,
// nombreConNotaHtml y badgeHtml. Mismos stubs mínimos que proveedores.test.mjs.
// Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const RUTA_APP = new URL('../app/static/js/app.js', import.meta.url);

function cargarWindow() {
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
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(readFileSync(RUTA_APP, 'utf8'), contexto);
  return window;
}

test('textoONull: vacío o solo espacios → null; si no, recortado', () => {
  const w = cargarWindow();
  assert.equal(w.textoONull('  '), null);
  assert.equal(w.textoONull(null), null);
  assert.equal(w.textoONull(undefined), null);
  assert.equal(w.textoONull(' a '), 'a');
});

test('estadoActivoHtml: Activo en verde, Inactivo en rojo', () => {
  const w = cargarWindow();
  const activo = w.estadoActivoHtml(true);
  assert.ok(activo.includes('text-success') && activo.includes('Activo'));
  const inactivo = w.estadoActivoHtml(false);
  assert.ok(inactivo.includes('text-danger') && inactivo.includes('Inactivo'));
});

test('nombreConNotaHtml: escapa y agrega la nota como title', () => {
  const w = cargarWindow();
  assert.equal(w.nombreConNotaHtml('A&B', null), 'A&amp;B');
  const html = w.nombreConNotaHtml('A', '"x"');
  assert.ok(html.startsWith('<span title="'));
  assert.ok(!html.includes('title=""x"'));
  assert.ok(html.endsWith('>A</span>'));
});

test('badgeHtml: variante desconocida cae en neutro', () => {
  const w = cargarWindow();
  assert.ok(w.badgeHtml('X', 'inventada').includes('bg-surface-alt'));
});
