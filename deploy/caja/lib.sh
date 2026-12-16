# shellcheck shell=bash
# Lo que comparten deploy.sh y rollback.sh. No se corre solo.
#
# Las rutas, el comprobador de atestaciones y sus firmantes son fijos en una caja (fijos.sh).
# Lo único que se ajusta desde el entorno es cuánto se espera: BOB_ESPERA_SALUD (segundos, 180).

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
FIJOS_NO=no-empieza
# shellcheck source=deploy/caja/fijos.sh
. "$AQUI/fijos.sh"
BOB_AISLAMIENTO=$AQUI/comprobar-aislamiento.sh

say() { printf '%s\n' "$*" >&2; }
no_empieza() { echo "no-empieza: $1"; exit 2; }

BOB_ESPERA_SALUD=${BOB_ESPERA_SALUD:-180}
# Sin ceros delante: «08» pasaría un ^[0-9]+$ y luego $(( )) lo leería como octal y abortaría a mitad del cambio.
[[ "$BOB_ESPERA_SALUD" =~ ^[1-9][0-9]{0,4}$ ]] || no_empieza "BOB_ESPERA_SALUD tiene que ser un número de segundos («$BOB_ESPERA_SALUD»)"
# En una caja corre como root: la carpeta de entrega, los secretos y .env son de root. Solo el banco corre sin serlo.
[ "$(id -u)" = 0 ] || bob_banco || no_empieza "hay que correrlo como root"

# Componente: web o feeder. Fija el contenedor, el servicio, las claves de .env y la etiqueta que puede traer su tar.
componente() {
  case "$1" in
    web)    SERVICIO=bob-web;    CLAVE=BOB_WEB;    PERFIL=() ;;
    feeder) SERVICIO=bob-feeder; CLAVE=BOB_FEEDER; PERFIL=(--profile feeder) ;;
    *) no_empieza "componente desconocido «$1» (web o feeder)" ;;
  esac
}

# Los secretos que el componente necesita. Que no sobre nada y que cada uno esté bien lo mira comprobar_raiz_y_secretos.
exigir_secretos() {
  local s
  for s in app.env $( [ "$SERVICIO" = bob-feeder ] && echo feeder.env ); do
    [ -f "$BOB_RAIZ/secrets/$s" ] || no_empieza "falta $BOB_RAIZ/secrets/$s (generar-secretos-bob.sh, de Bzzz)"
  done
  [ "$SERVICIO" = bob-feeder ] || return 0
  for s in $VECINOS_FICHEROS; do
    [ -f "$BOB_RAIZ/secrets/vecinos/$s" ] \
      || no_empieza "falta $BOB_RAIZ/secrets/vecinos/$s (cert-vecina.sh de Bzzz, y el chown -R 65534 que imprime)"
  done
}

# El tenant propio de la caja (BOB_VECINOS_TENANT) y el host de la base (BOB_DB_HOST), de config/caja.env. El feeder no arranca sin él (sale con código 2)
# y es lo que deja fuera de las proyecciones el evento de otro tenant. Solo `--feeder` lo llama: bob-web no lo usa. Se
# exporta para que lo tome la interpolación del compose; con «:-» en el compose, parar o leer el compose sin él no falla.
tenant_del_feeder() {
  local t; t=$(clave_de BOB_VECINOS_TENANT "$BOB_RAIZ/config/caja.env")
  [[ "$t" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$ ]] \
    || no_empieza "falta BOB_VECINOS_TENANT en $BOB_RAIZ/config/caja.env (el bzzz.tenant de esta caja, letras, cifras, «.», «_» o «-»)"
  export BOB_VECINOS_TENANT=$t
  # El host de la base del feeder es el de bob-web: BOB_DB_HOST de la misma caja.env (BOb-engine#76).
  local h; h=$(clave_de BOB_DB_HOST "$BOB_RAIZ/config/caja.env")
  [[ "$h" =~ ^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$ ]] \
    || no_empieza "falta BOB_DB_HOST en $BOB_RAIZ/config/caja.env (el host de la base, el mismo que usa bob-web)"
  export BOB_FEEDER_DB_HOST=$h
}

compose() { docker compose -p "$BOB_PROYECTO" -f "$BOB_COMPOSE" --env-file "$BOB_ENV" "${PERFIL[@]}" "$@"; }

# Lee una clave de un fichero KEY=VALUE (la última gana). Sin eval: no son guiones.
clave_de() { [ -f "$2" ] && sed -n "s/^$1=//p" "$2" | tail -1; }
leer() { clave_de "$1" "$BOB_ENV"; }

# Escribe claves en .env de una vez, con un fichero nuevo y mv: o queda el viejo o el nuevo.
escribir() {
  local tmp; tmp=$(mktemp "$BOB_ENV.XXXXXX")
  [ -f "$BOB_ENV" ] && cat "$BOB_ENV" > "$tmp"
  while [ "$#" -ge 2 ]; do
    local k=$1 v=$2; shift 2
    grep -v "^$k=" "$tmp" > "$tmp.b" || true; mv "$tmp.b" "$tmp"
    [ -n "$v" ] && printf '%s=%s\n' "$k" "$v" >> "$tmp"
  done
  chmod 644 "$tmp"; mv "$tmp" "$BOB_ENV"
}

