import { describe, it, expect, beforeEach } from 'vitest'
import i18n, { changeLanguage, SUPPORTED_LANGS } from '@/i18n'

describe('i18n 基础设施', () => {
  beforeEach(() => {
    changeLanguage('zh-CN')
  })

  it('默认语言为 zh-CN', () => {
    expect(i18n.language).toBe('zh-CN')
  })

  it('支持的语言清单包含中英', () => {
    expect(SUPPORTED_LANGS.map(l => l.code)).toEqual(['zh-CN', 'en'])
  })

  it('zh-CN 菜单文案正确', () => {
    expect(i18n.t('nav.dashboard')).toBe('工作台')
    expect(i18n.t('nav.finance')).toBe('财务管理')
    expect(i18n.t('login.submit')).toBe('登录系统')
  })

  it('切换到 en 后文案为英文', () => {
    changeLanguage('en')
    expect(i18n.t('nav.dashboard')).toBe('Dashboard')
    expect(i18n.t('login.submit')).toBe('Sign in')
  })

  it('语言偏好持久化到 localStorage', () => {
    changeLanguage('en')
    expect(localStorage.getItem('erp_lang')).toBe('en')
    changeLanguage('zh-CN')
    expect(localStorage.getItem('erp_lang')).toBe('zh-CN')
  })

  it('en 资源覆盖关键文案', () => {
    changeLanguage('en')
    expect(i18n.t('common.appTagline')).toBe('Enterprise Management Suite')
    expect(i18n.t('nav.users')).toBe('Users & Roles')
  })

  it('document lang 属性随语言切换', () => {
    changeLanguage('en')
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    changeLanguage('zh-CN')
    expect(document.documentElement.getAttribute('lang')).toBe('zh-CN')
  })
})
