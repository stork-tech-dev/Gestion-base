// Tests de accesibilidad: foco atrapado (destinoTab, focoModal), combobox
// (ids / aria-activedescendant), menú de usuario y :focus-visible de hubs.
// Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

function cargarWindow(documentExtra = {}) {
  const document = {
    addEventListener: () => {},
    documentElement: { classList: { contains: () => false } },
    ...documentExtra,
  };
  const window = {
    document, addEventListener: () => {}, dispatchEvent: () => {}, localStorage: {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    fetch: () => Promise.resolve({ status: 204 }),
  };
  const contexto = {
    window, document, setTimeout, clearTimeout,
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    Event: function (t) { this.type = t; },
  };
  vm.runInNewContext(leer('../app/static/js/app.js'), contexto);
  return { window, contexto };
}

// ---- C4: foco atrapado (C8: función aparte) ----
test('C4 destinoTab: Tab en el último vuelve al primero', () => {
  const { window: w } = cargarWindow();
  const [a, b, c] = [{}, {}, {}];
  assert.equal(w.destinoTab([a, b, c], c, false), a);
});

test('C4 destinoTab: Shift+Tab en el primero va al último', () => {
  const { window: w } = cargarWindow();
  const [a, b, c] = [{}, {}, {}];
  assert.equal(w.destinoTab([a, b, c], a, true), c);
});

test('C4 destinoTab: en el medio no interviene; foco afuera entra al modal', () => {
  const { window: w } = cargarWindow();
  const [a, b, c] = [{}, {}, {}];
  assert.equal(w.destinoTab([a, b, c], b, false), null);
  assert.equal(w.destinoTab([a, b, c], b, true), null);
  assert.equal(w.destinoTab([a, b, c], {}, false), a);
  assert.equal(w.destinoTab([a, b, c], {}, true), c);
  assert.equal(w.destinoTab([], a, false), null);
});

// ---- C5: foco al abrir y al cerrar ----
test('C5 focoModal: al abrir enfoca adentro; al cerrar vuelve al abridor', async () => {
  const llamadas = [];
  const abridor = { focus: () => llamadas.push('abridor') };
  const campo = { offsetParent: {}, matches: (s) => s.includes('input'), focus: () => llamadas.push('campo') };
  const contenedor = { querySelectorAll: () => [campo] };
  const { window: w } = cargarWindow({ activeElement: abridor, body: {} });
  w.focoModal(contenedor, true);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(llamadas, ['campo']);
  w.focoModal(contenedor, true); // re-evaluaciones no pisan al abridor
  w.focoModal(contenedor, false);
  assert.deepEqual(llamadas, ['campo', 'abridor']);
});

test('C5 los modales usan focoModal y atraparTab', () => {
  for (const f of ['modal.html', 'modal_confirmacion.html']) {
    const t = leer('../app/templates/components/' + f);
    assert.match(t, /x-effect="focoModal\(\$el, /, f);
    assert.match(t, /@keydown\.tab="atraparTab\(\$event, \$el\)"/, f);
  }
});

// ---- C1 / C2 / C3: combobox ----
test('C1 C2 combobox: ids únicos por opción y aria-activedescendant sigue a la flecha', () => {
  const { window: w } = cargarWindow();
  w.normalizarTexto = (x) => String(x).toLowerCase();
  const c = w.combobox({ fuente: () => [{ id: 1, texto: 'a' }, { id: 2, texto: 'b' }, { id: 3, texto: 'c' }], idBase: 'prov' });
  assert.equal(c.idLista, 'prov-lista');
  assert.equal(c.opcionActiva, null); // cerrado
  c.abierto = true;
  assert.equal(c.opcionActiva, 'prov-op-0');
  c.mover(1);
  assert.equal(c.opcionActiva, 'prov-op-1');
  c.mover(1); c.mover(1);
  assert.equal(c.opcionActiva, 'prov-op-0');
  const ids = new Set([0, 1, 2].map((i) => c.idOpcion(i)));
  assert.equal(ids.size, 3);
  c.busqueda = 'zzz';
  assert.equal(c.opcionActiva, null);
});

test('C1 C3 plantilla del combobox: aria-controls, activedescendant, aria-label, id de opción', () => {
  const t = leer('../app/templates/components/combobox.html');
  assert.match(t, /aria-controls="\{\{ id \}\}-lista"/);
  assert.match(t, /<ul id="\{\{ id \}\}-lista"[^>]*role="listbox"/);
  assert.match(t, /:aria-activedescendant="opcionActiva"/);
  assert.match(t, /<input x-ref="buscador"[^>]*aria-label="\{\{ etiqueta or placeholder \}\}"/);
  assert.match(t, /role="option" :id="idOpcion\(indice\)"/);
  assert.match(t, /idBase: \{\{ id\|js \}\}/);
});

// ---- C6: menú de usuario ----
test('C6 menú de usuario: ESC cierra y devuelve el foco al botón', () => {
  const t = leer('../app/templates/base.html');
  assert.match(t, /@keydown\.escape="if \(abierto\) \{ abierto = false; \$refs\.boton\.focus\(\) \}"/);
  assert.match(t, /<button type="button" x-ref="boton"[^>]*@click="abierto = !abierto"/);
});

// ---- C7: focus-visible de hubs ----
test('C7 tarjetas de hubs: :focus-visible con contorno en modo claro y oscuro', () => {
  const css = leer('../app/static/css/custom.css');
  assert.match(css, /\.tarjeta-enlace:focus-visible\s*\{[^}]*outline:\s*3px solid/);
  assert.match(css, /\.dark \.tarjeta-enlace:focus-visible\s*\{[^}]*outline-color/);
});

// ---- C8: pendiente borrado ----
test('C8 docs/pendientes.md ya no tiene el pendiente de accesibilidad', () => {
  const t = leer('../../docs/pendientes.md');
  assert.ok(!/aria-activedescendant|Accesibilidad del combobox/.test(t));
});
