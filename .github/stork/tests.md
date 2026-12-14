## Tests de este proyecto

El entorno ya está preparado: PostgreSQL en 127.0.0.1:5432 y las dependencias instaladas.
No uses Docker ni corras `.github/stork/tests.sh`. Usá:

- Python: `cd backend && TZ=America/Argentina/Buenos_Aires "$RUNNER_TEMP/stork-venv/bin/pytest" -p no:cacheprovider`
- JavaScript, desde la raíz: `node --test backend/tests_js/*.test.mjs`
