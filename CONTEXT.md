# CONTEXT.md — Glosario del dominio

Términos del proyecto y su significado exacto. Úsalos en código, commits, docs y conversación. Si un término no está aquí, no lo inventes: pregunta y agrégalo.

## Términos

| Término | Significado | Dónde aparece |
|---|---|---|
| Matriz de Performance | El bloque RENDIMIENTO de la demo: métricas por fila, actores (Cliente, Agente IA, Agente humano) por columna | `public/dashboard.html`, `app/bob/performance` |
| Sin fila | No hay fila de proyección para esa celda en la ventana. No es cero | `lib/bob/matrix.ts` |
| Cero observado | Hay filas y suman cero | `lib/bob/matrix.ts` |
| Canal de origen | Una fila de `bob.channels`: de dónde llega la señal. Su clave de fuente (`source_key`) es el `bzzz.source` de la caja (SR-2); su retraso (`lag_seconds`), NULL si no está declarado y 0 si es en vivo (D-25); su adaptador (`adapter_kind`, D-16). No es un canal de notificación (`notification_channels`), que es adonde se envía una alerta | `lib/bob/channel-sources.ts`, `app/bob/settings` |
| SR-1 | El identificador (slug) de la organización es el `bzzz.tenant` de la caja, `BOB_VECINOS_TENANT` en `caja.env`. Si no coinciden, ningún canal de origen se llena; la pantalla de Configuración no escribe mientras no coincidan | `lib/bob/channel-sources.ts` |
| No configurado | Ningún canal de la selección declara la capacidad o la declaración que la fila necesita (contrato §5, §9.1, §9.2) | `lib/bob/matrix.ts` |
| Organización de la caja | El único `org_id` de una caja (P5); bajo su claim lee `bob_app` | `BOB_ORG_ID` |
| Zona de la caja | La zona horaria de una caja, una sola (BOB-50); las ventanas pico se guardan en ella. Sin ella, UTC | `BOB_TIMEZONE` en `config/caja.env` |
| Sin acceso | Cuenta de GoTrue sin fila en `bob.users`, o con `active` distinto de verdadero. En la caja recibe 403; no es `viewer` | `lib/bob/roles.ts`, `lib/bob/box-proxy.ts` |
| Modo caja | La app corriendo como BOb v1 dentro de una caja: lee `bob` como `bob_app`, sesión contra el GoTrue de la caja, sin service role ni PostgREST | `BOB_CAJA=1`, `lib/bob/runtime.ts` |
| Superficie de la caja | La lista de rutas que el modo caja sirve; lo que no está en ella responde 404 | `lib/bob/surface.ts` |
| Sin proyección | Cifra de la demo que ninguna de las ocho proyecciones lleva (Disponibles, Calidad de respuesta, Sesiones, NPS). No es «sin fila» | `lib/bob/screens.ts`, `lib/bob/matrix.ts` |
| Sujeto | (umbral, canal, tipo de actor): lo que el evaluador mira y sobre lo que escribe su estado. Un problema en cuatro canales y dos actores son ocho sujetos | `bob.bob_threshold_status`, `lib/bob/thresholds.ts` |
| Reloj de bucket | Todo plazo (enfriamiento, escalamiento, recuperación) se cuenta con el fin del bucket (`bucket_start + 300 s`), nunca con `now()`; una alerta tiene la hora del bucket del que habla, no la de su escritura | `lib/bob/thresholds.ts` (`bucketEnd`, `clearsAtBucketEnd`) |
| Proximidad | «Cerca del límite» al 20 % y al 10 % dentro del límite. Solo se pinta en pantalla: no escribe alerta | `statusPaint` |
| Alerta suprimida | Alerta cuya intención de acción rechazaron los límites de salida (D-31): la fila existe en el outbox como `suppressed` con su motivo. No es una infracción en ventana pico, que no escribe nada | `lib/bob/alerts-db.ts` |
| Evaluador | `bob.bob_evaluate`: la única que escribe `alert_log` y `evaluation_state`. La web no escribe en ellas | `lib/bob/evaluator-tables.test.ts` |
| Detalle por actor | Segundo nivel del drill-down (Slice 7): canal → actor → bucket. Cada celda por actor la resuelve `bob_actor_cell_state`; el total de un actor es la suma de sus buckets observados, y sin ninguno no hay total | `lib/bob/drilldown.ts`, `app/bob/drilldown` |
| Cero derivado | Un 0 que la base deriva al leer, nunca lo escribe nadie: un humano de turno, con habilidad en el canal, sin fila, bajo un bucket del canal observado desde una fila (`liveness_source = 'shift'`) | `lib/bob/drilldown.ts` |
| Fuera de turno | Estado de un humano sin fila que no estaba de turno en ese bucket. No es cero ni «no observado» | `lib/bob/drilldown.ts` |
| No atribuido | Lo que la celda del canal cuenta y ningún actor reclama (`bob_actor_unattributed`). Se muestra con su cifra; si los actores suman de más sale negativo, sin recortar | `lib/bob/drilldown.ts` |
| Reconstruido | Un bucket sellado cuya fila se volvió a escribir pasado su plazo más un ciclo del alimentador (D-33, Q1 a). Sigue `observed`; solo lleva un marcador | `lib/bob/drilldown.ts` |
| Unvouched | Un bucket con cifras en un canal que declara la capacidad `coverage_records` y sin registro de cobertura que lo respalde (D-33, Q2 a). Sigue `observed`; solo lleva un marcador | `lib/bob/drilldown.ts` |
| Peso mecánico | El peso de MECA en la mezcla de ORGA y MECA, de 0 a 1, uno por organización en `bob.sentiment_config` (Slice 4, U1). NULL (o sin fila) es «sin mezcla»; 0 es un peso (solo ORGA). Se aplica al leer: cambiarlo no reescribe lecturas | `lib/bob/sentiment.ts`, `app/bob/sentiment` |
| Mezcla | La fila `blended` de `bob_sentiment_panel`: `(1 − w)·ORGA + w·MECA` sobre porcentajes. Solo existe con un peso; sin las dos fuentes observadas y con lecturas no tiene cifra y dice cuál falta | `lib/bob/sentiment.ts` |
| Foto de cola | Lo que el PBX manda cada 5 min por cola (`pbx.cola.foto`): en espera y agentes conectados, disponibles y en llamada. Se guarda en `proj_queue_snapshot` y se lee con `bob_queue_state` (contrato §6.9). Una fila por cola, nunca un total entre colas (FR-20). Con 10 min o más es «sin foto reciente» y no lleva cifras. No es la fila «Disponibles» | `lib/bob/queue.ts`, `app/bob/performance` |
| Total de fila | El total de una fila de la matriz de Rendimiento sobre canales y tipos de actor. Lo resuelve `bob.bob_cell_row_total` (BOb-engine #103); la web lo pinta y no decide nada. Una métrica sin fila es sin dato, nunca 0 | `lib/bob/cell-state.ts`, `lib/bob/matrix.ts` |
| Timer del evaluador | `bob-evaluar.timer` de systemd en el host: corre `bob_evaluate` de la organización de la caja cada 60 s como `bob_evaluador` (ADR 0004 de BOb-engine). Se empaqueta en `deploy/caja/evaluador`, copia fijada del motor | `deploy/caja/evaluador`, `docs/caja/instalar-y-volver-atras.md` |
| Sin lecturas | Una fuente de sentimiento observada con `labelled = 0`: un cero real, que no es una distribución y no tiene porcentajes. No es «—» (no observado) | `lib/bob/sentiment.ts` |

## Fuera de alcance
Lo que este proyecto explícitamente NO hace.

## Decisiones clave
Enlaces a ADRs en `docs/adr/`.
