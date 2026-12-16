// Tests del README: verifican que exista la sección 'Cómo correr los tests' con
// los comandos reales, para que nadie la renombre o la vacíe sin querer.
// Va en JS (y no en pytest) porque el README está en la raíz del repo, que
// `node --test` ve montado; pytest puede correr dentro del contenedor del
// backend sin el README.
// Correr con: node --test backend/tests_js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Ruta relativa al archivo del test, no al cwd.
const RUTA_README = new URL('../../README.md', import.meta.url);

const TEXTO_README = readFileSync(RUTA_README, 'utf8');

test('el README tiene el encabezado ## Cómo correr los tests', () => {
  // Encabezado de nivel 2 exacto, en su propia línea.
  assert.match(TEXTO_README, /^## Cómo correr los tests\s*$/m);
});

test('la sección de tests menciona los comandos reales', () => {
  // Desde el encabezado hasta el siguiente "## " (o el fin del archivo).
  const inicio = TEXTO_README.search(/^## Cómo correr los tests\s*$/m);
  assert.notEqual(inicio, -1, 'falta el encabezado ## Cómo correr los tests');
  const resto = TEXTO_README.slice(inicio);
  const siguiente = resto.indexOf('\n## ', 1);
  const seccion = siguiente === -1 ? resto : resto.slice(0, siguiente);

  // Comando de los tests JS.
  assert.ok(seccion.includes('node --test backend/tests_js/'));
  // Comando de los tests Python.
  assert.ok(seccion.includes('pytest'));
});
