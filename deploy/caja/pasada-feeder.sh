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
# TIEMPO: cada pasada tiene BOB_PASADA_MAX (600 s, fijos.sh), menos que los 15 minutos de cron: una pasada colgada no
# hace que las siguientes se salten para siempre. La que se corta (124) o la matan (137: memoria, o no paró tras el
# tiempo) queda en el registro con su nombre y su contenedor se borra.
#
# REGISTRO: con `run --rm` docker no guarda el log del contenedor, así que el registro es la única copia. Modo 600;
# pasados 5 MB se queda con el último MB. Lo que imprime la pasada pasa antes por `tachar` (más abajo dice qué tacha). El feeder dice que no imprime credenciales (BOb-engine feeder/README.md), pero
# sus mensajes `fatal` y `step_failed` llevan el `message` del error tal cual (feeder/main.mjs), y eso no se controla.
#
# SALIDA: la de la pasada (0 completó, 1 falló un paso, 2 configuración, 124 cortada por tiempo, 137 matada). Desde cron, si otra
# pasada sigue, esta lo dice en el registro y sale con 0.
set -uo pipefail
FIJOS_NO=no-empieza
# shellcheck source=deploy/caja/fijos.sh
. "$(cd "$(dirname "$0")" && pwd)/fijos.sh"

REGISTRO_MAX=$((5 * 1024 * 1024))
REGISTRO_COLA=$((1024 * 1024))

# Tacha por el NOMBRE de la clave, sin mirar mayúsculas: password, passwd, pwd, secret, token, key, clave y
# authorization, dentro de cualquier nombre (BOB_FEEDER_CLAVE, SERVICE_ROLE_KEY, db_password). El valor, entre comillas
# dobles o simples o sin ellas, tras «=» o «:» (JSON y YAML también), y «Bearer …»/«Basic …». En una URL, la contraseña
# de la parte de usuario hasta la última «@» antes del host (una contraseña puede llevar «@»). `source_key` (la fuente
# de un canal, no un secreto) se deja leer. perl va en la base de Debian y Ubuntu (perl-base).
tachar() {
  perl -pe '
    BEGIN { $| = 1 }
    my $n = qr/[\w.-]*(?:password|passwd|pwd|secret|token|key|clave|authorization)[\w.-]*/i;
    s#(\b[a-z][a-z0-9+.-]*://[^\s/:@"]*:)[^\s/"]*@#$1***@#gi;
    s#"($n)"(\s*:\s*)"(?:[^"\\]|\\.)*"#lc($1) eq "source_key" ? $& : "\"$1\"$2\"***\""#ge;
    s#(?<![\w"])($n)(\s*[=:]\s*)((?:Bearer|Basic)\s+[^\s&;,}"\x27]+|"(?:[^"\\]|\\.)*"|\x27[^\x27]*\x27|[^\s&;,}"\x27]+)#lc($1) eq "source_key" ? $& : $1 . $2 . (substr($3, 0, 1) eq "\"" ? "\"***\"" : substr($3, 0, 1) eq "\x27" ? "\x27***\x27" : "***")#ge;
    s#\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+#$1 ***#g;
  '
}

pasada() {
  timeout -k "$BOB_PASADA_GRACIA" "$BOB_PASADA_MAX" docker compose -p "$BOB_PROYECTO" -f "$BOB_COMPOSE" --env-file "$BOB_ENV" \
    --profile feeder run --rm -T --name bob-feeder bob-feeder 2>&1 | tachar
  local rc=${PIPESTATUS[0]}
  case "$rc" in
    124) echo "{\"event\":\"pasada_cortada\",\"segundos\":$BOB_PASADA_MAX}" ;;
    # SIGKILL: el núcleo por memoria (OOM, el techo del compose) o timeout cuando la pasada no paró con TERM.
    137) echo "{\"event\":\"pasada_matada\",\"code\":137,\"message\":\"SIGKILL: sin memoria (OOM) o no paró tras el tiempo\"}" ;;
  esac
  case "$rc" in 124|137) docker rm -f bob-feeder >/dev/null 2>&1 ;; esac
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
{ : >> "$CASA/.bob-feeder.lock"; } 2>/dev/null || { echo "no pude abrir el cerrojo $CASA/.bob-feeder.lock: esta pasada no empieza"; exit 1; }
exec 9>> "$CASA/.bob-feeder.lock"
flock -n 9 || { echo "otra pasada del feeder sigue: esta no empieza"; exit 0; }
pasada; RC=$?
echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ) salida $RC"
exit "$RC"
