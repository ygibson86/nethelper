import type { DeviceModel, DeviceType } from './types'

/**
 * Варианты моделей для выпадающего списка.
 * Текущее значение добавляется, даже если его нет в справочнике:
 * поле `model` у устройств остаётся свободным.
 */
export function modelOptions(models: DeviceModel[] | undefined, manufacturerId: string, deviceType: DeviceType, current?: string): string[] {
  const list = (models ?? [])
    .filter((model) => model.manufacturerId === manufacturerId && model.deviceTypes.includes(deviceType))
    .map((model) => model.name)
    .sort((left, right) => left.localeCompare(right, 'ru', { numeric: true }))
  const trimmed = (current ?? '').trim()
  if (trimmed && !list.some((value) => value.toLowerCase() === trimmed.toLowerCase())) list.unshift(trimmed)
  return [...new Set(list)]
}

/** Есть ли модель в справочнике для этого производителя и типа. */
export function modelInCatalog(models: DeviceModel[] | undefined, manufacturerId: string, deviceType: DeviceType, name: string): boolean {
  const trimmed = name.trim().toLowerCase()
  if (!trimmed) return true
  return (models ?? []).some((model) => model.manufacturerId === manufacturerId && model.deviceTypes.includes(deviceType) && model.name.trim().toLowerCase() === trimmed)
}
