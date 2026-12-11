/**
 * Личные настройки внешнего вида. Хранятся в браузере (localStorage),
 * не синхронизируются на сервер и не влияют на других пользователей.
 *
 * Общие настройки из серверного JSON (тема, размер шрифта, ping) остаются
 * как есть — этот модуль их не заменяет, а дополняет.
 */

export type AccentChoice = 'green' | 'blue' | 'violet' | 'orange' | 'cyan' | 'rose'
export type DensityChoice = 'compact' | 'normal' | 'spacious'
export type TopologyFlowBackground = 'dots' | 'lines' | 'none'

export interface PersonalPreferences {
  accent: AccentChoice
  density: DensityChoice
  /** Моноширинный шрифт для IP-адресов в таблицах и карточках. */
  monoIp: boolean
  /** Параметры отрисовки сетевых схем. */
  topologyLinkWidth: number
  topologyShowPorts: boolean
  topologyFlowBackground: TopologyFlowBackground
}

export interface AccentPalette {
  label: string
  /** Цвета для тёмной темы. */
  dark: { accent: string; hover: string; soft: string }
  /** Цвета для светлой темы — затемнённые, чтобы не «светились» на белом. */
  light: { accent: string; hover: string; soft: string }
}

export const PREFERENCES_STORAGE_KEY = 'nethelper-preferences'

/**
 * Палитры акцента отдельно для тёмной и светлой темы.
 * Значения green.dark и green.light в точности повторяют исходные --accent
 * из index.css, поэтому выбор по умолчанию ничего не меняет.
 */
export const ACCENT_COLORS: Record<AccentChoice, AccentPalette> = {
  green: {
    label: 'Зелёный',
    dark: { accent: '#36c98f', hover: '#49dba2', soft: 'rgba(54, 201, 143, .12)' },
    light: { accent: '#087a50', hover: '#0d8b5c', soft: 'rgba(19, 157, 105, .11)' },
  },
  blue: {
    label: 'Синий',
    dark: { accent: '#5aa2f0', hover: '#74b3f5', soft: 'rgba(90, 162, 240, .13)' },
    light: { accent: '#1f5fa8', hover: '#276fbf', soft: 'rgba(31, 95, 168, .11)' },
  },
  violet: {
    label: 'Фиолетовый',
    dark: { accent: '#9b86d8', hover: '#ae9ce2', soft: 'rgba(155, 134, 216, .14)' },
    light: { accent: '#5d4a9e', hover: '#6b57b0', soft: 'rgba(93, 74, 158, .11)' },
  },
  orange: {
    label: 'Оранжевый',
    dark: { accent: '#d9954f', hover: '#e3a668', soft: 'rgba(217, 149, 79, .14)' },
    light: { accent: '#9a5f1c', hover: '#ad6c25', soft: 'rgba(154, 95, 28, .11)' },
  },
  cyan: {
    label: 'Бирюзовый',
    dark: { accent: '#4fb6b9', hover: '#66c4c7', soft: 'rgba(79, 182, 185, .13)' },
    light: { accent: '#166e73', hover: '#1c8086', soft: 'rgba(22, 110, 115, .11)' },
  },
  rose: {
    label: 'Розовый',
    dark: { accent: '#d1748f', hover: '#dd8a9f', soft: 'rgba(209, 116, 143, .14)' },
    light: { accent: '#99405c', hover: '#ab4a68', soft: 'rgba(153, 64, 92, .11)' },
  },
}

export const ACCENT_ORDER: AccentChoice[] = ['green', 'blue', 'violet', 'orange', 'cyan', 'rose']

export const DENSITY_SCALE: Record<DensityChoice, number> = { compact: 0.9, normal: 1, spacious: 1.1 }

export const DEFAULT_PREFERENCES: PersonalPreferences = {
  accent: 'green',
  density: 'normal',
  monoIp: true,
  topologyLinkWidth: 2,
  topologyShowPorts: true,
  topologyFlowBackground: 'dots',
}

/**
 * Оформление, к которому возвращает кнопка «Сбросить оформление».
 * Тема и размер шрифта хранятся на сервере (общие для всех), остальное — личное.
 * Значения совпадают с текущим принятым видом приложения.
 */
export const APPEARANCE_RESET = {
  theme: 'light',
  fontSize: 17,
} as const

export interface PreferencesStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function browserStorage(): PreferencesStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const accentValues = new Set<string>(ACCENT_ORDER)
const densityValues = new Set<string>(Object.keys(DENSITY_SCALE))
const backgroundValues = new Set<string>(['dots', 'lines', 'none'])

/**
 * Приводит произвольный объект к допустимым настройкам.
 * Неизвестные и повреждённые значения заменяются значениями по умолчанию,
 * поэтому старые записи в localStorage не ломают интерфейс.
 */
export function normalizePreferences(value: unknown): PersonalPreferences {
  if (!value || typeof value !== 'object') return { ...DEFAULT_PREFERENCES }
  const source = value as Record<string, unknown>
  const accent = typeof source.accent === 'string' && accentValues.has(source.accent) ? source.accent as AccentChoice : DEFAULT_PREFERENCES.accent
  const density = typeof source.density === 'string' && densityValues.has(source.density) ? source.density as DensityChoice : DEFAULT_PREFERENCES.density
  const background = typeof source.topologyFlowBackground === 'string' && backgroundValues.has(source.topologyFlowBackground) ? source.topologyFlowBackground as TopologyFlowBackground : DEFAULT_PREFERENCES.topologyFlowBackground
  const linkWidth = typeof source.topologyLinkWidth === 'number' && Number.isFinite(source.topologyLinkWidth)
    ? Math.min(4, Math.max(1, Math.round(source.topologyLinkWidth)))
    : DEFAULT_PREFERENCES.topologyLinkWidth
  return {
    accent,
    density,
    monoIp: typeof source.monoIp === 'boolean' ? source.monoIp : DEFAULT_PREFERENCES.monoIp,
    topologyLinkWidth: linkWidth,
    topologyShowPorts: source.topologyShowPorts !== false,
    topologyFlowBackground: background,
  }
}

export function readPreferences(storage: PreferencesStorage | null = browserStorage()): PersonalPreferences {
  try {
    const raw = storage?.getItem(PREFERENCES_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    return normalizePreferences(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function writePreferences(preferences: PersonalPreferences, storage: PreferencesStorage | null = browserStorage()): void {
  try {
    storage?.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(normalizePreferences(preferences)))
  } catch {
    /* Оформление не должно мешать работе приложения. */
  }
}

/**
 * Значения CSS-переменных для выбранного акцента и темы.
 * Тёмная и светлая темы используют разные оттенки одного цвета.
 */
export function accentVariables(accent: AccentChoice, theme: 'dark' | 'light' = 'dark'): Record<string, string> {
  const colors = ACCENT_COLORS[accent][theme]
  return {
    '--accent': colors.accent,
    '--accent-hover': colors.hover,
    '--accent-soft': colors.soft,
  }
}

/** Множитель плотности для CSS-переменных. */
export function densityScale(density: DensityChoice): number {
  return DENSITY_SCALE[density]
}
