import { describe, it, expect } from 'vitest'
import {
  STAGE_MAP, STAGE_COLOR, PRIORITY_MAP, SERVICE_STATUS_MAP,
  EMPLOYEE_STATUS_MAP, PROJECT_STATUS_MAP, TASK_STATUS_MAP,
  INVOICE_TYPE_MAP, INVOICE_STATUS_MAP, PO_STATUS_MAP,
  TRANSACTION_TYPE_MAP, PAGINATION_DEFAULTS
} from '@/utils/constants'

describe('constants', () => {
  it(' STAGE_MAP has all CRM lead stages ', () => {
    expect(STAGE_MAP).toHaveProperty('lead')
    expect(STAGE_MAP).toHaveProperty('won')
    expect(STAGE_MAP).toHaveProperty('lost')
    expect(STAGE_MAP.lead).toBe('线索')
    expect(STAGE_MAP.won).toBe('已赢单')
  })

  it(' PRIORITY_MAP maps priorities to Chinese ', () => {
    expect(PRIORITY_MAP.low).toBe('低')
    expect(PRIORITY_MAP.medium).toBe('中')
    expect(PRIORITY_MAP.high).toBe('高')
    expect(PRIORITY_MAP.urgent).toBe('紧急')
  })

  it(' EMPLOYEE_STATUS_MAP is complete ', () => {
    expect(EMPLOYEE_STATUS_MAP.active).toBe('在职')
    expect(EMPLOYEE_STATUS_MAP.resigned).toBe('离职')
    expect(EMPLOYEE_STATUS_MAP.probation).toBe('试用期')
  })

  it(' PROJECT_STATUS_MAP is complete ', () => {
    expect(PROJECT_STATUS_MAP.planning).toBe('计划中')
    expect(PROJECT_STATUS_MAP.in_progress).toBe('进行中')
    expect(PROJECT_STATUS_MAP.completed).toBe('已完成')
  })

  it(' TASK_STATUS_MAP is complete ', () => {
    expect(TASK_STATUS_MAP.todo).toBe('待办')
    expect(TASK_STATUS_MAP.done).toBe('已完成')
  })

  it(' INVOICE_TYPE_MAP is complete ', () => {
    expect(INVOICE_TYPE_MAP.receivable).toBe('应收账款')
    expect(INVOICE_TYPE_MAP.payable).toBe('应付账款')
  })

  it(' PO_STATUS_MAP is complete ', () => {
    expect(PO_STATUS_MAP.draft).toBe('草稿')
    expect(PO_STATUS_MAP.received).toBe('已收货')
  })

  it(' TRANSACTION_TYPE_MAP is complete ', () => {
    expect(TRANSACTION_TYPE_MAP.in).toBe('入库')
    expect(TRANSACTION_TYPE_MAP.out).toBe('出库')
  })

  it(' STAGE_COLOR has color for each stage ', () => {
    Object.keys(STAGE_MAP).forEach(k => {
      expect(STAGE_COLOR).toHaveProperty(k)
    })
  })

  it(' PAGINATION_DEFAULTS has expected values ', () => {
    expect(PAGINATION_DEFAULTS.page).toBe(1)
    expect(PAGINATION_DEFAULTS.limit).toBe(20)
    expect(PAGINATION_DEFAULTS.maxLimit).toBe(100)
  })
})
