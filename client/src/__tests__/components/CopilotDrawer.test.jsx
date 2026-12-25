import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CopilotDrawer from '@/components/CopilotDrawer'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ configured: false })),
    post: vi.fn(() => Promise.resolve({ brief: '## 经营简报\n\n**综合健康度：72 分（良好）**', source: 'rules' })),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
  apiFetch: vi.fn(),
}))

describe('CopilotDrawer', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders nothing when closed ', () => {
    render(<CopilotDrawer open={false} onClose={vi.fn()} />)
    expect(screen.queryByText('AI 副驾驶')).not.toBeInTheDocument()
  })

  it(' shows welcome prompts and local mode hint when AI is not configured ', async () => {
    render(<CopilotDrawer open onClose={vi.fn()} contextLabel="工作台" />)
    expect(screen.getByText('AI 副驾驶')).toBeInTheDocument()
    expect(screen.getByText(/当前页面：工作台/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('本地洞察模式')).toBeInTheDocument())
    expect(screen.getByText('分析本月经营情况，给出三条最重要的建议')).toBeInTheDocument()
  })

  it(' falls back to local insights brief when AI is not configured ', async () => {
    render(<CopilotDrawer open onClose={vi.fn()} initialPrompt="分析本月经营" />)
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/brief', { focus: '分析本月经营' })
      expect(screen.getByText(/综合健康度：72 分/)).toBeInTheDocument()
    })
    expect(screen.getByText('由本地经营洞察引擎生成')).toBeInTheDocument()
  })

  it(' sends a quick prompt on click ', async () => {
    render(<CopilotDrawer open onClose={vi.fn()} />)
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/ai/status'))
    fireEvent.click(screen.getByText('库存有哪些需要补货？请给出补货优先级'))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/brief', { focus: '库存有哪些需要补货？请给出补货优先级' })
    })
  })

  it(' closes on close button click ', () => {
    const onClose = vi.fn()
    render(<CopilotDrawer open onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('关闭'))
    expect(onClose).toHaveBeenCalled()
  })
})
