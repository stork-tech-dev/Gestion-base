#!/usr/bin/env bash
# Deja listo el entorno ANTES de que arranque el agente, que no tiene acceso a Docker.
# Corre solo en la máquina de GitHub. La verificación final es tests.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."

sudo apt-get install -y -qq libpango-1.0-0 libpangoft2-1.0-0 >/dev/null

docker run -d --name stork-pg -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=gestion -e POSTGRES_PASSWORD=gestion -e POSTGRES_DB=gestion \
  postgres:15 >/dev/null
for _ in $(seq 60); do
  docker exec stork-pg pg_isready -h 127.0.0.1 -U gestion >/dev/null 2>&1 && break
  sleep 1
done

python3 -m venv "$RUNNER_TEMP/stork-venv"
"$RUNNER_TEMP/stork-venv/bin/pip" install -q -r backend/requirements.txt
