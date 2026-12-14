import { DOMWrapper } from '@vue/test-utils'

type QualityField = Pick<DOMWrapper<Element>, 'get'>

export async function openQualityMenu(field: QualityField) {
  await field.get('.ant-select-selector').trigger('mousedown', { button: 0 })
  await field.get('.ant-select-selector').trigger('click')
  return new DOMWrapper(document.body).get('.quality-menu:not(.ant-select-dropdown-hidden)')
}

export async function chooseQuality(field: QualityField, label: string) {
  const menu = await openQualityMenu(field)
  await menu.get(`[title="${label}"]`).trigger('click')
}
