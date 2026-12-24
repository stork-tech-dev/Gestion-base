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

test('el README tiene el encabezado ## CÓMO CORRER LOS TESTS', () => {
  // Encabezado de nivel 2 exacto (en mayúsculas, sin negrita), en su propia línea.
  assert.match(TEXTO_README, /^## CÓMO CORRER LOS TESTS\s*$/m);
});

test('ningún título del README lleva asteriscos de negrita', () => {
  // Solo se revisan las líneas de título (empiezan con #); la negrita del cuerpo es válida.
  const titulos = TEXTO_README.split('\n').filter((linea) => linea.startsWith('#'));
  assert.ok(titulos.length > 0, 'el README no tiene títulos');
  for (const titulo of titulos) {
    assert.ok(!titulo.includes('**'), `el título tiene negrita: ${titulo}`);
  }
});

test('la sección de tests menciona los comandos reales', () => {
  // Desde el encabezado hasta el siguiente "## " (o el fin del archivo).
  const inicio = TEXTO_README.search(/^## CÓMO CORRER LOS TESTS\s*$/m);
  assert.notEqual(inicio, -1, 'falta el encabezado ## CÓMO CORRER LOS TESTS');
  const resto = TEXTO_README.slice(inicio);
  const siguiente = resto.indexOf('\n## ', 1);
  const seccion = siguiente === -1 ? resto : resto.slice(0, siguiente);

  // Comando de los tests JS.
  assert.ok(seccion.includes('node --test backend/tests_js/'));
  // Comando de los tests Python.
  assert.ok(seccion.includes('pytest'));
});

// --- Sección «Despliegue en Railway» ---

// Devuelve el texto de la sección de Railway (hasta el siguiente "## ").
function seccionRailway() {
  const inicio = TEXTO_README.search(/^## DESPLIEGUE EN RAILWAY\s*$/m);
  assert.notEqual(inicio, -1, 'falta el encabezado ## DESPLIEGUE EN RAILWAY');
  const resto = TEXTO_README.slice(inicio);
  const siguiente = resto.indexOf('\n## ', 1);
  return siguiente === -1 ? resto : resto.slice(0, siguiente);
}

test('C1: «Despliegue en Railway» va después de PUESTA EN MARCHA y antes de CÓMO CORRER LOS TESTS', () => {
  const puesta = TEXTO_README.search(/^## PUESTA EN MARCHA\s*$/m);
  const railway = TEXTO_README.search(/^## DESPLIEGUE EN RAILWAY\s*$/m);
  const tests = TEXTO_README.search(/^## CÓMO CORRER LOS TESTS\s*$/m);
  assert.notEqual(puesta, -1);
  assert.notEqual(railway, -1, 'falta el encabezado ## DESPLIEGUE EN RAILWAY');
  assert.notEqual(tests, -1);
  assert.ok(puesta < railway && railway < tests, 'orden de secciones incorrecto');
  // Las subsecciones de la puesta en marcha quedan antes de Railway.
  const sub = TEXTO_README.search(/^### PROXIES DE CONFIANZA/m);
  assert.ok(sub !== -1 && sub < railway);
});

test('C2: dice que /uploads necesita volumen persistente o se pierden las fotos', () => {
  const s = seccionRailway();
  assert.match(s, /\/uploads/);
  assert.match(s, /volumen\s+persistente/);
  assert.match(s, /fotos se pierden en cada\s+despliegue/);
});

test('C3: dice que el servicio backup no existe en Railway y se resuelve aparte', () => {
  const s = seccionRailway();
  assert.match(s, /servicio `backup`/);
  assert.match(s, /no existe en Railway/);
  assert.match(s, /por\s+separado/);
});

test('C4: menciona la zona horaria del Postgres administrado, TZ y PGTZ', () => {
  const s = seccionRailway();
  assert.match(s, /zona horaria/i);
  assert.match(s, /Postgres administrado/);
  assert.match(s, /distinta\s+de la del compose local/);
  assert.ok(s.includes('America/Argentina/Buenos_Aires'));
  assert.match(s, /`TZ`/);
  assert.match(s, /`PGTZ`/);
});

test('C5: la sección no trae comandos, bloques de código ni pasos de interfaz', () => {
  const s = seccionRailway();
  assert.ok(!s.includes('```'), 'no debe haber bloques de código');
  assert.ok(!/^\s*[$>]\s/m.test(s), 'no debe haber líneas de comando');
  assert.ok(!/^\s*railway\s+(up|login|link|run|init|add|variables?|volume|deploy|logs|service)\b/im.test(s), 'no debe haber comandos de la CLI de Railway');
  assert.ok(!/^\s*\d+\.\s/m.test(s), 'no debe haber pasos numerados');
  assert.ok(!/\b(dashboard|pestaña|botón|click|clic|haga|hacé)\b/i.test(s), 'no debe describir pantallas');
});
