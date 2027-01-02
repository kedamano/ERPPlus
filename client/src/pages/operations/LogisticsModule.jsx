import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import Modal from '../../components/ui/Modal'
import { FormField, NumberInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'
import {
  Badge, Empty, ErrorBox, Field, Kpi, Loading, ProgressBar, Section, Table, useCanManage, useLoad,
  LOGISTICS_STATUS, formatDate, formatDateTime, listOf,
} from './shared'

const TABS = [
  { id: 'overview', label: '物流概览', icon: 'fa-solid fa-truck-fast' },
  { id: 'shipments', label: '物流单管理', icon: 'fa-solid fa-boxes-stacked' },
  { id: 'tracking', label: '在途跟踪', icon: 'fa-solid fa-location-dot' },
]

const emptyShipment = {
  shipment_no: '', sales_order_id: '', customer_id: '', carrier: '', tracking_no: '',
  origin: '', destination: '', ship_date: '', expected_date: '', status: 'pending', freight_cost: 0, notes: '',
  items: [{ product_id: '', quantity: 1 }],
}

export default function LogisticsModule() {
  const canManage = useCanManage('logistics')
  const { values, setParams } = useQueryState({ tab: 'overview' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [shipmentModal, setShipmentModal] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [eventForm, setEventForm] = useState({ description: '', location: '', status: '' })
  const [saving, setSaving] = useState(false)

  const { data, loading, error, reload } = useLoad(async () => {
    const [summary, shipments, customers, products, orders] = await Promise.all([
      api.get('/operations/logistics/summary'),
      api.get('/operations/logistics/shipments?limit=100'),
      api.get('/crm/customers?limit=100'),
      api.get('/inventory/products?limit=100'),
      api.get('/sales/sales-orders?limit=100'),
    ])
    return { summary, shipments: listOf(shipments), customers: listOf(customers), products: listOf(products), orders: listOf(orders) }
  }, [])

  const customerOptions = useMemo(() => (data?.customers || []).map(c => ({ value: c.id, label: c.name })), [data])
  const productOptions = useMemo(() => (data?.products || []).map(p => ({ value: p.id, label: `${p.code} · ${p.name}` })), [data])
  const orderOptions = useMemo(() => (data?.orders || []).map(o => ({ value: o.id, label: `${o.order_no} · ${o.customer_name || ''}` })), [data])

  const openDetail = async (id) => {
    setDetailLoading(true)
    try {
      const res = await api.get(`/operations/logistics/shipments/${id}`)
      setDetail(res)
      setEventForm({ description: '', location: '', status: res.status || '' })
    } catch (err) { notifyError(err, '加载物流详情失败') } finally { setDetailLoading(false) }
  }

  const openEditShipment = async (row) => {
    try {
      const res = await api.get(`/operations/logistics/shipments/${row.id}`)
      setShipmentModal({
        id: row.id,
        form: {
          ...emptyShipment,
          ...res,
          items: (res.items || []).length ? res.items.map(item => ({ product_id: item.product_id, quantity: item.quantity })) : [{ product_id: '', quantity: 1 }],
        },
      })
    } catch (err) { notifyError(err, '加载物流单详情失败') }
  }

  const submitShipment = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const form = shipmentModal.form
      const payload = { ...form, items: (form.items || []).filter(i => i.product_id && Number(i.quantity) > 0) }
      if (shipmentModal.id) await api.put(`/operations/logistics/shipments/${shipmentModal.id}`, payload)
      else await api.post('/operations/logistics/shipments', payload)
      notifySuccess(shipmentModal.id ? '物流单已更新' : '物流单已创建')
      setShipmentModal(null)
      reload()
    } catch (err) { notifyError(err, '保存物流单失败') } finally { setSaving(false) }
  }

  const submitEvent = async (e) => {
    e.preventDefault()
    if (!detail) return
    setSaving(true)
    try {
      await api.post(`/operations/logistics/shipments/${detail.id}/events`, eventForm)
      notifySuccess('物流轨迹已更新')
      setEventForm({ description: '', location: '', status: detail.status || '' })
      await openDetail(detail.id)
      reload()
    } catch (err) { notifyError(err, '更新物流轨迹失败') } finally { setSaving(false) }
  }

  const remove = async (id) => {
    if (!window.confirm('确定删除该物流单吗？')) return
    try {
      await api.delete(`/operations/logistics/shipments/${id}`)
      notifySuccess('物流单已删除')
      reload()
    } catch (err) { notifyError(err, '删除物流单失败') }
  }

  const updateItem = (index, patch) => {
    setShipmentModal(m => ({
      ...m,
      form: { ...m.form, items: m.form.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) },
    }))
  }

  if (loading) return <Loading text="正在加载物流数据..." />
  if (error) return <ErrorBox error={error} onRetry={reload} />

  const summary = data?.summary || {}
  const shipments = data?.shipments || []
  const activeShipments = shipments.filter(s => s.status === 'in_transit' || s.status === 'pending' || s.status === 'exception')

  return (
    <div className="ops-module">
      <div className="ops-tabs" role="tablist" aria-label="物流管理模块">
        {TABS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`ops-tab ${tab === item.id ? 'active' : ''}`.trim()} onClick={() => setTab(item.id)}>
            <i className={item.icon} aria-hidden="true" /> {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="物流单总数" value={summary.total || 0} hint={`待发运 ${summary.pending || 0} · 运输中 ${summary.in_transit || 0}`} icon="fa-solid fa-truck-fast" />
            <Kpi label="已签收" value={summary.delivered || 0} hint={`准时率 ${summary.on_time_rate || 0}%`} icon="fa-solid fa-circle-check" />
            <Kpi label="异常物流" value={summary.exception || 0} hint="需人工介入处理" icon="fa-solid fa-triangle-exclamation" tone={(summary.exception || 0) > 0 ? 'danger' : 'primary'} />
            <Kpi label="累计运费" value={`¥${Number(summary.freight_cost || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`} hint="当前组织全部物流单" icon="fa-solid fa-coins" />
          </div>
          <div className="ops-grid-2">
            <Section title="承运商分布" subtitle="按承运商统计物流单量与运费">
              {(summary.carriers || []).length === 0 ? <Empty text="暂无承运商数据" /> : (
                <div className="ops-bar-list">
                  {summary.carriers.map(item => {
                    const max = Math.max(...summary.carriers.map(c => c.shipments || 0), 1)
                    const pct = Math.round(((item.shipments || 0) / max) * 100)
                    return (
                      <div className="ops-bar-row" key={item.carrier}>
                        <span className="ops-bar-label">{item.carrier}</span>
                        <div className="ops-bar-track"><span className="ops-bar-fill" style={{ width: `${pct}%` }} /></div>
                        <span className="ops-bar-value">{item.shipments} 单 · ¥{Math.round(item.freight_cost || 0)}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>
            <Section title="最近物流单" subtitle="最新创建的物流任务" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('shipments')}>查看全部</button>}>
              {(summary.recent || []).length === 0 ? <Empty text="暂无物流单" /> : (
                <div className="ops-list">
                  {summary.recent.map(item => {
                    const meta = LOGISTICS_STATUS[item.status] || { label: item.status, tone: 'neutral' }
                    return (
                      <button type="button" className="ops-list-item ops-list-button" key={item.id} onClick={() => openDetail(item.id)}>
                        <div className="ops-list-main">
                          <div className="ops-list-title">{item.shipment_no} <Badge tone={meta.tone}>{meta.label}</Badge></div>
                          <div className="ops-list-sub">{item.customer_name || '-'} · {item.origin || '发货仓'} → {item.destination}</div>
                        </div>
                        <div className="ops-list-side">{item.carrier || '-'}</div>
                      </button>
                    )
                  })}
                </div>
              )}
            </Section>
          </div>
        </>
      ) : null}

      {tab === 'shipments' ? (
        <Section
          title="物流单管理"
          subtitle="管理销售发货、承运商、运费与签收状态"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setShipmentModal({ id: null, form: { ...emptyShipment, items: [{ product_id: '', quantity: 1 }] } })}><i className="fa-solid fa-plus" /> 新建物流单</button> : null}
        >
          <Table
            columns={[
              { key: 'shipment_no', title: '物流单号', render: row => <button type="button" className="ops-link-btn" onClick={() => openDetail(row.id)}>{row.shipment_no}</button> },
              { key: 'customer_name', title: '客户', render: row => row.customer_name || '-' },
              { key: 'carrier', title: '承运商', render: row => row.carrier || '-' },
              { key: 'tracking_no', title: '运单号', render: row => row.tracking_no || '-' },
              { key: 'destination', title: '目的地', render: row => row.destination || '-' },
              { key: 'ship_date', title: '发货日期', render: row => formatDate(row.ship_date) },
              { key: 'expected_date', title: '预计到达', render: row => formatDate(row.expected_date) },
              { key: 'status', title: '状态', render: row => { const meta = LOGISTICS_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'freight_cost', title: '运费', align: 'right', render: row => `¥${Number(row.freight_cost || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}` },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDetail(row.id)}>详情</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditShipment(row)}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(row.id)}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={shipments}
            empty="暂无物流单"
          />
        </Section>
      ) : null}

      {tab === 'tracking' ? (
        <Section title="在途跟踪" subtitle="查看未签收物流单的最新轨迹，点击查看完整时间线">
          {activeShipments.length === 0 ? <Empty text="当前没有在途或待发运物流单" icon="fa-solid fa-truck-fast" /> : (
            <div className="ops-card-grid">
              {activeShipments.map(item => {
                const meta = LOGISTICS_STATUS[item.status] || { label: item.status, tone: 'neutral' }
                return (
                  <button type="button" className="ops-track-card" key={item.id} onClick={() => openDetail(item.id)}>
                    <div className="ops-track-head">
                      <strong>{item.shipment_no}</strong>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <div className="ops-track-route"><i className="fa-solid fa-location-dot" aria-hidden="true" /> {item.origin || '发货仓'} <i className="fa-solid fa-arrow-right" aria-hidden="true" /> {item.destination}</div>
                    <div className="ops-track-meta">{item.carrier || '未指定承运商'} · {item.tracking_no || '暂无运单号'}</div>
                    <div className="ops-track-event">{item.latest_event || '暂无轨迹更新'}</div>
                    <div className="ops-track-foot">预计到达 {formatDate(item.expected_date)}</div>
                  </button>
                )
              })}
            </div>
          )}
        </Section>
      ) : null}

      {shipmentModal ? (
        <Modal open size={680} title={shipmentModal.id ? '编辑物流单' : '新建物流单'} onClose={() => setShipmentModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setShipmentModal(null)}>取消</button>
            <button type="submit" form="shipment-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="shipment-form" className="fs-form-grid" onSubmit={submitShipment}>
            <Field label="物流单号"><TextInput value={shipmentModal.form.shipment_no || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, shipment_no: e.target.value } }))} placeholder="留空自动生成" /></Field>
            <Field label="客户"><SelectInput value={shipmentModal.form.customer_id || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, customer_id: e.target.value } }))} options={customerOptions} placeholder="请选择客户" required /></Field>
            <Field label="关联销售订单"><SelectInput value={shipmentModal.form.sales_order_id || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, sales_order_id: e.target.value } }))} options={orderOptions} placeholder="可选" /></Field>
            <Field label="承运商"><TextInput value={shipmentModal.form.carrier || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, carrier: e.target.value } }))} placeholder="例如：顺丰速运" /></Field>
            <Field label="运单号"><TextInput value={shipmentModal.form.tracking_no || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, tracking_no: e.target.value } }))} /></Field>
            <Field label="发货仓"><TextInput value={shipmentModal.form.origin || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, origin: e.target.value } }))} /></Field>
            <Field label="目的地"><TextInput value={shipmentModal.form.destination || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, destination: e.target.value } }))} required /></Field>
            <Field label="发货日期"><TextInput type="date" value={shipmentModal.form.ship_date || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, ship_date: e.target.value } }))} /></Field>
            <Field label="预计到达"><TextInput type="date" value={shipmentModal.form.expected_date || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, expected_date: e.target.value } }))} /></Field>
            <Field label="状态"><SelectInput value={shipmentModal.form.status || 'pending'} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={Object.entries(LOGISTICS_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="运费"><NumberInput min="0" value={shipmentModal.form.freight_cost ?? 0} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, freight_cost: e.target.value } }))} /></Field>
            <Field label="备注" className="ops-span-2"><TextArea value={shipmentModal.form.notes || ''} onChange={e => setShipmentModal(m => ({ ...m, form: { ...m.form, notes: e.target.value } }))} /></Field>
            <div className="ops-span-2">
              <div className="ops-items-head">
                <span className="fs-field-label">发货明细</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShipmentModal(m => ({ ...m, form: { ...m.form, items: [...(m.form.items || []), { product_id: '', quantity: 1 }] } }))}><i className="fa-solid fa-plus" /> 添加明细</button>
              </div>
              {(shipmentModal.form.items || []).map((item, index) => (
                <div className="ops-item-row" key={index}>
                  <SelectInput value={item.product_id || ''} onChange={e => updateItem(index, { product_id: e.target.value })} options={productOptions} placeholder="选择产品" />
                  <NumberInput min="1" value={item.quantity || 1} onChange={e => updateItem(index, { quantity: e.target.value })} />
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => setShipmentModal(m => ({ ...m, form: { ...m.form, items: m.form.items.filter((_, i) => i !== index) } }))} aria-label="移除明细"><i className="fa-solid fa-trash" /></button>
                </div>
              ))}
            </div>
          </form>
        </Modal>
      ) : null}

      {detail ? (
        <Modal open size={680} title={`物流详情 · ${detail.shipment_no}`} onClose={() => setDetail(null)}>
          {detailLoading ? <Loading text="加载详情..." /> : (
            <div className="ops-detail">
              <div className="ops-detail-grid">
                <div><span>客户</span><strong>{detail.customer_name || '-'}</strong></div>
                <div><span>状态</span><Badge tone={(LOGISTICS_STATUS[detail.status] || {}).tone || 'neutral'}>{(LOGISTICS_STATUS[detail.status] || {}).label || detail.status}</Badge></div>
                <div><span>承运商</span><strong>{detail.carrier || '-'}</strong></div>
                <div><span>运单号</span><strong>{detail.tracking_no || '-'}</strong></div>
                <div><span>路线</span><strong>{detail.origin || '发货仓'} → {detail.destination}</strong></div>
                <div><span>预计到达</span><strong>{formatDate(detail.expected_date)}</strong></div>
                <div><span>关联订单</span><strong>{detail.sales_order_no || '-'}</strong></div>
                <div><span>运费</span><strong>¥{Number(detail.freight_cost || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}</strong></div>
              </div>
              <div>
                <h4 className="ops-subtitle">发货明细</h4>
                {(detail.items || []).length === 0 ? <Empty text="暂无发货明细" /> : (
                  <div className="ops-chip-list">
                    {detail.items.map(item => <span className="ops-chip" key={item.id}>{item.product_name} × {Math.round(item.quantity)}</span>)}
                  </div>
                )}
              </div>
              <div>
                <h4 className="ops-subtitle">物流轨迹</h4>
                {(detail.events || []).length === 0 ? <Empty text="暂无轨迹记录" /> : (
                  <ul className="ops-timeline">
                    {detail.events.map(event => (
                      <li key={event.id}>
                        <span className={`ops-timeline-dot ${event.status === 'delivered' ? 'success' : event.status === 'exception' ? 'danger' : ''}`.trim()} />
                        <div>
                          <div className="ops-timeline-title">{event.description}</div>
                          <div className="ops-timeline-meta">{event.location || '-'} · {formatDateTime(event.event_time)}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {canManage ? (
                <form className="ops-event-form" onSubmit={submitEvent}>
                  <h4 className="ops-subtitle">追加轨迹</h4>
                  <div className="fs-form-grid">
                    <Field label="轨迹描述"><TextInput value={eventForm.description} onChange={e => setEventForm(f => ({ ...f, description: e.target.value }))} placeholder="例如：已到达南京转运中心" required /></Field>
                    <Field label="当前位置"><TextInput value={eventForm.location} onChange={e => setEventForm(f => ({ ...f, location: e.target.value }))} /></Field>
                    <Field label="更新状态"><SelectInput value={eventForm.status} onChange={e => setEventForm(f => ({ ...f, status: e.target.value }))} options={Object.entries(LOGISTICS_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
                  </div>
                  <div className="ops-form-actions">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>{saving ? '提交中...' : '添加轨迹'}</button>
                  </div>
                </form>
              ) : null}
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  )
}
