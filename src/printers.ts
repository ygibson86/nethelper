import type { AppData, Printer, PrinterImportResult } from './types'

/** Подсеть, из которой выдаются адреса принтерам. */
export const PRINTER_SUBNET = '10.109.36.0/24'
export const PRINTER_PREFIX = '10.109.36.'

/** Адреса, которые нельзя выдавать: сеть, шлюз и верх диапазона. */
export const PRINTER_RESERVED = new Set(['10.109.36.0', '10.109.36.1', '10.109.36.255'])

/** Насколько старой может быть выгрузка, прежде чем показать предупреждение. */
export const IMPORT_STALE_DAYS = 7

const ipv4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/

export const isIpv4 = (value: string) => ipv4.test(value.trim())

/** Числовой ключ для сортировки адресов: строкой они сортируются неверно. */
export function ipSortKey(ip: string): string {
  const parts = ip.trim().split('.')
  if (parts.length !== 4 || !parts.every((part) => /^\d+$/.test(part))) return `~${ip}`
  return parts.map((part) => String(Number(part)).padStart(3, '0')).join('.')
}

/** Сортировка принтеров по IP с пустыми адресами в конце. */
export function comparePrinterIp(left: Printer, right: Printer): number {
  if (!left.ip && !right.ip) return left.name.localeCompare(right.name, 'ru', { numeric: true })
  if (!left.ip) return 1
  if (!right.ip) return -1
  return ipSortKey(left.ip).localeCompare(ipSortKey(right.ip)) || left.name.localeCompare(right.name, 'ru', { numeric: true })
}

/** Сортировка по имени. */
export function comparePrinterName(left: Printer, right: Printer): number {
  return left.name.localeCompare(right.name, 'ru', { numeric: true })
}

/**
 * Разбор CSV принт-сервера. Поддерживает два формата:
 *  - новый: отдельные колонки Name, IP, Location, Model, Status (UTF-8 BOM, «;»);
 *  - старый: IP лежит в «Комментариях», место и модель — там же через `|` (CP1251).
 */
export function parsePrinterCsv(text: string): { printers: Omit<Printer, 'id'>[]; warnings: string[] } {
  const warnings: string[] = []
  const rows = parseCsv(text)
  if (!rows.length) return { printers: [], warnings: ['Файл пуст.'] }

  const header = rows[0].map((cell) => cell.trim().toLowerCase())
  const find = (...names: string[]) => header.findIndex((cell) => names.some((name) => cell === name || cell.startsWith(name)))

  const nameCol = find('имя принтера', 'name', 'принтер')
  const stateCol = find('состояние очереди', 'состояние', 'status')
  const ipCol = find('ip', 'ip-адрес')
  const locationCol = find('location', 'место')
  const modelCol = find('model', 'модель')
  const commentCol = find('комментарии', 'комментарий', 'comment')

  if (nameCol < 0) return { printers: [], warnings: ['В первой строке нет колонки «Имя принтера».'] }

  // Новый формат узнаём по отдельной колонке IP.
  const newFormat = ipCol >= 0 && header[ipCol] === 'ip'

  const printers: Omit<Printer, 'id'>[] = []
  let skipped = 0

  for (const row of rows.slice(1)) {
    const name = (row[nameCol] ?? '').trim()
    if (!name) continue

    const state = stateCol >= 0 ? (row[stateCol] ?? '').trim() : ''
    let ip = ''
    let location = ''
    let model = ''
    let comment = ''

    if (newFormat) {
      const rawIp = (row[ipCol] ?? '').trim()
      ip = isIpv4(rawIp) ? rawIp : ''
      if (locationCol >= 0) location = (row[locationCol] ?? '').trim()
      if (modelCol >= 0) model = (row[modelCol] ?? '').trim()
      if (commentCol >= 0) comment = (row[commentCol] ?? '').trim()
    } else {
      // Старый формат: адрес и текстовые поля смешаны в комментарии.
      comment = commentCol >= 0 ? (row[commentCol] ?? '').trim() : ''
      const ipMatch = comment.match(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/)
      let rest = comment
      if (ipMatch && isIpv4(ipMatch[1])) {
        ip = ipMatch[1]
        rest = comment.replace(ipMatch[1], '').replace(/^[|\s,;]+/, '').trim()
      }
      if (rest) {
        const chunks = rest.split('|').map((chunk) => chunk.trim()).filter(Boolean)
        location = chunks[0] ?? ''
        model = chunks.slice(1).join(' ').trim()
        // Без разделителя одинокая строка вида «HP LJ P2055dn» считается моделью.
        if (!model && chunks.length === 1 && /[A-Za-z]/.test(location) && /\d/.test(location) && location.length < 40) {
          model = location
          location = ''
        }
      }
    }

    printers.push({ name, ip, location, model, state: state || undefined, note: comment || undefined })
  }

  if (skipped) warnings.push(`Пропущено строк с другими серверами: ${skipped}`)
  return { printers, warnings }
}

