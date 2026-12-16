import styles from './tablero.module.css'

// The place of a figure nobody produces yet. It never stands for a zero.
export const SIN_DATO = 'Sin dato'

export function SinDato({ porque = 'BOb todavía no recibe este dato.' }: { porque?: string }) {
  return <p className={styles.sinDato} title={porque}>{SIN_DATO}<small>{porque}</small></p>
}