es_id() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }

# Lee un tar de `docker save` SIN cargarlo y, si es aceptable, imprime «<config> <objetivo>»:
#   config    sha256 de la configuración de su única imagen. Es LA identidad de la imagen: lo que firma la atestación,
#             igual en cualquier almacén de docker.
#   objetivo  el digest al que apunta index.json, que es el .Id que le da docker con el almacén de containerd (con
#             overlay2, .Id es la config). Si el tar no trae index.json, la config.
# Se niega si trae más de una imagen o si nombra algo que no sea <servicio>:<12 hex>, la etiqueta que pone
# construir-imagen-bob.sh: un tar así podría mover, al cargarlo, una etiqueta que la caja usa sin digest
# (bzzz-conector:local…), aunque su atestación no case después.
id_del_tar() {
  python3 -I - "$1" "$SERVICIO" <<'PY'
import hashlib, json, re, sys, tarfile
ruta, servicio = sys.argv[1:3]
def no(m): print(m); sys.exit(1)
nombre = re.compile(rf"^(docker\.io/library/)?{re.escape(servicio)}:[0-9a-f]{{12}}$")
try:
    t = tarfile.open(ruta)
    leer = lambda n: t.extractfile(t.getmember(n)).read()
    man = json.loads(leer("manifest.json"))
except Exception as e:
    no(f"no es un tar de docker save legible ({e.__class__.__name__})")
if not isinstance(man, list) or len(man) != 1:
    no(f"trae {len(man) if isinstance(man, list) else '?'} imágenes; tiene que traer una")
m = man[0]
cfg = m.get("Config", "")
hexd = re.search(r"([0-9a-f]{64})(\.json)?$", cfg)
if not hexd:
    no("la configuración de la imagen no tiene nombre de digest")
try:
    real = hashlib.sha256(leer(cfg)).hexdigest()
except KeyError:
    no("falta la configuración de la imagen en el tar")
if real != hexd.group(1):
    no("la configuración del tar no casa con su nombre")
malas = [x for x in (m.get("RepoTags") or []) if not nombre.match(x)]
try:
    repos = json.loads(leer("repositories"))
except KeyError:
    repos = {}
malas += [f"{r}:{tg}" for r, tags in repos.items() for tg in tags if not nombre.match(f"{r}:{tg}")]
try:
    idx = json.loads(leer("index.json"))
except KeyError:
    idx = {"manifests": []}
if len(idx.get("manifests", [])) > 1:
    no(f"index.json trae {len(idx['manifests'])} imágenes; tiene que traer una")
for d in idx.get("manifests", []):
    an = d.get("annotations") or {}
    n = an.get("io.containerd.image.name")
    if n and not nombre.match(n):
        malas.append(n)
    # org.opencontainers.image.ref.name: la etiqueta sola («<12 hex>») o el nombre entero.
    rn = an.get("org.opencontainers.image.ref.name")
    if rn and not (re.fullmatch(r"[0-9a-f]{12}", rn) or nombre.match(rn)):
        malas.append(rn)
    # index.json apunta a un manifiesto o a un índice (multiplataforma, o con atestaciones de buildx). De un índice
    # se sigue el único manifiesto linux/amd64. Cada blob tiene que casar con su digest.
    # Se despacha por mediaType: el del descriptor y el del blob tienen que coincidir, y un blob que es a la vez
    # índice y manifiesto (híbrido) se rechaza.
    INDICES = {"application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json"}
    MANIFIESTOS = {"application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"}
    def blob(desc):
        dg = desc.get("digest", "")
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", dg):
            no(f"un descriptor apunta a «{dg}», que no es un sha256")
        try:
            b = leer("blobs/sha256/" + dg.split(":", 1)[1])
        except KeyError:
            no(f"index.json apunta a {dg}, que no está en el tar")
        if "sha256:" + hashlib.sha256(b).hexdigest() != dg:
            no(f"el blob {dg} no casa con su digest")
        j = json.loads(b)
        # El descriptor tiene que decir qué es (OCI lo exige); el blob puede no repetirlo, pero si lo dice, lo mismo.
        mt = desc.get("mediaType")
        if not mt:
            no(f"el descriptor de {dg} no dice su mediaType")
        if "mediaType" in j and j["mediaType"] != mt:
            no(f"el blob {dg} dice ser {j['mediaType']} y su descriptor {mt}")
        if mt in INDICES and "manifests" in j and "config" not in j and "layers" not in j:
            return "indice", j
        if mt in MANIFIESTOS and "config" in j and "manifests" not in j:
            return "manifiesto", j
        no(f"el blob {dg} no es ni un índice ni un manifiesto limpio ({mt})")
    tipo, mf = blob(d)
    if tipo == "indice":
        amd = [x for x in mf["manifests"] if (x.get("platform") or {}).get("os") == "linux"
               and (x.get("platform") or {}).get("architecture") == "amd64"]
        if len(amd) != 1:
            no(f"el índice trae {len(amd)} manifiestos linux/amd64; tiene que traer uno")
        tipo, mf = blob(amd[0])
        if tipo != "manifiesto":
            no("el linux/amd64 del índice no es un manifiesto")
    if mf.get("config", {}).get("digest") != "sha256:" + real:
        no("index.json apunta a otra configuración que manifest.json")
if malas:
    no("nombra etiquetas que no son de " + servicio + ": " + ", ".join(sorted(set(malas))))
objetivo = idx["manifests"][0]["digest"] if idx.get("manifests") else "sha256:" + real
if not re.fullmatch(r"sha256:[0-9a-f]{64}", objetivo):
    no("index.json apunta a un digest que no es sha256")
print("sha256:" + real, objetivo)
PY
}

