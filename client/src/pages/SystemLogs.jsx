import { useState, useEffect, useCallback, useMemo } from 'react'
import { useQueryState } from '../hooks/useQueryState'
import api from '../utils/api'
import DataTable from '../components/ui/DataTable'
import { SearchInput } from '../components/ui/FormControls'
import './SharedPages.css'

const MODULE_LABELS = {
  crm: '客户关系',
  sales: '销售',
  finance: '财务',
  finance_suite: '财务云',
  inventory: '供应链',
  hr: '人力资源',
  core_hr: '核心人力',
  org_dev: '组织发展',
  projects: '项目',
  users: '用户权限',
  system: '系统',
  insights: '洞察',
  ai: 'AI',
  auth: '认证',
}

const ACTION_LABELS = {
  activate_org_unit: '启用组织',
  apply_org_template: '应用组织模板',
  appointment_onboarding: '预约入职',
  approve_expense_claim: '审批报销单',
  approve_headcount_plan: '审批编制计划',
  approve_info_change: '审批信息变更',
  approve_inventory_cost_adjustment: '审批存货成本调整',
  approve_offboarding: '审批离职',
  approve_self_service_request: '审批自助申请',
  approve_shared_task: '审批共享任务',
  approve_transfer: '审批调配',
  assign_roles: '分配角色',
  assign_shared_task: '分配共享任务',
  batch_shared_tasks: '批量处理共享任务',
  calculate_inventory_cost: '计算存货成本',
  cancel_self_service_request: '撤回自助申请',
  change_contract: '变更合同',
  change_secondment: '变更外派',
  claim_shared_task: '认领共享任务',
  close_gl_period: '总账结账',
  collect_onboarding_info: '采集入职信息',
  collect_person_info: '采集人员信息',
  complete_offboarding: '完成离职',
  complete_onboarding: '完成入职',
  complete_shared_task: '完成共享任务',
  complete_transfer: '完成调配',
  confirm_ap_reconciliation: '确认应付对账',
  confirm_ar_reconciliation: '确认应收对账',
  confirm_bank_reconciliation: '确认银行对账',
  create_ap_document: '创建应付单据',
  create_ap_payment: '创建应付付款',
  create_ap_reconciliation: '创建应付对账',
  create_ar_collection_action: '创建催收记录',
  create_ar_document: '创建应收单据',
  create_ar_receipt: '创建应收收款',
  create_ar_reconciliation: '创建应收对账',
  create_ar_write_off: '创建应收核销',
  create_asset: '创建资产',
  create_asset_category: '创建资产分类',
  create_bank_reconciliation: '创建银行对账',
  create_basic_config: '创建基础配置',
  create_blacklist: '添加黑名单',
  create_cash_account: '创建资金账户',
  create_cash_note: '创建票据',
  create_cash_transaction: '创建收支流水',
  create_contract: '创建合同',
  create_contract_template: '创建合同模板',
  create_currency: '创建币种',
  create_customer: '创建客户',
  create_department: '创建部门',
  create_digital_employee: '创建数字员工',
  create_expense_claim: '创建报销单',
  create_headcount_rule: '创建编制规则',
  create_info_change: '发起信息变更',
  create_inventory_cost_adjustment: '创建存货成本调整',
  create_invoice: '开具发票',
  create_job_position: '创建职位',
  create_job_system: '创建职位体系',
  create_matrix_assignment: '创建矩阵任职',
  create_matrix_relation: '创建矩阵汇报关系',
  create_offboarding: '发起离职',
  create_onboarding: '创建入职记录',
  create_org_template: '创建组织模板',
  create_org_unit: '创建组织单元',
  create_organization: '创建组织',
  create_person: '创建人员档案',
  create_position: '创建岗位',
  create_probation: '创建试用期',
  create_quality_check: '创建质量抽检',
  create_report_template: '创建报表模板',
  create_risk_event: '创建风险事件',
  create_role: '创建角色',
  create_routing_rule: '创建路由规则',
  create_sales_order: '创建销售订单',
  create_secondment: '创建外派计划',
  create_self_service_request: '提交自助申请',
  create_shared_knowledge: '创建知识条目',
  create_shared_service: '创建共享服务',
  create_shared_task: '创建共享任务',
  create_standard_position: '创建标准岗位',
  create_transfer: '发起调配',
  create_user: '创建用户',
  create_voucher: '创建凭证',
  create_voucher_template: '创建凭证模板',
  deactivate_org_unit: '停用组织',
  delete_ap_document: '删除应付单据',
  delete_ar_document: '删除应收单据',
  delete_asset_category: '删除资产分类',
  delete_basic_config: '删除基础配置',
  delete_blacklist: '删除黑名单',
  delete_contract: '删除合同',
  delete_contract_template: '删除合同模板',
  delete_customer: '删除客户',
  delete_department: '删除部门',
  delete_digital_employee: '删除数字员工',
  delete_expense_claim: '删除报销单',
  delete_headcount_rule: '删除编制规则',
  delete_invoice: '删除发票',
  delete_job_position: '删除职位',
  delete_job_system: '删除职位体系',
  delete_matrix_assignment: '删除矩阵任职',
  delete_matrix_relation: '删除矩阵汇报关系',
  delete_offboarding: '删除离职记录',
  delete_onboarding: '删除入职记录',
  delete_org_template: '删除组织模板',
  delete_org_unit: '删除组织单元',
  delete_position: '删除岗位',
  delete_report_template: '删除报表模板',
  delete_role: '删除角色',
  delete_routing_rule: '删除路由规则',
  delete_secondment: '删除外派计划',
  delete_service_request: '删除服务请求',
  delete_shared_knowledge: '删除知识条目',
  delete_shared_service: '删除共享服务',
  delete_standard_position: '删除标准岗位',
  delete_supplier: '删除供应商',
  delete_transfer: '删除调配记录',
  delete_voucher_template: '删除凭证模板',
  disable_job_position: '禁用职位',
  disable_position: '停用岗位',
  dispatch_secondment: '办理派出',
  dispose_asset: '处置资产',
  enable_job_position: '启用职位',
  enable_position: '启用岗位',
  end_matrix_assignment: '结束矩阵任职',
  end_matrix_relation: '结束矩阵汇报关系',
  esign_contract: '电子签署合同',
  extend_probation: '延长试用期',
  handover_offboarding: '办理工作交接',
  interview_offboarding: '记录离职访谈',
  invoice_sales_order: '销售订单开票',
  issue_offboarding_certificate: '开具离职证明',
  pay_expense_claim: '支付报销单',
  post_voucher: '凭证过账',
  receive_department_report: '接收部门报到',
  regularize_probation: '办理转正',
  reject_expense_claim: '驳回报销单',
  reject_info_change: '驳回信息变更',
  reject_inventory_cost_adjustment: '驳回存货成本调整',
  reject_offboarding: '驳回离职',
  reject_self_service_request: '驳回自助申请',
  reject_shared_task: '驳回共享任务',
  reject_transfer: '驳回调配',
  renew_contract: '续签合同',
  reopen_gl_period: '总账反结账',
  report_onboarding: '办理报到',
  resolve_risk_event: '处理风险事件',
  respond_probation_inquiry: '回复转正问询',
  restore_org_history: '回溯组织历史',
  return_secondment: '办理派返',
  review_onboarding_info: '审核入职资料',
  run_depreciation: '计提折旧',
  run_digital_employee_task: '执行数字员工任务',
  save_expense_budget: '保存费用预算',
  save_headcount_plan: '保存编制计划',
  save_inventory_cost_record: '保存存货成本记录',
  send_offboarding_guide: '推送离职指引',
  send_onboarding_guide: '推送入职指引',
  send_probation_inquiry: '发送转正问询',
  sign_contract: '签署合同',
  station_secondment: '确认派驻',
  submit_expense_claim: '提交报销单',
  terminate_contract: '终止合同',
  terminate_probation: '终止试用期',
  transfer_asset: '调拨资产',
  transfer_shared_task: '转交共享任务',
  update_ap_document: '更新应付单据',
  update_ar_document: '更新应收单据',
  update_asset: '更新资产',
  update_asset_category: '更新资产分类',
  update_basic_config: '更新基础配置',
  update_cash_account: '更新资金账户',
  update_cash_note_status: '更新票据状态',
  update_contract: '更新合同',
  update_contract_template: '更新合同模板',
  update_currency: '更新币种',
  update_customer: '更新客户',
  update_digital_employee: '更新数字员工',
  update_digital_employee_status: '更新数字员工状态',
  update_expense_budget: '更新费用预算',
  update_expense_claim: '更新报销单',
  update_headcount_plan: '更新编制计划',
  update_headcount_rule: '更新编制规则',
  update_job_position: '更新职位',
  update_job_system: '更新职位体系',
  update_matrix_assignment: '更新矩阵任职',
  update_matrix_relation: '更新矩阵汇报关系',
  update_offboarding: '更新离职记录',
  update_onboarding: '更新入职记录',
  update_org_template: '更新组织模板',
  update_org_unit: '更新组织单元',
  update_organization: '更新组织',
  update_person: '更新人员档案',
  update_position: '更新岗位',
  update_probation: '更新试用期',
  update_report_template: '更新报表模板',
  update_role: '更新角色',
  update_routing_rule: '更新路由规则',
  update_secondment: '更新外派计划',
  update_shared_knowledge: '更新知识条目',
  update_shared_service: '更新共享服务',
  update_shared_task_notes: '更新共享任务备注',
  update_shared_task_priority: '更新共享任务优先级',
  update_standard_position: '更新标准岗位',
  update_transfer: '更新调配记录',
  update_user: '更新用户',
  update_voucher_template: '更新凭证模板',
  ai_replenish: 'AI 智能补货',
  ai_action_created: '创建 AI 行动',
  ai_action_rejected: '驳回 AI 行动',
  change_password: '修改密码',
}

