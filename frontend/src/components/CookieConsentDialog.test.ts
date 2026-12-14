import { DOMWrapper, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import CookieConsentDialog from './CookieConsentDialog.vue'

beforeEach(() => localStorage.clear())
afterEach(() => document.body.replaceChildren())

describe('CookieConsentDialog', () => {
  it('stores necessary-only consent without requiring agreement', async () => {
    const wrapper = mount(CookieConsentDialog, { props: { open: true } })
    await new DOMWrapper(document.body).get('[data-consent="necessary"]').trigger('click')
    expect(localStorage.getItem('ct_cookie_consent')).toBe('necessary')
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('requires agreement before storing all consent', async () => {
    const wrapper = mount(CookieConsentDialog, { props: { open: true } })
    const body = new DOMWrapper(document.body)
    expect(body.get('[data-consent="all"]').attributes('disabled')).toBeDefined()
    await body.get('[data-agreement]').setValue(true)
    await body.get('[data-consent="all"]').trigger('click')
    expect(localStorage.getItem('ct_cookie_consent')).toBe('all')
  })

  it('exposes expandable summaries for both policy documents', async () => {
    const wrapper = mount(CookieConsentDialog, { props: { open: true } })
    const body = new DOMWrapper(document.body)
    const summaries = body.findAll('details > summary').map((summary) => summary.text())
    expect(summaries).toEqual(['《用户协议》', '《隐私政策》'])
    await body.get('details > summary').trigger('click')
    expect(body.get('details').attributes('open')).toBeDefined()
    expect(body.text()).toContain('本工具仅限个人学习与技术研究使用')
  })
})
