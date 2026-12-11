import { Check, ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { useNetHelper } from '../store'
import type { DeviceModel, DeviceType, Manufacturer } from '../types'

const modelDeviceTypes: { value: DeviceType; label: string }[] = [
  { value: 'switch', label: 'Коммутатор' },
  { value: 'access-point', label: 'Точка доступа' },
  { value: 'router', label: 'Маршрутизатор' },
  { value: 'server', label: 'Сервер' },
  { value: 'firewall', label: 'МЭ' },
  { value: 'nas', label: 'NAS' },
  { value: 'ups', label: 'ИБП' },
  { value: 'camera', label: 'Камера' },
  { value: 'phone', label: 'Телефон' },
  { value: 'printer', label: 'Принтер' },
  { value: 'patch-panel', label: 'Патч-панель' },
  { value: 'pc', label: 'Компьютер' },
]

const typeLabel = (type: DeviceType) => modelDeviceTypes.find((item) => item.value === type)?.label ?? type
const NO_MODELS: DeviceModel[] = []
const key = (manufacturerId: string, name: string) => `${manufacturerId}::${name.trim().toLowerCase()}`

/** Редактируемая строка модели. */
function ModelRow({ model, used, devices, onSave, onDelete }: {
  model: DeviceModel
  used: number
  devices: { id: string; hostname: string; ip: string }[]
  onSave: (patch: Partial<Omit<DeviceModel, 'id'>>) => void
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(model.name)
  const [types, setTypes] = useState<DeviceType[]>(model.deviceTypes)
  const [expanded, setExpanded] = useState(false)

  const save = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    onSave({ name: trimmed, deviceTypes: types.length ? types : model.deviceTypes })
    setEditing(false)
  }
  const cancel = () => { setName(model.name); setTypes(model.deviceTypes); setEditing(false) }

  if (editing) {
    return <form className="model-row model-row-edit" onSubmit={save}>
      <input aria-label="Название модели" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      <div className="model-type-choices">{modelDeviceTypes.map((type) => <label key={type.value}><input type="checkbox" checked={types.includes(type.value)} onChange={(event) => setTypes(event.target.checked ? [...types, type.value] : types.filter((value) => value !== type.value))} /> {type.label}</label>)}</div>
      <div className="model-row-actions">
        <button className="icon-button" type="submit" aria-label="Сохранить модель" title="Сохранить"><Check size={15} /></button>
        <button className="icon-button" type="button" aria-label="Отменить" title="Отмена" onClick={cancel}><X size={15} /></button>
      </div>
    </form>
  }

  return <>
    <div className="model-row">
      <span className="model-name">{model.name}</span>
      <span className="model-types">{model.deviceTypes.map(typeLabel).join(', ')}</span>
      <button type="button" className={used ? 'model-used' : 'model-used empty'} disabled={!used} onClick={() => setExpanded(!expanded)} title={used ? 'Показать устройства' : 'Модель не используется'}>
        {used ? `${used} устр.` : 'не используется'}
      </button>
      <button className="icon-button" aria-label={`Редактировать модель ${model.name}`} title="Редактировать" onClick={() => setEditing(true)}><Pencil size={14} /></button>
      <button className="icon-button danger" aria-label={`Удалить модель ${model.name}`} title={used ? 'Модель используется — записи устройств не изменятся' : 'Удалить модель'} onClick={onDelete}><Trash2 size={14} /></button>
    </div>
    {expanded && devices.length > 0 && <ul className="model-devices">
      {devices.map((device) => <li key={device.id}><strong>{device.hostname}</strong><span>{device.ip}</span></li>)}
    </ul>}
  </>
}

/**
 * Справочник моделей: у каждого производителя свой список моделей,
 * привязанный к типам оборудования. Полностью необязателен — устройства
 * вне справочника работают со свободным значением модели.
 */
export function ModelCatalog({ manufacturers }: { manufacturers: Manufacturer[] }) {
  const models = useNetHelper((state) => state.models) ?? NO_MODELS
  const switches = useNetHelper((state) => state.switches)
  const addModel = useNetHelper((state) => state.addModel)
  const updateModel = useNetHelper((state) => state.updateModel)
  const deleteModel = useNetHelper((state) => state.deleteModel)

  const [openVendor, setOpenVendor] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [types, setTypes] = useState<DeviceType[]>(['access-point'])
  const [error, setError] = useState('')

  const devicesByModel = useMemo(() => {
    const map = new Map<string, { id: string; hostname: string; ip: string }[]>()
    for (const device of switches) {
      const deviceKey = key(device.manufacturerId, device.model ?? '')
      if (!(device.model ?? '').trim()) continue
      map.set(deviceKey, [...(map.get(deviceKey) ?? []), { id: device.id, hostname: device.hostname, ip: device.ip }])
    }
    for (const [, list] of map) list.sort((left, right) => left.hostname.localeCompare(right.hostname, 'ru', { numeric: true }))
    return map
  }, [switches])

  const modelsByVendor = useMemo(() => {
    const map = new Map<string, DeviceModel[]>()
    for (const model of models) {
      map.set(model.manufacturerId, [...(map.get(model.manufacturerId) ?? []), model])
    }
    for (const [, list] of map) list.sort((left, right) => left.name.localeCompare(right.name, 'ru', { numeric: true }))
    return map
  }, [models])

  const submit = (event: FormEvent, manufacturerId: string) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) { setError('Укажите название модели.'); return }
    const duplicate = models.some((model) => model.manufacturerId === manufacturerId && key(manufacturerId, model.name) === key(manufacturerId, trimmed))
    if (duplicate) { setError('Такая модель у этого производителя уже есть.'); return }
    addModel({ manufacturerId, name: trimmed, deviceTypes: types.length ? types : ['access-point'] })
    setName('')
    setError('')
  }

  return <div className="model-catalog">
    {manufacturers.map((manufacturer) => {
      const list = modelsByVendor.get(manufacturer.id) ?? []
      const open = openVendor === manufacturer.id
      return <div className="model-vendor" key={manufacturer.id}>
        <button type="button" className="model-vendor-head" aria-expanded={open} onClick={() => { setOpenVendor(open ? null : manufacturer.id); setError(''); setName('') }}>
          <ChevronDown size={16} className={open ? 'rotated' : ''} />
          <span className="vendor-color-preview" style={{ background: manufacturer.color }} />
          <strong>{manufacturer.name}</strong>
          <span className="model-count">{list.length ? `${list.length} модел.` : 'нет моделей'}</span>
        </button>
        {open && <div className="model-vendor-body">
          {list.length ? <ul className="model-list">{list.map((model) => {
            const devices = devicesByModel.get(key(manufacturer.id, model.name)) ?? []
            return <li key={model.id} className="model-item">
              <ModelRow
                model={model}
                used={devices.length}
                devices={devices}
                onSave={(patch) => updateModel(model.id, patch)}
                onDelete={() => deleteModel(model.id)}
              />
            </li>
          })}</ul> : <p className="model-empty">Модели не заведены. Их можно добавить вручную или они появятся при импорте CSV.</p>}
          <form className="model-add" onSubmit={(event) => submit(event, manufacturer.id)}>
            <input aria-label="Название новой модели" placeholder="Например, WEP-30L" value={name} onChange={(event) => setName(event.target.value)} />
            <div className="model-type-choices">{modelDeviceTypes.map((type) => <label key={type.value}><input type="checkbox" checked={types.includes(type.value)} onChange={(event) => setTypes(event.target.checked ? [...types, type.value] : types.filter((value) => value !== type.value))} /> {type.label}</label>)}</div>
            <button className="button primary" type="submit"><Plus size={16} /> Добавить модель</button>
          </form>
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>}
      </div>
    })}
    {manufacturers.length === 0 && <p className="model-empty">Сначала добавьте производителя.</p>}
    <p className="model-hint">Модель у устройства остаётся свободным полем. Справочник подсказывает варианты в карточках и пополняется при импорте.</p>
  </div>
}
