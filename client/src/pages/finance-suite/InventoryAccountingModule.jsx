import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const ADJ_TYPE = { impairment: '跌价准备', adjust: '成本调整' }
const ADJ_STATUS = {
  pending: { label: '待审批', tone: 'warning' },
  approved: { label: '已审批', tone: 'success' },
  rejected: { label: '已驳回', tone: 'danger' },
}

export default function InventoryAccountingModule() {
  const { values, setParams } = useQueryState({ tab: 'records' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [period, setPeriod] = useState(currentPeriod())
  const [queryPeriod, setQueryPeriod] = useState(currentPeriod())
  const [modal, setModal] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ product_id: '', period: currentPeriod(), type: 'adjust', amount: '', reason: '' })

  const summary = useLoad(() => api.get('/finance/inventory-accounting/summary', { params: { period: queryPeriod } }), [queryPeriod])
  const records = useLoad(() => api.get('/finance/inventory-accounting/records', { params: { period: queryPeriod, limit: 50 } }), [queryPeriod])
  const adjustments = useLoad(() => api.get('/finance/inventory-accounting/adjustments', { params: { limit: 50 } }))
  const valuation = useLoad(() => api.get('/finance/inventory-accounting/valuation', { params: { period: queryPeriod } }), [queryPeriod])
  const products = useLoad(() => api.get('/inventory/products', { params: { limit: 100 } }).then(r => r.data || r || []).catch(() => []))

  const reloadAll = () => { summary.reload(); records.reload(); adjustments.reload(); valuation.reload() }

  const calculate = async () => {
    try {
      const res = await api.post('/finance/inventory-accounting/records/calculate', { period: queryPeriod })
      notifySuccess(res.message || '存货成本计算完成')
      reloadAll()
    } catch (e) { notifyError(e, '计算失败') }
  }

  const saveAdjustment = async () => {
    if (!form.product_id) { notifyError(null, '请选择产品'); return }
    if (!(Number(form.amount) > 0)) { notifyError(null, '请输入有效的调整金额'); return }
    setSaving(true)
    try {
      await api.post('/finance/inventory-accounting/adjustments', {
        product_id: form.product_id, period: form.period, type: form.type, amount: Number(form.amount), reason: form.reason || null,
      })
      notifySuccess('成本调整单创建成功')
      setModal(null)
      setForm({ product_id: '', period: currentPeriod(), type: 'adjust', amount: '', reason: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const handleAdjustment = async (id, action) => {
    try {
      await api.post(`/finance/inventory-accounting/adjustments/${id}/${action}`)
      notifySuccess(action === 'approve' ? '成本调整单已审批' : '成本调整单已驳回')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const s = summary.data || {}
  const productList = Array.isArray(products.data) ? products.data : []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="期末库存数量" value={s.closing_qty ?? 0} hint={`核算产品 ${s.records_count ?? 0} 个`} icon="fa-solid fa-boxes-stacked" />
        <Kpi label="期末库存成本" value={<Money value={s.closing_cost || 0} />} hint={`入库成本 ${(s.in_cost || 0).toLocaleString()}`} icon="fa-solid fa-warehouse" tone="info" />
        <Kpi label="本期出库成本" value={<Money value={s.out_cost || 0} />} hint="结转主营业务成本" icon="fa-solid fa-truck-fast" tone="warning" />
        <Kpi label="待处理调整单" value={s.pending_adjustments_count ?? 0} hint={`已审批调整 ${(s.approved_adjustments_amount || 0).toLocaleString()}`} icon="fa-solid fa-sliders" tone={(s.pending_adjustments_count || 0) > 0 ? 'danger' : 'success'} />
      </div>

      <div className="fs-toolbar">
        <Field label="核算期间">
          <TextInput  type="month" value={period} onChange={e => setPeriod(e.target.value)} />
        </Field>
        <button type="button" className="btn btn-primary" onClick={() => setQueryPeriod(period)} title="按所选期间查询成本记录与估值" aria-label="查询所选期间"><i className="fa-solid fa-magnifying-glass" /> 查询</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('adjustment')}><i className="fa-solid fa-plus" /> 新增调整单</button>
      </div>

      <div className="fs-calc-bar">
        <div>
          <strong>本期成本计算</strong>
          <span>按移动加权平均法重算 {queryPeriod} 期间成本；切换期间只查询，不会自动触发重算。</span>
        </div>
        <button type="button" className="btn btn-secondary" onClick={calculate} title="重算当前查询期间的成本记录" aria-label="计算本期成本"><i className="fa-solid fa-calculator" /> 计算本期成本</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'records', label: '成本记录', icon: 'fa-solid fa-table-list' },
          { id: 'valuation', label: '存货估值', icon: 'fa-solid fa-coins' },
          { id: 'adjustments', label: '成本调整', icon: 'fa-solid fa-sliders' },
        ]}
      />

      {tab === 'records' ? (
        <Section title="存货成本记录" subtitle="移动加权平均法核算入库、出库与期末成本">
          {records.error ? <ErrorBox error={records.error} onRetry={records.reload} updatedAt={records.updatedAt} /> : (
            <Table
              loading={records.loading}
              rows={records.data?.data || []}
              empty="暂无成本记录，请点击「计算本期成本」"
              columns={[
                { key: 'period', title: '期间', width: 90 },
                { key: 'product_code', title: '产品编码', width: 110 },
                { key: 'product_name', title: '产品名称' },
                { key: 'opening_qty', title: '期初数量', align: 'right' },
                { key: 'in_qty', title: '入库数量', align: 'right' },
                { key: 'out_qty', title: '出库数量', align: 'right' },
                { key: 'closing_qty', title: '期末数量', align: 'right' },
                { key: 'unit_cost', title: '单位成本', align: 'right', render: r => <Money value={r.unit_cost} /> },
                { key: 'closing_cost', title: '期末成本', align: 'right', render: r => <Money value={r.closing_cost} /> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'valuation' ? (
        <Section title="存货估值表" subtitle={`期间 ${valuation.data?.period || queryPeriod}`}>
          {valuation.error ? <ErrorBox error={valuation.error} onRetry={valuation.reload} updatedAt={valuation.updatedAt} /> : (
            <>
              <Table
                loading={valuation.loading}
                rows={valuation.data?.data || []}
                empty="暂无估值数据"
                columns={[
                  { key: 'product_code', title: '产品编码', width: 110 },
                  { key: 'product_name', title: '产品名称' },
                  { key: 'closing_qty', title: '期末数量', align: 'right' },
                  { key: 'unit', title: '单位', width: 70 },
                  { key: 'unit_cost', title: '单位成本', align: 'right', render: r => <Money value={r.unit_cost} /> },
                  { key: 'closing_cost', title: '期末成本', align: 'right', render: r => <Money value={r.closing_cost} /> },
                ]}
              />
              <div className="fs-total-row">
                <span>期末数量合计 {valuation.data?.total_closing_qty ?? 0}</span>
                <span>期末成本合计 <Money value={valuation.data?.total_closing_cost || 0} /></span>
              </div>
            </>
          )}
        </Section>
      ) : null}

      {tab === 'adjustments' ? (
        <Section title="成本调整单" subtitle="跌价准备与成本差异调整，审批后自动更新期末成本">
          {adjustments.error ? <ErrorBox error={adjustments.error} onRetry={adjustments.reload} updatedAt={adjustments.updatedAt} /> : (
            <Table
              loading={adjustments.loading}
              rows={adjustments.data?.data || []}
              empty="暂无成本调整单"
              columns={[
                { key: 'period', title: '期间', width: 90 },
                { key: 'product_name', title: '产品' },
                { key: 'type', title: '类型', width: 100, render: r => ADJ_TYPE[r.type] || r.type },
                { key: 'amount', title: '金额', align: 'right', render: r => <Money value={r.amount} /> },
                { key: 'reason', title: '原因' },
                { key: 'status', title: '状态', width: 90, render: r => { const st = ADJ_STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 150, render: r => r.status === 'pending' ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleAdjustment(r.id, 'approve')}>审批</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleAdjustment(r.id, 'reject')}>驳回</button>
                  </div>
                ) : <span className="fs-muted">已处理</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'adjustment' ? (
        <Modal
          title="新增成本调整单"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveAdjustment}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="产品 *">
            <SelectInput  value={form.product_id} onChange={e => setForm({ ...form, product_id: e.target.value })}>
              <option value="">请选择产品</option>
              {productList.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="期间"><TextInput  type="month" value={form.period} onChange={e => setForm({ ...form, period: e.target.value })} /></Field>
          <Field label="调整类型">
            <SelectInput  value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
              <option value="adjust">成本调整</option>
              <option value="impairment">跌价准备</option>
            </SelectInput>
          </Field>
          <Field label="调整金额 *"><NumberInput  type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} placeholder="0.00" /></Field>
          <Field label="调整原因"><TextInput  value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
        </Modal>
      ) : null}
    </div>
  )
}
