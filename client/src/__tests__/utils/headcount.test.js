import { describe, it, expect } from 'vitest'
import { headcountMeta, headcountTotalsMeta } from '@/pages/org-dev/shared'

describe('headcountMeta', () => {
  it('区分未制定、未批准、批准为零与有批准数', () => {
    const none = headcountMeta({ plan_status: 'none', approved_headcount: 0, used_headcount: 6, available_headcount: -6, usage_rate: 0 })
    expect(none.label).toBe('未制定')
    expect(none.approvedDisplay).toBe('—')
    expect(none.availableDisplay).toBe('—')
    expect(none.usageDisplay).toBe('—')
    expect(none.overLimit).toBe(false)

    const draft = headcountMeta({ plan_status: 'draft', approved_headcount: 0, used_headcount: 6, available_headcount: -6, usage_rate: 0 })
    expect(draft.label).toBe('未批准')
    expect(draft.availableDisplay).toBe(-6)
    expect(draft.usageDisplay).toBe('—')

    const zero = headcountMeta({ plan_status: 'approved', approved_headcount: 0, used_headcount: 6, available_headcount: -6, usage_rate: 0 })
    expect(zero.label).toBe('批准为零')
    expect(zero.availableDisplay).toBe(-6)
    expect(zero.usageDisplay).toBe('—')
    expect(zero.overLimit).toBe(false)

    const approved = headcountMeta({ plan_status: 'approved', approved_headcount: 10, used_headcount: 6, available_headcount: 4, usage_rate: 60 })
    expect(approved.label).toBe('正常')
    expect(approved.availableDisplay).toBe(4)
    expect(approved.usageDisplay).toBe('60%')
  })

  it('保留真实负差额与后端超编规则', () => {
    const over = headcountMeta({ plan_status: 'approved', approved_headcount: 5, used_headcount: 6, available_headcount: -1, usage_rate: 120, over_limit: true })
    expect(over.label).toBe('超编')
    expect(over.availableDisplay).toBe(-1)
    expect(over.usageDisplay).toBe('120%')
    expect(over.overLimit).toBe(true)
  })
})

describe('headcountTotalsMeta', () => {
  it('无有效分母时显示 — 并保留负差额', () => {
    const meta = headcountTotalsMeta(
      { approved_headcount: 0, used_headcount: 6, available_headcount: -6, usage_rate: 0, over_limit_units: 0 },
      [{ plan_status: 'approved', approved_headcount: 0, used_headcount: 6 }]
    )
    expect(meta.usageDisplay).toBe('—')
    expect(meta.usageReason).toContain('批准编制为 0')
    expect(meta.availableDisplay).toBe(-6)
    expect(meta.overLimitUnits).toBe(0)
  })
})