# Carpeta de root bajo /opt/bob donde deploy.sh copia lo que recibe antes de mirarlo: lo que se comprueba es lo que
# se carga, aunque alguien cambie el fichero de origen entre medias.
carpeta_privada() {
  local d=$BOB_RAIZ/entrega
  [ ! -L "$d" ] || { say "  $d es un enlace"; return 1; }
  mkdir -p "$d" || return 1
  [ -O "$d" ] && [ ! -L "$d" ] || { say "  $d no es de $(id -un) o es un enlace"; return 1; }
  chmod 700 "$d" || return 1
  mktemp -d "$d/XXXXXX"
}

# La referencia local de una imagen ya cargada: el .Id que le da docker, que es la config (overlay2) o el objetivo
# (containerd). Imprime el que exista con ese mismo .Id; falla si no está ninguno.
ref_cargada() {
  local c
  for c in "$@"; do
    [ "$(docker image inspect -f '{{.Id}}' "$c" 2>/dev/null)" = "$c" ] && { echo "$c"; return 0; }
  done
  return 1
}

# La config (la identidad atestada) de una imagen en el disco, por su referencia local. La saca
# scripts/id-de-imagen.sh de Bzzz (#454), el mismo que usa el comprobador: con overlay2 es .Id; con containerd lee
# la configuración de `docker save` (con --platform si docker lo admite). rc 1: docker no conoce la imagen; rc 2: no
# se pudo medir. Imprime solo un id válido.
config_de() {
  local out rc
  out=$(bash "$(dirname "$BOB_COMPROBAR_ATESTACION")/id-de-imagen.sh" "$1" 2>/dev/null); rc=$?
  [ "$rc" = 0 ] && es_id "$out" && { echo "$out"; return 0; }
  say "  id-de-imagen.sh $1: rc $rc ${out:0:120}"
  [ "$rc" = 0 ] && return 2 || return "$rc"
}

sha256_de() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

# La atestación de una imagen: <fichero> y <fichero>.sig, comprobados con el guion de Bzzz (#407, #454). Ese guion
# necesita a su lado scripts/id-de-imagen.sh (llegan juntos a /opt/bzzz/scripts por rsync) y recibe el servicio.
# Imprime su línea; devuelve su rc (0 atestada, 1 no, 2 no medible).
atestar() {
  local at=$1 id=$2
  [ -n "$at" ] && [ -f "$at" ] || { echo "no-atestada: no hay atestación guardada (${at:-ninguna})"; return 1; }
  [ -x "$BOB_COMPROBAR_ATESTACION" ] || { echo "no-medible: no encuentro $BOB_COMPROBAR_ATESTACION"; return 2; }
  # La atestación nombra el servicio (construir-imagen-bob.sh lo firma): una imagen de bob-web no se pone como feeder.
  local s; s=$(clave_de servicio "$at")
  [ "$s" = "$SERVICIO" ] || { echo "no-atestada: la atestación es del servicio «${s:-ninguno}», no de $SERVICIO"; return 1; }
  [ -r "$(dirname "$BOB_COMPROBAR_ATESTACION")/id-de-imagen.sh" ] \
    || { echo "no-medible: falta id-de-imagen.sh junto a $BOB_COMPROBAR_ATESTACION"; return 2; }
  "$BOB_COMPROBAR_ATESTACION" "$at" "$BOB_FIRMANTES" "$id" "$SERVICIO"
}

# Espera a que el contenedor del servicio corra la imagen pedida y esté sano.
esperar_salud() {
  local id=$1 fin=$(( $(date +%s) + BOB_ESPERA_SALUD )) img est
  while [ "$(date +%s)" -lt "$fin" ]; do
    img=$(docker inspect -f '{{.Image}}' "$SERVICIO" 2>/dev/null || true)
    est=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$SERVICIO" 2>/dev/null || true)
    if [ "$img" = "$id" ]; then
      case "$est" in
        healthy) return 0 ;;
        unhealthy|exited|dead) say "  $SERVICIO: $est"; return 1 ;;
      esac
    fi
    sleep 3
  done
  say "  $SERVICIO: no quedó sano en ${BOB_ESPERA_SALUD}s (estado «${est:-sin contenedor}»)"
  return 1
}

