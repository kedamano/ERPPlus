import { describe, it, expect } from 'vitest'
import { renderSafeMarkdown } from '@/utils/safeMarkdown'

describe('safeMarkdown', () => {
  it(' converts markdown to HTML ', () => {
    const html = renderSafeMarkdown('# Hello')
    expect(html).toContain('Hello')
  })

  it(' handles empty input ', () => {
    expect(renderSafeMarkdown('')).toBe('')
    expect(renderSafeMarkdown(null)).toBe('')
    expect(renderSafeMarkdown(undefined)).toBe('')
  })

  it(' sanitizes XSS scripts ', () => {
    const html = renderSafeMarkdown('<script>alert("xss")</script>')
    expect(html).not.toContain('<script>')
  })

  it(' sanitizes onerror handlers ', () => {
    const html = renderSafeMarkdown('<img src=x onerror=alert(1)>')
    expect(html).not.toContain('onerror')
  })

  it(' preserves safe formatting ', () => {
    const html = renderSafeMarkdown('**bold** and *italic*')
    expect(html).toMatch(/<strong>bold<\/strong>|<b>bold<\/b>/)
    expect(html).toMatch(/<em>italic<\/em>|<i>italic<\/i>/)
  })

  it(' handles code blocks ', () => {
    const html = renderSafeMarkdown('```js\nconst x = 1;\n```')
    expect(html).toContain('<code>')
  })

  it(' handles inline code ', () => {
    const html = renderSafeMarkdown('use `foo()` here')
    expect(html).toContain('<code')
  })

  it(' blocks javascript: URLs ', () => {
    const html = renderSafeMarkdown('[click](javascript:alert(1))')
    expect(html).not.toContain('javascript:')
  })
})
