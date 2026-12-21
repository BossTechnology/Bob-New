// Canales de origen, inside «Identidad, idioma y canales» for admin (before
// BOB-50 it was the /bob/settings screen). Painting only: the shape of a source_key,
// the meaning of NULL and SR-1 are channel-sources.ts; the sentinel is the
// base's bob_source_key_unset().
import type { ChannelSourceRow, ChannelSourcesRead } from '@/lib/bob/channel-sources-db.ts'
import { sr1Refusal, type AdapterKind } from '@/lib/bob/channel-sources.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { ChannelEditor, NewChannel } from './channel-editor'
import tablero from './tablero.module.css'
import styles from './ajustes.module.css'

const TYPE: Record<string, string> = {
  bot: 'Bot', whatsapp: 'WhatsApp', voice: 'Voz', app: 'App', forms: 'Formularios', email: 'Correo',
  social: 'Redes sociales', retail: 'Tienda', google: 'Google', tickets: 'Tickets', chat: 'Chat', reddit: 'Reddit',
  website: 'Sitio web',
}
const ADAPTER: Record<AdapterKind, string> = {
  native_otel: 'OpenTelemetry nativo', signal_maker: 'Signal maker', external: 'Externo', synthetic: 'Sonda sintética',
}

function lagText(s: number | null, tech: boolean): string {
  if (s === null) return tech ? 'no declarado (NULL: no se evalúa un bucket abierto)' : 'Sin declarar'
  if (s === 0) return tech ? '0 s (en vivo)' : 'En vivo'
  return tech ? `${s} s` : s % 60 === 0 ? `${s / 60} min` : `${s} s`
}

// Viewer words: is the channel connected to a source of the box or not yet.
const viewerState = (c: ChannelSourceRow) => (c.key_unset ? 'Pendiente de conectar' : 'Conectado a una fuente')

function Sr1Line({ read, tech }: { read: ChannelSourcesRead; tech: boolean }) {
  const refusal = sr1Refusal(read.sr1)
  if (!tech) return null
  if (!refusal && read.sr1.kind === 'match') {
    return <p className={tablero.nota}>SR-1: el identificador de la organización («{read.sr1.slug}») es el tenant de la caja.</p>
  }
  return <p className={styles.refused} role="alert">{refusal} Mientras tanto no se puede declarar ni editar.</p>
}

export function CanalesDeOrigen({ a, canEdit, read }: { a: Audience; canEdit: boolean; read: ChannelSourcesRead }) {
  const tech = a === 'technical'
  const editable = canEdit && read.sr1.kind === 'match'
  return (
    <div className={styles.seccion}>
      <p className={tablero.nota}>
        {tech
          ? 'De dónde llega la señal de cada canal (bob.channels). La clave de fuente es el nombre de la fuente en la caja (bzzz.source); el retraso, cuánto tardan en llegar los datos de una interacción; el adaptador, cómo llegan. A quién se avisa se configura en AutoComm.'
          : 'Los canales de los que BOb recibe datos.'}
      </p>
      <Sr1Line read={read} tech={tech} />
      {read.channels.length === 0
        ? <p className={tablero.nota}>No hay canales declarados.{editable ? ' Declara el primero abajo.' : ''}</p>
        : read.channels.map((c) => (
          <section className={styles.card} key={c.id}>
            <div className={styles.cardHead}>
              <span className={styles.cardTitle}>{c.display_name}{c.active ? null : <span className={styles.dim}> (inactivo)</span>}</span>
              <span className={styles.dim}>{TYPE[c.channel_type] ?? c.channel_type}</span>
            </div>
            {tech ? (
              <dl className={styles.clock}>
                <dt>source_key</dt>
                <dd>{c.key_unset ? <span className={styles.dim}>sin clave de fuente: configurado, todavía no emite</span> : <code>{c.source_key}</code>}</dd>
                <dt>lag_seconds</dt>
                <dd>{lagText(c.lag_seconds, true)}</dd>
                <dt>adapter_kind</dt>
                <dd>{c.adapter_kind ? `${c.adapter_kind} · ${ADAPTER[c.adapter_kind]}` : <span className={styles.dim}>no declarado</span>}</dd>
              </dl>
            ) : (
              <dl className={styles.clock}>
                <dt>Estado</dt>
                <dd>{viewerState(c)}</dd>
                <dt>Retraso</dt>
                <dd>{lagText(c.lag_seconds, false)}</dd>
              </dl>
            )}
            {tech && editable ? (
              <details>
                <summary>Editar canal</summary>
                <ChannelEditor c={c} />
              </details>
            ) : null}
          </section>
        ))}
      {editable ? (
        <section className={styles.card}>
          <div className={styles.cardTitle}>Declarar un canal de origen</div>
          <NewChannel types={Object.entries(TYPE)} adapters={Object.entries(ADAPTER)} />
        </section>
      ) : null}
    </div>
  )
}
