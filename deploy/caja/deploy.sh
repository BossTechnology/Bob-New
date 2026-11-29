#!/usr/bin/env bash
# Despliega una imagen de BOb al lado de la caja (Bzzz D77 §8). Lo corre Henry, a mano, en la caja.
# Runbook: docs/caja/instalar-y-volver-atras.md.
#
# USO
#   deploy.sh [--feeder] --imagen <bob-web-xxx.tar> --atestacion <bob-web-xxx.atestacion>
#
# NO MIGRA. Las migraciones de BOb van solo por la instalación firmada de BOb-engine (`firma-instalacion … resto`,
# docs/p5-application-layer.md): la aprobación firma el commit y los .sql que aplica. Este guion no toca la base.
#
# EN ESTE ORDEN, y se para en el primer paso que falla:
#   0. copia el tar y la atestación a una carpeta de root (/opt/bob/entrega): lo que se comprueba es lo que se carga;
#   1. lee esa copia SIN cargarla: una sola imagen, ninguna etiqueta que no sea <servicio>:<12 hex>, y su id (el
#      sha256 de su configuración, la identidad que firma la atestación en cualquier almacén de docker); el sha256
#      del tar tiene que ser el de la atestación;
#   2. comprueba la atestación firmada contra ese id con el guion de Bzzz (#407). Sin una que case, no carga nada;
#   3. carga la imagen (docker load) y busca su referencia local: con overlay2 es la config; con el almacén de
#      containerd, el digest al que apunta el index.json del tar. Esa referencia es la que corre y la que se guarda;
#   4. guarda la imagen que corre como anterior, pone la nueva y levanta;
#   5. comprueba: el contenedor sano, la puerta por Traefik (obligatoria para bob-web) y el aislamiento. El feeder
#      no se queda en marcha: se crea, pasa el aislamiento, corre una pasada (`docker compose run --rm`, como bzzzops)
#      que tiene que salir con 0 y solo entonces queda en el crontab de bzzzops, cada 15 minutos (lib.sh, poner_feeder).
#      Todo eso con el cerrojo de las pasadas cogido: si una pasada de cron sigue, espera a que acabe. Una pasada que
#      no sale con 0 no es un fallo de seguridad: bob-web no se toca y el feeder queda sin línea en el crontab;
#   6. si la nueva no queda sana, vuelve a la anterior, con su atestación comprobada otra vez. Si lo que falla es
#      la seguridad (aislamiento roto o Traefik sin la puerta delante), NO vuelve atrás: para todo lo de BOb.
#   La vuelta atrás es solo de la imagen: si `resto` aplicó migraciones antes, la imagen vieja corre sobre el esquema
#   nuevo. La vuelta atrás de datos es del esquema `bob` (D77 77.14), aparte.
#
# SALIDA (una línea por stdout; el detalle, por stderr):
#   0  «desplegada: <id>»
#   1  «vuelta-atras: …» o «fallo: …»   la nueva no quedó sana o no es segura (y se dice cómo quedó la caja)
#   2  «no-empieza: …»                   no se tocó nada que corra
set -uo pipefail
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

COMP=web; TAR=; AT=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --feeder) COMP=feeder; shift ;;
    --imagen) TAR=${2:-}; shift 2 ;;
    --atestacion) AT=${2:-}; shift 2 ;;
    *) no_empieza "argumento desconocido «$1»" ;;
  esac
done
componente "$COMP"
[ -f "$TAR" ] || no_empieza "falta --imagen <tar> (o no existe)"
[ -f "$AT" ] && [ -f "$AT.sig" ] || no_empieza "falta --atestacion <fichero> con su .sig al lado"
for c in docker python3 curl; do command -v "$c" >/dev/null || no_empieza "falta $c"; done
[ "$COMP" = feeder ] && exigir_cron
[ -f "$BOB_COMPOSE" ] || no_empieza "no está $BOB_COMPOSE"
[ -f "$BOB_ENV" ] || no_empieza "no está $BOB_ENV (BOB_HOST y, después del primer deploy, las imágenes)"
CAJA_ENV=$BOB_RAIZ/config/caja.env
[ -f "$CAJA_ENV" ] || no_empieza "no está $CAJA_ENV"
comprobar_caja_env
exigir_secretos
[ "$COMP" = feeder ] && tenant_del_feeder
comprobar_raiz_y_secretos
[ "$COMP" = web ] && fijar_url_salud

say "== 0. copiar lo recibido a una carpeta de root"
P=$(carpeta_privada) || no_empieza "no puedo crear la carpeta privada en $BOB_RAIZ/entrega"
trap 'rm -rf "$P"' EXIT
# Nombres fijos en la copia: el nombre que traía el fichero no decide nada de lo que sigue.
cp "$TAR" "$P/imagen.tar" && cp "$AT" "$P/atestacion" && cp "$AT.sig" "$P/atestacion.sig" \
  || no_empieza "no pude copiar el tar y la atestación a $P"
TAR=$P/imagen.tar; AT=$P/atestacion

