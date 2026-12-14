import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FloatingToolbar from './FloatingToolbar.vue'

describe('FloatingToolbar', () => {
  it('uses accessible Ant Design buttons with tooltip labels', () => {
    const wrapper = mount(FloatingToolbar, { props: { dark: false, showBacktop: true } })
    const buttons = wrapper.findAll('button.ant-btn')

    expect(buttons).toHaveLength(6)
    expect(buttons.map((button) => button.attributes('aria-label'))).toEqual([
      '下载任务', '使用帮助', '切换深色模式', '重置页面', '偏好设置', '回到顶部',
    ])
    expect(wrapper.findAllComponents({ name: 'ATooltip' })).toHaveLength(6)
  })

  it('hides the fixed back-to-top control until scrolling is requested', () => {
    const hidden = mount(FloatingToolbar, { props: { dark: false, showBacktop: false } })
    expect(hidden.find('[aria-label="回到顶部"]').exists()).toBe(false)

    const visible = mount(FloatingToolbar, { props: { dark: false, showBacktop: true } })
    expect(visible.get('[aria-label="回到顶部"]').classes()).toContain('backtop-button')
    hidden.unmount()
    visible.unmount()
  })
})
