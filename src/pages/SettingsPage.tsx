import { Activity, AlertTriangle, Building2, Database, Download, Edit3, Moon, Network, Palette, Plus, RotateCcw, Sun, Trash2, Upload } from 'lucide-react'
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useNetHelper } from '../store'
import type { AppData, DeviceType, Manufacturer } from '../types'
import { Modal } from '../components/Layout'
import { SafeAction } from '../components/SafeAction'
import { ManufacturerEditor } from '../components/ManufacturerEditor'
import { ModelCatalog } from '../components/ModelCatalog'
import { downloadBackup } from '../backup'
import { parseAppData } from '../dataValidation'
import { useFestive } from '../useFestive'
import { usePreferences } from '../usePreferences'
import { ACCENT_COLORS, ACCENT_ORDER, APPEARANCE_RESET, type DensityChoice } from '../preferences'

const vendorDeviceTypes: { value: DeviceType; label: string }[] = [
  { value: 'switch', label: 'Коммутаторы' }, { value: 'router', label: 'Маршрутизаторы' }, { value: 'server', label: 'Серверы' }, { value: 'pc', label: 'Компьютеры' }, { value: 'firewall', label: 'Межсетевые экраны' }, { value: 'access-point', label: 'Точки доступа' }, { value: 'phone', label: 'IP-телефоны' }, { value: 'camera', label: 'Камеры' }, { value: 'ups', label: 'ИБП' }, { value: 'nas', label: 'NAS' }, { value: 'printer', label: 'Принтеры' }, { value: 'patch-panel', label: 'Патч-панели' },
]
const allVendorTypes = vendorDeviceTypes.map((type) => type.value)
const defaultVendor = { name: '', abbreviation: '', color: '#22c55e', deviceTypes: allVendorTypes }
// "1.20.0" -> "1.20", "1.20.1" -> "1.20.1"
const appVersion = __APP_VERSION__.replace(/\.0$/, '')

const settingsSections = [
  { id: 'appearance', label: 'Внешний вид', hint: 'Акцент, плотность, IP', icon: Palette },
  { id: 'topology', label: 'Схемы', hint: 'Связи и подписи', icon: Network },
  { id: 'monitoring', label: 'Мониторинг', hint: 'ICMP-проверка узлов', icon: Activity },
  { id: 'vendors', label: 'Производители', hint: 'Цвета и обозначения', icon: Building2 },
  { id: 'backup', label: 'Резервная копия', hint: 'Экспорт и импорт', icon: Database },
  { id: 'danger', label: 'Сброс данных', hint: 'Демонстрационные данные', icon: AlertTriangle },
] as const

