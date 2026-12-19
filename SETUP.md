# BOb — Puesta en marcha (lo que debes hacer tú)

Todo el **backend del Backend Discovery v1.0** está implementado en este proyecto
(`bob-web`) y el **dashboard v2** ya está integrado (`public/dashboard.html`) con sus
llamadas de IA reenrutadas al proxy server-side. El build pasa (`npm run build` ✅).

Lo que sigue son las acciones que **solo puedes hacer tú** (cuentas, secretos, infra,
deploy). Están en orden. Camino elegido: **org demo sembrada** (§12.2).

---

## PARTE 1 — Acciones manuales (en orden)

### 1. Crear cuentas y obtener claves
- **Supabase** → crea un proyecto (dev). Settings → API: copia `Project URL`, `anon key`, `service_role key`.
- **Anthropic** → console.anthropic.com → API key (`sk-ant-...`).
- **Resend** (email) → API key (`re_...`) y verifica el dominio `bosstechnology.com`.
- **Twilio** (SMS/voz) → Account SID, Auth Token, y un número emisor. Ajusta permisos geográficos.
- **Slack** (opcional) → Incoming Webhook por organización.

### 2. Variables de entorno
```bash
cp .env.local.example .env.local
# Rellena TODOS los valores. Genera secretos aleatorios para:
#   CRON_SECRET, INTERNAL_SERVICE_API_KEY   (p.ej. `openssl rand -hex 32`)
```

### 3. Aplicar las migraciones de base de datos
Las migraciones están en `supabase/migrations/` (idempotentes, §11.2). Dos caminos:

**A) Stack local (Docker)** — recomendado para desarrollar:
```bash
# Arranca Docker Desktop primero
supabase init        # si pide; ya existe supabase/
supabase start       # levanta Postgres + Auth local
supabase db reset    # aplica TODAS las migraciones + (luego) seed
```

**B) Proyecto remoto dev:**
```bash
supabase link --project-ref <TU_PROJECT_REF>
supabase db push     # aplica las migraciones al proyecto remoto
```

> ⚠ **Si ya habías desplegado el `schema.sql` viejo** en este proyecto, las tablas
> `anomalies/alerts/patterns/rootcause_log` existen sin `org_id` y darán
> `ERROR 42703: column "org_id" does not exist`. La migración
> `20260606115900_drop_legacy_singletenant.sql` (corre primero) las elimina. Si aplicas
> a mano en el SQL Editor, ejecuta antes:
> `DROP TABLE IF EXISTS rootcause_log, patterns, anomalies, alerts CASCADE;`
> Alternativa sin CLI: pega el contenido de los dos archivos `supabase/migrations/*.sql`
> en el **SQL Editor** de Supabase, en orden (primero `...initial_schema`, luego `...auth_custom_claims`).

### 4. Activar el Custom Access Token Hook (CRÍTICO para multi-tenant)
Supabase Dashboard → **Authentication → Hooks → Custom Access Token** →
selecciona `public.custom_access_token_hook`.
Sin esto, el JWT no llevará `org_id`/`role` y las rutas con `requireAuth` darán 401
y las políticas RLS no filtrarán por organización.

### 5. Activar Realtime (§8.2)
**No uses la pantalla “Replication”** (esa es para réplicas de lectura / ETL externo).
El Realtime se activa metiendo las tablas en la publicación `supabase_realtime`.
La migración `20260606120002_realtime.sql` ya lo hace (idempotente); o en el SQL Editor /
Database → Publications → `supabase_realtime` habilita:
`metric_snapshots`, `alerts`, `anomalies`, `sentiment_readings`.
(Deja fuera `audit_log` y `notification_log`.)
> No es bloqueante para ver el demo: el dashboard v2 refresca con su propio bucle de
> simulación. Realtime es la config documentada del backend para datos en vivo reales.

### 6. Crear los Storage buckets (§8.2) — privados
Dashboard → Storage → crea: `logos` y `reports` (ambos **private**).
(Necesarios para subida de logos y para los reportes server-side.)

### 7. Configurar el entorno en Vercel
- Importa el repo en Vercel (framework: Next.js).
- Project → Settings → Environment Variables: añade **las mismas** del `.env.local`
  (incluye `CRON_SECRET` e `INTERNAL_SERVICE_API_KEY`).
- Los **cron jobs** de `vercel.json` se registran solos al desplegar (requiere plan Pro).

### 8. Desplegar
```bash
# desde la raíz de bob-web, conectado a Vercel
vercel --prod
# (o git push a la rama conectada)
```

