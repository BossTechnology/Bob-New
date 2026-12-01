// Configuración · Canales de origen. Painting only: the shape of a source_key,
// the meaning of NULL and SR-1 are channel-sources.ts; the sentinel is the
// base's bob_source_key_unset().
import type { ChannelSourceRow, ChannelSourcesRead } from '@/lib/bob/channel-sources-db.ts'
import { sr1Refusal, type AdapterKind } from '@/lib/bob/channel-sources.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { ScreenNav } from '../screen-parts'
import { ChannelEditor, NewChannel } from './channel-editor'
import matrix from '../performance/matrix.module.css'
import styles from '../umbrales.module.css'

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
    return <p className={matrix.legend}>SR-1: el identificador de la organización («{read.sr1.slug}») es el tenant de la caja.</p>
  }
  return <p className={styles.refused} role="alert">{refusal} Mientras tanto no se puede declarar ni editar.</p>
}

export function SettingsView({ a, canEdit, read }: { a: Audience; canEdit: boolean; read: ChannelSourcesRead }) {
  const tech = a === 'technical'
  const editable = canEdit && read.sr1.kind === 'match'
  return (
    <main className={matrix.page}>
      <ScreenNav current="settings" />
      <div className={matrix.sectionLabel}>{tech ? 'Configuración · Canales de origen (bob.channels)' : 'Configuración · Canales'}</div>
      <p className={matrix.legend}>
        {tech
          ? 'De dónde llega la señal de cada canal. La clave de fuente es el nombre de la fuente en la caja (bzzz.source); el retraso, cuánto tardan en llegar los datos de una interacción; el adaptador, cómo llegan. Las alertas se envían desde otra pantalla.'
          : 'Los canales de los que BOb recibe datos.'}
      </p>
      <Sr1Line read={read} tech={tech} />
      {read.channels.length === 0
        ? <p className={matrix.legend}>No hay canales declarados.{editable ? ' Declara el primero abajo.' : ''}</p>
        : (
          <table className={matrix.table}>
            <thead>
              {tech
                ? <tr><th>Canal</th><th>Tipo</th><th>source_key</th><th>lag_seconds</th><th>adapter_kind</th>{editable ? <th>Editar</th> : null}</tr>
                : <tr><th>Canal</th><th>Tipo</th><th>Estado</th><th>Retraso</th></tr>}
            </thead>
            <tbody>
              {read.channels.map((c) => (
                <tr key={c.id}>
                  <td>{c.display_name}{c.active ? null : <span className={styles.dim}> (inactivo)</span>}</td>
                  <td>{TYPE[c.channel_type] ?? c.channel_type}</td>
                  {tech ? (
                    <>
                      <td>{c.key_unset ? <span className={styles.dim}>sin clave de fuente: configurado, todavía no emite</span> : <code>{c.source_key}</code>}</td>
                      <td>{lagText(c.lag_seconds, true)}</td>
                      <td>{c.adapter_kind ? `${c.adapter_kind} · ${ADAPTER[c.adapter_kind]}` : <span className={styles.dim}>no declarado</span>}</td>
                      {editable ? <td><ChannelEditor c={c} /></td> : null}
                    </>
                  ) : (
                    <>
                      <td>{viewerState(c)}</td>
                      <td>{lagText(c.lag_seconds, false)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {editable ? <NewChannel types={Object.entries(TYPE)} adapters={Object.entries(ADAPTER)} /> : null}
    </main>
  )
}