# Por Traefik de la caja, obligatorio para bob-web: https://<BOB_HOST>/api/health sin sesión, por el 443 del propio
# servidor. Tiene que contestar la PUERTA (redirige o niega): eso prueba que el router existe (Traefik no enruta a
# un contenedor que no está sano) y que puerta-apps@file va delante. Un 200 es un fallo de seguridad (rc 3): la
# puerta no está, y se trata como el aislamiento roto.
# Se fija al empezar (no a mitad del cambio): en una caja no se puede apuntar a otro sitio desde el entorno.
fijar_url_salud() {
  local host; host=$(leer BOB_HOST)
  [ -n "$host" ] || no_empieza "no hay BOB_HOST en $BOB_ENV"
  fijo BOB_URL_SALUD "https://$host/api/health"
  fijo BOB_URL_SALUD_RESOLVER "$host:443:127.0.0.1"
}
salud_por_traefik() {
  [ "$SERVICIO" = bob-web ] || return 0
  local c i
  for i in $(seq 1 15); do
    c=$(curl -sk -o /dev/null -m 5 -w '%{http_code}' --resolve "$BOB_URL_SALUD_RESOLVER" "$BOB_URL_SALUD" || true)
    case "$c" in
      302|303|307|401) say "  por Traefik: $c (contesta la puerta)"; return 0 ;;
      200) say "  por Traefik: 200 sin sesión: puerta-apps@file NO está delante de $SERVICIO"; return 3 ;;
    esac
    sleep 2
  done
  say "  por Traefik: $c en $BOB_URL_SALUD (se esperaba la puerta: 302, 303, 307 o 401)"
  return 1
}

# Para todo lo de BOb. Lo que se usa cuando el aislamiento falla: un fallo de seguridad no se queda sirviendo.
# Para por id todo lo que descubre comprobar-aislamiento.sh (nombre bob-*, proyecto de compose bob o etiqueta
# bob.vecina), no solo los servicios del compose: un bob-intruso también se para.
# Después de parar, se vuelve a descubrir: si algo sigue en marcha (o docker no contesta), rc 2 y PARAR_RESTOS dice
# qué. Quien llama no puede decir «todo parado» sin un 0 de aquí.
bob_en_marcha() {
  { docker ps -q --no-trunc --filter 'name=^/bob-' &&
    docker ps -q --no-trunc --filter "label=com.docker.compose.project=$BOB_PROYECTO" &&
    docker ps -q --no-trunc --filter label=bob.vecina; } | sort -u
}
parar_todo() {
  say "  se para todo lo de BOb"
  PARAR_RESTOS=
  # Primero el crontab: si no, el feeder volvería solo en 15 minutos.
  quitar_cron || PARAR_RESTOS="la línea del feeder en el crontab de $BOB_CRON_USUARIO "
  docker compose -p "$BOB_PROYECTO" -f "$BOB_COMPOSE" --env-file "$BOB_ENV" --profile feeder stop >&2 || true
  local ids
  ids=$(bob_en_marcha 2>/dev/null) || true
  [ -z "$ids" ] || docker stop $ids >&2 || true
  if ! ids=$(bob_en_marcha 2>/dev/null); then
    PARAR_RESTOS="${PARAR_RESTOS}docker ps no contesta"; say "  no sé si quedó parado: $PARAR_RESTOS"; return 2
  fi
  if [ -n "$ids" ]; then
    local nombres; nombres=$(docker inspect -f '{{.Name}}' $ids 2>/dev/null | tr -d / | tr '\n' ' ')
    PARAR_RESTOS="${PARAR_RESTOS}${nombres:-$ids}"; say "  siguen en marcha: $PARAR_RESTOS"; return 2
  fi
  [ -z "$PARAR_RESTOS" ] || { say "  sigue: $PARAR_RESTOS"; return 2; }
  return 0
}
# La línea final de un fallo que para todo: dice si de verdad quedó parado.
fallo_y_parar() {
  if parar_todo; then echo "fallo: $1; todo lo de BOb queda parado"
  else echo "fallo: $1; NO se pudo parar todo lo de BOb (siguen: $PARAR_RESTOS): pararlo a mano"; fi
}

# /opt/bob y secrets/: de root y sin escritura para otros; en secrets/, cada entrada un fichero normal (sin enlaces
# ni directorios, salvo vecinos/, que mira comprobar_vecinos), 600 o 400, y del usuario que lo lee: migrador.env y evaluador.env de root y el resto de 65534 (bob-web y el feeder
# corren con ese usuario: un 600 de root no lo podrían leer). En el banco, del que lo corre.
# migrador.env no lo lee nada de este paquete: lo escribe el alta de Bzzz (generar-secretos-vecina.sh bob) y lo lee
# `firma-instalacion … resto` de BOb-engine (MIGRADOR_ENV, por defecto aquí). Ningún contenedor lo monta, y el
# chequeo de aislamiento falla si alguno lo hiciera (monta secretos de otro y MIGRADOR_CLAVE cae por el patrón).
# evaluador.env tampoco lo monta ningún contenedor: lo escribe `generar-secretos-bob.sh --evaluador` de Bzzz y lo lee
# systemd como root (LoadCredential de bob-evaluar.service). Uno del usuario de los contenedores no se acepta.
modo_de() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
dueno_de() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }
enlaces_de() { stat -c %h "$1" 2>/dev/null || stat -f %l "$1"; }

