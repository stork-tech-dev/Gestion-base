## Tests de este proyecto

No uses Docker ni corras `.github/stork/tests.sh`.

Tu entorno no tiene red, ni siquiera la local: PostgreSQL no es accesible desde tus comandos, así que `pytest` falla con «Connection refused» en toda la suite. No lo corras ni intentes arreglar ese error. Escribí igual los tests de Python que correspondan: el motor los corre después de tu cambio y, si fallan, te devuelve el resultado en otro intento. En tu respuesta final anotá en pendientes que `pytest` no se corrió.

Lo que sí podés correr, desde la raíz:

- JavaScript: `node --test backend/tests_js/*.test.mjs`