/** Минимальный разбор CSV с кавычками и переводами строк внутри поля. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1 }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',' || char === ';') { row.push(field); field = '' }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (char !== '\r') field += char
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter((cells) => cells.some((cell) => cell.trim()))
}

/**
 * Объединение выгрузки с текущим реестром.
 * Совпадение по имени (без учёта регистра). Существующие IP не затираются,
 * если в выгрузке адреса нет: ручные правки важнее.
 */
export function mergePrinters(current: Printer[], incoming: Omit<Printer, 'id'>[], now = new Date().toISOString()): { printers: Printer[]; result: PrinterImportResult } {
  const byName = new Map(current.map((printer) => [printer.name.trim().toLowerCase(), printer]))
  const result: PrinterImportResult = { created: 0, updated: 0, unchanged: 0, skipped: 0, warnings: [] }
  const next: Printer[] = [...current]

  for (const item of incoming) {
    const key = item.name.trim().toLowerCase()
    const existing = byName.get(key)

    if (!existing) {
      const created: Printer = { ...item, id: `printer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, seenAt: now }
      next.push(created)
      byName.set(key, created)
      result.created += 1
      continue
    }

    const patch: Partial<Printer> = { seenAt: now }
    if (item.ip && item.ip !== existing.ip) patch.ip = item.ip
    if (item.location && item.location !== existing.location) patch.location = item.location
    if (item.model && item.model !== existing.model) patch.model = item.model
    if (item.state !== undefined && item.state !== existing.state) patch.state = item.state
    if (item.note !== undefined && item.note !== existing.note) patch.note = item.note

    if (Object.keys(patch).length === 1) { result.unchanged += 1; continue }
    Object.assign(existing, patch)
    result.updated += 1
  }

  // Дубли IP внутри реестра
  const byIp = new Map<string, string[]>()
  for (const printer of next) {
    if (!printer.ip) continue
    byIp.set(printer.ip, [...(byIp.get(printer.ip) ?? []), printer.name])
  }
  for (const [ip, names] of byIp) {
    if (names.length > 1) result.warnings.push(`IP ${ip} указан у нескольких принтеров: ${names.join(', ')}`)
  }

  return { printers: next, result }
}

/** Все адреса, которые нельзя выдавать: занятые в реестре и в инвентаре оборудования. */
export function occupiedAddresses(data: AppData): Set<string> {
  const occupied = new Set<string>()
  for (const printer of data.printers ?? []) {
    const ip = printer.ip.trim()
    if (ip) occupied.add(ip)
  }
  for (const device of data.switches) {
    const ip = device.ip.trim()
    if (ip) occupied.add(ip)
  }
  for (const topology of data.topologies) {
    for (const node of topology.nodes) {
      const ip = (node.ip ?? '').trim()
      if (ip) occupied.add(ip)
    }
  }
  return occupied
}

/** Кандидаты на выдачу: свободные адреса подсети принтеров. */
export function freeCandidates(data: AppData): string[] {
  const occupied = occupiedAddresses(data)
  const free: string[] = []
  for (let last = 2; last <= 254; last += 1) {
    const ip = `${PRINTER_PREFIX}${last}`
    if (PRINTER_RESERVED.has(ip) || occupied.has(ip)) continue
    free.push(ip)
  }
  return free
}

/** Префикс имени принтера площадки. */
export const PRINTER_NAME_PREFIX = 'RU02P'

/**
 * Имя по адресу: последний октет становится номером.
 * 10.109.36.65 → RU02P065, 10.109.36.216 → RU02P216.
 */
export function nameFromIp(ip: string): string {
  const octet = Number(ip.trim().split('.').pop())
  if (!Number.isSafeInteger(octet) || octet < 1 || octet > 254) return `${PRINTER_NAME_PREFIX}${ip.replace(/\D/g, '').slice(-3)}`
  return `${PRINTER_NAME_PREFIX}${String(octet).padStart(3, '0')}`
}

/**
 * Подбирает свободный адрес вместе с именем под него.
 * Идём по адресам по порядку, отбрасываем занятые в реестре, инвентаре и отвечающие
 * на ICMP, а также те, чьё имя уже занято. Возвращает первую подходящую пару.
 */
export async function pickPrinterSlot(
  data: AppData,
  probe: (hosts: string[]) => Promise<{ host: string; alive: boolean }[]>,
  batchSize = 16,
): Promise<{ ip: string; name: string } | null> {
  const free = freeCandidates(data)
  const usedNames = new Set((data.printers ?? []).map((printer) => printer.name.trim().toLowerCase()))

  for (let index = 0; index < free.length; index += batchSize) {
    const batch = free.slice(index, index + batchSize)
    // Имя считаем заранее: занятые имена отбрасываем до проверки по сети.
    const viable = batch.filter((ip) => !usedNames.has(nameFromIp(ip).toLowerCase()))
    if (!viable.length) continue

    let alive = new Set<string>()
    try {
      const results = await probe(viable)
      alive = new Set(results.filter((item) => item.alive).map((item) => item.host))
    } catch {
      // Ошибка API — пропускаем пачку, а не считаем все адреса занятыми.
      continue
    }

    const ip = viable.find((candidate) => !alive.has(candidate))
    if (ip) return { ip, name: nameFromIp(ip) }
  }
  return null
}

/**
 * Берёт кандидатов пачками и проверяет ICMP. Возвращает первый адрес,
 * который не ответил. Выгрузка принт-сервера — основной источник занятости,
 * ping лишь дополнительная защита от неизвестных устройств.
 */
export function pickFreeIp(candidates: string[], probe: (hosts: string[]) => Promise<{ host: string; alive: boolean }[]>, batchSize = 16): Promise<string | null> {
  const run = async (): Promise<string | null> => {
    for (let index = 0; index < candidates.length; index += batchSize) {
      const batch = candidates.slice(index, index + batchSize)
      let results: { host: string; alive: boolean }[] = []
      try {
        results = await probe(batch)
      } catch {
        // При ошибке API считать всю пачку занятой неверно — пропускаем её.
        continue
      }
      const alive = new Set(results.filter((item) => item.alive).map((item) => item.host))
      const found = batch.find((ip) => !alive.has(ip))
      if (found) return found
    }
    return null
  }
  return run()
}

/** Сколько дней прошло с даты, если она задана. */
export function daysSince(iso: string | undefined): number | null {
  if (!iso) return null
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return null
  return Math.floor((Date.now() - time) / 86_400_000)
}

/** Признаки странностей в записи принтера — показываем в таблице, не исправляем. */
export function printerWarnings(printer: Printer, all: Printer[]): string[] {
  const warnings: string[] = []
  const ip = printer.ip.trim()
  if (!ip) warnings.push('IP не указан')
  else if (!isIpv4(ip)) warnings.push('IP некорректный')
  else if (!ip.startsWith(PRINTER_PREFIX)) warnings.push('IP вне подсети принтеров')
  if (ip) {
    const same = all.filter((other) => other.id !== printer.id && other.ip.trim() === ip)
    if (same.length) warnings.push(`IP занят также: ${same.map((other) => other.name).join(', ')}`)
  }
  if (!printer.location) warnings.push('место не указано')
  if (!printer.model) warnings.push('модель не указана')
  if (printer.ipIssued) warnings.push('адрес выдан системой, не заведён на принт-сервере')
  if (printer.notOnServer) warnings.push('нет на принт-сервере')
  return warnings
}

/** Адреса из подсети принтеров, которые отвечают, но отсутствуют в реестре. */
export function unknownResponders(printers: Printer[], responders: string[]): string[] {
  const known = new Set(printers.map((printer) => printer.ip.trim()).filter(Boolean))
  return responders.filter((ip) => ip.startsWith(PRINTER_PREFIX) && !known.has(ip)).sort((left, right) => ipSortKey(left).localeCompare(ipSortKey(right)))
}

/** Полное сканирование подсети принтеров через ICMP, пачками. */
export async function scanSubnet(
  probe: (hosts: string[]) => Promise<{ host: string; alive: boolean }[]>,
  batchSize = 32,
): Promise<{ alive: string[]; failedBatches: number; totalBatches: number }> {
  const all: string[] = []
  for (let last = 2; last <= 254; last += 1) all.push(`${PRINTER_PREFIX}${last}`)

  const alive: string[] = []
  let failedBatches = 0
  let totalBatches = 0

  for (let index = 0; index < all.length; index += batchSize) {
    const batch = all.slice(index, index + batchSize)
    totalBatches += 1
    try {
      const results = await probe(batch)
      for (const item of results) if (item.alive) alive.push(item.host)
    } catch {
      // Пачка не проверилась (сеть или лимит API) — считаем и продолжаем.
      failedBatches += 1
    }
  }
  return { alive: alive.sort((left, right) => ipSortKey(left).localeCompare(ipSortKey(right))), failedBatches, totalBatches }
}
