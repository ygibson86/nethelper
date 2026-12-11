import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ACCENT_ORDER,
  APPEARANCE_RESET,
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  accentVariables,
  densityScale,
  normalizePreferences,
  readPreferences,
  writePreferences,
} from '../src/preferences.ts'

const memoryStorage = () => {
  const data = new Map()
  return {
    data,
    getItem: (key) => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => { data.set(key, String(value)) },
    removeItem: (key) => { data.delete(key) },
  }
}

test('preferences roundtrip and defaults', () => {
  const storage = memoryStorage()
  assert.deepEqual(readPreferences(storage), DEFAULT_PREFERENCES)
  assert.equal(DEFAULT_PREFERENCES.monoIp, true)

  writePreferences({ ...DEFAULT_PREFERENCES, accent: 'blue', density: 'compact', monoIp: false }, storage)
  const stored = JSON.parse(storage.data.get(PREFERENCES_STORAGE_KEY))
  assert.equal(stored.accent, 'blue')
  assert.equal(stored.density, 'compact')
  assert.equal(stored.monoIp, false)

  const read = readPreferences(storage)
  assert.equal(read.accent, 'blue')
  assert.equal(read.density, 'compact')
  assert.equal(read.monoIp, false)
})

test('unknown and broken values fall back to defaults without throwing', () => {
  assert.deepEqual(normalizePreferences(null), DEFAULT_PREFERENCES)
  assert.deepEqual(normalizePreferences('garbage'), DEFAULT_PREFERENCES)
  assert.deepEqual(normalizePreferences({ accent: 'neon', density: 'huge', topologyFlowBackground: 'stripes' }), DEFAULT_PREFERENCES)

  const storage = memoryStorage()
  storage.setItem(PREFERENCES_STORAGE_KEY, '{not json')
  assert.deepEqual(readPreferences(storage), DEFAULT_PREFERENCES)
})

test('topology settings are clamped to safe ranges', () => {
  assert.equal(normalizePreferences({ topologyLinkWidth: 0 }).topologyLinkWidth, 1)
  assert.equal(normalizePreferences({ topologyLinkWidth: 99 }).topologyLinkWidth, 4)
  assert.equal(normalizePreferences({ topologyLinkWidth: 2.6 }).topologyLinkWidth, 3)
  assert.equal(normalizePreferences({ topologyLinkWidth: Number.NaN }).topologyLinkWidth, DEFAULT_PREFERENCES.topologyLinkWidth)
  assert.equal(normalizePreferences({ topologyShowPorts: false }).topologyShowPorts, false)
  assert.equal(normalizePreferences({}).topologyShowPorts, true)
})

test('accent options expose CSS variables for every choice', () => {
  for (const accent of ACCENT_ORDER) {
    for (const theme of ['dark', 'light']) {
      const vars = accentVariables(accent, theme)
      assert.match(vars['--accent'], /^#[0-9a-f]{6}$/i)
      assert.match(vars['--accent-hover'], /^#[0-9a-f]{6}$/i)
      assert.match(vars['--accent-soft'], /^rgba\(/)
    }
  }
  assert.equal(new Set(ACCENT_ORDER.map((accent) => accentVariables(accent, 'dark')['--accent'])).size, ACCENT_ORDER.length)
})

test('default accent keeps the original theme colours', () => {
  // Значения взяты из index.css: выбор по умолчанию не должен менять оформление.
  assert.equal(accentVariables('green', 'dark')['--accent'], '#36c98f')
  assert.equal(accentVariables('green', 'dark')['--accent-hover'], '#49dba2')
  assert.equal(accentVariables('green', 'dark')['--accent-soft'], 'rgba(54, 201, 143, .12)')
  assert.equal(accentVariables('green', 'light')['--accent'], '#087a50')
  assert.equal(accentVariables('green', 'light')['--accent-hover'], '#0d8b5c')
  assert.equal(accentVariables('green', 'light')['--accent-soft'], 'rgba(19, 157, 105, .11)')
})

test('light theme accents are darker than the dark theme variants', () => {
  const luminance = (hex) => {
    const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    return channels.reduce((sum, value) => sum + (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4), 0)
  }
  for (const accent of ACCENT_ORDER) {
    assert.ok(
      luminance(accentVariables(accent, 'light')['--accent']) < luminance(accentVariables(accent, 'dark')['--accent']),
      `light accent for ${accent} should be darker`,
    )
  }
})

test('reset target keeps the accepted appearance', () => {
  assert.equal(APPEARANCE_RESET.theme, 'light')
  assert.equal(APPEARANCE_RESET.fontSize, 17)
  assert.deepEqual(DEFAULT_PREFERENCES, {
    accent: 'green',
    density: 'normal',
    monoIp: true,
    topologyLinkWidth: 2,
    topologyShowPorts: true,
    topologyFlowBackground: 'dots',
  })
})

test('density scale is ordered and storage failures never break the interface', () => {
  assert.ok(densityScale('compact') < densityScale('normal'))
  assert.ok(densityScale('normal') < densityScale('spacious'))
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => { throw new Error('denied') } }
  assert.deepEqual(readPreferences(broken), DEFAULT_PREFERENCES)
  assert.doesNotThrow(() => writePreferences(DEFAULT_PREFERENCES, broken))
})
