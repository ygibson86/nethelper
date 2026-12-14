import assert from 'node:assert/strict'
import test from 'node:test'
import {
  IMPORT_STALE_DAYS,
  PRINTER_PREFIX,
  PRINTER_RESERVED,
  PRINTER_SUBNET,
  comparePrinterIp,
  comparePrinterName,
  daysSince,
  freeCandidates,
  ipSortKey,
  isIpv4,
  mergePrinters,
  nameFromIp,
  occupiedAddresses,
  parsePrinterCsv,
  pickPrinterSlot,
  printerWarnings,
} from '../src/printers.ts'

const printer = (over) => ({ id: over.name ?? 'p', name: '', ip: '', location: '', model: '', ...over })

test('подсеть выдачи только 10.109.36.0/24', () => {
  assert.equal(PRINTER_SUBNET, '10.109.36.0/24')
  assert.equal(PRINTER_PREFIX, '10.109.36.')
  assert.ok(PRINTER_RESERVED.has('10.109.36.0'))
  assert.ok(PRINTER_RESERVED.has('10.109.36.1'))
  assert.ok(PRINTER_RESERVED.has('10.109.36.255'))
})

test('проверка IPv4 отсекает мусор', () => {
  assert.equal(isIpv4('10.109.36.5'), true)
  assert.equal(isIpv4(' 10.109.36.5 '), true)
  assert.equal(isIpv4('10.109.36.256'), false)
  assert.equal(isIpv4('10.109.36'), false)
  assert.equal(isIpv4('abc'), false)
  assert.equal(isIpv4(''), false)
})

test('числовая сортировка IP: .10 идёт перед .100', () => {
  assert.ok(ipSortKey('10.109.36.10') < ipSortKey('10.109.36.100'))
  assert.ok(ipSortKey('10.109.36.9') < ipSortKey('10.109.36.10'))
  assert.ok(ipSortKey('10.109.36.2') < ipSortKey('10.109.36.22'))
})

test('сортировка принтеров: пустые адреса в конце', () => {
  const list = [
    printer({ name: 'b', ip: '10.109.36.100' }),
    printer({ name: 'a', ip: '10.109.36.2' }),
    printer({ name: 'c', ip: '' }),
  ]
  assert.deepEqual(list.sort(comparePrinterIp).map((item) => item.name), ['a', 'b', 'c'])
  assert.deepEqual(list.sort(comparePrinterName).map((item) => item.name), ['a', 'b', 'c'])
})

test('имя строится из последнего октета', () => {
  assert.equal(nameFromIp('10.109.36.65'), 'RU02P065')
  assert.equal(nameFromIp('10.109.36.216'), 'RU02P216')
  assert.equal(nameFromIp('10.109.36.5'), 'RU02P005')
  assert.equal(nameFromIp('10.109.36.254'), 'RU02P254')
})

test('свободные кандидаты исключают занятое и зарезервированное', () => {
  const data = {
    switches: [{ ip: '10.109.36.2' }],
    printers: [{ ip: '10.109.36.3' }, { ip: '10.109.36.4' }],
    topologies: [{ nodes: [{ ip: '10.109.36.5' }] }],
  }
  const occupied = occupiedAddresses(data)
  assert.ok(occupied.has('10.109.36.2'))
  assert.ok(occupied.has('10.109.36.3'))
  assert.ok(occupied.has('10.109.36.5'))

  const free = freeCandidates(data)
  assert.ok(!free.includes('10.109.36.0'), 'сеть не выдаём')
  assert.ok(!free.includes('10.109.36.1'), 'шлюз не выдаём')
  assert.ok(!free.includes('10.109.36.255'), 'broadcast не выдаём')
  assert.ok(!free.includes('10.109.36.2'))
  assert.ok(!free.includes('10.109.36.3'))
  assert.ok(free.includes('10.109.36.6'))
  assert.ok(free.every((ip) => ip.startsWith('10.109.36.')))
})

test('выдача берёт первый свободный адрес и имя под него', async () => {
  const data = {
    switches: [{ ip: '10.109.36.2' }, { ip: '10.109.36.3' }],
    printers: [],
    topologies: [],
  }
  // API говорит, что .4 и .5 живые, остальные молчат
  const probe = async (hosts) => hosts.map((host) => ({ host, alive: host === '10.109.36.4' || host === '10.109.36.5' }))
  const slot = await pickPrinterSlot(data, probe)
  assert.equal(slot.ip, '10.109.36.6')
  assert.equal(slot.name, 'RU02P006')
})

test('выдача пропускает адрес, чьё имя уже занято', async () => {
  const data = {
    switches: [],
    printers: [{ name: 'RU02P002', ip: '' }],
    topologies: [],
  }
  const slot = await pickPrinterSlot(data, async (hosts) => hosts.map((host) => ({ host, alive: false })))
  assert.equal(slot.name, 'RU02P003', 'RU02P002 занято, берём следующий')
  assert.equal(slot.ip, '10.109.36.3')
})

test('ошибка API не выдаёт занятый адрес за свободный', async () => {
  const data = { switches: [], printers: [], topologies: [] }
  let calls = 0
  const probe = async (hosts) => {
    calls += 1
    if (calls === 1) throw new Error('network')
    // вторая пачка: всё живое
    return hosts.map((host) => ({ host, alive: true }))
  }
  const slot = await pickPrinterSlot(data, probe, 4)
  // первая пачка пропущена, вторая целиком занята -> дальше третья
  assert.ok(slot === null || !slot.ip.endsWith('.2'))
})