const TABS = [
  { key: 'audit', label: '审计日志', icon: 'fa-clipboard-list', api: '/system/logs/audit', columns: [
    { key: 'user_name', label: '操作人', width: 110 },
    { key: 'module', label: '模块', width: 90 },
    { key: 'action', label: '操作', width: 160 },
    { key: 'target_id', label: '目标ID', width: 140 },
    { key: 'ip', label: 'IP地址', width: 130 },
    { key: 'created_at', label: '时间', width: 170 },
  ]},
  { key: 'api', label: 'API日志', icon: 'fa-globe', api: '/system/logs/api', columns: [
    { key: 'user_name', label: '用户', width: 90 },
    { key: 'method', label: '方法', width: 70 },
    { key: 'path', label: '路径', width: 220 },
    { key: 'status_code', label: '状态', width: 70 },
    { key: 'duration_ms', label: '耗时(ms)', width: 90 },
    { key: 'ip', label: 'IP', width: 130 },
    { key: 'created_at', label: '时间', width: 170 },
  ]},
  { key: 'login', label: '登录日志', icon: 'fa-right-to-bracket', api: '/system/logs/login', columns: [
    { key: 'username', label: '用户名', width: 110 },
    { key: 'user_name', label: '姓名', width: 90 },
    { key: 'ip', label: 'IP地址', width: 130 },
    { key: 'status', label: '状态', width: 70 },
    { key: 'fail_reason', label: '失败原因', width: 160 },
    { key: 'created_at', label: '时间', width: 170 },
  ]},
]

