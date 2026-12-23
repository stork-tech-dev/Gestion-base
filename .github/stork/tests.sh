#!/usr/bin/env bash
# Corre los tests en Docker, con la imagen del propio backend y un PostgreSQL descartable.
# No publica puertos ni usa el Python de la máquina. Se puede correr varias veces.
set -euo pipefail
cd "$(dirname "$0")/../.."

# JavaScript primero: el informe del PR toma la última línea, que así es la de pytest.
docker run --rm --network none -v "$PWD:/repo:ro" -w /repo node:22-slim \
  node --test backend/tests_js/

# Red interna: pytest ejecuta código del agente y no tiene que poder salir a internet. La base no la necesita.
docker network inspect stork-net >/dev/null 2>&1 || docker network create --internal stork-net >/dev/null
docker start stork-pg >/dev/null 2>&1 || docker run -d --name stork-pg --network stork-net \
  -e POSTGRES_USER=gestion -e POSTGRES_PASSWORD=gestion -e POSTGRES_DB=gestion \
  postgres:15 >/dev/null
for _ in $(seq 60); do
  docker exec stork-pg pg_isready -h 127.0.0.1 -U gestion >/dev/null 2>&1 && break
  sleep 1
done

docker build -q -t stork-tests backend >/dev/null
docker run --rm --network stork-net \
  -e POSTGRES_HOST=stork-pg -e POSTGRES_PORT=5432 \
  -e POSTGRES_USER=gestion -e POSTGRES_PASSWORD=gestion \
  -e PYTHONDONTWRITEBYTECODE=1 \
  -v "$PWD:/repo" -w /repo/backend \
  --entrypoint pytest stork-tests -p no:cacheprovider