test('разбор нового формата CSV: IP, место и модель отдельными колонками', () => {
  const csv = [
    'Name;IP;Location;Comment;Model',
    'RU02P001;10.109.36.139;АДМИНИСТРАЦИЯ;примечание;HP LaserJet M402',
    'RU02P002;10.109.36.2;ЛВТ RIGIT;;Generic / Text Only',
    'z_ru02_int1;10.109.36.5;;;;',
  ].join('\n')

  const { printers } = parsePrinterCsv(csv)
  assert.equal(printers.length, 3)
  assert.deepEqual(
    { name: printers[0].name, ip: printers[0].ip, location: printers[0].location, model: printers[0].model },
    { name: 'RU02P001', ip: '10.109.36.139', location: 'АДМИНИСТРАЦИЯ', model: 'HP LaserJet M402' },
  )
  assert.equal(printers[1].model, 'Generic / Text Only')
  assert.equal(printers[1].location, 'ЛВТ RIGIT')
  assert.equal(printers[0].note, 'примечание')
})

test('разбор старого формата CSV: IP в комментарии, место через |', () => {
  const csv = [
    'Имя принтера,Состояние очереди,Число заданий в очереди,Имя сервера,Имя драйвера,Версия драйвера,Тип драйвера,Комментарии',
    'RU02P001,Готов,0,server,driver,1.0,Тип 3,10.109.36.139',
    'RU01P101,Готов,0,server,driver,1.0,Тип 3,IT Department | HP LJ P2055dn',
    'RU02P002,Готов,0,server,driver,1.0,Тип 3,',
  ].join('\n')

  const { printers } = parsePrinterCsv(csv)
  assert.equal(printers[0].ip, '10.109.36.139')
  assert.equal(printers[0].location, '')
  assert.equal(printers[1].location, 'IT Department')
  assert.equal(printers[1].model, 'HP LJ P2055dn')
  assert.equal(printers[2].ip, '')
})

test('некорректный IP в выгрузке не попадает в адрес', () => {
  const csv = [
    'Name;IP;Location;Model',
    'RU02P001;999.1.1.1;Место;Модель',
    'RU02P002;;Место;Модель',
  ].join('\n')
  const { printers } = parsePrinterCsv(csv)
  assert.equal(printers[0].ip, '')
  assert.equal(printers[1].ip, '')
})

test('объединение сохраняет ручной IP, если в выгрузке его нет', () => {
  const current = [printer({ name: 'RU02P001', ip: '10.109.36.50', location: 'Старое место' })]
  const incoming = [{ name: 'RU02P001', ip: '', location: '', model: 'Новая модель', state: 'Готов' }]
  const { printers, result } = mergePrinters(current, incoming)

  assert.equal(printers[0].ip, '10.109.36.50', 'адрес не затёрт пустым значением')
  assert.equal(printers[0].model, 'Новая модель')
  assert.equal(printers[0].location, 'Старое место', 'пустое место не затирает заполненное')
  assert.equal(result.updated, 1)
})

test('объединение создаёт новые и считает неизменённые', () => {
  const current = [printer({ name: 'RU02P001', ip: '10.109.36.1', location: 'A', model: 'M' })]
  const incoming = [
    { name: 'RU02P001', ip: '10.109.36.1', location: 'A', model: 'M' },
    { name: 'RU02P002', ip: '10.109.36.2', location: 'B', model: 'N' },
  ]
  const { printers, result } = mergePrinters(current, incoming)
  assert.equal(printers.length, 2)
  assert.equal(result.created, 1)
  assert.equal(result.unchanged, 1)
})

test('объединение предупреждает о дублях адресов', () => {
  const incoming = [
    { name: 'RU02P035', ip: '10.109.36.204', location: '', model: '' },
    { name: 'z_RU02_Sbyt', ip: '10.109.36.204', location: '', model: '' },
  ]
  const { result } = mergePrinters([], incoming)
  assert.ok(result.warnings.some((warning) => warning.includes('10.109.36.204')))
})

test('странности принтера: пустые поля, чужая подсеть, дубль', () => {
  const all = [
    printer({ name: 'A', ip: '10.109.36.5', location: 'X', model: 'M' }),
    printer({ name: 'B', ip: '10.109.36.5', location: '', model: '' }),
    printer({ name: 'C', ip: '10.109.0.10', location: 'X', model: 'M' }),
  ]
  assert.deepEqual(printerWarnings(all[0], all).filter((w) => w.includes('занят')), ['IP занят также: B'])
  const warnings = printerWarnings(all[1], all)
  assert.ok(warnings.includes('место не указано'))
  assert.ok(warnings.includes('модель не указана'))
  assert.ok(printerWarnings(all[2], all).includes('IP вне подсети принтеров'))
})

test('выданный адрес помечается как незаведённый', () => {
  const list = [printer({ name: 'A', ip: '10.109.36.9', location: 'X', model: 'M', ipIssued: true })]
  assert.ok(printerWarnings(list[0], list).some((warning) => warning.includes('выдан системой')))
})

test('возраст импорта считается в днях', () => {
  const today = new Date().toISOString()
  assert.equal(daysSince(undefined), null)
  assert.equal(daysSince('не дата'), null)
  assert.equal(daysSince(today), 0)
  const old = new Date(Date.now() - (IMPORT_STALE_DAYS + 1) * 86_400_000).toISOString()
  assert.equal(daysSince(old), IMPORT_STALE_DAYS + 1)
})
