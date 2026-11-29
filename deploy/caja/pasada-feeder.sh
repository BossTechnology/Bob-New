#!/usr/bin/env bash
# Una pasada del feeder de BOb (BOb-engine feeder/main.mjs: hace una pasada y sale). Vive en /opt/bob, de root, junto a
# deploy.sh. La corre el crontab de bzzzops cada 15 minutos (Henry, 2026-11-29); la línea la pone `deploy.sh --feeder`
# después de una pasada con código 0, y la quitan `rollback.sh --feeder` y parar_todo (lib.sh).
#
# USO
#   pasada-feeder.sh                  desde cron: con el cerrojo (flock -n) y al registro ~/bob-feeder.log
#   pasada-feeder.sh --con-cerrojo    desde deploy.sh, que ya tiene el cerrojo: sin flock y por stdout
#
# QUÉ LLAMA: `docker compose run --rm` y, si la pasada pasa de su tiempo, `docker rm -f bob-feeder`. NO LEE NINGÚN
# SECRETO: los ficheros de /opt/bob/secrets los monta el demonio de docker en el contenedor; el cliente de compose lee
# compose.yml, .env y config/caja.env, sin secretos (deploy.sh comprueba caja.env). Esa es la respuesta a la objeción de
# P5 del 19 nov a un temporizador del host, «un lector más de bob/app.env» (BOb-engine docs/p5-application-layer.md).
#
# TIEMPO: cada pasada tiene 600 s (timeout), menos que los 15 minutos de cron: una pasada colgada no hace que las
# siguientes se salten para siempre. La que se corta queda en el registro y su contenedor se borra.
#
# REGISTRO: con `run --rm` docker no guarda el log del contenedor, así que el registro es la única copia. Modo 600;
# pasados 5 MB se queda con el último MB. Lo que imprime la pasada pasa antes por `tachar`: una contraseña en una URL
# o en un CLAVE=… no llega al registro. El feeder dice que no imprime credenciales (BOb-engine feeder/README.md), pero
# sus mensajes `fatal` y `step_failed` llevan el `message` del error tal cual (feeder/main.mjs), y eso no se controla.
#
# SALIDA: la de la pasada (0 completó, 1 falló un paso, 2 configuración, 124 cortada por tiempo). Desde cron, si otra
# pasada sigue, esta lo dice en el registro y sale con 0.
set -uo pipefail
FIJOS_NO=no-empieza
# shellcheck source=deploy/caja/fijos.sh
. "$(cd "$(dirname "$0")" && pwd)/fijos.sh"

PASADA_MAX=600
if bob_banco && [ -n "${BOB_PASADA_MAX:-}" ]; then PASADA_MAX=$BOB_PASADA_MAX; fi
REGISTRO_MAX=$((5 * 1024 * 1024))
REGISTRO_COLA=$((1024 * 1024))

tachar() {
  sed -E \
    -e 's#(://[^:/@[:space:]]*:)[^@[:space:]]+@#\1***@#g' \
    -e 's#((CLAVE|clave|PASSWORD|password|Password|PASSWD|passwd|SECRET|secret|TOKEN|token)[A-Za-z_]*[[:space:]]*=[[:space:]]*)[^[:space:]&;",}]+#\1***#g'
}

pasada() {
  timeout -k 30 "$PASADA_MAX" docker compose -p "$BOB_PROYECTO" -f "$BOB_COMPOSE" --env-file "$BOB_ENV" --profile feeder \
    run --rm -T --name bob-feeder bob-feeder 2>&1 | tachar
  local rc=${PIPESTATUS[0]}
  if [ "$rc" = 124 ] || [ "$rc" = 137 ]; then
    echo "{\"event\":\"pasada_cortada\",\"segundos\":$PASADA_MAX}"
    docker rm -f bob-feeder >/dev/null 2>&1
    rc=124
  fi
  return "$rc"
}

if [ "${1:-}" = --con-cerrojo ]; then pasada; exit $?; fi
[ "$#" = 0 ] || { echo "no-empieza: argumento desconocido «$1»"; exit 2; }

CASA=${HOME:?sin HOME}
REG=$CASA/bob-feeder.log
umask 077
if [ -f "$REG" ] && [ "$(wc -c < "$REG")" -gt "$REGISTRO_MAX" ]; then
  tail -c "$REGISTRO_COLA" "$REG" > "$REG.nuevo" && mv "$REG.nuevo" "$REG"
fi
: >> "$REG" && chmod 600 "$REG"
exec >> "$REG" 2>&1
echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ) pasada del feeder"
exec 9>> "$CASA/.bob-feeder.lock"
flock -n 9 || { echo "otra pasada del feeder sigue: esta no empieza"; exit 0; }
pasada; RC=$?
echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ) salida $RC"
exit "$RC"