### 9. Sembrar la organización demo (§12.2)
Con el deploy arriba (o en local), llama al seeder con tu clave de servicio:
```bash
curl -X POST https://TU-APP.vercel.app/api/admin/seed \
  -H "x-internal-api-key: $INTERNAL_SERVICE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"slug":"demo","industry":"education"}'
# Devuelve { org_id, seeded: {...} }
```
Esto crea la org demo + canales + 600 interacciones + sentimiento + alertas + anomalías.

### 10. Probar
- **Demo (sin login):** abre `https://TU-APP.vercel.app/demo` → carga el dashboard.
- **Con login:** crea el primer usuario/organización:
  ```bash
  curl -X POST https://TU-APP.vercel.app/auth/signup \
    -H "Content-Type: application/json" \
    -d '{"email":"tu@correo.com","password":"********","org_name":"Mi Empresa","full_name":"Tu Nombre"}'
  ```
  Luego entra por `/login`.
- **Salud:** `GET /api/health` debe responder `{status:"ok", db:"ok"}`.

---

## PARTE 2 — Correr en local
```bash
npm install
npm run dev      # http://localhost:3000  → redirige a /dashboard.html
# Dashboard demo directo: http://localhost:3000/dashboard.html
```
(En local los cron de Vercel no corren; puedes invocarlos a mano:
`curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/metric-refresh`.)

### El tablero y `/api/bob/*` sobre proyecciones
El tablero en `/` (BOB-50) es la única pantalla de BOb y solo existe en modo caja (`BOB_CAJA=1`);
fuera de ella `/` lleva al simulador. Las pantallas `/bob/*` se retiraron en BOB-50. El tablero y
`/api/bob/*` leen el esquema `bob` de BOb-engine como `bob_app`, bajo el claim del `org_id` de la
caja (P5 §3.3). Nunca con la service role ni por PostgREST. Fuera de la caja, `/api/bob/*`
responde 404 salvo con `BOB_PERF_MATRIX=1` y la auth de Supabase configurada
(`NEXT_PUBLIC_SUPABASE_*`); en producción de Vercel, 404 siempre.

- `BOB_DATABASE_URL`: conexión a Postgres de BOb, solo servidor y solo fuera de la caja. En local,
  el stack Supabase de BOb-engine (`postgresql://postgres:postgres@127.0.0.1:<puerto>/postgres`).
- `BOB_ORG_ID`: la única organización de la caja (P5: una organización por caja).
- `BOB_PERF_MATRIX=1`: enciende `/api/bob/*` fuera de la caja.

En local, `postgres` no es superusuario: antes de leer hay que darle el rol, como hacen los tests
de BOb-engine (`GRANT bob_app TO postgres`). Para tener filas, correr el alimentador de referencia
de BOb-engine sobre `supabase/tests/fixtures/feeder_events.json` (ventana 2026-11-18 14:00–14:30 UTC).
El stack `bob-v1` es compartido: recargar el fixture antes de los tests, no resetearlo.

```bash
BOB_TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:<puerto>/postgres npm test
```
Sin `BOB_TEST_DATABASE_URL` corren solo los tests puros; los de lectura se saltan. Para cargar el
fixture y el alimentador sin resetear el stack:

```bash
BOB_ENGINE_DIR=../BOb-engine SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:<puerto>/postgres node scripts/ci/load-bob-world.mjs
```

En CI (`.github/workflows/ci.yml`) el job «Schema bob as bob_app» levanta el stack de BOb-engine en
el commit fijado en `BOB_ENGINE_REF`, carga el fixture y corre todos los tests con
`BOB_REQUIRE_LIVE=1`: ahí, sin base de datos, el test `live-guard` falla en vez de saltarse.

### Modo caja (`BOB_CAJA=1`)
BOb v1 dentro de una caja (insumos de Bzzz, «lo mínimo de la etapa 4», §4.2). Inventario de lo que
cambia y lo que se apaga: `docs/bob-schema-data-layer/inventario.md`.

Configuración (no secreta, sin `NEXT_PUBLIC_`, leída al arrancar, nunca al construir):

