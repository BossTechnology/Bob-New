# BOb al lado de la caja: instalar, actualizar y volver atrás

Runbook de `deploy/caja/` (Bzzz D77). **Lo corre Henry, a mano, en la caja.** Nada de esto se corre desde el
repo contra una caja de cliente sin su visto bueno en cada corrida.

## Qué hay en la caja

```
/opt/bob/
  compose.yml              copia de deploy/caja/compose.yml
  .env                     BOB_HOST y las imágenes (las escribe deploy.sh; no lleva secretos)
  config/caja.env          BOB_ORG_ID, BOB_GOTRUE_URL, BOB_DB_HOST, BOB_PORTAL_URL (el origen https del portal
                           de BzzzBX: BOb no tiene login propio), BOB_TIMEZONE (la zona horaria de la caja) y,
                           si no son los de siempre, BOB_DB_PORT y BOB_DB_NAME (configuración, no secretos)
  secrets/app.env          bob_app            600, del usuario 65534
  secrets/feeder.env       bob_feeder         600, del usuario 65534 (cuando haya feeder)
  secrets/vecinos.{crt,key} y vecinos-ca.crt  mTLS hacia bzzz-vecinos (cuando haya feeder)
  secrets/migrador.env     bob_migrador       600, de root: lo escribe el alta de Bzzz y lo lee `firma-instalacion …
                           resto` de BOb-engine. Este paquete no lo lee y ningún contenedor lo monta
  atestaciones/            las atestaciones de cada imagen desplegada, con su .sig (la caja las lee de aquí:
                           Henry, 2026-11-25, «/opt/<v>/atestaciones/»)
  deploy.sh  rollback.sh  lib.sh  fijos.sh  comprobar-aislamiento.sh  pasada-feeder.sh
  bin/evaluar-bob.sh       el evaluador (cuando haya timer), de deploy/caja/evaluador
  config/evaluar.env       BOB_ORG_ID para el evaluador (configuración, no secreto)
  secrets/evaluador.env    bob_evaluador      600, de root: lo escribe `generar-secretos-bob.sh --evaluador` de
                           Bzzz y solo lo lee systemd (LoadCredential)
/etc/systemd/system/bob-evaluar.{service,timer}   el timer del evaluador, de deploy/caja/evaluador
```

Los contenedores son `bob-web` y `bob-feeder`, del proyecto de compose `bob`:

| Contenedor | Redes | Entrada | Secretos montados |
|---|---|---|---|
| `bob-web` | `bzzz-vecina-bob` (internal), `bzzz-edge` | Traefik de la caja, `puerta-apps@file` primero | `app.env` |
| `bob-feeder` (perfil `feeder`) | `bzzz-vecina-bob` | ninguna | `feeder.env`, certificado de `bzzz-vecinos` |

- **No se publica ningún puerto.**
- **Las imágenes van por id** (`sha256:…`).
- **Los contenedores son de solo lectura**, corren como `65534` y sin capacidades.
- **Cada contenedor tiene techo de memoria, CPU y procesos.**

