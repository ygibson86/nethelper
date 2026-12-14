import { CheckCircle2, Edit3, Loader2, Plus, Printer as PrinterIcon, Radar, Search, Trash2, Zap } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { pingHosts } from '../api'
import { Modal } from '../components/Layout'
import { SafeAction } from '../components/SafeAction'
import { comparePrinterIp, comparePrinterName, isIpv4, nameFromIp, pickPrinterSlot, PRINTER_PREFIX, printerWarnings, scanSubnet, unknownResponders } from '../printers'
import { useNetHelper } from '../store'
import type { Printer } from '../types'

type SortKey = 'ip' | 'name'

const emptyIssue = { name: '', location: '', model: '' }
const emptyManual = { name: '', ip: '', location: '', model: '' }
const NO_PRINTERS: Printer[] = []

export function PrintersPage() {
  const printers = useNetHelper((state) => state.printers) ?? NO_PRINTERS
  const addPrinter = useNetHelper((state) => state.addPrinter)
  const updatePrinter = useNetHelper((state) => state.updatePrinter)
  const deletePrinter = useNetHelper((state) => state.deletePrinter)

  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('name')
  const [editing, setEditing] = useState<Printer | null>(null)
  const [issuing, setIssuing] = useState(false)
  const [issueForm, setIssueForm] = useState(emptyIssue)
  const [issueIp, setIssueIp] = useState('')
  const [issueBusy, setIssueBusy] = useState(false)
  const [issueError, setIssueError] = useState('')
  const [formError, setFormError] = useState('')
  /** Ручное добавление принтера, которого нет в выгрузке принт-сервера. */
  const [manual, setManual] = useState<typeof emptyManual | null>(null)
  const [manualError, setManualError] = useState('')
  /** Проверка подсети: адреса, которые отвечают, но отсутствуют в реестре. */
  const [scanState, setScanState] = useState<{ busy: boolean; unknown: string[] | null; error: string; checked: number; alive: number; failed: number }>({ busy: false, unknown: null, error: '', checked: 0, alive: 0, failed: 0 })

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    const list = term
      ? printers.filter((printer) => [printer.name, printer.ip, printer.location, printer.model, printer.state ?? ''].some((value) => value.toLowerCase().includes(term)))
      : printers
    return [...list].sort(sort === 'name' ? comparePrinterName : comparePrinterIp)
  }, [printers, query, sort])

  const stats = useMemo(() => ({
    total: printers.length,
    withIp: printers.filter((printer) => printer.ip).length,
    issued: printers.filter((printer) => printer.ipIssued).length,
    notOnServer: printers.filter((printer) => printer.notOnServer).length,
    problems: printers.filter((printer) => printerWarnings(printer, printers).length > 0).length,
  }), [printers])

  /** Выдача: адрес первичен, имя подстраивается под его последний октет. */
  const startIssue = async () => {
    setIssuing(true)
    setIssueForm(emptyIssue)
    setIssueIp('')
    setIssueError('')
    await findSlot()
  }

  const findSlot = async () => {
    setIssueBusy(true)
    setIssueError('')
    try {
      const slot = await pickPrinterSlot(useNetHelper.getState(), (hosts) => pingHosts(hosts).then((response) => response.results))
      if (!slot) { setIssueError('Свободных адресов в подсети принтеров не осталось.'); return }
      setIssueIp(slot.ip)
      setIssueForm((current) => ({ ...current, name: current.name || slot.name }))
    } catch (reason) {
      setIssueError(reason instanceof Error ? reason.message : 'Не удалось проверить адреса.')
    } finally {
      setIssueBusy(false)
    }
  }

  const saveIssue = (event: FormEvent) => {
    event.preventDefault()
    const name = issueForm.name.trim()
    const location = issueForm.location.trim()
    if (!name) { setIssueError('Укажите имя принтера.'); return }
    if (!location) { setIssueError('Укажите место установки.'); return }
    const duplicate = printers.find((printer) => printer.name.trim().toLowerCase() === name.toLowerCase())
    if (duplicate) { setIssueError(`Имя уже занято: ${duplicate.name}.`); return }
    if (!issueIp || !isIpv4(issueIp)) { setIssueError('Адрес не выдан.'); return }
    if (printers.some((printer) => printer.ip === issueIp)) { setIssueError('Этот адрес уже занят в реестре.'); return }
    addPrinter({ name, ip: issueIp, location, model: issueForm.model.trim(), ipIssued: true, issuedAt: new Date().toISOString() })
    setIssuing(false)
    setIssueForm(emptyIssue)
    setIssueIp('')
  }

  const saveEdit = (event: FormEvent) => {
    event.preventDefault()
    if (!editing) return
    const name = editing.name.trim()
    const ip = editing.ip.trim()
    if (!name) { setFormError('Укажите имя принтера.'); return }
    if (ip && !isIpv4(ip)) { setFormError('IP-адрес должен быть корректным IPv4.'); return }
    if (ip && printers.some((printer) => printer.id !== editing.id && printer.ip.trim() === ip)) { setFormError('Этот IP уже занят другим принтером.'); return }
    updatePrinter(editing.id, { name, ip, location: editing.location.trim(), model: editing.model.trim(), notOnServer: editing.notOnServer })
    setEditing(null)
    setFormError('')
  }

  /** Ручное добавление: принтер есть в сети, но не заведён на принт-сервере. */
  const saveManual = (event: FormEvent) => {
    event.preventDefault()
    if (!manual) return
    const name = manual.name.trim()
    const ip = manual.ip.trim()
    if (!name) { setManualError('Укажите имя принтера.'); return }
    if (!isIpv4(ip)) { setManualError('IP-адрес должен быть корректным IPv4.'); return }
    if (printers.some((printer) => printer.name.trim().toLowerCase() === name.toLowerCase())) { setManualError('Такое имя уже есть в реестре.'); return }
    if (printers.some((printer) => printer.ip.trim() === ip)) { setManualError('Этот IP уже занят в реестре.'); return }
    addPrinter({ name, ip, location: manual.location.trim(), model: manual.model.trim(), notOnServer: true, seenAt: undefined })
    setManual(null)
    setManualError('')
  }

  /** Проверка подсети: кто отвечает, но отсутствует в реестре. */
  const scan = async () => {
    setScanState({ busy: true, unknown: null, error: '', checked: 0, alive: 0, failed: 0 })
    try {
      const probe = (hosts: string[]) => pingHosts(hosts).then((response) => response.results)
      const { alive, failedBatches, totalBatches } = await scanSubnet(probe)
      if (!alive.length && failedBatches > 0) {
        setScanState({ busy: false, unknown: null, error: `Не удалось проверить подсеть: ${failedBatches} из ${totalBatches} пачек не ответили. Повторите позже.`, checked: 0, alive: 0, failed: failedBatches })
        return
      }
      const unknown = unknownResponders(useNetHelper.getState().printers ?? [], alive)
      setScanState({ busy: false, unknown, error: '', checked: 253, alive: alive.length, failed: failedBatches })
    } catch (reason) {
      setScanState({ busy: false, unknown: null, error: reason instanceof Error ? reason.message : 'Не удалось просканировать подсеть.', checked: 0, alive: 0, failed: 0 })
    }
  }

  const startManualFrom = (ip: string) => {
    setManual({ ...emptyManual, ip, name: nameFromIp(ip) })
    setManualError('')
    setScanState({ busy: false, unknown: scanState.unknown, error: '', checked: scanState.checked, alive: scanState.alive, failed: scanState.failed })
  }

  return <>
    <header className="page-header">
      <div><p className="eyebrow">Печать</p><h1>Принтеры</h1><p className="page-subtitle">Реестр сетевых принтеров и выдача адресов</p></div>
      <div className="toolbar">
        <button className="button" disabled={scanState.busy} onClick={() => { void scan() }}>{scanState.busy ? <><Loader2 size={17} className="ap-spin" /> Проверяю…</> : <><Radar size={17} /> Проверить подсеть</>}</button>
        <button className="button" onClick={() => { setManual(emptyManual); setManualError('') }}><Plus size={17} /> Добавить вручную</button>
        <button className="button primary ap-issue-button" onClick={() => { void startIssue() }}><Zap size={17} /> Выдать IP</button>
      </div>
    </header>

    <div className="page-summary" role="status">
      <span>Всего: <strong>{stats.total}</strong></span>
      <span>С адресом: <strong>{stats.withIp}</strong></span>
      <span>Выдано системой: <strong>{stats.issued}</strong></span>
      <span className={stats.problems ? 'page-summary-warn' : ''}>Со странностями: <strong>{stats.problems}</strong></span>
      {stats.notOnServer > 0 && <span className="page-summary-warn">Нет на принт-сервере: <strong>{stats.notOnServer}</strong></span>}
    </div>

    {scanState.unknown && <div className={scanState.unknown.length ? 'printer-scan-result warn' : 'printer-scan-result ok'} role="status">
      <p className="printer-scan-title">
        Проверено 253 адреса · ответили <strong>{scanState.alive}</strong>
        {scanState.failed > 0 && <span className="printer-scan-partial"> · {scanState.failed} пачек не проверено</span>}
      </p>
      {scanState.unknown.length
        ? <><p>Отвечают, но отсутствуют в реестре: <strong>{scanState.unknown.length}</strong></p><ul className="printer-scan-list">{scanState.unknown.map((ip) => <li key={ip}><code>{ip}</code><button className="button" onClick={() => startManualFrom(ip)}>Добавить</button></li>)}</ul></>
        : <p>Все отвечающие адреса уже в реестре — расхождений нет.</p>}
    </div>}
    {scanState.error && <p className="field-error" role="alert">{scanState.error}</p>}

    <div className="toolbar printer-toolbar">
      <label className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по IP, имени, месту или модели" aria-label="Поиск принтеров" /></label>
      <label className="table-sort">Сортировка <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}><option value="name">По имени</option><option value="ip">По IP</option></select></label>
    </div>

    <div className="device-table-wrap">
      <table className="device-table printer-table">
        <thead><tr><th>Имя</th><th>IP-адрес</th><th>Место установки</th><th>Модель</th><th>Пометки</th><th>Действия</th></tr></thead>
        <tbody>{filtered.map((printer) => {
          const warnings = printerWarnings(printer, printers)
          return <tr key={printer.id}>
            <td><strong className="printer-name">{printer.name}</strong></td>
            <td>{printer.ip ? <strong className="printer-ip">{printer.ip}</strong> : <span className="printer-missing">не указан</span>}{printer.ipIssued && <span className="printer-issued">выдан</span>}</td>
            <td>{printer.location || <span className="printer-missing">—</span>}</td>
            <td>{printer.model || <span className="printer-missing">—</span>}</td>
            <td>{warnings.length ? <ul className="printer-warn-list">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : <span className="printer-ok">норма</span>}</td>
            <td><div className="toolbar">
              <button className="icon-button" aria-label={`Изменить ${printer.name}`} onClick={() => { setEditing(printer); setFormError('') }}><Edit3 size={16} /></button>
              <SafeAction className="icon-button danger" title={`Удалить ${printer.name}`} details="Принтер будет удалён из реестра NetHelper. На принт-сервере очередь останется." onConfirm={() => deletePrinter(printer.id)}><Trash2 size={16} /></SafeAction>
            </div></td>
          </tr>
        })}</tbody>
      </table>
      {!filtered.length && <p className="tpl-empty">{printers.length ? 'Принтеры не найдены.' : 'Реестр пуст.'}</p>}
    </div>

    {issuing && <Modal title="Выдать IP-адрес" onClose={() => { if (!issueBusy) setIssuing(false) }}>
      <form className="form-grid" onSubmit={saveIssue}>
        <div className="full printer-issue-box">
          <p className="eyebrow">Свободный адрес</p>
          {issueBusy ? <p className="printer-issue-busy"><Loader2 size={18} className="ap-spin" /> Ищу свободный адрес в {PRINTER_PREFIX}0/24 и проверяю ICMP…</p>
            : issueIp ? <><p className="printer-issue-ip">{issueIp}</p><p className="printer-issue-name">Имя: <strong>{issueForm.name || nameFromIp(issueIp)}</strong></p></>
            : <p className="field-error">{issueError}</p>}
          {issueIp && <p className="printer-issue-hint">Адрес свободен по реестру, инвентарю и ICMP. Последний октет задаёт номер в имени.</p>}
        </div>
        <label className="full">Имя принтера<input required autoFocus disabled={!issueIp} value={issueForm.name} onChange={(event) => setIssueForm({ ...issueForm, name: event.target.value })} placeholder="RU02P100" /></label>
        <p className="printer-name-hint full">По умолчанию подставляется <strong>{issueIp ? nameFromIp(issueIp) : '—'}</strong>: номер совпадает с последним октетом.</p>
        <label className="full">Место установки<input required disabled={!issueIp} value={issueForm.location} onChange={(event) => setIssueForm({ ...issueForm, location: event.target.value })} placeholder="2 этаж, кабинет 210" /></label>
        <label className="full">Модель<input disabled={!issueIp} value={issueForm.model} onChange={(event) => setIssueForm({ ...issueForm, model: event.target.value })} placeholder="Kyocera ECOSYS P3050dn" /></label>
        {issueError && issueIp && <p className="field-error full" role="alert">{issueError}</p>}
        <div className="modal-actions full">
          <button type="button" className="button" disabled={issueBusy} onClick={() => { void findSlot() }}>Другой адрес</button>
          <button type="button" className="button" onClick={() => { if (!issueBusy) setIssuing(false) }}>Отмена</button>
          <button className="button primary" disabled={!issueIp || issueBusy}><CheckCircle2 size={16} /> Выдать и сохранить</button>
        </div>
      </form>
    </Modal>}

    {editing && <Modal title={`Изменить ${editing.name}`} onClose={() => setEditing(null)}>
      <form className="form-grid" onSubmit={saveEdit}>
        <label className="full">Имя принтера<input required autoFocus value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
        <label>IP-адрес<input value={editing.ip} onChange={(event) => setEditing({ ...editing, ip: event.target.value })} placeholder="10.109.36.50" /></label>
        <label>Модель<input value={editing.model} onChange={(event) => setEditing({ ...editing, model: event.target.value })} placeholder="Kyocera ECOSYS P3050dn" /></label>
        <label className="full">Место установки<input value={editing.location} onChange={(event) => setEditing({ ...editing, location: event.target.value })} placeholder="2 этаж, кабинет 210" /></label>
        <label className="checkbox full"><input type="checkbox" checked={editing.notOnServer === true} onChange={(event) => setEditing({ ...editing, notOnServer: event.target.checked })} /> Нет на принт-сервере (заведён только в NetHelper)</label>
        {formError && <p className="field-error full" role="alert">{formError}</p>}
        <div className="modal-actions full"><button type="button" className="button" onClick={() => setEditing(null)}>Отмена</button><button className="button primary">Сохранить</button></div>
      </form>
    </Modal>}

    {manual && <Modal title="Добавить принтер вручную" onClose={() => setManual(null)}>
      <form className="form-grid" onSubmit={saveManual}>
        <p className="page-subtitle full">Принтер будет помечен как «нет на принт-сервере»: заведён только в NetHelper.</p>
        <label>IP-адрес<input required autoFocus value={manual.ip} onChange={(event) => setManual({ ...manual, ip: event.target.value })} placeholder="10.109.36.176" /></label>
        <label>Имя принтера<input required value={manual.name} onChange={(event) => setManual({ ...manual, name: event.target.value })} placeholder="RU02P176" /></label>
        <label className="full">Модель<input value={manual.model} onChange={(event) => setManual({ ...manual, model: event.target.value })} placeholder="HP Color LaserJet Pro MFP M479dw" /></label>
        <label className="full">Место установки<input value={manual.location} onChange={(event) => setManual({ ...manual, location: event.target.value })} placeholder="2 этаж, кабинет 210" /></label>
        {manualError && <p className="field-error full" role="alert">{manualError}</p>}
        <div className="modal-actions full"><button type="button" className="button" onClick={() => setManual(null)}>Отмена</button><button className="button primary">Добавить</button></div>
      </form>
    </Modal>}
  </>
}

/** Заглушка для пустого реестра, чтобы страница не выглядела сломанной. */
export function EmptyPrinters() {
  return <div className="empty-state"><PrinterIcon size={42} /><h2>Принтеров пока нет</h2><p>Нажмите «Выдать IP», чтобы создать первую запись.</p></div>
}