| Variable | Qué es |
|---|---|
| `BOB_CAJA=1` | Enciende el modo caja |
| `BOB_ORG_ID` | La organización de la caja |
| `BOB_GOTRUE_URL` | El GoTrue de la caja por dentro, en su raíz (`http://bzzz-supabase-auth:9999`, sin `/auth/v1`) |
| `BOB_DB_HOST`, `BOB_DB_PORT` (5432), `BOB_DB_NAME` (`postgres`) | `supabase-db` por `bzzz-app` |
| `BOB_PROXY_HOPS` (1) | Cuántos proxies delante de bob-web añaden a `X-Forwarded-For`. En la caja es Traefik solo: 1. Si se pone un balanceador delante, 2. El límite de intentos de inicio de sesión por dirección depende de que sea exacto |
| `BOB_TIMEZONE` (UTC) | La zona horaria de la caja, un nombre IANA (`America/Bogota`). Las ventanas pico de los umbrales se guardan en ella; no hay selector en pantalla |
| `BOB_SECRETS_FILE` | Solo para pruebas; por omisión `/run/secrets/bob/app.env` |

**bob-web no publica puertos.** Solo Traefik le habla, por la red interna de la caja. Si el
contenedor publicara un puerto, cualquiera que llegue a él escribiría su propio
`X-Forwarded-For`: elegiría la dirección con la que cuenta el límite de intentos y podría hacerse
pasar por una dirección que ya entró a una cuenta, que tiene su propio cupo (`lib/bob/login.ts`).

`BOB_PROXY_HOPS` tiene que ser el número real de proxies. Si es mayor (un 2 sin balanceador
delante), ninguna petición trae entradas suficientes y todas comparten el cubo `direct`: diez
intentos por minuto para toda la caja. bob-web lo avisa una vez por proceso con el evento
`proxy.forwarded_short`; si aparece en el log, revisa este valor. Si es menor, la dirección que
cuenta es la de un proxy y no la del cliente.

El único secreto es el login de `bob_app`, en un fichero montado (nunca en el entorno):
```
BOB_APP_USUARIO=...
BOB_APP_CLAVE=...
```

En modo caja:
- Sirve solo una lista de rutas (`lib/bob/surface.ts`). Todo lo demás, 404: `/api/ai`, notify,
  Twilio, Slack, los crons, `/auth/signup`, `/demo` y el simulador `dashboard.html`.
- Cada petición se valida contra GoTrue. GoTrue caído: 503, nunca `/login`. Token rechazado:
  `/login`. Las cookies de sesión son de BOb (`__Host-bob-at`, `__Host-bob-rt`, `httpOnly`).
- Una cuenta sin fila en `bob.users`, o con `active` distinto de verdadero, recibe 403 en
  `/bob/*`, `/api/bob/*` y `/api/config/*` (Henry, 2026-11-21). `bob_app` lee los usuarios de su
  organización desde BOb-engine #34; el papel sale de esa fila.
- Ningún error de la base llega al cliente: 503 si no responde, 4xx por código (409 duplicado,
  403 RLS, 400 dato inválido, 404 sin fila), 500 genérico para lo demás; el detalle, al log.
- La conexión tiene tope: 3 s para conseguir cliente, 5 s por sentencia, ventanas de lectura de
  31 días como máximo.
- El proxy ve todas las rutas salvo `_next/static`: una ruta apagada da 404 aunque acabe en
  `.json`, `.js` o `.css`.
- `/api/health` responde 503 si `bob_app` o GoTrue no contestan, en unos 2 s (las dos
  comprobaciones en paralelo, 2 s cada una), dentro de los 5 s del healthcheck de Bzzz.
- No arranca si falta configuración o si el entorno trae `SUPABASE_SERVICE_ROLE_KEY`,
  `JWT_SECRET`, `BOB_DATABASE_URL`, la credencial de migración o claves de salida
  (`instrumentation.ts`). Tampoco si el login de la base es superusuario o `BYPASSRLS` (o miembro
  de uno); si la base aún no responde al arrancar, la primera lectura lo comprueba y se niega.
  Cuando se niega a arrancar, el proceso sale con código 1 (`lib/bob/startup.ts`): Next solo
  registra un error de `register()`, y el contenedor se quedaba `running` respondiendo 500.

---

## PARTE 3 — Decisiones del documento que quedan abiertas para ti

1. **Path A vs Path B (origen de datos reales, §1.2/§8.6).** Hoy el dashboard funciona
   con la **org demo sembrada**. Para datos reales, conecta tu observabilidad/canales a
   `POST /api/interactions/batch` (cabecera `x-internal-api-key`). Esa decisión sigue TBD.

