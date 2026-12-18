#!/usr/bin/env bash
# Comprueba que la app levante: base vacía, migraciones, ingreso y pantallas principales.
# Red sin salida a internet, sin puertos publicados. Código 0: levantó.
set -euo pipefail
cd "$(dirname "$0")/../.."

id="stork-arranque-$$"
red="$id-red"; db="$id-db"; app="$id-app"
limpiar() {
  docker rm -f -v "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$red" >/dev/null 2>&1 || true
}
trap limpiar EXIT
fallar() {
  echo "FALLÓ en: $1"
  echo "--- final del registro de la app ---"
  docker logs --tail 30 "$app" 2>&1 || true
  echo "FALLÓ en: $1"   # repetido: el informe del PR guarda solo el final
  exit 1
}

docker build -q -t stork-tests backend >/dev/null || { echo "FALLÓ en: construir la imagen"; exit 1; }
docker network create --internal "$red" >/dev/null
docker run -d --name "$db" --network "$red" \
  -e POSTGRES_USER=gestion -e POSTGRES_PASSWORD=gestion -e POSTGRES_DB=gestion postgres:15 >/dev/null
for _ in $(seq 60); do
  docker exec "$db" pg_isready -h 127.0.0.1 -U gestion >/dev/null 2>&1 && break
  sleep 1
done

docker run -d --name "$app" --network "$red" \
  -e POSTGRES_HOST="$db" -e POSTGRES_PORT=5432 \
  -e POSTGRES_USER=gestion -e POSTGRES_PASSWORD=gestion -e POSTGRES_DB=gestion \
  -e APP_ENV=development -e COOKIE_SECURE=false -e UPLOADS_DIR=/tmp/uploads \
  -e JWT_SECRET=secreto-descartable-solo-para-comprobar-el-arranque \
  stork-tests >/dev/null

listo=no
for _ in $(seq 90); do
  [ "$(docker inspect -f '{{.State.Running}}' "$app" 2>/dev/null)" = true ] || fallar "la app se cerró al arrancar"
  if docker exec "$app" curl -fsS http://localhost:8000/api/v1/health/db >/dev/null 2>&1; then listo=si; break; fi
  sleep 1
done
[ "$listo" = si ] || fallar "esperar la app (90 s)"
echo "ok arranque"

docker exec -i "$app" python - <<'PY' || fallar "$(docker exec "$app" cat /tmp/motivo 2>/dev/null || echo 'el ingreso o una pantalla')"
import json
import sys
import urllib.error
import urllib.request
from http.cookiejar import CookieJar


class SinRedirigir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()), SinRedirigir)


def cortar(motivo):
    with open("/tmp/motivo", "w", encoding="utf-8") as archivo:
        archivo.write(motivo)
    sys.exit(motivo)


def pedir(ruta, datos=None):
    cuerpo = None if datos is None else json.dumps(datos).encode()
    pedido = urllib.request.Request("http://localhost:8000" + ruta, data=cuerpo, headers={"Content-Type": "application/json"})
    try:
        web.open(pedido, timeout=15).read()
    except urllib.error.HTTPError as error:
        cortar(f"{ruta}: respondió {error.code} {error.headers.get('location', '')}")
    except OSError as error:
        cortar(f"{ruta}: {error}")
    print(f"ok {ruta}", flush=True)


pedir("/api/v1/auth/login", {"username": "admin", "password": "Admin1234!"})
pedir("/api/v1/auth/cambiar-password", {"password_actual": "Admin1234!", "password_nueva": "Comprobacion-1234!"})
for ruta in ("/", "/proveedores", "/productos", "/categorias", "/stock", "/clientes", "/ventas", "/caja",
             "/reportes", "/usuarios", "/roles", "/configuracion", "/importacion"):
    pedir(ruta)
PY
echo "La app levantó."
