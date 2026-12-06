/**
 * 国际化基础设施（react-i18next）
 *
 * 语言偏好持久化在 localStorage（erp_lang），默认 zh-CN。
 * 迁移策略：新增文案一律走 t()；存量页面按模块渐进迁移，
 * 未迁移的中文硬编码不受影响（fallbackLng 为 zh-CN）。
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from './locales/zh-CN';
import en from './locales/en';

const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('erp_lang') : null;

i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: zhCN },
    en: { translation: en },
  },
  lng: saved || 'zh-CN',
  fallbackLng: 'zh-CN',
  interpolation: { escapeValue: false },
  returnNull: false,
});

if (typeof localStorage !== 'undefined' && !saved) {
  localStorage.setItem('erp_lang', i18n.language);
}

export const SUPPORTED_LANGS = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'en', label: 'English' },
];

export function changeLanguage(code) {
  i18n.changeLanguage(code);
  if (typeof localStorage !== 'undefined') localStorage.setItem('erp_lang', code);
  document.documentElement.setAttribute('lang', code);
}

export default i18n;