2. **Cadencia de los cron.** El §7.1 pide refrescos cada 30 s; **Vercel Cron tiene
   mínimo 1 min**. `alert-evaluation` corre cada **1 min**, que es el suelo de la
   plataforma, porque es el que marca en cuánto reacciona una alerta. Los otros
   tres jobs de refresco (`metric-refresh`, `sentiment-aggregation`,
   `anomaly-detection`) corren cada **5 min** por coste: ninguno depende de la
   cadencia — leen el último estado y evalúan. Si necesitas 30 s, hace falta un
   scheduler externo (Supabase `pg_cron`, QStash, etc.). No bloquea el demo.

3. **PDF server-side.** El §5.9 pide render server-side; aquí `POST /api/reports/generate`
   **ensambla el dataset** y lo guarda como JSON en el bucket `reports`. El dashboard ya
   genera el PDF en cliente (jsPDF), que es suficiente para el demo. Falta enchufar un
   renderer server-side si lo quieres como PDF en el backend.

4. **Modelo Claude.** El doc fija `claude-sonnet-4-20250514`, que ya fue retirado.
   `lib/claude.ts` → `MODELS` y `public/dashboard.html` usan el GA vigente `claude-sonnet-4-6`.

---

## PARTE 4 — Adaptaciones fieles que tuve que hacer (para que funcione)

Transcribí el documento **al pie de la letra**, salvo estos puntos donde el código literal
no compila/no corre. Quedan anotados en el propio código:

- **`middleware.ts` → `proxy.ts`**: en Next.js 16 el middleware se llama *proxy* (lo
  confirmé en los docs locales `node_modules/next/dist/docs/`). Misma función.
- **`@supabase/auth-helpers-nextjs` → `@supabase/ssr`**: el paquete del doc está
  deprecado y no es compatible con Next 16 / React 19.
- **Columnas reservadas**: `anomalies."desc"` y `metric_snapshots."window"` van
  entrecomilladas (mismo nombre). Sin comillas, el DDL del doc no compila en PostgreSQL.
- **Auth hook real**: el §3.1 muestra una firma que no es la que invoca Supabase;
  implementé `public.custom_access_token_hook(event jsonb)` (la real) + un
  `handle_new_auth_user` que lee `org_id` del metadata (el del §2.1 fallaba porque
  `users.org_id` es NOT NULL).
- **Claim `role` → `app_role`**: el §3.1 pide publicar el rol de aplicación en el claim
  `role`. Ese nombre está **reservado por Supabase**: PostgREST lo lee para elegir el rol
  de Postgres de la petición, así que con `role:"admin"` toda consulta con sesión de
  usuario fallaba con `22023: role "admin" does not exist` — es decir, 500 en todos los
  endpoints sobre `getRouteClient()`. El hook deja `role` intacto (Supabase pone
  `authenticated`) y publica el rol de aplicación como `app_role`; `lib/auth.ts` lo lee de
  ahí. Ninguna política RLS usaba el claim (verificado contra `pg_policies`).

### Inconsistencias del documento (resueltas / marcadas)
- `baselines`, `organizations` y `users` **no llevaban RLS** en el Cap. 2 (contradice §1.4
  y lo marca el linter de Supabase). **Resuelto**: la migración ahora activa RLS en las tres
  con políticas correctas (miembros leen su propia org; `supabase_auth_admin` puede leer para
  el hook de claims; `baselines` queda solo para service-role).
- `usage_log` se referencia en §8.1/§5.10 pero **no está definida en el Cap. 2**. El
  registro de tokens es best-effort (no rompe si la tabla no existe). Créala si quieres
  tracking de costos.

### Nota sobre `supabase/schema.sql`
El archivo antiguo `supabase/schema.sql` (single-tenant) quedó **superado** por las
migraciones multi-tenant. No lo borré; archívalo o elimínalo cuando confirmes la migración.

---

## Resumen de lo implementado
- **2 migraciones** (esquema multi-tenant §2 + auth/claims §3).
- **8 servicios** (§4 + Apéndice A) en `services/`.
- **~50 rutas API** (§5) en `app/api/**` y `app/auth/**`.
- **10 cron jobs** (§7) en `app/api/cron/**` + `vercel.json` (el décimo,
  `autobotz-reverify`, cubre la re-verificación que el v5.3 deja pendiente).
- **Integraciones** Claude/Resend/Twilio/Slack (§8).
- **Proxy de auth** (§3.2) en `proxy.ts`.
- **Dashboard v2** integrado en `public/dashboard.html` con IA vía `/api/ai`.
- **Demo mode** (`/demo`) + seeder (`/api/admin/seed`) + login (`/login`).
