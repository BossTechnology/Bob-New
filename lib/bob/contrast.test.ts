// WCAG AA (1.4.3): the gray «No se mide aquí» and its note under a row are
// read text, so they need 4.5:1 on the page's white. The guard reads the
// stylesheet the screens use, resolves the variables of `.page`, and measures
// every rule that styles `.notMeasured`. It finds them; it does not list them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const CSS = readFileSync(new URL('../../app/bob/performance/matrix.module.css', import.meta.url), 'utf8')

function vars(): Map<string, string> {
  const page = /\.page\s*\{([^}]*)\}/.exec(CSS)![1]
  return new Map([...page.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})/g)].map((m) => [m[1], m[2]]))
}

function luminance(hex: string): number {
  const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('the gray of «No se mide aquí» reads at 4.5:1 or more on white', () => {
  const v = vars()
  const white = v.get('--white')!
  const rules = [...CSS.matchAll(/([^{}]*\.notMeasured[^{}]*)\{([^}]*)\}/g)]
  assert.ok(rules.length > 0, 'no rule styles .notMeasured')
  const selectors = rules.map((r) => r[1].trim()).join(' ')
  assert.match(selectors, /\.noRow\.notMeasured/)
  assert.match(selectors, /\.source\.notMeasured/)
  for (const [, sel, body] of rules) {
    const color = /(?:^|;|\s)color\s*:\s*([^;]+)/.exec(body)?.[1].trim()
    assert.ok(color, `${sel.trim()}: no color`)
    const hex = color.startsWith('var(') ? v.get(color.slice(4, -1).trim()) : color
    assert.ok(hex, `${sel.trim()}: ${color} is not resolved`)
    assert.ok(contrast(hex, white) >= 4.5, `${sel.trim()}: ${hex} is ${contrast(hex, white).toFixed(2)}:1`)
  }
})

test('the guard can fail: the gray the cells already use is under 4.5:1', () => {
  assert.ok(contrast(vars().get('--gray-light')!, vars().get('--white')!) < 4.5)
})