**Lo fijo no se cambia desde el entorno.** `fijos.sh` fija:
- la raíz `/opt/bob`;
- el comprobador de atestaciones (`/opt/bzzz/scripts/comprobar-atestacion-bob.sh`, que necesita a su lado
  `id-de-imagen.sh`; llegan juntos por rsync, bzzz#454) y sus firmantes
  (`/opt/bzzz/config/bob/firmantes_imagen`);
- la URL de la puerta;
- los nombres de red.

Si alguno llega del entorno con otro valor, el guion no empieza. Solo el banco local los cambia, y necesita las tres
cosas: `BOB_BANCO=1`, una máquina sin `/opt/bzzz` y la marca que crea `banco.sh` (`BOB_BANCO_MARCA`, un fichero
propio fuera de `/opt` que nombra la carpeta del banco). Lo único que se ajusta es `BOB_ESPERA_SALUD`, los segundos de espera.

**La salida a internet de `bob-web`.** Henry eligió el 2026-11-25, en el chat de Relevo, «(A) bzzz-edge como
excepción»:
- `bob-web` va en `bzzz-edge`, como dice D77 §5. Esa red no es `internal`, así que `bob-web` puede salir.
- `comprobar-aislamiento.sh` la acepta **solo para `bob-web`**, fijo en el código. Falla con cualquier otra red con
  salida y con cualquier otro `bob-*` en `bzzz-edge`. El feeder no tiene salida.
- `BOB_SALIDA_ESTRICTA=1` quita la excepción, y el chequeo falla mientras siga así. Solo endurece; por eso se acepta.
- **Cerrar la salida de `bzzz-edge` queda para D59.** Hasta entonces, que BOb no salga depende de la imagen: en modo
  caja no arranca con claves de salida.

## Riesgos de v1 que se aceptan (ligados a D59)

- **`bzzz-edge` llega a `bob-web:3000` sin pasar por la puerta.** Cualquier contenedor de `bzzz-edge` (Traefik, el
  portal, Hivemonic…) puede hablarle directo, sin `puerta-apps@file`, y poner el `X-Forwarded-For` que quiera.
  `BOB_PROXY_HOPS` cuenta los saltos, pero no puede saber si el primero fue Traefik. Por lo mismo, los límites por
  dirección del login de BOb se pueden falsear desde dentro de esa red.
  - Lo que lo acota: la sesión de BOb se valida contra GoTrue en cada petición. Sin un token válido no se lee nada.
  - Lo que lo cerraría: una red de entrada propia, interna, a la que se una solo Traefik (un PR en Bzzz), o D59.
- **Tras una migración, la vuelta atrás pone la imagen vieja sobre el esquema nuevo.** Ni `deploy.sh` ni `rollback.sh`
  tocan la base. Si la imagen anterior no casa con el esquema, la vuelta atrás es del esquema `bob`, que se
  recupera por esquema (D77 77.14), aparte.

## Antes de la primera instalación (lo hace la caja, no este paquete)

1. **El alta de la vecina en Bzzz:**
   - la red `bzzz-vecina-bob`;
   - su línea en `l6-supabase.yml`;
   - los roles `bob_app`, `bob_feeder`, `bob_ai_ro` y `bob_migrador`, con su `CONNECTION LIMIT`;
   - el `pg_hba`;
   - `generar-secretos-vecina.sh bob`, que deja `/opt/bob/secrets/*.env`.
2. **Las migraciones de BOb, por la instalación firmada de BOb-engine** (`docs/p5-application-layer.md`): `firma-instalacion
   … cadena` con `postgres` antes del alta y `firma-instalacion … resto` con `bob_migrador` después. Nunca con
   `deploy.sh`: no migra.
3. **La puerta y los middlewares** (`puerta-apps@file`, `cabeceras@file`, `login-ritmo@file`) en el Traefik de la
   caja.
4. **`compose/l7-bob.yml` sale de Bzzz** (77.4) y su contenedor `bzzz-bob` se para. Si no, hay dos BOb para el
   mismo host.

## Instalar o actualizar

En el portátil, construir y atestar con el guion de Bzzz (solo commits de `main`):

```bash
scripts/construir-imagen-bob.sh <checkout de Bob-New> <commit> <llave SSH>
```

Llevar a la caja `bob-web-<12>.tar`, `.atestacion` y `.atestacion.sig`. Luego, en la caja:

```bash
cd /opt/bob
./deploy.sh --imagen /ruta/bob-web-<12>.tar --atestacion /ruta/bob-web-<12>.atestacion
```

**`deploy.sh` no migra.** Henry decidió el 2026-11-25 quitar `--migrar` («Remove it»): aplicaba `.sql` que la
atestación no firmaba. Las migraciones nuevas de BOb van **solo** por `firma-instalacion … resto` de BOb-engine, cuya
aprobación firma el commit y lo que aplica. Si una versión de bob-web necesita migraciones, `resto` va antes del deploy.

**Lo que hace `deploy.sh`:**
0. **Copia el tar y la atestación** a una carpeta de root, `/opt/bob/entrega/`. Todo lo que sigue mira esa copia: lo
   que se comprueba es lo que se carga, aunque el fichero de origen cambie entre medias.
1. **Lee el tar sin cargarlo.**
   - Tiene que traer una sola imagen.
   - No puede traer ninguna etiqueta que no sea `bob-web:<12 hex>`, la que pone `construir-imagen-bob.sh`. Si no, al
     cargarlo podría mover una etiqueta que la caja usa sin digest.
   - Su id es el sha256 de su configuración. Esa es la identidad que firma la atestación, y es la misma en cualquier
     almacén de docker. No se usa `.Id`: con el almacén de containerd, `.Id` es el digest del índice, no el de la
     configuración. `construir-imagen-bob.sh` (Bzzz) tiene que firmar la configuración.
   - El sha256 del tar tiene que ser el de la atestación.
2. **Comprueba la atestación** contra ese id. Si no casa, no carga nada.
3. **Carga la imagen** y busca su referencia local: la configuración con overlay2, o el digest al que apunta el
   `index.json` del tar con containerd. Esa referencia es la que corre y la que se guarda en `.env`. Para volver
   atrás, la configuración de la anterior se saca de la imagen del disco (con containerd, con `docker save`), no de
   `.env`.
4. **Guarda la imagen que corría** como anterior, levanta la nueva y espera a que esté sana.
5. **Comprueba por Traefik**, siempre: `https://<BOB_HOST>/api/health` sin sesión, por el 443 del propio servidor.
   - Tiene que contestar **la puerta**: 302, 303, 307 o 401. Eso prueba que el router existe (Traefik no enruta a un
     contenedor que no está sano) y que `puerta-apps@file` va delante.
   - Un **200 sin sesión** quiere decir que la puerta no está, y se trata como un fallo de seguridad.
6. **Corre `comprobar-aislamiento.sh`.**
7. **Si la nueva no queda sana**, comprueba otra vez la atestación de la anterior y vuelve a ella. Si lo que falla es
   la **seguridad** (aislamiento roto o sin la puerta), no vuelve atrás: **para todo lo de BOb**, es decir, el
   compose y, por id, cualquier `bob-*` que descubra el chequeo. Si la anterior tampoco queda sana, también para todo.

**La línea final:**

| Línea | rc | Qué quiere decir |
|---|---|---|
| `desplegada: …` | 0 | La nueva corre, está sana, detrás de la puerta y aislada |
| `vuelta-atras: …` | 1 | La nueva no quedó sana y corre otra vez la anterior |
| `fallo: …` | 1 | La seguridad falló y todo quedó parado; o ni la nueva ni la anterior quedaron sanas. La línea dice cómo quedó |
| `no-empieza: …` | 2 | No se tocó nada que corra (un tar rechazado ni siquiera se carga) |

### El feeder

**Pendiente: hoy nadie construye ni firma la imagen del feeder.** `construir-imagen-bob.sh` de Bzzz solo construye
y firma bob-web. P-H8 dice que los guiones de atestación se quedan en Bzzz y cubren también el feeder, así que el
guion para el feeder se escribe en Bzzz, no aquí.

`deploy.sh --feeder` ya exige lo mismo que para bob-web:
- un tar con una sola imagen, etiquetada `bob-feeder:<12 hex>`;
- una atestación firmada que case, guardada en `/opt/bob/atestaciones/`.

Sin ese guion no hay imagen que pase, y el feeder tampoco tiene todavía adaptador (tarea 3.7 de BOb-engine) ni vistas
en `bzzz-vecinos` (P-F1). Cuando existan los tres:

```bash
./deploy.sh --feeder --imagen bob-feeder-<12>.tar --atestacion bob-feeder-<12>.atestacion
```

Antes de eso, el perfil `feeder` no se levanta.

**El feeder no se queda en marcha: corre cada 15 minutos desde el crontab de `bzzzops`** (Henry, 2026-11-29). El feeder
de BOb-engine hace una pasada y sale (`feeder/main.mjs`: 0 completó, 1 falló un paso, 2 configuración). Con
`restart: unless-stopped`, docker lo relanzaría en bucle; por eso `bob-feeder` va con `restart: "no"`. Cada pasada la
hace `pasada-feeder.sh`, que va en `/opt/bob` con los demás guiones, de root y sin escritura para otros.

Lo que hace `deploy.sh --feeder` en el paso 5, todo con el cerrojo de las pasadas cogido (`flock` sobre
`<casa>/.bob-feeder.lock`). Si una pasada de cron sigue, espera a que acabe, hasta `BOB_ESPERA_CERROJO` segundos. Nunca
espera menos de lo que puede durar una pasada (600 + 30 de gracia + 30 de margen = 660; si se pide menos, sube a eso).
Pasado ese plazo, o si el cerrojo no se puede abrir, no toca nada: ni la imagen ni el crontab. `deploy.sh` lo dice
(`fallo: una pasada del feeder sigue después de 660s; no se tocó nada …`) y **no** vuelve a la imagen anterior:
1. quita la línea del feeder del crontab de `bzzzops`, si la hay;
2. escribe en `.env` la imagen, `BOB_VECINOS_TENANT` y `BOB_FEEDER_DB_HOST`, que cron necesita para interpolar el
   compose, porque no tiene el entorno de `deploy.sh`;
3. crea el contenedor sin arrancarlo, lo pasa por `comprobar-aislamiento.sh` y lo borra;
4. corre una pasada como `bzzzops` y con el entorno de cron (`pasada-feeder.sh --con-cerrojo`). Tiene que salir con 0;
5. solo entonces pone **una** línea en el crontab de `bzzzops`, con la marca al final:

```
*/15 * * * * PATH=/usr/bin:/bin /opt/bob/pasada-feeder.sh # bob-feeder, de Bob-New deploy/caja
```

`<casa>` es la casa de `bzzzops` en `/etc/passwd`. Ahí van el cerrojo y el registro: ya existe y es suya.
- **Una pasada a la vez.** Desde cron, `pasada-feeder.sh` pide el cerrojo con `flock -n`: si la anterior sigue, lo
  dice en el registro y no empieza.
- **600 segundos por pasada** (`timeout`, con 30 de gracia antes de matarla), menos que los 15 minutos de cron. Una
  pasada colgada se corta (`pasada_cortada`, 124), queda en el registro y su contenedor se borra: no hace que las
  siguientes se salten para siempre. Una pasada que matan con SIGKILL (137: sin memoria por el techo del compose, o
  que no paró tras el tiempo) queda como `pasada_matada`, no como cortada.
- **El registro, `<casa>/bob-feeder.log`.** Con `run --rm` docker no guarda el log del contenedor, así que el registro
  es la única copia. Tiene modo 600 y, pasados 5 MB, se queda con el último MB.
- **Nada de contraseñas en el registro.** El feeder dice que no imprime credenciales, pero sus `fatal` y
  `step_failed` llevan el mensaje del error tal cual (BOb-engine `feeder/main.mjs`). Por eso `pasada-feeder.sh` tacha
  antes de escribir:
  - por el nombre de la clave, sin mirar mayúsculas: `password`, `passwd`, `pwd`, `secret`, `token`, `key`, `clave` y
    `authorization`, dentro de cualquier nombre (`BOB_FEEDER_CLAVE`, `SERVICE_ROLE_KEY`, `db_password`);
  - el valor entre comillas o sin ellas, tras `=` o `:` (JSON y YAML también), y `Bearer …`;
  - en una URL, la contraseña hasta la última `@` antes del host (`://usuario:***@`).

  `source_key` (la fuente de un canal) no se tacha.
- **Correrlo dos veces deja una línea:** la marca sustituye la línea; no se añade otra. Las demás líneas del crontab
  de `bzzzops` (las de Bzzz) no se tocan.
- **Una pasada que no sale con 0 no para bob-web.** Que `bzzz-vecinos` esté caído o que falte configuración no es
  un fallo de seguridad. `deploy.sh` lo dice, prueba la imagen anterior y, si tampoco sale con 0, el feeder queda
  **sin línea** en el crontab (solo una pasada con 0 la pone). Se vuelve a probar con `deploy.sh --feeder` otra vez.
- **Si el aislamiento falla**, para todo lo de BOb, como con bob-web. `parar_todo` también quita la línea: un fallo
  de seguridad no vuelve solo a los 15 minutos.

**La respuesta a la objeción de P5 del 19 nov** (BOb-engine `docs/p5-application-layer.md`, Q6). P5 descartó un
temporizador del host porque sería «un lector más de `bob/app.env`». Este no lo es:
- ni la línea de cron ni `pasada-feeder.sh` leen `app.env`, `feeder.env` ni ningún otro secreto. Solo llaman a
  `docker compose run`, y a `docker rm -f bob-feeder` tras una pasada cortada;
- los ficheros de `secrets/` los monta el demonio de docker dentro del contenedor;
- el cliente de compose que corre `bzzzops` lee solo `compose.yml`, `.env` (imágenes y configuración, sin secretos) y
  `config/caja.env`. Por eso esos tres tienen que ser legibles para `bzzzops`;
- `deploy.sh` y `rollback.sh` no empiezan si `config/caja.env` lleva algo que no sea configuración. Solo aceptan
  `BOB_ORG_ID`, `BOB_GOTRUE_URL`, `BOB_DB_HOST` y `BOB_PORTAL_URL`, y si hacen falta `BOB_DB_PORT`, `BOB_DB_NAME`,
  `BOB_PROXY_HOPS`, `BOB_VECINOS_TENANT` y `BOB_TIMEZONE`. Tampoco aceptan una URL con contraseña, un token en un parámetro ni nada con
  forma de JWT.

`deploy.sh --feeder` y `rollback.sh --feeder` no empiezan sin `flock`, `timeout`, `crontab`, `runuser`, la casa de
`bzzzops` ni `pasada-feeder.sh` (de root y sin escritura para otros).

### El evaluador: `bob_evaluate` cada 60 s (ADR 0004)

Un timer de systemd en el host corre `bob.bob_evaluate(BOB_ORG_ID)` cada 60 s como `bob_evaluador` (BOb-engine #101,
ADR 0004). No es un contenedor ni pasa por `deploy.sh`: lo instala Henry, a mano, una vez por caja.

**El paquete** es `deploy/caja/evaluador/`: `evaluar-bob.sh`, `bob-evaluar.service` y `bob-evaluar.timer`, copiados
byte a byte de `scripts/caja/` de BOb-engine en el commit que fija el CI (`BOB_FEEDER_ENGINE_REF`, hoy `4cd6746`).
`lib/bob/caja-evaluador.test.ts` falla si alguno difiere del motor. No se editan aquí: se cambian en BOb-engine y se
vuelven a copiar al mover el pin. Ninguno lleva un secreto; la credencial llega solo por `LoadCredential`.

**Antes de instalarlo** (no es de este paquete):
1. el alta de Bzzz creó el rol `bob_evaluador` (bzzz#600, `ROLES=` de `bob.conf`);
2. `resto` de BOb-engine aplicó `20261209100000_evaluador_role.sql`, que le da USAGE en `bob` y EXECUTE en
   `bob.bob_evaluate(uuid)`. Hace falta un motor con #101, y `main` en `4cd6746` lo trae;
3. `generar-secretos-bob.sh --evaluador` de Bzzz (con sudo) dejó `/opt/bob/secrets/evaluador.env`, de root y 600, con
   `EVALUADOR_USUARIO`, `EVALUADOR_CLAVE`, `EVALUADOR_HOST`, `EVALUADOR_PUERTO` y `EVALUADOR_BASE`. Nunca en el repo;
4. el host tiene `psql` 16 o más (el guion lo exige, por `PGREQUIREAUTH`) y systemd con `LoadCredential` (247 o más);
5. **sin medir:** que el host llegue a la base. `EVALUADOR_HOST` es la IP de la base en `bzzz-vecina-bob`, y desde el
   host se llega por el puente de esa red. No se ha probado en una caja Linux, no funciona si la red no tiene pasarela
   en el host (Docker 28+, `gateway_mode` isolated) y la IP cambia si se recrea el contenedor de la base. Lo dice la
   primera pasada de abajo.

**Instalar** (desde una copia de este repo en el commit que se instala):

```bash
sudo install -d -o root -g root -m 0755 /opt/bob/bin
sudo install -o root -g root -m 0755 deploy/caja/evaluador/evaluar-bob.sh /opt/bob/bin/evaluar-bob.sh
sudo install -o root -g root -m 0644 deploy/caja/evaluador/bob-evaluar.service /etc/systemd/system/bob-evaluar.service
sudo install -o root -g root -m 0644 deploy/caja/evaluador/bob-evaluar.timer /etc/systemd/system/bob-evaluar.timer
# La organización de la caja, la misma de config/caja.env. Configuración, no secreto: 644, de root.
sudo sh -c "grep '^BOB_ORG_ID=' /opt/bob/config/caja.env | tail -1 > /opt/bob/config/evaluar.env"
sudo chown root:root /opt/bob/config/evaluar.env && sudo chmod 0644 /opt/bob/config/evaluar.env
# La credencial: tiene que decir «root:root 600».
sudo stat -c '%U:%G %a' /opt/bob/secrets/evaluador.env
sudo systemd-analyze verify /etc/systemd/system/bob-evaluar.service /etc/systemd/system/bob-evaluar.timer
sudo systemctl daemon-reload
```

**La primera pasada, a mano, antes de encender el timer.** Es la prueba real de la ruta del host a la base:

```bash
sudo systemctl start bob-evaluar.service
sudo journalctl -u bob-evaluar.service -n 20 --no-pager
```

Tiene que decir `bob_evaluate <uuid>: N fila(s)`. Si sale con 2, el guion rechazó la configuración o la credencial y
no envió nada (el journal dice cuál). Con otro código, falló `psql`: la conexión, la autenticación, o la sesión no es
`bob_evaluador` (el guion se niega a correr como superusuario o como dueño de `bob_evaluate`). La unidad corre con
`DynamicUser`, así que `/opt/bob/config` tiene que poder atravesarse y `evaluar.env` leerse por cualquiera (644).

**Encender el timer:**

```bash
sudo systemctl enable --now bob-evaluar.timer
systemctl list-timers bob-evaluar.timer
```

Corre 60 s después del arranque y cada 60 s desde el último inicio: dos pasadas no se pisan, y `bob_evaluate` coge
además un cerrojo por organización. Una pasada que se cuelga la corta systemd a los 50 s.

**Actualizar** (otro commit de este repo, con el pin movido): las mismas cuatro líneas de `install` y
`sudo systemctl daemon-reload`. La siguiente pasada usa los ficheros nuevos. Para volver a la versión anterior, lo
mismo desde el commit anterior.

**Volver atrás** (apagar el evaluador):

```bash
sudo systemctl disable --now bob-evaluar.timer
sudo systemctl stop bob-evaluar.service
```

Con eso no corre ninguna pasada más. Lo que `bob_evaluate` ya escribió en la base se queda. Para quitarlo del todo,
después:

```bash
sudo rm /etc/systemd/system/bob-evaluar.service /etc/systemd/system/bob-evaluar.timer /opt/bob/bin/evaluar-bob.sh
sudo systemctl daemon-reload
```

`config/evaluar.env` no es secreto y puede quedarse. La credencial y el rol no son de este paquete: se retiran con
`generar-secretos-bob.sh --deshacer --evaluador` de Bzzz, y los permisos del rol con lo que dice la cabecera de
`20261209100000_evaluador_role.sql` (lo corre Henry en la base).

## El tablero en `/` (BOB-50)

Desde la imagen que trae BOB-50 «sin pantallas viejas», el tablero es la única pantalla de BOb en la caja: `/` es el
tablero y es adonde se llega después de entrar por el portal. Ya no hay interruptor: `BOB_TABLERO` no se lee y el
`compose.yml` de este paquete ya no la pasa. Si quedó la línea en `/opt/bob/.env`, no estorba; se puede quitar.

- Las pantallas viejas `/bob/*` (Rendimiento, Interacciones, Calidad, Sentimiento, Umbrales, Canales de origen,
  Alertas, Anomalías, Acciones, drill-down y BObee) ya no existen: responden 404 aunque se escriba la dirección. Un
  enlace guardado a una de ellas que vuelve por el portal cae en el tablero.
- El simulador (`/dashboard.html`, `/bob-live.mjs`) tampoco se sirve en la caja.
- Lo que solo estaba en esas pantallas vive ahora en el tablero: **Umbrales** (los límites, el enfriamiento, el
  escalamiento y la recuperación) en el menú ☰; el **detalle de una alerta** en «Ver detalle» de las tarjetas de
  Alertas y Acciones; los **canales de origen** (solo admin) en ☰ → «Identidad, idioma y canales».
- El botón BOb de la barra queda apagado hasta que BObee viva dentro del tablero. La ruta `/api/bob/bobee` sigue.

**Revisar después de instalar:** entrar a `https://<BOB_HOST>/`; abrir ☰ → Umbrales; abrir Alertas y un «Ver
detalle»; comprobar que `https://<BOB_HOST>/bob/performance` responde 404.

**Volver atrás:** `sudo ./rollback.sh` desde `/opt/bob` vuelve a la imagen anterior (con sus pantallas `/bob/*`);
no toca la base. Con una imagen anterior a este cambio, el tablero vuelve a depender de `BOB_TABLERO=1` en
`/opt/bob/.env` y del `compose.yml` que la pasa.

**Límites de duración (motor con 0.2).** Desde la migración `20261216110000` de BOb-engine, un límite de
`response_time` o `interaction_duration` se compara como promedio en segundos; antes se comparaba la cantidad de
muestras. Los que ya estén guardados no se convierten: al instalar ese motor, revisarlos con la consulta de
`docs/umbral-duracion.md` §4 del motor. En pantalla se escriben en minutos. Con un motor anterior la web no cambia.

**Zona horaria de la caja.** Una por caja (BOB-50): `BOB_TIMEZONE` en `config/caja.env`, un nombre IANA
(`BOB_TIMEZONE=America/Bogota`). Sin la línea es UTC. No hay selector en pantalla: cada vez que se guarda un umbral
desde el tablero, sus ventanas pico se guardan en esta zona (`threshold_configs.peak_timezone`, que lee el motor).
`bob-web` no arranca con un nombre que no sea una zona. Los umbrales ya guardados conservan su zona hasta que se
vuelvan a guardar; para dejarlos todos en la de la caja de una vez, al poner o cambiar la línea:

```bash
sudo docker exec bzzz-supabase-db psql -X -U postgres -d postgres -c "update bob.threshold_configs set peak_timezone = '<zona>' where org_id = '<BOB_ORG_ID>' and peak_timezone <> '<zona>' returning metric_id, peak_timezone"
```

Las ventanas se siguen leyendo con la hora que tenían escrita, ahora en la zona nueva: revisar que digan lo que se
quiere (en la caja de Febor, hasta ahora se leían en UTC).

## Volver atrás

```bash
cd /opt/bob
./rollback.sh            # bob-web
./rollback.sh --feeder   # bob-feeder
```

- **Qué hace:** vuelve a la imagen anterior que dejó `deploy.sh`, comprobando otra vez su atestación, y comprueba la
  salud, la puerta por Traefik y el aislamiento igual que el deploy. La que corría pasa a ser la anterior, así que
  correrlo dos veces deja todo como estaba.
- **Si falla la seguridad**, para todo lo de BOb.
- **Con `--feeder`, lo primero es quitar la línea del feeder del crontab de `bzzzops`**, antes de cualquier
  comprobación: el feeder sale del crontab aunque después `rollback.sh` no empiece. Vuelve solo si la pasada de la
  imagen anterior sale con 0. Si no sale con 0, bob-web no se toca. Si una pasada sigue más de lo que se espera el
  cerrojo, no cambia de imagen y la anterior se queda como anterior.
- **Lo que sale:** `vuelta-atras: …` con rc 0, `fallo: …` con rc 1 o `no-empieza: …` con rc 2.
- **No toca la base** (ver «Riesgos de v1»).

## Comprobar el aislamiento cuando se quiera

```bash
/opt/bob/comprobar-aislamiento.sh
```

**Qué mira.** Descubre todo contenedor del demonio que se llame `bob-*` o que lleve las etiquetas del proyecto `bob`,
también los parados.

**Lo permitido sale de D77, fijo en el guion**, y no de `/opt/bob/compose.yml`, que es lo que se protege:
- `bob-web` puede estar en `bzzz-vecina-bob` y `bzzz-edge`;
- `bob-feeder`, solo en `bzzz-vecina-bob`.

Para cada contenedor, falla si:
- no es `bob-web` ni `bob-feeder` del proyecto `bob`;
- está en una red que D77 no le da, o en una red con salida que no sea la excepción;
- lleva etiquetas `traefik.tcp.*` o `traefik.udp.*`;
- es enrutable sin ser `bob-web`;
- tiene un router HTTP sin `puerta-apps@file` primero;
- su entorno trae una variable con nombre de contraseña, llave, token o secreto, una URL con contraseña o un JWT con
  `role=service_role`. **Descubre por patrón, no por lista** (`SECRET_NAME` en `lib/bob/runtime.ts`, el mismo que
  usa la app al arrancar): `MIGRADOR_CLAVE`, la del alta de Bzzz, cae aunque nadie la haya nombrado. Solo se acepta
  ese nombre si el valor es la ruta de un fichero (`/run/secrets/bob/…`, o un `*_FILE`);
- un fichero montado trae lo mismo, salvo el login de ese contenedor en su fichero de `/opt/bob/secrets`
  (`BOB_APP_CLAVE` en el de `bob-web`, `BOB_FEEDER_CLAVE` en el del feeder);
- monta algo fuera de `/opt/bob/config` y `/opt/bob/secrets`;
- publica un puerto.

**Lo que sale:**

| Línea | rc | Qué quiere decir |
|---|---|---|
| `aislada: …` | 0 | Todo en orden |
| `no-aislada: …` | 1 | Algún contenedor falla; el detalle va por stderr |
| `no-medible: …` | 2 | No se pudo mirar, o no hay ningún `bob-*`: vacío no es aislado |

## El banco local

`deploy/caja/banco/banco.sh` prueba todo esto en un portátil. Se niega a correr si hay `/opt/bzzz` o si las redes de
la caja ya existen. Imita la caja con:
- las redes con sus nombres de caja;
- `supabase/postgres:17.6.1.136`, la imagen de la caja, con `bob_app` y `bob_migrador`, y el `migrador.env` del alta
  en `secrets/` (`deploy.sh` lo acepta de root y no lo lee);
- el GoTrue de Supabase;
- un Traefik v3.7.18 con los middlewares de la caja. La puerta es un forwardAuth que niega sin sesión.

Recorre, en orden:
1. Lo fijo no se cambia desde el entorno sin `BOB_BANCO`.
2. Instalar A (401 de la puerta sin sesión, 200 con ella), actualizar a B, `rollback.sh` y otra vez `rollback.sh`.
3. Una imagen que no queda sana vuelve sola, con la atestación de la anterior comprobada otra vez.
4. Tres tars rechazados sin cargarse:
   - uno con la atestación de otra imagen;
   - uno que además etiqueta una imagen ajena, que sigue donde estaba;
   - uno con dos imágenes.
5. `--migrar` ya no existe: `deploy.sh` lo rechaza como argumento desconocido.
6. El chequeo de aislamiento, visto fallar nueve veces:
   - un intruso con la service role;
   - uno con `MIGRADOR_CLAVE` en el entorno (ningún nombre de lista lo veía);
   - uno con una URL con contraseña en el entorno, sin que la contraseña salga en el mensaje;
   - otro `bob-*` en `bzzz-edge`;
   - un router TCP;
   - una red de más;
   - el modo estricto;
   - y, ya con parada, la service role y `MIGRADOR_CLAVE` en el fichero montado.
7. Cuatro fallos de seguridad que paran todo:
   - la service role en `app.env`;
   - `MIGRADOR_CLAVE` en `app.env`;
   - Traefik sin la puerta delante;
   - `bzzz-data` añadida a `bob-web` en el `compose.yml` de la caja.

```bash
docker build -t bob-web:banco-a .
deploy/caja/banco/banco.sh bob-web:banco-a <checkout de Bzzz>/scripts/comprobar-atestacion-bob.sh
BANCO_CONTAINERD=1 deploy/caja/banco/banco.sh bob-web:banco-a <checkout de Bzzz>/scripts/comprobar-atestacion-bob.sh
```

El banco copia también `id-de-imagen.sh` de la misma carpeta. Con `BANCO_CONTAINERD=1`, los guiones de la caja ven
un `docker` falso (`banco/docker-containerd-falso.sh`) que se porta como el almacén de containerd: `.Id` y `.Image`
son el digest del índice y la configuración no sirve de referencia.

En el CI, `lib/bob/caja-compose.test.ts` comprueba el compose resuelto:
- sin puertos;
- imagen por id obligatoria;
- sin root y de solo lectura;
- con techos;
- sin secretos en el entorno (la misma lista y el mismo patrón que el chequeo, comprobado que no se separan);
- con las redes de D77;
- cada router, descubierto por sus etiquetas, con `puerta-apps@file` primero;
- sin `tcp` ni `udp`.

También comprueba que la lista de secretos del chequeo sea idéntica a `FORBIDDEN_IN_BOX`.
