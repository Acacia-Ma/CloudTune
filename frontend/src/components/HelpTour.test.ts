import { DOMWrapper, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import HelpTour from './HelpTour.vue'

beforeEach(() => localStorage.clear())
afterEach(() => document.body.replaceChildren())

describe('HelpTour', () => {
  it('advances, goes back, and persists completion at the last step', async () => {
    const selectors = ['.mode-menu', '.quality-field', '.query-input', '.submit-button', '.example-block', '.floating-toolbar']
    const targets = selectors.map((selector) => {
      const element = document.createElement('div')
      element.className = selector.slice(1)
      document.body.append(element)
      return element
    })
    const wrapper = mount(HelpTour, { props: { autoStart: false, showStartButton: true } })
    await wrapper.get('[aria-label="开始帮助引导"]').trigger('click')
    const body = new DOMWrapper(document.body)
    expect(body.text()).toContain('1 / 8')
    expect(body.text()).toContain('欢迎使用 CloudTune')
    expect(body.get('.tour-backdrop').classes()).toContain('tour-backdrop--welcome')
    expect(targets.every((target) => !target.classList.contains('tour-spotlight'))).toBe(true)
    await body.get('[aria-label="下一步"]').trigger('click')
    expect(body.text()).toContain('2 / 8')
    expect(body.get('.tour-backdrop').classes()).not.toContain('tour-backdrop--welcome')
    expect(targets[0].classList.contains('tour-spotlight')).toBe(true)
    await body.get('[aria-label="上一步"]').trigger('click')
    expect(body.text()).toContain('1 / 8')
    for (let step = 0; step < 7; step += 1) await body.get('[aria-label="下一步"]').trigger('click')
    await body.get('[aria-label="完成"]').trigger('click')
    expect(localStorage.getItem('ct_tour_done')).toBe('1')
    expect(targets.every((target) => !target.classList.contains('tour-spotlight'))).toBe(true)
    targets.forEach((target) => target.remove())
  })

  it('keeps fixed toolbar targets out of the static spotlight positioning flow', async () => {
    const staticTarget = document.createElement('div')
    staticTarget.className = 'mode-menu'
    const toolbar = document.createElement('nav')
    toolbar.className = 'floating-toolbar'
    toolbar.style.position = 'fixed'
    document.body.append(staticTarget, toolbar)

    const wrapper = mount(HelpTour, { props: { autoStart: false, showStartButton: true } })
    const body = new DOMWrapper(document.body)
    await wrapper.get('[aria-label="开始帮助引导"]').trigger('click')
    await body.get('[aria-label="下一步"]').trigger('click')
    expect(staticTarget.classList.contains('tour-spotlight--static')).toBe(true)

    for (let step = 0; step < 5; step += 1) await body.get('[aria-label="下一步"]').trigger('click')
    expect(toolbar.classList.contains('tour-spotlight')).toBe(true)
    expect(toolbar.classList.contains('tour-spotlight--static')).toBe(false)

    wrapper.unmount()
    staticTarget.remove()
    toolbar.remove()
  })

  it('renders the help dialog outside the spotlight overlay stacking context', async () => {
    const target = document.createElement('div')
    target.className = 'mode-menu'
    document.body.append(target)

    const wrapper = mount(HelpTour, { props: { autoStart: false, showStartButton: true } })
    const body = new DOMWrapper(document.body)
    await wrapper.get('[aria-label="开始帮助引导"]').trigger('click')
    await body.get('[aria-label="下一步"]').trigger('click')

    const backdrop = body.get('.tour-backdrop').element
    const dialog = body.get('.tour-card').element
    expect(backdrop.parentElement).toBe(document.body)
    expect(dialog.parentElement).toBe(document.body)

    wrapper.unmount()
    target.remove()
  })
})