say "== 1. leer el tar sin cargarlo"
SAL=$(id_del_tar "$TAR") || no_empieza "el tar no se acepta: $SAL"
ID=${SAL%% *}; OBJ=${SAL##* }
es_id "$ID" && es_id "$OBJ" || no_empieza "no saco el id de la imagen del tar"
say "   config $ID · objetivo $OBJ"
TSHA=$(sha256_de "$TAR")
[ "$TSHA" = "$(clave_de imagen_tar_sha256 "$AT")" ] || no_empieza "el sha256 del tar ($TSHA) no es el de la atestación"

say "== 2. atestación"
LINEA=$(atestar "$AT" "$ID"); RC=$?
say "   $LINEA"
[ "$RC" = 0 ] || no_empieza "la imagen no está atestada: $LINEA"

say "== 3. cargar"
docker load -q -i "$TAR" >&2 || no_empieza "docker load falló"
REF=$(ref_cargada "$ID" "$OBJ") || no_empieza "después de cargar no está ni $ID ni $OBJ"
say "   referencia local: $REF"
rm -f "$TAR"
mkdir -p "$BOB_RAIZ/atestaciones"
# Nombre único: una atestación nueva no pisa la de la imagen anterior, que la vuelta atrás vuelve a comprobar.
GUARDADA=$BOB_RAIZ/atestaciones/$SERVICIO-${ID:7:12}-$(date -u +%Y%m%dT%H%M%SZ)-$$.atestacion
cp "$AT" "$GUARDADA" && cp "$AT.sig" "$GUARDADA.sig" || no_empieza "no pude guardar la atestación en $BOB_RAIZ/atestaciones"

say "== 4. poner $ID"
# Sin contenedor es la primera instalación; cualquier otro error de docker no se toma por eso.
# El feeder no deja contenedor (`run --rm`): la imagen que corre es la de .env.
if [ "$COMP" = feeder ]; then ANT_ID=$(leer "${CLAVE}_IMAGEN"); RC=0
else ANT_ID=$(docker inspect -f '{{.Image}}' "$SERVICIO" 2>"$P/err.inspect"); RC=$?; fi
if [ "$RC" != 0 ]; then
  grep -qi 'no such' "$P/err.inspect" || no_empieza "docker inspect $SERVICIO falló: $(head -c 160 "$P/err.inspect")"
  ANT_ID=
fi
ANT_AT=$(leer "${CLAVE}_ATESTACION")
if es_id "$ANT_ID" && [ "$ANT_ID" != "$REF" ]; then
  escribir "${CLAVE}_IMAGEN_ANTERIOR" "$ANT_ID" "${CLAVE}_ATESTACION_ANTERIOR" "$ANT_AT"
  say "   anterior: $ANT_ID"
elif [ "$ANT_ID" = "$REF" ]; then
  say "   ya corría esta imagen: la anterior guardada no cambia"
  ANT_ID=$(leer "${CLAVE}_IMAGEN_ANTERIOR"); ANT_AT=$(leer "${CLAVE}_ATESTACION_ANTERIOR")
else
  say "   primera instalación: no hay anterior"
  ANT_ID=
fi

say "== 5. comprobar"
poner "$REF" "$GUARDADA"; RC=$?
case "$RC" in
  0) echo "desplegada: $ID ($SERVICIO)"; exit 0 ;;
  5) echo "fallo: $MOTIVO_CERROJO; no se tocó nada de lo que corre: ni la imagen del feeder ni el crontab (no se vuelve a la anterior)"; exit 1 ;;
  3) echo "fallo: $ID no es segura (aislamiento roto o sin la puerta delante); todo lo de BOb queda parado"; exit 1 ;;
  4) echo "fallo: $ID no es segura (aislamiento roto o sin la puerta delante) y NO se pudo parar todo lo de BOb (siguen: $PARAR_RESTOS): pararlo a mano"; exit 1 ;;
esac

say "== 6. la nueva no quedó sana: vuelta atrás"
if ! es_id "${ANT_ID:-}"; then
  [ "$COMP" = feeder ] && { fallo_sin_sanar "$ID no quedó sana y no hay imagen anterior"; exit 1; }
  compose stop "$SERVICIO" >&2 || true
  echo "fallo: $ID no quedó sana y no hay imagen anterior; $SERVICIO queda parado"
  exit 1
fi
ANT_CFG=$(config_de "$ANT_ID")
LINEA=$(atestar "$ANT_AT" "${ANT_CFG:-sin-config}"); RC=$?
say "   atestación de la anterior: $LINEA"
if [ "$RC" != 0 ]; then
  [ "$COMP" = feeder ] && { fallo_sin_sanar "$ID no quedó sana y la anterior $ANT_ID no está atestada ($LINEA)"; exit 1; }
  compose stop "$SERVICIO" >&2 || true
  echo "fallo: $ID no quedó sana y la anterior $ANT_ID no está atestada ($LINEA); $SERVICIO queda parado"
  exit 1
fi
# La imagen nueva queda como «anterior» para poder mirarla; la que vuelve es la que corría.
escribir "${CLAVE}_IMAGEN_ANTERIOR" "$REF" "${CLAVE}_ATESTACION_ANTERIOR" "$GUARDADA"
poner "$ANT_ID" "$ANT_AT"; RC=$?
case "$RC" in
  0) echo "vuelta-atras: $ID no quedó sana; corre otra vez $ANT_ID" ;;
  3) echo "fallo: $ID no quedó sana y la anterior $ANT_ID no es segura; todo lo de BOb queda parado" ;;
  4) echo "fallo: $ID no quedó sana y la anterior $ANT_ID no es segura; NO se pudo parar todo lo de BOb (siguen: $PARAR_RESTOS): pararlo a mano" ;;
  *) fallo_sin_sanar "$ID no quedó sana y la vuelta a $ANT_ID tampoco" ;;
esac
exit 1
