import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import Modal from '../../components/ui/Modal'
import { FormField, NumberInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'
import {
  Badge, Empty, ErrorBox, Field, Kpi, Loading, ProgressBar, Section, Table, useCanManage, useLoad,
  PRODUCTION_STATUS, PRIORITY_META, formatDate, listOf,
} from './shared'

const TABS = [
  { id: 'overview', label: '生产概览', icon: 'fa-solid fa-chart-column' },
  { id: 'plans', label: '生产计划', icon: 'fa-solid fa-calendar-check' },
  { id: 'orders', label: '生产工单', icon: 'fa-solid fa-industry' },
  { id: 'quality', label: '质量检验', icon: 'fa-solid fa-clipboard-check' },
]

const emptyPlan = { plan_no: '', product_id: '', planned_qty: 100, workshop: '', start_date: '', end_date: '', status: 'planned', notes: '' }
const emptyOrder = { order_no: '', plan_id: '', product_id: '', quantity: 50, workshop: '', assignee_id: '', priority: 'normal', status: 'pending', start_date: '', due_date: '', notes: '' }
const emptyQuality = { inspection_no: '', work_order_id: '', product_id: '', batch_no: '', inspection_type: 'process', sample_qty: 20, qualified_qty: 20, result: 'pass', inspected_at: '', notes: '' }

export default function ProductionModule() {
  const canManage = useCanManage('production')
  const { values, setParams } = useQueryState({ tab: 'overview' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [planModal, setPlanModal] = useState(null)
  const [orderModal, setOrderModal] = useState(null)
  const [qualityModal, setQualityModal] = useState(null)
  const [saving, setSaving] = useState(false)

  const { data, loading, error, reload } = useLoad(async () => {
    const [summary, plans, orders, quality, products, users] = await Promise.all([
      api.get('/operations/production/summary'),
      api.get('/operations/production/plans?limit=100'),
      api.get('/operations/production/work-orders?limit=100'),
      api.get('/operations/production/quality?limit=100'),
      api.get('/inventory/products?limit=100'),
      api.get('/users?limit=100'),
    ])
    return { summary, plans: listOf(plans), orders: listOf(orders), quality: listOf(quality), products: listOf(products), users: listOf(users) }
  }, [])

  const productOptions = useMemo(() => (data?.products || []).map(p => ({ value: p.id, label: `${p.code} · ${p.name}` })), [data])
  const userOptions = useMemo(() => (data?.users || []).map(u => ({ value: u.id, label: u.full_name || u.username })), [data])
  const planOptions = useMemo(() => (data?.plans || []).map(p => ({ value: p.id, label: `${p.plan_no} · ${p.product_name || ''}` })), [data])
  const orderOptions = useMemo(() => (data?.orders || []).map(o => ({ value: o.id, label: `${o.order_no} · ${o.product_name || ''}` })), [data])

  const submitPlan = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...planModal.form }
      if (planModal.id) await api.put(`/operations/production/plans/${planModal.id}`, payload)
      else await api.post('/operations/production/plans', payload)
      notifySuccess(planModal.id ? '生产计划已更新' : '生产计划已创建')
      setPlanModal(null)
      reload()
    } catch (err) { notifyError(err, '保存生产计划失败') } finally { setSaving(false) }
  }

  const submitOrder = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...orderModal.form }
      if (orderModal.id) await api.put(`/operations/production/work-orders/${orderModal.id}`, payload)
      else await api.post('/operations/production/work-orders', payload)
      notifySuccess(orderModal.id ? '生产工单已更新' : '生产工单已创建')
      setOrderModal(null)
      reload()
    } catch (err) { notifyError(err, '保存生产工单失败') } finally { setSaving(false) }
  }

  const submitQuality = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...qualityModal.form }
      if (qualityModal.id) await api.put(`/operations/production/quality/${qualityModal.id}`, payload)
      else await api.post('/operations/production/quality', payload)
      notifySuccess(qualityModal.id ? '质检记录已更新' : '质检记录已创建')
      setQualityModal(null)
      reload()
    } catch (err) { notifyError(err, '保存质检记录失败') } finally { setSaving(false) }
  }

  const remove = async (url, label) => {
    if (!window.confirm(`确定删除该${label}吗？`)) return
    try {
      await api.delete(url)
      notifySuccess(`${label}已删除`)
      reload()
    } catch (err) { notifyError(err, `删除${label}失败`) }
  }

  const completeOrder = async (order) => {
    try {
      await api.put(`/operations/production/work-orders/${order.id}`, { status: 'completed' })
      notifySuccess('工单已完工，生产计划进度已同步')
      reload()
    } catch (err) { notifyError(err, '更新工单状态失败') }
  }

  if (loading) return <Loading text="正在加载生产数据..." />
  if (error) return <ErrorBox error={error} onRetry={reload} />

  const summary = data?.summary || {}
  const plans = data?.plans || []
  const orders = data?.orders || []
  const quality = data?.quality || []

  return (
    <div className="ops-module">
      <div className="ops-tabs" role="tablist" aria-label="生产管理模块">
        {TABS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`ops-tab ${tab === item.id ? 'active' : ''}`.trim()} onClick={() => setTab(item.id)}>
            <i className={item.icon} aria-hidden="true" /> {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="生产计划" value={summary.plans?.total || 0} hint={`进行中 ${summary.plans?.in_progress || 0} · 已完成 ${summary.plans?.completed || 0}`} icon="fa-solid fa-calendar-check" />
            <Kpi label="计划完成量" value={`${Math.round(summary.plans?.completed_qty || 0)} / ${Math.round(summary.plans?.planned_qty || 0)}`} hint={summary.plans?.planned_qty > 0 ? `计划完成率 ${Math.round((summary.plans.completed_qty / summary.plans.planned_qty) * 100)}% · 累计完工 / 计划数量` : '尚未制定计划数量'} icon="fa-solid fa-boxes-packing" />
            <Kpi label="生产工单" value={summary.orders?.total || 0} hint={`待排产 ${summary.orders?.pending || 0} · 生产中 ${summary.orders?.in_progress || 0}`} icon="fa-solid fa-industry" />
            <Kpi label="质检合格率" value={`${summary.quality?.pass_rate || 0}%`} hint={`抽检 ${Math.round(summary.quality?.sample_qty || 0)} 件 · 不合格 ${summary.quality?.failed || 0} 单`} icon="fa-solid fa-clipboard-check" tone={(summary.quality?.pass_rate || 0) < 95 ? 'danger' : 'primary'} />
          </div>
          <div className="ops-grid-2">
            <Section title="车间生产负荷" subtitle="按车间汇总工单数量与完工进度">
              {(summary.workshops || []).length === 0 ? <Empty text="暂无车间数据" /> : (
                <div className="ops-bar-list">
                  {summary.workshops.map(item => {
                    const pct = item.quantity > 0 ? Math.round((item.completed_qty / item.quantity) * 100) : 0
                    return (
                      <div className="ops-bar-row" key={item.workshop}>
                        <span className="ops-bar-label">{item.workshop}</span>
                        <div className="ops-bar-track"><span className="ops-bar-fill" style={{ width: `${Math.min(100, pct)}%` }} /></div>
                        <span className="ops-bar-value">{pct}% · {item.orders} 单</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>
            <Section title="最近生产工单" subtitle="最新创建或更新的生产任务" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('orders')}>查看全部</button>}>
              {(summary.recent_orders || []).length === 0 ? <Empty text="暂无工单" /> : (
                <div className="ops-list">
                  {summary.recent_orders.map(order => {
                    const meta = PRODUCTION_STATUS[order.status] || { label: order.status, tone: 'neutral' }
                    return (
                      <div className="ops-list-item" key={order.id}>
                        <div className="ops-list-main">
                          <div className="ops-list-title">{order.order_no} <Badge tone={meta.tone}>{meta.label}</Badge></div>
                          <div className="ops-list-sub">{order.product_name} · {order.workshop || '未分配车间'} · 交期 {formatDate(order.due_date)}</div>
                        </div>
                        <div className="ops-list-side">{Math.round(order.completed_qty || 0)} / {Math.round(order.quantity || 0)}</div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>
          </div>
          {summary.orders?.overdue > 0 ? (
            <div className="ops-alert ops-alert-danger" role="alert">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>有 {summary.orders.overdue} 张生产工单已超过交期，请及时处理。</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('orders')}>查看逾期工单</button>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === 'plans' ? (
        <Section
          title="生产计划"
          subtitle="按产品与车间制定生产计划，工单完工后自动回写完成进度"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setPlanModal({ id: null, form: { ...emptyPlan } })}><i className="fa-solid fa-plus" /> 新建计划</button> : null}
        >
          <Table
            columns={[
              { key: 'plan_no', title: '计划编号', render: row => <strong>{row.plan_no}</strong> },
              { key: 'product_name', title: '产品' },
              { key: 'workshop', title: '车间', render: row => row.workshop || '-' },
              { key: 'planned_qty', title: '计划数量', align: 'right', render: row => Math.round(row.planned_qty || 0) },
              { key: 'completed_qty', title: '完成数量', align: 'right', render: row => Math.round(row.completed_qty || 0) },
              { key: 'progress', title: '进度', render: row => <div className="ops-progress-cell"><ProgressBar value={row.progress} /><span>{row.progress || 0}%</span></div> },
              { key: 'end_date', title: '计划完成', render: row => formatDate(row.end_date) },
              { key: 'status', title: '状态', render: row => { const meta = PRODUCTION_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPlanModal({ id: row.id, form: { ...emptyPlan, ...row, planned_qty: row.planned_qty, completed_qty: row.completed_qty } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/production/plans/${row.id}`, '生产计划')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={plans}
            empty="暂无生产计划"
          />
        </Section>
      ) : null}

      {tab === 'orders' ? (
        <Section
          title="生产工单"
          subtitle="跟踪工单从排产、生产到完工的全过程"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setOrderModal({ id: null, form: { ...emptyOrder } })}><i className="fa-solid fa-plus" /> 新建工单</button> : null}
        >
          <Table
            columns={[
              { key: 'order_no', title: '工单编号', render: row => <strong>{row.order_no}</strong> },
              { key: 'product_name', title: '产品' },
              { key: 'plan_no', title: '关联计划', render: row => row.plan_no || '-' },
              { key: 'workshop', title: '车间', render: row => row.workshop || '-' },
              { key: 'assignee_name', title: '负责人', render: row => row.assignee_name || '-' },
              { key: 'quantity', title: '数量', align: 'right', render: row => Math.round(row.quantity || 0) },
              { key: 'progress', title: '进度', render: row => <div className="ops-progress-cell"><ProgressBar value={row.progress} tone={row.status === 'paused' ? 'warning' : ''} /><span>{row.progress || 0}%</span></div> },
              { key: 'due_date', title: '交期', render: row => <span className={row.status !== 'completed' && row.due_date && row.due_date < new Date().toISOString().slice(0, 10) ? 'ops-text-danger' : ''}>{formatDate(row.due_date)}</span> },
              { key: 'priority', title: '优先级', render: row => { const meta = PRIORITY_META[row.priority] || { label: row.priority, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'status', title: '状态', render: row => { const meta = PRODUCTION_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  {row.status !== 'completed' && row.status !== 'cancelled' ? <button type="button" className="btn btn-success btn-sm" onClick={() => completeOrder(row)}>完工</button> : null}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOrderModal({ id: row.id, form: { ...emptyOrder, ...row } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/production/work-orders/${row.id}`, '生产工单')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={orders}
            empty="暂无生产工单"
          />
        </Section>
      ) : null}

      {tab === 'quality' ? (
        <Section
          title="质量检验"
          subtitle="来料、过程与成品检验记录，自动计算合格率"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setQualityModal({ id: null, form: { ...emptyQuality } })}><i className="fa-solid fa-plus" /> 新建质检</button> : null}
        >
          <Table
            columns={[
              { key: 'inspection_no', title: '质检单号', render: row => <strong>{row.inspection_no}</strong> },
              { key: 'product_name', title: '产品' },
              { key: 'order_no', title: '关联工单', render: row => row.order_no || '-' },
              { key: 'batch_no', title: '批次', render: row => row.batch_no || '-' },
              { key: 'inspection_type', title: '类型', render: row => ({ incoming: '来料检验', process: '过程检验', final: '成品检验' }[row.inspection_type] || row.inspection_type) },
              { key: 'sample_qty', title: '抽检', align: 'right', render: row => Math.round(row.sample_qty || 0) },
              { key: 'qualified_qty', title: '合格', align: 'right', render: row => Math.round(row.qualified_qty || 0) },
              { key: 'pass_rate', title: '合格率', render: row => <div className="ops-progress-cell"><ProgressBar value={row.pass_rate} tone={row.result === 'fail' ? 'danger' : ''} /><span>{row.pass_rate || 0}%</span></div> },
              { key: 'result', title: '结果', render: row => <Badge tone={row.result === 'pass' ? 'success' : row.result === 'fail' ? 'danger' : 'warning'}>{row.result === 'pass' ? '合格' : row.result === 'fail' ? '不合格' : '待判定'}</Badge> },
              { key: 'inspected_at', title: '检验日期', render: row => formatDate(row.inspected_at) },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQualityModal({ id: row.id, form: { ...emptyQuality, ...row } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/production/quality/${row.id}`, '质检记录')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={quality}
            empty="暂无质检记录"
          />
        </Section>
      ) : null}

      {planModal ? (
        <Modal open title={planModal.id ? '编辑生产计划' : '新建生产计划'} onClose={() => setPlanModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setPlanModal(null)}>取消</button>
            <button type="submit" form="plan-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="plan-form" className="fs-form-grid" onSubmit={submitPlan}>
            <Field label="计划编号"><TextInput value={planModal.form.plan_no || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, plan_no: e.target.value } }))} placeholder="留空自动生成" /></Field>
            <Field label="产品"><SelectInput value={planModal.form.product_id || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, product_id: e.target.value } }))} options={productOptions} placeholder="请选择产品" required /></Field>
            <Field label="计划数量"><NumberInput min="1" value={planModal.form.planned_qty || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, planned_qty: e.target.value } }))} required /></Field>
            <Field label="生产车间"><TextInput value={planModal.form.workshop || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, workshop: e.target.value } }))} placeholder="例如：一号装配车间" /></Field>
            <Field label="开始日期"><TextInput type="date" value={planModal.form.start_date || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, start_date: e.target.value } }))} /></Field>
            <Field label="计划完成日期"><TextInput type="date" value={planModal.form.end_date || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, end_date: e.target.value } }))} /></Field>
            <Field label="状态"><SelectInput value={planModal.form.status || 'planned'} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={[{ value: 'planned', label: '已计划' }, { value: 'in_progress', label: '生产中' }, { value: 'completed', label: '已完成' }, { value: 'cancelled', label: '已取消' }]} /></Field>
            <Field label="备注" className="ops-span-2"><TextArea value={planModal.form.notes || ''} onChange={e => setPlanModal(m => ({ ...m, form: { ...m.form, notes: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {orderModal ? (
        <Modal open title={orderModal.id ? '编辑生产工单' : '新建生产工单'} onClose={() => setOrderModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setOrderModal(null)}>取消</button>
            <button type="submit" form="order-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="order-form" className="fs-form-grid" onSubmit={submitOrder}>
            <Field label="工单编号"><TextInput value={orderModal.form.order_no || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, order_no: e.target.value } }))} placeholder="留空自动生成" /></Field>
            <Field label="关联计划"><SelectInput value={orderModal.form.plan_id || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, plan_id: e.target.value } }))} options={planOptions} placeholder="可选" /></Field>
            <Field label="产品"><SelectInput value={orderModal.form.product_id || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, product_id: e.target.value } }))} options={productOptions} placeholder="请选择产品" required /></Field>
            <Field label="数量"><NumberInput min="1" value={orderModal.form.quantity || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, quantity: e.target.value } }))} required /></Field>
            <Field label="生产车间"><TextInput value={orderModal.form.workshop || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, workshop: e.target.value } }))} /></Field>
            <Field label="负责人"><SelectInput value={orderModal.form.assignee_id || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, assignee_id: e.target.value } }))} options={userOptions} placeholder="请选择负责人" /></Field>
            <Field label="优先级"><SelectInput value={orderModal.form.priority || 'normal'} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, priority: e.target.value } }))} options={[{ value: 'high', label: '高' }, { value: 'normal', label: '中' }, { value: 'low', label: '低' }]} /></Field>
            <Field label="状态"><SelectInput value={orderModal.form.status || 'pending'} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={[{ value: 'pending', label: '待排产' }, { value: 'in_progress', label: '生产中' }, { value: 'paused', label: '已暂停' }, { value: 'completed', label: '已完成' }, { value: 'cancelled', label: '已取消' }]} /></Field>
            <Field label="开始日期"><TextInput type="date" value={orderModal.form.start_date || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, start_date: e.target.value } }))} /></Field>
            <Field label="交期"><TextInput type="date" value={orderModal.form.due_date || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, due_date: e.target.value } }))} /></Field>
            <Field label="备注" className="ops-span-2"><TextArea value={orderModal.form.notes || ''} onChange={e => setOrderModal(m => ({ ...m, form: { ...m.form, notes: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {qualityModal ? (
        <Modal open title={qualityModal.id ? '编辑质检记录' : '新建质检记录'} onClose={() => setQualityModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setQualityModal(null)}>取消</button>
            <button type="submit" form="quality-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="quality-form" className="fs-form-grid" onSubmit={submitQuality}>
            <Field label="质检单号"><TextInput value={qualityModal.form.inspection_no || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, inspection_no: e.target.value } }))} placeholder="留空自动生成" /></Field>
            <Field label="关联工单"><SelectInput value={qualityModal.form.work_order_id || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, work_order_id: e.target.value } }))} options={orderOptions} placeholder="可选" /></Field>
            <Field label="产品"><SelectInput value={qualityModal.form.product_id || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, product_id: e.target.value } }))} options={productOptions} placeholder="请选择产品" required /></Field>
            <Field label="批次号"><TextInput value={qualityModal.form.batch_no || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, batch_no: e.target.value } }))} /></Field>
            <Field label="检验类型"><SelectInput value={qualityModal.form.inspection_type || 'process'} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, inspection_type: e.target.value } }))} options={[{ value: 'incoming', label: '来料检验' }, { value: 'process', label: '过程检验' }, { value: 'final', label: '成品检验' }]} /></Field>
            <Field label="检验日期"><TextInput type="date" value={qualityModal.form.inspected_at || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, inspected_at: e.target.value } }))} /></Field>
            <Field label="抽检数量"><NumberInput min="1" value={qualityModal.form.sample_qty || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, sample_qty: e.target.value } }))} required /></Field>
            <Field label="合格数量"><NumberInput min="0" value={qualityModal.form.qualified_qty ?? ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, qualified_qty: e.target.value } }))} /></Field>
            <Field label="检验结果"><SelectInput value={qualityModal.form.result || 'pass'} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, result: e.target.value } }))} options={[{ value: 'pass', label: '合格' }, { value: 'fail', label: '不合格' }, { value: 'pending', label: '待判定' }]} /></Field>
            <Field label="备注" className="ops-span-2"><TextArea value={qualityModal.form.notes || ''} onChange={e => setQualityModal(m => ({ ...m, form: { ...m.form, notes: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}
