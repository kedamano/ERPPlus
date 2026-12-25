import { createContext } from 'react'

/**
 * 全局 AI 副驾驶上下文。
 * Layout 负责挂载 CopilotDrawer 并提供 openCopilot / ask；任意页面可通过 ask(prompt) 直接提问。
 */
export const CopilotContext = createContext({
  open: false,
  openCopilot: () => {},
  closeCopilot: () => {},
  ask: () => {},
})

export default CopilotContext
