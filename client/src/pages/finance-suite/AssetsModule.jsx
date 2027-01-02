import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { NumberInput, SearchInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const STATUS = {
  in_use: { label: '在用', tone: 'success' },
  idle: { label: '闲置', tone: 'warning' },
  disposed: { label: '已处置', tone: 'neutral' },
  scrapped: { label: '已报废', tone: 'danger' },
}

const METHOD = { straight_line: '年限平均法', double_declining: '双倍余额递减法' }

export default function AssetsModule() {
  const { values, setParams } = useQueryState({ tab: 'assets' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [actionTarget, setActionTarget] = useState(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [form, setForm] = useState({ name: '', category_id: '', original_value: '', useful_life_months: '', residual_rate: '0.05', custodian: '', location: '' })

  const summary = useLoad(() => api.get('/finance/assets/summary'))
  const assets = useLoad(() => api.get('/finance/assets/assets', { params: { limit: 50 } }))
  const categories = useLoad(() => api.get('/finance/assets/categories'))
  const depreciations = useLoad(() => api.get('/finance/assets/depreciations', { params: { limit: 20 } }))
  const changes = useLoad(() => api.get('/finance/assets/changes', { params: { limit: 20 } }))

  const reloadAll = () => {
    summary.reload(); assets.reload(); categories.reload(); depreciations.reload(); changes.reload()
  }

  const runDepreciation = async () => {
    if (!window.confirm('将对全部未处置资产批量计提本期折旧，是否继续？')) return
    try {
      const res = await api.post('/finance/assets/depreciate', {})
      notifySuccess(res.message || '折旧计提完成')
      reloadAll()
    } catch (e) { notifyError(e, '计提折旧失败') }
  }

  const saveAsset = async () => {
    if (!form.name.trim()) { notifyError(null, '请输入资产名称'); return }
    if (!(Number(form.original_value) > 0)) { notifyError(null, '请输入有效的资产原值'); return }
    if (form.useful_life_months !== '' && form.useful_life_months != null && !(Number(form.useful_life_months) > 0)) { notifyError(null, '预计使用月数必须大于 0'); return }
    const residualRate = Number(form.residual_rate)
    if (!Number.isFinite(residualRate) || residualRate < 0 || residualRate > 1) { notifyError(null, '残值率需在 0-1 之间'); return }
    setSaving(true)
    try {
      await api.post('/finance/assets/assets', {
        name: form.name.trim(),
        category_id: form.category_id || null,
        original_value: Number(form.original_value),
        useful_life_months: form.useful_life_months ? Number(form.useful_life_months) : undefined,
        residual_rate: Number(form.residual_rate),
        custodian: form.custodian || null,
        location: form.location || null,
      })
      notifySuccess('固定资产卡片创建成功')
      setModal(null)
      setForm({ name: '', category_id: '', original_value: '', useful_life_months: '', residual_rate: '0.05', custodian: '', location: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const confirmAction = async () => {
    if (!actionTarget) return
    setSaving(true)
    try {
      await api.post(`/finance/assets/assets/${actionTarget.asset.id}/${actionTarget.type}`, { reason: reason || (actionTarget.type === 'transfer' ? '资产调拨' : '资产处置') })
      notifySuccess(actionTarget.type === 'transfer' ? '资产调拨成功' : '资产处置成功')
      setActionTarget(null)
      setReason('')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') } finally { setSaving(false) }
  }

  const s = summary.data || {}
  const catRows = categories.data || []
  const allAssets = assets.data?.data || []
  const assetRows = allAssets.filter(r => {
    if (categoryFilter && r.category_id !== categoryFilter) return false
    if (statusFilter && r.status !== statusFilter) return false
    if (!keyword) return true
    const q = keyword.toLowerCase()
    return [r.asset_no, r.name, r.department_name, r.custodian, r.location].some(v => String(v || '').toLowerCase().includes(q))
  })
  const depRows = depreciations.data?.data || []
  const changeRows = changes.data?.data || []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="资产总数" value={s.count ?? 0} hint={`分类 ${s.categories_count ?? 0} 个`} icon="fa-solid fa-building" />
        <Kpi label="资产原值" value={<Money value={s.original_value || 0} />} icon="fa-solid fa-sack-dollar" tone="info" />
        <Kpi label="累计折旧" value={<Money value={s.accumulated_depreciation || 0} />} icon="fa-solid fa-arrow-trend-down" tone="warning" />
        <Kpi label="资产净值" value={<Money value={s.net_value || 0} />} hint={`本期折旧 ${s.period_depreciation_count ?? 0} 项`} icon="fa-solid fa-chart-line" tone="success" />
      </div>

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('asset')}><i className="fa-solid fa-plus" /> 新增资产</button>
        <button type="button" className="btn btn-secondary" onClick={runDepreciation} title="批量计提本期折旧（全部未处置资产）" aria-label="批量计提本期折旧"><i className="fa-solid fa-calculator" /> 计提本期折旧</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll} title="刷新资产数据" aria-label="刷新资产数据"><i className="fa-solid fa-rotate-right" /> 刷新资产数据</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'assets', label: '资产卡片', icon: 'fa-solid fa-id-card' },
          { id: 'categories', label: '资产分类', icon: 'fa-solid fa-tags' },
          { id: 'depreciations', label: '折旧记录', icon: 'fa-solid fa-chart-line' },
          { id: 'changes', label: '变动记录', icon: 'fa-solid fa-arrows-rotate' },
        ]}
      />

      {tab === 'assets' ? (
        <Section title="固定资产卡片" subtitle="资产入账、调拨、处置与折旧全生命周期管理">
          <details className="fs-asset-index">
            <summary>资产分类索引（{catRows.length} 类）</summary>
            <div className="fs-asset-index-list">
              <button type="button" className={`fs-asset-index-item ${!categoryFilter ? 'active' : ''}`.trim()} onClick={() => setCategoryFilter('')} aria-pressed={!categoryFilter}>全部分类 <span>{allAssets.length}</span></button>
              {catRows.map(c => (
                <button key={c.id} type="button" className={`fs-asset-index-item ${categoryFilter === c.id ? 'active' : ''}`.trim()} onClick={() => setCategoryFilter(categoryFilter === c.id ? '' : c.id)} aria-pressed={categoryFilter === c.id}>
                  {c.name} <span>{allAssets.filter(a => a.category_id === c.id).length}</span>
                </button>
              ))}
            </div>
          </details>
          <div className="fs-toolbar">
            <SearchInput style={{ width: 220 }} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="按编号 / 名称 / 部门 / 保管人查找" aria-label="查找资产" />
            <SelectInput style={{ width: 150 }} value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} aria-label="按资产分类筛选">
              <option value="">全部分类</option>
              {catRows.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectInput>
            <SelectInput style={{ width: 130 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="按资产状态筛选">
              <option value="">全部状态</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </div>
          {assets.error ? <ErrorBox error={assets.error} onRetry={assets.reload} updatedAt={assets.updatedAt} /> : (
            <Table
              loading={assets.loading}
              rows={assetRows}
              empty="暂无固定资产"
              columns={[
                { key: 'asset_no', title: '资产编号', width: 130 },
                { key: 'name', title: '资产名称' },
                { key: 'category_name', title: '分类', width: 110 },
                { key: 'department_name', title: '使用部门', width: 110 },
                { key: 'original_value', title: '原值', align: 'right', render: r => <Money value={r.original_value} /> },
                { key: 'accumulated_depreciation', title: '累计折旧', align: 'right', render: r => <Money value={r.accumulated_depreciation} /> },
                { key: 'net_value', title: '净值', align: 'right', render: r => <Money value={r.net_value} /> },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 150, render: r => r.status === 'disposed' ? <span className="fs-muted">已处置</span> : (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setActionTarget({ type: 'transfer', asset: r }); setReason('') }}>调拨</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => { setActionTarget({ type: 'dispose', asset: r }); setReason('') }}>处置</button>
                  </div>
                ) },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'categories' ? (
        <Section title="资产分类" subtitle="定义折旧年限、残值率与折旧方法">
          {categories.error ? <ErrorBox error={categories.error} onRetry={categories.reload} updatedAt={categories.updatedAt} /> : (
            <Table
              loading={categories.loading}
              rows={catRows}
              empty="暂无资产分类"
              columns={[
                { key: 'code', title: '分类编码', width: 130 },
                { key: 'name', title: '分类名称' },
                { key: 'useful_life_months', title: '使用年限（月）', align: 'right' },
                { key: 'residual_rate', title: '残值率', align: 'right', render: r => `${Math.round((r.residual_rate || 0) * 100)}%` },
                { key: 'depreciation_method', title: '折旧方法', render: r => METHOD[r.depreciation_method] || r.depreciation_method },
                { key: 'account_code', title: '科目', width: 90 },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'depreciations' ? (
        <Section title="折旧记录" subtitle="按期间记录每项资产的折旧金额与净值">
          {depreciations.error ? <ErrorBox error={depreciations.error} onRetry={depreciations.reload} updatedAt={depreciations.updatedAt} /> : (
            <Table
              loading={depreciations.loading}
              rows={depRows}
              empty="暂无折旧记录"
              columns={[
                { key: 'period', title: '期间', width: 100 },
                { key: 'asset_no', title: '资产编号', width: 130 },
                { key: 'asset_name', title: '资产名称' },
                { key: 'amount', title: '本期折旧', align: 'right', render: r => <Money value={r.amount} /> },
                { key: 'accumulated_after', title: '累计折旧', align: 'right', render: r => <Money value={r.accumulated_after} /> },
                { key: 'net_value_after', title: '期末净值', align: 'right', render: r => <Money value={r.net_value_after} /> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'changes' ? (
        <Section title="资产变动记录" subtitle="调拨与处置操作留痕">
          {changes.error ? <ErrorBox error={changes.error} onRetry={changes.reload} updatedAt={changes.updatedAt} /> : (
            <Table
              loading={changes.loading}
              rows={changeRows}
              empty="暂无变动记录"
              columns={[
                { key: 'change_date', title: '日期', width: 110 },
                { key: 'asset_no', title: '资产编号', width: 130 },
                { key: 'asset_name', title: '资产名称' },
                { key: 'type', title: '类型', width: 90, render: r => r.type === 'transfer' ? <Badge tone="info">调拨</Badge> : <Badge tone="danger">处置</Badge> },
                { key: 'from_department_name', title: '原部门', width: 110 },
                { key: 'to_department_name', title: '新部门', width: 110 },
                { key: 'reason', title: '原因' },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'asset' ? (
        <Modal
          title="新增固定资产"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveAsset}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="资产名称 *">
              <TextInput  value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：研发服务器" />
            </Field>
            <Field label="资产分类">
              <SelectInput  value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })}>
                <option value="">请选择分类</option>
                {catRows.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="资产原值 *">
              <NumberInput  type="number" value={form.original_value} onChange={e => setForm({ ...form, original_value: e.target.value })} placeholder="0.00" />
            </Field>
            <Field label="使用年限（月）">
              <NumberInput  type="number" value={form.useful_life_months} onChange={e => setForm({ ...form, useful_life_months: e.target.value })} placeholder="默认按分类" />
            </Field>
            <Field label="残值率">
              <NumberInput  type="number" step="0.01" value={form.residual_rate} onChange={e => setForm({ ...form, residual_rate: e.target.value })} />
            </Field>
            <Field label="保管人">
              <TextInput  value={form.custodian} onChange={e => setForm({ ...form, custodian: e.target.value })} placeholder="保管人姓名" />
            </Field>
            <Field label="存放地点">
              <TextInput  value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} placeholder="例如：上海张江" />
            </Field>
          </div>
        </Modal>
      ) : null}

      {actionTarget ? (
        <Modal
          title={actionTarget.type === 'transfer' ? `资产调拨 · ${actionTarget.asset.name}` : `资产处置 · ${actionTarget.asset.name}`}
          onClose={() => setActionTarget(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setActionTarget(null)}>取消</button>
              <button type="button" className={`btn ${actionTarget.type === 'dispose' ? 'btn-danger' : 'btn-primary'}`} disabled={saving} onClick={confirmAction}>{saving ? '处理中...' : '确认'}</button>
            </>
          )}
        >
          <Field label={actionTarget.type === 'transfer' ? '调拨原因' : '处置原因'}>
            <TextInput  value={reason} onChange={e => setReason(e.target.value)} placeholder={actionTarget.type === 'transfer' ? '例如：部门调整' : '例如：设备老化报废'} />
          </Field>
        </Modal>
      ) : null}
    </div>
  )
}
