export type Theme = 'dark' | 'light'
export type DeviceType = 'switch' | 'router' | 'pc' | 'server' | 'firewall' | 'access-point' | 'printer' | 'phone' | 'camera' | 'cloud' | 'ups' | 'nas' | 'patch-panel' | 'text' | 'group'
export type CableType = 'copper' | 'fiber' | 'dac' | 'wireless'
export type HandleSide = 'top' | 'bottom' | 'left' | 'right'
export type HandleLayout = Record<HandleSide, number>
export type PortStatus = 'active' | 'inactive' | 'disabled'

export type AccessMethod = 'ssh' | 'rdp'

export interface Manufacturer {
  id: string
  name: string
  abbreviation: string
  color: string
  deviceTypes: DeviceType[]
}

export interface NetworkSwitch {
  id: string
  hostname: string
  ip: string
  manufacturerId: string
  deviceType: DeviceType
  model: string
  accessMethods: AccessMethod[]
  description: string
  rackId?: string
  topologyId?: string
  webUrl?: string
  isCore?: boolean
  mac?: string
  uplinkSwitchId?: string
  uplinkSwitchAddress?: string
  uplinkPort?: string
  note?: string
}

export interface Rack {
  id: string
  name: string
  location: string
  group: string
  switchIds: string[]
}

export interface TopologyNode {
  id: string
  x: number
  y: number
  label: string
  text?: string
  name?: string
  type: DeviceType
  color: string
  manufacturerId?: string
  handles?: HandleLayout
  width?: number
  height?: number
  groupLabelPosition?: 'top' | 'center'
  switchId?: string
  ip?: string
  webUrl?: string
  ping?: boolean
  fontSize?: number
}

export interface TopologyLink {
  id: string
  source: string
  target: string
  sourceHandle?: string
  targetHandle?: string
  sourcePort: string
  targetPort: string
  cableType: CableType
  label?: string
  showLabel?: boolean
}

export interface Topology {
  id: string
  name: string
  description: string
  nodes: TopologyNode[]
  links: TopologyLink[]
}

export interface CorePort {
  id: string
  identifier: string
  status: PortStatus
  ip: string
  label: string
}

export interface CorePortRow {
  id: string
  label: string
  portIds: string[]
}

export interface CorePanel {
  id: string
  switchId: string
  model: string
  ports: CorePort[]
  rows: CorePortRow[]
  layoutTemplate: 'single-28' | 'stacked-56' | 'custom'
}

export interface AppSettings {
  theme: Theme
  fontSize: number
  portsPerRow: number
  pingEnabled: boolean
}

export interface ConfigTemplate {
  id: string
  vendor: 'eltex' | 'cisco'
  title: string
  description: string
  body: string
  updatedAt: string
  favorite?: boolean
}

/**
 * Модель оборудования из справочника.
 * Справочник необязателен: поле `model` у устройства остаётся свободным текстом,
 * поэтому старые данные и импорт без справочника продолжают работать.
 */
export interface DeviceModel {  id: string
  /** Производитель, к которому относится модель. */
  manufacturerId: string
  /** Название модели так, как его пишут на устройстве. */
  name: string
  /** Типы оборудования, для которых применима модель. */
  deviceTypes: DeviceType[]
}

/**
 * Принтер из реестра сетевых принтеров.
 * Отдельный список, не пересекается с оборудованием в шкафах.
 */
export interface Printer {
  id: string
  /** Имя очереди или принтера. */
  name: string
  /** Текущий IPv4. Может быть пустым: адрес ещё не выдан или принтер перенаправлен. */
  ip: string
  /** Место установки. */
  location: string
  /** Модель. Необязательна. */
  model: string
  /** Состояние очереди из выгрузки принт-сервера: Готов, Отключен и т.п. */
  state?: string
  /** Комментарий из выгрузки: там бывает и место, и модель, и служебные пометки. */
  note?: string
  /** true, если адрес выдан системой и ещё не заведён на принт-сервере. */
  ipIssued?: boolean
  /** Когда адрес выдан (ISO). */
  issuedAt?: string
  /** Когда запись последний раз встречалась в выгрузке принт-сервера (ISO). */
  seenAt?: string
  /** true, если принтера нет в выгрузке принт-сервера: заведён только в NetHelper. */
  notOnServer?: boolean
  /** Результат последней проверки ICMP: отвечает ли устройство по адресу. */
  reachable?: boolean
  /** Когда проверяли доступность (ISO). */
  checkedAt?: string
}

/** Итог импорта выгрузки принт-сервера. */
export interface PrinterImportResult {
  created: number
  updated: number
  unchanged: number
  skipped: number
  warnings: string[]
}

export interface AppData {
  version: number
  manufacturers: Manufacturer[]
  switches: NetworkSwitch[]
  racks: Rack[]
  groups?: string[]
  topologies: Topology[]
  corePanels: CorePanel[]
  settings: AppSettings
  configTemplates: ConfigTemplate[]
  /** Справочник моделей. Необязателен: если его нет, работают свободные значения. */
  models?: DeviceModel[]
  /** Реестр принтеров. Отдельный список, не связан со шкафами. */
  printers?: Printer[]
}