const PAGE_SIZE = 20

export default function SystemLogs() {
  const { values, setParams } = useQueryState({ tab: 'audit', page: 1 })
  const activeTab = values.tab
  const page = Number(values.page) || 1
  const setPage = (next) => setParams({ page: next }, { replace: false })
  const setActiveTab = (next) => setParams({ tab: next, page: 1 }, { replace: false })
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [total, setTotal] = useState(0)
  const [searchByTab, setSearchByTab] = useState({ audit: '', api: '', login: '' })
  const search = searchByTab[activeTab] || ''
  const setSearch = (value) => setSearchByTab(prev => ({ ...prev, [activeTab]: value }))
  const [summary, setSummary] = useState(null)

  const currentTab = TABS.find(t => t.key === activeTab)

  useEffect(() => {
    api.get('/system/logs/summary').then(setSummary).catch(() => {})
  }, [])

  const loadPage = useCallback((tabKey, p) => {
    const tab = TABS.find(t => t.key === tabKey)
    setLoading(true)
    setError('')
    api.get(`${tab.api}?page=${p}&limit=${PAGE_SIZE}`).then(res => {
      setData(res.data || [])
      setTotal(res.total || 0)
    }).catch(e => {
      setData([])
      setTotal(0)
      setError(e?.error || e?.message || '加载日志失败')
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    loadPage(activeTab, page)
  }, [activeTab, page, loadPage])

  const handlePageChange = (p) => {
    setPage(p)
  }

  const filteredData = useMemo(() => {
    if (!search) return data
    const kw = search.toLowerCase()
    return data.filter(row => Object.values(row).some(v => String(v ?? '').toLowerCase().includes(kw)))
  }, [data, search])

  const columns = useMemo(
    () => currentTab.columns.map(col => ({
      key: col.key,
      title: col.label,
      width: col.width,
      render: row => formatCellValue(row[col.key], col.key, activeTab),
    })),
    [currentTab, activeTab]
  )

  return (
    <div>
      <div className="page-header">
        <h2><i className="fa-solid fa-shield-halved" />系统日志管理</h2>
        <p className="page-subtitle">查看所有操作记录、API 请求日志和登录历史</p>
      </div>

      {summary && (
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日请求</span>
              <span className="stat-card-value">{summary.today ?? 0}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
              <i className="fa-solid fa-globe" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日错误</span>
              <span className="stat-card-value" style={{ color: (summary.errors ?? 0) > 0 ? 'var(--danger)' : undefined }}>{summary.errors ?? 0}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
              <i className="fa-solid fa-bug" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日登录</span>
              <span className="stat-card-value">{summary.logins ?? 0}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
              <i className="fa-solid fa-right-to-bracket" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">登录失败</span>
              <span className="stat-card-value" style={{ color: (summary.loginFails ?? 0) > 0 ? 'var(--warning)' : undefined }}>{summary.loginFails ?? 0}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
              <i className="fa-solid fa-triangle-exclamation" />
            </div>
          </div>
        </div>
      )}

      <div className="tabs" role="tablist">
        {TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.key}
            className={`tab ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            <i className={`fa-solid ${tab.icon}`} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="search-bar">
        <SearchInput
          placeholder="搜索当前页日志..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          aria-label="搜索当前页日志"
        />
        <span className="fs-muted">仅筛选当前页已加载日志；接口未提供全量搜索。</span>
      </div>

      <DataTable
        columns={columns}
        rows={filteredData}
        loading={loading}
        error={error}
        onRetry={() => loadPage(activeTab, page)}
        empty={{ icon: 'fa-solid fa-inbox', title: '暂无日志', hint: '当前筛选条件下没有日志记录' }}
        pagination={total > 0 ? { page, limit: PAGE_SIZE, total, totalPages: Math.ceil(total / PAGE_SIZE), onChange: handlePageChange } : undefined}
      />
    </div>
  )
}

function formatCellValue(value, key, tabKey) {
  if (!value && value !== 0) return <span style={{ color: 'var(--text-muted)' }}>-</span>

  if (key === 'status' && tabKey === 'login') {
    return value === 'success'
      ? <span className="badge badge-success">成功</span>
      : <span className="badge badge-danger">失败</span>
  }
  if (key === 'method') {
    const colors = { GET: '#16a34a', POST: '#4f46e5', PUT: '#d97706', PATCH: '#d97706', DELETE: '#dc2626' }
    return <span className="badge" style={{ background: colors[value] || '#71717a', color: 'white' }}>{value}</span>
  }
  if (key === 'status_code') {
    const num = parseInt(value, 10)
    const color = num < 300 ? 'var(--success)' : num < 400 ? 'var(--warning)' : 'var(--danger)'
    return <span style={{ color, fontWeight: 600 }}>{value}</span>
  }
  if (key === 'duration_ms') {
    const num = parseInt(value, 10)
    const color = num < 200 ? 'var(--success)' : num < 1000 ? 'var(--warning)' : 'var(--danger)'
    return <span style={{ color, fontWeight: 600 }}>{value}</span>
  }
  if (key === 'module') {
    return MODULE_LABELS[value] || value
  }
  if (key === 'action') {
    return ACTION_LABELS[value] || value
  }
  if (key === 'created_at' || key === 'target_id' || key === 'ip') {
    return <span className="mono" style={{ color: key === 'created_at' ? 'var(--text-muted)' : undefined }}>{String(value)}</span>
  }
  return String(value)
}
