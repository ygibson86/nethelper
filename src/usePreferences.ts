import { useCallback, useSyncExternalStore } from 'react'
import {
  accentVariables,
  densityScale,
  readPreferences,
  writePreferences,
  type PersonalPreferences,
} from './preferences'
import { useNetHelper } from './store'

let cached: PersonalPreferences | undefined
const listeners = new Set<() => void>()

function snapshot(): PersonalPreferences {
  if (!cached) cached = readPreferences()
  return cached
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setPreferences(patch: Partial<PersonalPreferences>) {
  cached = { ...snapshot(), ...patch }
  writePreferences(cached)
  listeners.forEach((listener) => listener())
}

export function resetPreferences() {
  cached = readPreferences({ getItem: () => null, setItem: () => {}, removeItem: () => {} })
  try { localStorage.removeItem('nethelper-preferences') } catch { /* ignore */ }
  listeners.forEach((listener) => listener())
}

/** Личные настройки внешнего вида: хранятся в браузере, общие для вкладок. */
export function usePreferences() {
  const theme = useNetHelper((state) => state.settings.theme)
  const preferences = useSyncExternalStore(subscribe, snapshot, snapshot)
  const update = useCallback((patch: Partial<PersonalPreferences>) => setPreferences(patch), [])
  const reset = useCallback(() => resetPreferences(), [])
  // Акцент зависит от темы: в светлой используются затемнённые оттенки.
  const accentCss = accentVariables(preferences.accent, theme)
  return {
    preferences,
    update,
    reset,
    theme,
    accentCss,
    density: densityScale(preferences.density),
  }
}
