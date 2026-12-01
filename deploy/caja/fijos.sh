# shellcheck shell=bash
# Lo que en una caja es fijo (Bzzz D77). Lo cargan deploy.sh, rollback.sh y comprobar-aislamiento.sh.
#
# Ninguno de estos valores sale del entorno en una caja: si alguno viene puesto con otro valor, el guion no
# empieza. Solo el banco local puede cambiarlos, y solo si se cumplen las tres cosas:
#   - BOB_BANCO=1;
#   - la máquina NO tiene /opt/bzzz (un BOB_BANCO=1 olvidado en una caja no apaga nada);
#   - BOB_BANCO_MARCA apunta a la marca que crea banco.sh: un fichero normal (no un enlace), de quien corre esto,
#     fuera de /opt, cuya única línea es «banco-bobcaja <la carpeta del banco>» y que está en esa carpeta.
#
# Uso: FIJOS_NO=«prefijo de la línea de salida con rc 2» y después `. fijos.sh`.

bob_banco() {
  local m=${BOB_BANCO_MARCA:-}
  [ "${BOB_BANCO:-}" = 1 ] && [ ! -e /opt/bzzz ] && [ ! -L /opt/bzzz ] || return 1
  [ -n "$m" ] && [ -f "$m" ] && [ ! -L "$m" ] && [ -O "$m" ] || return 1
  case "$m" in /opt/*) return 1 ;; esac
  [ "$(cat "$m")" = "banco-bobcaja $(dirname "$m")" ]
}

# fijo NOMBRE VALOR_DE_CAJA
fijo() {
  local n=$1 v=$2
  if [ -n "${!n+x}" ] && [ "${!n}" != "$v" ]; then
    bob_banco || { echo "${FIJOS_NO:-no-empieza}: $n viene del entorno con otro valor; en una caja es fijo ($v)"; exit 2; }
  else
    printf -v "$n" '%s' "$v"
  fi
  export "${n?}"
}

fijo BOB_RAIZ /opt/bob
fijo BOB_COMPROBAR_ATESTACION /opt/bzzz/scripts/comprobar-atestacion-bob.sh
fijo BOB_FIRMANTES /opt/bzzz/config/bob/firmantes_imagen
# El feeder lo corre el crontab de bzzzops (el operador de la caja, dueño de /opt/bzzz, en cuyo crontab pone Bzzz sus
# propias tareas: scripts/bootstrap.sh), con el PATH de cron y con el crontab de la caja. Henry, 2026-11-29.
fijo BOB_CRON_USUARIO bzzzops
fijo BOB_CRONTAB crontab
fijo BOB_CRON_PATH /usr/bin:/bin
# Lo que puede durar una pasada: timeout la corta a los BOB_PASADA_MAX segundos (menos que los 15 minutos de cron) y la
# mata BOB_PASADA_GRACIA segundos después si no para. deploy.sh espera el cerrojo al menos eso más BOB_PASADA_MARGEN.
fijo BOB_PASADA_MAX 600
fijo BOB_PASADA_GRACIA 30
fijo BOB_PASADA_MARGEN 30
BOB_COMPOSE=$BOB_RAIZ/compose.yml
BOB_ENV=$BOB_RAIZ/.env
BOB_PROYECTO=bob
export BOB_COMPOSE BOB_ENV BOB_PROYECTO

# Las redes y lo que cada servicio puede tocar: de D77 (insumos §2.2 y §5), no de /opt/bob/compose.yml, que es lo
# que se protege. El banco crea redes con estos mismos nombres.
BOB_RED_VECINA=bzzz-vecina-bob
BOB_RED_ENTRADA=bzzz-edge
