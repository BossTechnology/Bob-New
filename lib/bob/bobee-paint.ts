// The cells a BObee answer rests on, painted with Slice 3's words
// (screen-copy.ts): a state that is not observed is never a zero, and
// not_observed is the dash. Pure: no React.
import { paintCell, type Audience, type Paint } from './screen-copy.ts'
import type { BobeeCell } from './bobee.ts'

export function paintBobeeCell(c: BobeeCell, a: Audience): Paint {
  const state = {
    state: c.state, reasons: c.reasons, provisional: false, value: c.value,
    coverage: { n: c.state === 'observed' ? 1 : 0, m: 1, excluded: [] },
  }
  if (c.state !== 'observed') return paintCell({ kind: 'no_row', state }, a)
  if (c.value === null) return paintCell({ kind: 'no_row' }, a)
  return { tone: c.value === 0 ? 'zero' : 'value', text: String(c.value) }
}