# secrets/vecinos/: el certificado de vecina del feeder para bzzz-vecinos, tal como lo deja `cert-vecina.sh --emitir
# bob` (o --desde-csr) de Bzzz, después del `chown -R 65534` que ese guion imprime. Es el ÚNICO directorio que se
# acepta en secrets/, y solo con este nombre. Dentro, solo estos tres nombres, cada uno un fichero normal (ni enlace,
# ni directorio, ni un segundo nombre de otro fichero), del usuario de los contenedores:
#   cliente.key  600 o 400
#   cliente.crt  644, 444, 600 o 400 (cert-vecina.sh los deja a 644: son públicos; el directorio, a 700, los guarda)
#   ca.crt       lo mismo
# El directorio, del usuario de los contenedores y a 700 o 500. Puede faltar alguno (con --desde-csr la llave no la
# deja el guion): eso lo pide exigir_secretos solo para el feeder. El feeder monta los tres ficheros sueltos, nunca el
# directorio (comprobar-aislamiento.sh falla con un directorio montado).
VECINOS_FICHEROS="cliente.crt cliente.key ca.crt"
comprobar_vecinos() {
  local d=$1 app=$2 f n m u e
  u=$(dueno_de "$d"); [ "$u" = "$app" ] \
    || no_empieza "secrets/vecinos es del uid $u: tiene que ser del $app (el chown -R que imprime cert-vecina.sh)"
  m=$(modo_de "$d"); [ "$m" = 700 ] || [ "$m" = 500 ] || no_empieza "secrets/vecinos tiene permisos $m: tiene que ser 700"
  while IFS= read -r -d '' f; do
    n=$(basename "$f")
    case " $VECINOS_FICHEROS " in
      *" $n "*) ;;
      *) no_empieza "secrets/vecinos/$n no se espera: ahí solo van $VECINOS_FICHEROS (cert-vecina.sh)" ;;
    esac
    [ -f "$f" ] && [ ! -L "$f" ] || no_empieza "secrets/vecinos/$n no es un fichero normal (enlace o directorio)"
    e=$(enlaces_de "$f"); [ "$e" = 1 ] || no_empieza "secrets/vecinos/$n tiene $e enlaces: es otro fichero con otro nombre"
    u=$(dueno_de "$f"); [ "$u" = "$app" ] \
      || no_empieza "secrets/vecinos/$n es del uid $u: tiene que ser del $app (el usuario de los contenedores)"
    m=$(modo_de "$f")
    case "$n:$m" in
      cliente.key:600|cliente.key:400) ;;
      cliente.key:*) no_empieza "secrets/vecinos/$n tiene permisos $m: tiene que ser 600" ;;
      *:644|*:444|*:600|*:400) ;;
      *) no_empieza "secrets/vecinos/$n tiene permisos $m: tiene que ser 644 o 600" ;;
    esac
  done < <(find "$d" -mindepth 1 -maxdepth 1 -print0)
}
# comprobar_padres <dir> <tope> <uid>: cada directorio desde el padre de <dir> hasta <tope> (incluido) es de <uid>,
# no es un enlace y nadie más puede escribir en él. Quien pudiera escribir en /opt o en / podría cambiar /opt/bob.
# Imprime el primero que falla y devuelve 1.
comprobar_padres() {
  local d=$1 tope=$2 uid=$3 m
  while [ "$d" != "$tope" ] && [ "$d" != / ]; do
    d=$(dirname "$d")
    [ -d "$d" ] && [ ! -L "$d" ] || { echo "$d no es un directorio (o es un enlace)"; return 1; }
    [ "$(dueno_de "$d")" = "$uid" ] || { echo "$d no es del uid $uid (es del $(dueno_de "$d"))"; return 1; }
    m=$(modo_de "$d"); [ $(( 8#$m & 022 )) = 0 ] || { echo "$d tiene permisos $m: otros pueden escribir"; return 1; }
  done
}
comprobar_raiz_y_secretos() {
  local raiz=$BOB_RAIZ d f n m u root=0 app=65534 malo
  bob_banco && { root=$(id -u); app=$(id -u); }
  # En una caja, la cadena entera hasta / (/opt y /). En el banco la raíz cuelga de la carpeta temporal del sistema,
  # que no es suya: esa cadena no se mira (comprobar_padres tiene su propio caso de banco).
  if ! bob_banco; then malo=$(comprobar_padres "$raiz" / 0) || no_empieza "$malo"; fi
  for d in "$raiz" "$raiz/secrets"; do
    [ -d "$d" ] && [ ! -L "$d" ] || no_empieza "$d no es un directorio (o es un enlace)"
    [ "$(dueno_de "$d")" = "$root" ] || no_empieza "$d no es de root (uid $(dueno_de "$d"))"
    m=$(modo_de "$d"); [ $(( 8#$m & 022 )) = 0 ] || no_empieza "$d tiene permisos $m: otros pueden escribir"
  done
  # Se descubre con find, no con un glob: «*» y «.[!.]*» no ven, por ejemplo, «..x».
  while IFS= read -r -d '' f; do
    n=$(basename "$f")
    if [ "$n" = vecinos ] && [ -d "$f" ] && [ ! -L "$f" ]; then comprobar_vecinos "$f" "$app"; continue; fi
    [ -f "$f" ] && [ ! -L "$f" ] || no_empieza "secrets/$n no es un fichero normal (enlace o directorio)"
    m=$(modo_de "$f"); [ "$m" = 600 ] || [ "$m" = 400 ] || no_empieza "secrets/$n tiene permisos $m: tiene que ser 600"
    u=$(dueno_de "$f")
    case "$n" in
      migrador.env|evaluador.env)
                    [ "$u" = "$root" ] || no_empieza "secrets/$n es del uid $u: tiene que ser de root" ;;
      *)            [ "$u" = "$app" ]  || no_empieza "secrets/$n es del uid $u: tiene que ser del $app (el usuario de los contenedores)" ;;
    esac
  done < <(find "$raiz/secrets" -mindepth 1 -maxdepth 1 -print0)
}

# Pone una imagen (ya atestada) en .env, levanta y comprueba.
#   0 sano y aislado · 1 no quedó sano (sigue levantado) · 3 aislamiento roto o sin puerta (TODO lo de BOb parado)
#   4 aislamiento roto o sin puerta y NO se pudo parar todo (PARAR_RESTOS dice qué sigue)
poner() {
  local id=$1 at=$2 ais rc
  [ "$SERVICIO" = bob-feeder ] && { poner_feeder "$id" "$at"; return; }
  escribir "${CLAVE}_IMAGEN" "$id" "${CLAVE}_ATESTACION" "$at"
  compose up -d --no-build --pull never "$SERVICIO" >&2 || { say "  compose up falló"; return 1; }
  esperar_salud "$id" || return 1
  salud_por_traefik; rc=$?
  [ "$rc" = 3 ] && { parar_todo || return 4; return 3; }
  [ "$rc" = 0 ] || return 1
  ais=$("$BOB_AISLAMIENTO"); rc=$?
  say "  aislamiento: $ais"
  [ "$rc" = 0 ] && return 0
  parar_todo || return 4
  return 3
}

# ============================================================================
# EL FEEDER EN EL CRONTAB (Henry, 2026-11-29: opción (a), cada 15 minutos, desde el crontab de bzzzops).
#
# El feeder hace una pasada y sale (BOb-engine feeder/main.mjs: 0 completó, 1 falló un paso, 2 configuración). No es
# un servicio que se queda en marcha, así que no se levanta con `up -d`. Cada pasada la hace pasada-feeder.sh, junto a
# este fichero: una vez desde deploy.sh y después cada 15 minutos desde cron. La línea de cron es UNA, con la marca al
# final, y deploy.sh la pone solo después de una pasada con código 0. Mientras no se sabe si la pasada sale bien, no
# hay línea: poner_feeder la quita antes de empezar, y parar_todo y `rollback.sh --feeder` también.
#
# Ni la línea ni pasada-feeder.sh leen app.env ni ningún secreto: solo llaman a `docker compose run` (pasada-feeder.sh
# explica por qué, y responde a la objeción de P5 del 19 nov a un temporizador del host).
#
# EL CERROJO (flock, en la casa de bzzzops): cron lo pide con -n (si la pasada anterior sigue, esta no empieza).
# deploy.sh lo coge ANTES de tocar el contenedor (rm y create) y lo suelta al final, y espera hasta BOB_ESPERA_CERROJO
# segundos, nunca menos de BOB_PASADA_MAX + BOB_PASADA_GRACIA + BOB_PASADA_MARGEN (660). Sin cerrojo no toca nada y
# devuelve 5 (MOTIVO_CERROJO dice por qué): deploy.sh y rollback.sh no vuelven a la imagen anterior por eso.
# ============================================================================
CRON_MARCA='# bob-feeder, de Bob-New deploy/caja'
for v in BOB_PASADA_MAX BOB_PASADA_GRACIA BOB_PASADA_MARGEN; do
  [[ "${!v}" =~ ^[1-9][0-9]{0,4}$ ]] || no_empieza "$v tiene que ser un número de segundos («${!v}»)"
done
# Nunca menos de lo que puede durar una pasada: si no, deploy.sh se rendiría con una pasada de cron que va a acabar.
ESPERA_MINIMA=$((BOB_PASADA_MAX + BOB_PASADA_GRACIA + BOB_PASADA_MARGEN))
BOB_ESPERA_CERROJO=${BOB_ESPERA_CERROJO:-$ESPERA_MINIMA}
[[ "$BOB_ESPERA_CERROJO" =~ ^[1-9][0-9]{0,4}$ ]] || no_empieza "BOB_ESPERA_CERROJO tiene que ser un número de segundos («$BOB_ESPERA_CERROJO»)"
if [ "$BOB_ESPERA_CERROJO" -lt "$ESPERA_MINIMA" ]; then
  say "BOB_ESPERA_CERROJO=$BOB_ESPERA_CERROJO es menos de lo que puede durar una pasada: se espera ${ESPERA_MINIMA}s"
  BOB_ESPERA_CERROJO=$ESPERA_MINIMA
fi
PASADA=$AQUI/pasada-feeder.sh

# Lo que el feeder necesita en la caja para quedar en el crontab. Solo `--feeder` lo pide.
exigir_cron() {
  local c m
  for c in flock timeout "$BOB_CRONTAB"; do command -v "$c" >/dev/null || no_empieza "falta $c (el feeder va en el crontab de $BOB_CRON_USUARIO)"; done
  if [ "$(id -un)" != "$BOB_CRON_USUARIO" ]; then
    command -v runuser >/dev/null || no_empieza "falta runuser (la pasada de deploy.sh corre como $BOB_CRON_USUARIO)"
  fi
  casa_de_cron >/dev/null || no_empieza "no encuentro la casa de $BOB_CRON_USUARIO, donde van el cerrojo y el registro del feeder"
  # La corre bzzzops desde cron: que nadie más que su dueño pueda cambiarla.
  [ -f "$PASADA" ] && [ ! -L "$PASADA" ] && [ -x "$PASADA" ] || no_empieza "falta $PASADA (o es un enlace, o no se ejecuta)"
  m=$(modo_de "$PASADA"); [ $(( 8#$m & 022 )) = 0 ] || no_empieza "$PASADA tiene permisos $m: otros pueden escribir"
  bob_banco || [ "$(dueno_de "$PASADA")" = 0 ] || no_empieza "$PASADA no es de root"
}

# La casa de bzzzops, de /etc/passwd. Solo el banco la cambia (BOB_CRON_CASA). Va escrita tal cual en la línea de cron:
# solo caracteres que ni sh ni cron leen de otra forma («%» es un salto de línea en un crontab).
casa_de_cron() {
  local c
  if bob_banco && [ -n "${BOB_CRON_CASA:-}" ]; then c=$BOB_CRON_CASA
  else c=$(getent passwd "$BOB_CRON_USUARIO" 2>/dev/null | cut -d: -f6); fi
  [[ "$c" =~ ^/[A-Za-z0-9._/-]+$ ]] && [ -d "$c" ] || { say "  no encuentro la casa de $BOB_CRON_USUARIO («${c:-nada}»)"; return 1; }
  printf '%s\n' "$c"
}

linea_cron() {
  [[ "$PASADA" =~ ^/[A-Za-z0-9._/-]+$ ]] || { say "  ruta que no va en una línea de cron: $PASADA"; return 1; }
  printf '*/15 * * * * PATH=%s %s %s\n' "$BOB_CRON_PATH" "$PASADA" "$CRON_MARCA"
}

# El crontab de bzzzops. «Está vacío» y «no pude leerlo» no son lo mismo: `crontab -l` sale con 1 en los dos casos, y
# solo los separa lo que dice por stderr (como verify-deployment.sh de Bzzz).
crontab_actual() {
  local e rc; e=$(mktemp)
  "$BOB_CRONTAB" -u "$BOB_CRON_USUARIO" -l 2>"$e"; rc=$?
  if [ "$rc" != 0 ] && ! grep -qi 'no crontab for' "$e"; then
    say "  no pude leer el crontab de $BOB_CRON_USUARIO: $(head -c 160 "$e")"; rm -f "$e"; return 1
  fi
  rm -f "$e"
}

# Escribe el crontab (stdin) y lo vuelve a leer: se mira el efecto, no que el comando saliera con 0.
escribir_crontab() {
  local nuevo; nuevo=$(cat)
  printf '%s\n' "$nuevo" | "$BOB_CRONTAB" -u "$BOB_CRON_USUARIO" - >&2 || { say "  crontab - falló"; return 1; }
  [ "$(crontab_actual)" = "$nuevo" ] || { say "  el crontab de $BOB_CRON_USUARIO no quedó como se escribió"; return 1; }
}

quitar_cron() {
  local t; t=$(crontab_actual) || return 1
  printf '%s\n' "$t" | grep -qF "$CRON_MARCA" || return 0
  printf '%s\n' "$t" | grep -vF "$CRON_MARCA" | escribir_crontab
}

instalar_cron() {
  local t l; t=$(crontab_actual) && l=$(linea_cron) || return 1
  { [ -z "$t" ] || printf '%s\n' "$t" | grep -vF "$CRON_MARCA"; printf '%s\n' "$l"; } | escribir_crontab || return 1
  say "  en el crontab de $BOB_CRON_USUARIO: $l"
}

estado_cron() {
  local t; t=$(crontab_actual 2>/dev/null) || { echo "el crontab de $BOB_CRON_USUARIO no se pudo leer"; return; }
  if printf '%s\n' "$t" | grep -qF "$CRON_MARCA"; then echo "la línea del feeder sigue en el crontab de $BOB_CRON_USUARIO"
  else echo "sin línea del feeder en el crontab de $BOB_CRON_USUARIO"; fi
}

# Un fallo que no es de seguridad. bob-web: no quedó sano, se para todo (como siempre). El feeder: una pasada que no
# sale con 0 (bzzz-vecinos caído, la base, su configuración) no es razón para parar bob-web. Se dice y se deja así: sin
# línea en el crontab, porque solo una pasada con 0 la pone, y deploy.sh otra vez la vuelve a probar.
fallo_sin_sanar() {
  [ "$SERVICIO" = bob-feeder ] || { fallo_y_parar "$1"; return; }
  echo "fallo: $1; bob-web no se toca; $(estado_cron)"
}

# Lo corre como bzzzops y con el entorno de cron (env -i): si la pasada de aquí sale bien, la de cron también.
como_cron() {
  local banco=()
  bob_banco && banco=(BOB_BANCO=1 "BOB_BANCO_MARCA=$BOB_BANCO_MARCA" "BOB_RAIZ=$BOB_RAIZ"
    "BOB_PASADA_MAX=$BOB_PASADA_MAX" "BOB_PASADA_GRACIA=$BOB_PASADA_GRACIA" "BOB_PASADA_MARGEN=$BOB_PASADA_MARGEN")
  if [ "$(id -un)" = "$BOB_CRON_USUARIO" ]; then env -i HOME="$CASA_CRON" PATH="$BOB_CRON_PATH" "${banco[@]}" "$@"
  else runuser -u "$BOB_CRON_USUARIO" -- env -i HOME="$CASA_CRON" PATH="$BOB_CRON_PATH" "${banco[@]}" "$@"; fi
}

# Pone una imagen (ya atestada) del feeder, con el cerrojo de las pasadas cogido de principio a fin. Los códigos, los
# de poner, y 5: sin cerrojo, no se tocó nada (MOTIVO_CERROJO).
poner_feeder() {
  local rc cerrojo
  MOTIVO_CERROJO=
  CASA_CRON=$(casa_de_cron) || return 1
  cerrojo=$CASA_CRON/.bob-feeder.lock
  # Se prueba antes: un `exec 9>>` que falla puede terminar el guion sin decir nada.
  if ! { : >> "$cerrojo"; } 2>/dev/null; then
    MOTIVO_CERROJO="no pude abrir el cerrojo $cerrojo"; say "  $MOTIVO_CERROJO"; return 5
  fi
  exec 9>>"$cerrojo"
  # De bzzzops: si lo crea root, cron no lo podría abrir.
  chown "$BOB_CRON_USUARIO" "$cerrojo" 2>/dev/null || true
  say "  esperando el cerrojo de las pasadas (hasta ${BOB_ESPERA_CERROJO}s)"
  if ! flock -w "$BOB_ESPERA_CERROJO" 9; then
    exec 9>&-
    MOTIVO_CERROJO="una pasada del feeder sigue después de ${BOB_ESPERA_CERROJO}s"
    say "  $MOTIVO_CERROJO: no se toca nada"; return 5
  fi
  poner_feeder_con_cerrojo "$@"; rc=$?
  exec 9>&-
  return "$rc"
}

poner_feeder_con_cerrojo() {
  local id=$1 at=$2 ais rc
  quitar_cron || return 1
  # Lo que cron necesita para interpolar el compose va en .env: cron no tiene el entorno de deploy.sh.
  escribir "${CLAVE}_IMAGEN" "$id" "${CLAVE}_ATESTACION" "$at" \
    BOB_VECINOS_TENANT "${BOB_VECINOS_TENANT:-}" BOB_FEEDER_DB_HOST "${BOB_FEEDER_DB_HOST:-}"
  # El contenedor, creado y sin arrancar, pasa por el aislamiento (que mira también los parados), y después se borra:
  # la pasada es `run --rm`, la misma definición del compose.
  compose rm -fs "$SERVICIO" >&2 || true
  compose create --no-build --pull never "$SERVICIO" >&2 || { say "  compose create falló"; return 1; }
  ais=$("$BOB_AISLAMIENTO"); rc=$?
  say "  aislamiento: $ais"
  compose rm -f "$SERVICIO" >&2 || true
  [ "$rc" = 0 ] || { parar_todo || return 4; return 3; }
  say "  una pasada: $PASADA --con-cerrojo"
  como_cron "$PASADA" --con-cerrojo >&2; rc=$?
  [ "$rc" = 0 ] || { say "  $SERVICIO: la pasada salió con $rc (sin línea en el crontab)"; return 1; }
  instalar_cron
}

# config/caja.env lo pasa compose por env_file a bob-web y al feeder, y lo lee el cliente de compose que corre bzzzops
# desde cron. Solo configuración: las claves que documenta el runbook y ningún valor con forma de secreto.
CAJA_ENV_CLAVES=" BOB_ORG_ID BOB_GOTRUE_URL BOB_DB_HOST BOB_PORTAL_URL BOB_DB_PORT BOB_DB_NAME BOB_PROXY_HOPS BOB_VECINOS_TENANT BOB_TIMEZONE "
comprobar_caja_env() {
  local f=$BOB_RAIZ/config/caja.env l k v n=0
  [ -f "$f" ] || no_empieza "no está $f"
  while IFS= read -r l || [ -n "$l" ]; do
    n=$((n + 1))
    [[ "$l" =~ ^[[:space:]]*(#.*)?$ ]] && continue
    [[ "$l" =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]] || no_empieza "$f:$n no es CLAVE=valor"
    k=${BASH_REMATCH[1]}; v=${BASH_REMATCH[2]}
    [[ "$CAJA_ENV_CLAVES" == *" $k "* ]] || no_empieza "$f:$n: $k no es configuración de la caja (solo:$CAJA_ENV_CLAVES); un secreto va en secrets/"
    [[ "$v" =~ ://[^/@[:space:]]*:[^@[:space:]]*@ ]] && no_empieza "$f:$n: $k lleva una URL con contraseña"
    [[ "$v" =~ [?\&\;]([A-Za-z_]*([Pp][Aa][Ss][Ss]|[Tt][Oo][Kk][Ee][Nn]|[Ss][Ee][Cc][Rr][Ee][Tt]|[Cc][Ll][Aa][Vv][Ee]|[Kk][Ee][Yy]))[A-Za-z_]*= ]] \
      && no_empieza "$f:$n: $k lleva una contraseña o un token en un parámetro"
    [[ "$v" =~ eyJ[A-Za-z0-9_-]{6,} ]] && no_empieza "$f:$n: $k lleva algo con forma de JWT"
  done < "$f"
  return 0
}