export function SettingsPage() {
  const store = useNetHelper()
  const festive = useFestive()
  const { preferences, update: updatePreferences, reset: resetPreferences, theme } = usePreferences()
  const fileRef = useRef<HTMLInputElement>(null)
  const [vendor, setVendor] = useState(defaultVendor)
  const [editingVendor, setEditingVendor] = useState<Manufacturer | null>(null)
  const [importPreview, setImportPreview] = useState<AppData | null>(null)
  const [importError, setImportError] = useState('')
  const [activeSection, setActiveSection] = useState<string>(settingsSections[0].id)

  const toggleVendorType = (types: DeviceType[], type: DeviceType, checked: boolean) => checked ? [...new Set([...types, type])] : types.filter((item) => item !== type)

  const exportData = () => downloadBackup(store)
  const importData = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setImportError('')
    if (file.size > 2 * 1024 * 1024) { setImportError('Файл больше 2 МБ — превышен лимит серверного сохранения.'); event.target.value = ''; return }
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = parseAppData(JSON.parse(String(reader.result)))
        if (!parsed.data) throw new Error(parsed.errors.join('\n'))
        setImportPreview(parsed.data)
      } catch (reason) {
        setImportError(reason instanceof Error ? reason.message : 'Некорректный формат резервной копии.')
      }
    }
    reader.onerror = () => setImportError('Не удалось прочитать файл.')
    reader.readAsText(file)
    event.target.value = ''
  }
  const addVendor = (event: FormEvent) => {
    event.preventDefault()
    if (!vendor.name.trim() || !vendor.abbreviation.trim()) return
    store.addManufacturer({ name: vendor.name.trim(), abbreviation: vendor.abbreviation.trim().slice(0, 3).toUpperCase(), color: vendor.color, deviceTypes: vendor.deviceTypes })
    setVendor(defaultVendor)
  }

  return <>
    <header className="page-header"><div><p className="eyebrow">Конфигурация</p><h1>Настройки</h1><p className="page-subtitle">Внешний вид, производители и резервные копии</p></div></header>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Разделы настроек">
        <p className="settings-nav-title">Разделы</p>
        <div className="settings-nav-items" role="tablist" aria-orientation="vertical">
          {settingsSections.map((section) => {
            const Icon = section.icon
            const selected = activeSection === section.id
            return <button
              key={section.id}
              type="button"
              role="tab"
              id={`tab-${section.id}`}
              aria-selected={selected}
              aria-controls={`panel-${section.id}`}
              tabIndex={selected ? 0 : -1}
              className={selected ? 'settings-nav-item active' : 'settings-nav-item'}
              onClick={() => setActiveSection(section.id)}
              onKeyDown={(event) => {
                const index = settingsSections.findIndex((item) => item.id === section.id)
                let next = -1
                if (event.key === 'ArrowDown') next = (index + 1) % settingsSections.length
                else if (event.key === 'ArrowUp') next = (index - 1 + settingsSections.length) % settingsSections.length
                else if (event.key === 'Home') next = 0
                else if (event.key === 'End') next = settingsSections.length - 1
                if (next < 0) return
                event.preventDefault()
                const target = settingsSections[next].id
                setActiveSection(target)
                document.getElementById(`tab-${target}`)?.focus()
              }}
            >
              <Icon size={16} />
              <span><strong>{section.label}</strong><small>{section.hint}</small></span>
            </button>
          })}
        </div>
        <p className="app-version">NetHelper {appVersion}</p>
        <button type="button" className="button settings-reset" onClick={() => { resetPreferences(); store.updateSettings({ theme: APPEARANCE_RESET.theme, fontSize: APPEARANCE_RESET.fontSize }); festive.reset() }}>Сбросить оформление</button>
      </nav>      <div className="settings-sections">
        <section hidden={activeSection !== 'appearance'} className="settings-card settings-section" id="appearance" role="tabpanel" aria-labelledby="tab-appearance">
          <div className="settings-card-title"><div><h2>Внешний вид</h2><p>Глобальные параметры интерфейса</p></div></div>
          <div className="setting-row"><div><strong>Тема</strong><span>Цветовая схема приложения</span></div><div className="segmented"><button aria-pressed={store.settings.theme === 'dark'} className={store.settings.theme === 'dark' ? 'active' : ''} onClick={() => store.updateSettings({ theme: 'dark' })}><Moon size={16} /> Тёмная</button><button aria-pressed={store.settings.theme === 'light'} className={store.settings.theme === 'light' ? 'active' : ''} onClick={() => store.updateSettings({ theme: 'light' })}><Sun size={16} /> Светлая</button></div></div>
          <div className="setting-row"><div><strong>Размер шрифта</strong><span>{store.settings.fontSize} px</span></div><input aria-label="Размер шрифта интерфейса" type="range" min="13" max="18" value={store.settings.fontSize} onChange={(event) => store.updateSettings({ fontSize: Number(event.target.value) })} /></div>
          <div className="setting-row"><div><strong>Акцентный цвет</strong><span>Кнопки, ссылки, выделение; только для вас</span></div><div className="accent-choices" role="radiogroup" aria-label="Акцентный цвет">{ACCENT_ORDER.map((choice) => <button key={choice} type="button" role="radio" aria-checked={preferences.accent === choice} aria-label={ACCENT_COLORS[choice].label} title={ACCENT_COLORS[choice].label} className={preferences.accent === choice ? 'accent-swatch active' : 'accent-swatch'} style={{ background: ACCENT_COLORS[choice][theme].accent }} onClick={() => updatePreferences({ accent: choice })} />)}</div></div>
          <div className="setting-row"><div><strong>Плотность</strong><span>Отступы в таблицах, шкафах и настройках</span></div><div className="segmented"><button aria-pressed={preferences.density === 'compact'} className={preferences.density === 'compact' ? 'active' : ''} onClick={() => updatePreferences({ density: 'compact' as DensityChoice })}>Плотно</button><button aria-pressed={preferences.density === 'normal'} className={preferences.density === 'normal' ? 'active' : ''} onClick={() => updatePreferences({ density: 'normal' as DensityChoice })}>Обычно</button><button aria-pressed={preferences.density === 'spacious'} className={preferences.density === 'spacious' ? 'active' : ''} onClick={() => updatePreferences({ density: 'spacious' as DensityChoice })}>Просторно</button></div></div>
          <div className="setting-row"><div><strong>Моноширинный шрифт для IP</strong><span>Выравнивает адреса в таблицах, карточках и на схемах</span></div><label className="toggle"><input type="checkbox" role="switch" checked={preferences.monoIp} onChange={(event) => updatePreferences({ monoIp: event.target.checked })} /><span className="toggle-track" /> {preferences.monoIp ? 'Включён' : 'Выключен'}</label></div>
          <div className="setting-row"><div><strong>Новогоднее оформление</strong><span>Снег и гирлянда; включается автоматически в декабре</span></div><div className="festive-setting"><button className="button festive-reset" disabled={festive.choice === null} onClick={festive.reset}>По сезону</button><label className="toggle"><input type="checkbox" role="switch" checked={festive.active} onChange={festive.toggle} /><span className="toggle-track" /> {festive.active ? 'Включено' : 'Отключено'}</label></div></div>
        </section>
        <section hidden={activeSection !== 'topology'} className="settings-card settings-section" id="topology" role="tabpanel" aria-labelledby="tab-topology">
          <div className="settings-card-title"><div><h2>Схемы</h2><p>Вид сетевых схем; сохраняется в этом браузере</p></div></div>
          <div className="setting-row"><div><strong>Толщина связей</strong><span>{preferences.topologyLinkWidth} px</span></div><input aria-label="Толщина связей на схемах" type="range" min="1" max="4" step="1" value={preferences.topologyLinkWidth} onChange={(event) => updatePreferences({ topologyLinkWidth: Number(event.target.value) })} /></div>
          <div className="setting-row"><div><strong>Подписи портов</strong><span>Показывать порты на обоих концах связи</span></div><label className="toggle"><input type="checkbox" role="switch" checked={preferences.topologyShowPorts} onChange={(event) => updatePreferences({ topologyShowPorts: event.target.checked })} /><span className="toggle-track" /> {preferences.topologyShowPorts ? 'Показаны' : 'Скрыты'}</label></div>
          <div className="setting-row"><div><strong>Фон полотна</strong><span>Сетка под узлами схемы</span></div><div className="segmented"><button aria-pressed={preferences.topologyFlowBackground === 'dots'} className={preferences.topologyFlowBackground === 'dots' ? 'active' : ''} onClick={() => updatePreferences({ topologyFlowBackground: 'dots' })}>Точки</button><button aria-pressed={preferences.topologyFlowBackground === 'lines'} className={preferences.topologyFlowBackground === 'lines' ? 'active' : ''} onClick={() => updatePreferences({ topologyFlowBackground: 'lines' })}>Линии</button><button aria-pressed={preferences.topologyFlowBackground === 'none'} className={preferences.topologyFlowBackground === 'none' ? 'active' : ''} onClick={() => updatePreferences({ topologyFlowBackground: 'none' })}>Без фона</button></div></div>
        </section>
        <section hidden={activeSection !== 'monitoring'} className="settings-card settings-section" id="monitoring" role="tabpanel" aria-labelledby="tab-monitoring">
          <div className="settings-card-title"><div><h2>Мониторинг</h2><p>Проверка доступности оборудования</p></div></div>
          <div className="setting-row"><div><strong>ICMP-проверка</strong><span>Доступность узлов на схемах, ping раз в 30 секунд</span></div><label className="toggle"><input type="checkbox" role="switch" checked={store.settings.pingEnabled} onChange={(event) => store.updateSettings({ pingEnabled: event.target.checked })} /><span className="toggle-track" /> {store.settings.pingEnabled ? 'Включена' : 'Отключена'}</label></div>
        </section>
        <section hidden={activeSection !== 'vendors'} className="settings-card settings-section" id="vendors" role="tabpanel" aria-labelledby="tab-vendors">
          <div className="settings-card-title"><div><h2>Производители</h2><p>Цвета и короткие обозначения оборудования</p></div></div>
          <div className="vendor-list">{store.manufacturers.map((item) => {
            const inUse = store.switches.some((device) => device.manufacturerId === item.id) || store.topologies.some((topology) => topology.nodes.some((node) => node.manufacturerId === item.id))
            return <div className="vendor-row vendor-summary-row" key={item.id}>
              <span className="vendor-color-preview" style={{ background: item.color }} />
              <strong>{item.abbreviation}</strong><span>{item.name}</span>
              <button className="icon-button" aria-label={`Редактировать ${item.name}`} onClick={() => setEditingVendor(item)}><Edit3 size={16} /></button>
              <SafeAction className="icon-button danger" title={`Удалить производителя ${item.name}`} details="Производитель не используется оборудованием или узлами." disabled={inUse} onConfirm={() => store.deleteManufacturer(item.id)}><Trash2 size={16} /></SafeAction>
            </div>
          })}</div>
          <form className="vendor-add" onSubmit={addVendor}><input aria-label="Цвет нового производителя" type="color" value={vendor.color} onChange={(event) => setVendor({ ...vendor, color: event.target.value })} /><input aria-label="Сокращение нового производителя" required maxLength={3} placeholder="Код" value={vendor.abbreviation} onChange={(event) => setVendor({ ...vendor, abbreviation: event.target.value })} /><input aria-label="Название нового производителя" required placeholder="Название" value={vendor.name} onChange={(event) => setVendor({ ...vendor, name: event.target.value })} /><button className="button primary"><Plus size={16} /> Добавить</button><div className="vendor-types">{vendorDeviceTypes.map((type) => <label key={type.value}><input type="checkbox" checked={vendor.deviceTypes.includes(type.value)} onChange={(event) => setVendor({ ...vendor, deviceTypes: toggleVendorType(vendor.deviceTypes, type.value, event.target.checked) })} /> {type.label}</label>)}</div></form>
          <div className="settings-subsection">
            <div className="settings-card-title"><div><h3>Модели оборудования</h3><p>Подсказки в карточках устройств и при импорте</p></div></div>
            <ModelCatalog manufacturers={store.manufacturers} />
          </div>
        </section>
        <section hidden={activeSection !== 'backup'} className="settings-card settings-section backup-card" id="backup" role="tabpanel" aria-labelledby="tab-backup">
          <div className="settings-card-title"><div><h2>Резервная копия</h2><p>Все данные сохраняются в одном JSON-файле</p></div></div>
          <div className="backup-actions"><button className="button primary" onClick={exportData}><Download size={18} /> Экспортировать данные</button><button className="button" onClick={() => fileRef.current?.click()}><Upload size={18} /> Импортировать данные</button><input ref={fileRef} hidden type="file" accept="application/json,.json" onChange={importData} /></div>
          {importError && <p className="field-error" role="alert">{importError}</p>}
          <div className="backup-stats"><span><strong>{store.racks.length}</strong> шкафов</span><span><strong>{store.switches.length}</strong> устройств</span><span><strong>{store.topologies.length}</strong> схем</span><span><strong>{store.corePanels.reduce((sum, panel) => sum + panel.ports.length, 0)}</strong> портов</span></div>
        </section>
        <section hidden={activeSection !== 'danger'} className="settings-card settings-section danger-zone" id="danger" role="tabpanel" aria-labelledby="tab-danger">
          <div><h2>Сброс данных</h2><p>Заменить рабочую инфраструктуру демонстрационными данными. Будет скачан бэкап.</p></div><SafeAction title="Сбросить все данные NetHelper" confirmWord="СБРОСИТЬ" backup details={`Будут заменены все данные: ${store.racks.length} шкафов, ${store.switches.length} устройств, ${store.topologies.length} схем, ${store.configTemplates.length} шаблонов. Изменение будет сохранено на сервере для всех пользователей.`} onConfirm={() => store.resetData()}><RotateCcw size={17} /> Сбросить</SafeAction>
        </section>
      </div>
    </div>
    {editingVendor && <ManufacturerEditor manufacturer={editingVendor} onClose={() => setEditingVendor(null)} />}
    {importPreview && <Modal title="Предпросмотр импорта" onClose={() => setImportPreview(null)}><div className="safety-form"><p>Файл прошёл проверку формата. Импорт заменит общие данные на сервере, а не добавит записи.</p><div className="backup-stats"><span>Шкафов: {store.racks.length} → {importPreview.racks.length}</span><span>Устройств: {store.switches.length} → {importPreview.switches.length}</span><span>Схем: {store.topologies.length} → {importPreview.topologies.length}</span><span>Шаблонов: {store.configTemplates.length} → {importPreview.configTemplates.length}</span></div><SafeAction title="Импортировать данные" confirmWord="ИМПОРТ" backup details="Все текущие данные будут заменены данными из выбранного файла." onConfirm={() => { store.replaceData(importPreview); setImportPreview(null) }}><Upload size={16} /> Заменить данные</SafeAction></div></Modal>}
  </>
}
