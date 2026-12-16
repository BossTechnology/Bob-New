// One figure as bob answered for it: the tone says how it reads, and a word
// never looks like a number.
import type { Paint } from '@/lib/bob/screen-copy.ts'
import styles from './tablero.module.css'

const TONE: Record<Paint['tone'], string> = {
  value: '', zero: '', noRow: styles.palabra, notConfigured: styles.inactivo, notMeasured: styles.palabra, empty: '',
}

export function Cifra({ p, className = '' }: { p: Paint; className?: string }) {
  return <span className={`${className} ${TONE[p.tone]}`} title={p.title}>{p.text}{p.open && <sup title={p.open}>*</sup>}</span>
}
