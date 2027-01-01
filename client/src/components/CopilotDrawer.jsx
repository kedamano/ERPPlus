import { useCallback, useEffect, useRef, useState } from 'react'
import api, { apiFetch } from '../utils/api'
import { renderSafeMarkdown } from '../utils/safeMarkdown'
import './CopilotDrawer.css'

const QUICK_PROMPTS = [
  { icon: 'fa-solid fa-chart-line', text: '分析本月经营情况，给出三条最重要的建议' },
  { icon: 'fa-solid fa-file-invoice-dollar', text: '哪些客户回款有风险？应该如何催收？' },
  { icon: 'fa-solid fa-boxes-stacked', text: '库存有哪些需要补货？请给出补货优先级' },
  { icon: 'fa-solid fa-diagram-project', text: '哪些项目存在延期风险？' },
]

let msgSeq = 0
const nextId = () => `copilot-${Date.now()}-${++msgSeq}`

/**
 * 全局 AI 副驾驶抽屉：任意页面可唤起，自动携带当前页面上下文。
 * 配置 GLM_API_KEY 时走 smart-chat 流式对话；未配置时自动降级为本地经营洞察简报。
 */
export default function CopilotDrawer({ open, onClose, initialPrompt, contextLabel = '工作台' }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [aiStatus, setAiStatus] = useState({ configured: null })
  const [error, setError] = useState('')
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const lastPromptRef = useRef('')
  const abortRef = useRef(null)
  const requestSeqRef = useRef(0)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    api.get('/ai/status').then(res => {
      if (!cancelled) setAiStatus({ configured: !!res.configured })
    }).catch(() => {
      if (!cancelled) setAiStatus({ configured: false })
    })
    return () => { cancelled = true }
  }, [open])

  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => inputRef.current?.focus(), 120)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages, loading])

  const send = useCallback(async (rawText) => {
    const text = String(rawText ?? '').trim()
    if (!text || loading) return
    setError('')
    setInput('')
    const userMsg = { id: nextId(), role: 'user', content: text }
    const assistantId = nextId()
    setMessages(prev => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '', streaming: true }])
    setLoading(true)

    const seq = ++requestSeqRef.current
    const isCurrent = () => seq === requestSeqRef.current
    const patchAssistant = (content, extra = {}) => {
      if (!isCurrent()) return
      setMessages(prev => prev.map(m => (m.id === assistantId ? { ...m, content, ...extra } : m)))
    }

    try {
      let configured = aiStatus.configured
      if (configured === null) {
        try {
          const status = await api.get('/ai/status')
          configured = !!status.configured
        } catch {
          configured = false
        }
        if (!isCurrent()) return
        setAiStatus({ configured })
      }
      if (!configured) {
        const res = await api.post('/insights/brief', { focus: text })
        if (!isCurrent()) return
        patchAssistant(res.brief || '暂无可用简报', { streaming: false, source: res.source || 'rules' })
        return
      }

      if (!isCurrent()) return
      const controller = new AbortController()
      abortRef.current = controller
      const history = [...messages, userMsg]
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .slice(-10)
        .map(m => ({ role: m.role, content: m.content }))
      const response = await apiFetch('/api/ai/smart-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: `用户当前位于 ERPPlus 的「${contextLabel}」页面，请结合系统实时数据回答。` },
            ...history,
          ],
          model: 'glm-4-flash',
        }),
        signal: controller.signal,
      })
      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        throw new Error(err.error || 'AI 服务暂时不可用')
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let full = ''
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed || trimmed === 'data: [DONE]') continue
          if (!trimmed.startsWith('data: ')) continue
          try {
            const json = JSON.parse(trimmed.slice(6))
            if (json.error) {
              full += `\n\n${json.message || json.error}`
              patchAssistant(full, { streaming: false })
              return
            }
            const delta = json.choices?.[0]?.delta?.content || ''
            if (delta) {
              full += delta
              patchAssistant(full)
            }
          } catch { /* 忽略非 JSON 行 */ }
        }
      }
      patchAssistant(full || '未收到回复，请稍后重试。', { streaming: false })
    } catch (err) {
      if (!isCurrent()) return
      if (err?.name === 'AbortError') {
        patchAssistant('已停止生成。', { streaming: false })
      } else {
        setError(err?.message || '请求失败')
        patchAssistant(`抱歉，暂时无法回答：${err?.message || '请求失败'}`, { streaming: false })
      }
    } finally {
      if (isCurrent()) {
        setLoading(false)
        abortRef.current = null
      }
    }
  }, [aiStatus.configured, contextLabel, loading, messages])

  useEffect(() => {
    if (!open) { lastPromptRef.current = ''; return }
    if (initialPrompt && initialPrompt !== lastPromptRef.current) {
      lastPromptRef.current = initialPrompt
      send(initialPrompt)
    }
  }, [open, initialPrompt, send])

  if (!open) return null

  const stop = () => {
    requestSeqRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
    setMessages(prev => prev.map(m => (
      m.streaming ? { ...m, content: m.content || '已停止生成。', streaming: false } : m
    )))
  }

  return (
    <div className="copilot-layer" role="dialog" aria-modal="true" aria-label="AI 副驾驶">
      <div className="copilot-backdrop" onClick={onClose} />
      <aside className="copilot-drawer">
        <header className="copilot-header">
          <div className="copilot-title">
            <span className="copilot-avatar"><i className="fa-solid fa-wand-magic-sparkles" /></span>
            <div>
              <div className="copilot-name">AI 副驾驶</div>
              <div className="copilot-context">
                <i className="fa-solid fa-location-dot" /> 当前页面：{contextLabel}
                {aiStatus.configured === false && <span className="copilot-mode-badge">本地洞察模式</span>}
              </div>
            </div>
          </div>
          <div className="copilot-header-actions">
            {messages.length > 0 && (
              <button className="copilot-icon-btn" title="清空对话" aria-label="清空对话" onClick={() => { stop(); setMessages([]); setError('') }}>
                <i className="fa-solid fa-broom" />
              </button>
            )}
            <button className="copilot-icon-btn" title="关闭" aria-label="关闭" onClick={onClose}>
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        </header>

        <div className="copilot-body" ref={listRef}>
          {messages.length === 0 ? (
            <div className="copilot-welcome">
              <div className="copilot-welcome-icon"><i className="fa-solid fa-robot" /></div>
              <h3>有什么可以帮您？</h3>
              <p>
                {aiStatus.configured === false
                  ? '当前未配置大模型密钥，将使用内置经营洞察引擎为您生成简报。'
                  : '我会结合 ERP 实时数据回答经营、财务、库存与项目问题。'}
              </p>
              <div className="copilot-prompts">
                {QUICK_PROMPTS.map(p => (
                  <button key={p.text} className="copilot-prompt" onClick={() => send(p.text)}>
                    <i className={p.icon} />
                    <span>{p.text}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map(m => (
              <div key={m.id} className={`copilot-msg copilot-msg-${m.role}`}>
                {m.role === 'assistant' && <span className="copilot-msg-avatar"><i className="fa-solid fa-wand-magic-sparkles" /></span>}
                <div className="copilot-bubble">
                  {m.role === 'assistant' ? (
                    m.content
                      ? <div className="copilot-markdown" dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(m.content) }} />
                      : <span className="copilot-typing"><i /><i /><i /></span>
                  ) : m.content}
                  {m.source === 'rules' && <div className="copilot-source-note">由本地经营洞察引擎生成</div>}
                </div>
              </div>
            ))
          )}
          {error && <div className="copilot-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</div>}
        </div>

        <footer className="copilot-footer">
          <div className="copilot-input-wrap">
            <textarea
              ref={inputRef}
              className="copilot-input"
              rows={1}
              aria-label="向 AI 副驾驶提问"
              placeholder="询问经营数据、生成简报或让 AI 给出建议…"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(input)
                }
              }}
            />
            {loading ? (
              <button className="copilot-send copilot-stop" onClick={stop} title="停止生成" aria-label="停止生成">
                <i className="fa-solid fa-stop" />
              </button>
            ) : (
              <button className="copilot-send" onClick={() => send(input)} disabled={!input.trim()} title="发送" aria-label="发送">
                <i className="fa-solid fa-paper-plane" />
              </button>
            )}
          </div>
          <div className="copilot-hint">Enter 发送 · Shift + Enter 换行 · Esc 关闭</div>
        </footer>
      </aside>
    </div>
  )
}
