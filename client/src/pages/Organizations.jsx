import { useState, useEffect, useCallback, useContext } from 'react'
import { useQueryState } from '../hooks/useQueryState'
import api from '../utils/api'
import { AuthContext } from '../App'
import { parsePermissions } from '../utils/permissions'
import DataTable from '../components/ui/DataTable'
import Modal from '../components/ui/Modal'
import { notifySuccess } from '../utils/feedback'
import { normalizeCurrencyList } from '../utils/currency'
import { NumberInput, SelectInput, TextInput } from '../components/ui/FormControls'
import { Link } from 'react-router-dom'

const TABS = [
  { id: 'orgs', label: '组织管理', icon: 'fa-solid fa-building-columns' },
  { id: 'currencies', label: '币种与汇率', icon: 'fa-solid fa-money-bill-transfer' },
]

const BASE_CURRENCIES = ['CNY', 'USD', 'EUR', 'HKD', 'JPY']

export default function OrganizationsPage() {
  const { user } = useContext(AuthContext)
  const perms = parsePermissions(user?.permissions)
  const canManage = perms.includes('*')

  const { values, setParams } = useQueryState({ tab: 'orgs' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [orgs, setOrgs] = useState([])
  const [currencies, setCurrencies] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [modalError, setModalError] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    return Promise.all([
      api.get('/organizations').then(res => Array.isArray(res) ? res : (res?.data || [])),
      api.get('/currencies').then(res => normalizeCurrencyList(res)),
    ])
      .then(([orgList, currencyList]) => {
        setOrgs(orgList)
        setCurrencies(currencyList)
      })
      .catch(e => setError(e.error || e.message || '加载失败'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const openOrgModal = (org = null) => {
    setForm(org ? { ...org } : { code: '', name: '', short_name: '', tax_no: '', address: '', phone: '', base_currency: 'CNY' })
    setModalError('')
    setModal('org')
  }

  const openCurrencyModal = (currency = null) => {
    setForm(currency ? { ...currency } : { code: '', name: '', symbol: '', rate_to_base: 1 })
    setModalError('')
    setModal('currency')
  }

  const closeModal = () => { setModal(null); setForm({}); setModalError('') }

  const saveOrg = async () => {
    if (!form.name?.trim()) { setModalError('请填写组织名称'); return }
    if (!form.id && !form.code?.trim()) { setModalError('请填写组织编码'); return }
    setSaving(true)
    setModalError('')
    try {
      const payload = {
        code: form.code?.trim(), name: form.name.trim(), short_name: form.short_name?.trim(),
        tax_no: form.tax_no?.trim(), address: form.address?.trim(), phone: form.phone?.trim(), base_currency: form.base_currency || 'CNY',
      }
      if (form.id) {
        await api.put(`/organizations/${form.id}`, payload)
        notifySuccess('组织已更新')
      } else {
        await api.post('/organizations', payload)
        notifySuccess('组织已创建')
      }
      closeModal()
      load()
    } catch (e) {
      setModalError(e.error || e.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const saveCurrency = async () => {
    if (!form.code?.trim()) { setModalError('请填写币种代码'); return }
    if (!form.name?.trim()) { setModalError('请填写币种名称'); return }
    const rate = Number(form.rate_to_base)
    if (!Number.isFinite(rate) || rate <= 0) { setModalError('汇率必须大于 0'); return }
    setSaving(true)
    setModalError('')
    try {
      const code = form.code.trim()
      const payload = { name: form.name.trim(), symbol: form.symbol?.trim() }
      if (form.is_base) {
        await api.put(`/currencies/${code}`, payload)
        notifySuccess('币种已更新')
      } else if (currencies.some(c => c.code === code)) {
        await api.put(`/currencies/${code}`, { ...payload, rate_to_base: rate })
        notifySuccess('汇率已更新')
      } else {
        await api.post('/currencies', { code, ...payload, rate_to_base: rate })
        notifySuccess('币种已创建')
      }
      closeModal()
      load()
    } catch (e) {
      setModalError(e.error || e.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const orgColumns = [
    {
      key: 'name', title: '组织名称',
      render: o => (
        <div>
          <div style={{ fontWeight: 600 }}>{o.name || '-'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{o.short_name || '-'}</div>
        </div>
      ),
    },
    { key: 'code', title: '编码', render: o => <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{o.code || '-'}</span> },
    ...(canManage ? [
      { key: 'tax_no', title: '税号', render: o => <span style={{ fontSize: 13 }}>{o.tax_no || '-'}</span> },
      { key: 'address', title: '地址', render: o => <span style={{ fontSize: 13 }} title={o.address || ''}>{o.address || '-'}</span> },
      { key: 'phone', title: '联系电话', render: o => <span style={{ fontSize: 13 }}>{o.phone || '-'}</span> },
    ] : []),
    { key: 'base_currency', title: '本位币', render: o => <span className="badge badge-info">{o.base_currency || 'CNY'}</span> },
    {
      key: 'status', title: '状态',
      render: o => <span className={`badge ${o.status === 'active' ? 'badge-success' : 'badge-secondary'}`}>{o.status === 'active' ? '启用' : '停用'}</span>,
    },
    ...(canManage ? [{
      key: 'actions', title: '操作', width: 90,
      render: o => <button className="btn btn-secondary btn-sm" onClick={() => openOrgModal(o)}>编辑</button>,
    }] : []),
  ]

  const currencyColumns = [
    { key: 'code', title: '币种代码', render: c => <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{c.code || '-'}</span> },
    { key: 'name', title: '名称', render: c => <span style={{ fontWeight: 500 }}>{c.name || '-'}</span> },
    { key: 'symbol', title: '符号', render: c => <span>{c.symbol || '-'}</span> },
    {
      key: 'rate_to_base', title: '折算汇率（1 外币 = ? 本位币）', align: 'right',
      render: c => <span style={{ fontWeight: 600, color: 'var(--primary)' }} title={c.rate_to_base == null ? '' : String(c.rate_to_base)}>{c.rate_to_base == null || c.rate_to_base === '' || !Number.isFinite(Number(c.rate_to_base)) ? '-' : Number(c.rate_to_base).toFixed(4)}</span>,
    },
    {
      key: 'is_base', title: '类型',
      render: c => c.is_base ? <span className="badge badge-success">本位币</span> : <span className="badge badge-secondary">外币</span>,
    },
    { key: 'updated_at', title: '更新时间', render: c => <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.updated_at?.slice(0, 16) || '-'}</span> },
    ...(canManage ? [{
      key: 'actions', title: '操作', width: 90,
      render: c => <button className="btn btn-secondary btn-sm" onClick={() => openCurrencyModal(c)}>编辑</button>,
    }] : []),
  ]

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-building-columns" style={{ marginRight: 10, color: 'var(--primary)' }} />组织与币种</h1>
        <p>组织账套管理（非组织发展云行政架构）、本位币与外币汇率维护；进入本页不会切换顶栏当前组织，需在顶栏手动切换。行政组织架构请前往 <Link to="/org-dev/admin">组织发展云 · 行政组织</Link>。</p>
      </div>

      <div className="tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`tab ${tab === t.id ? 'active' : ''}`}>
            <i className={t.icon} />{t.label}
          </button>
        ))}
      </div>

      {tab === 'orgs' && (
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <h3>组织列表</h3>
            {canManage && (
              <button className="btn btn-primary" onClick={() => openOrgModal()}>
                <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新增组织
              </button>
            )}
          </div>
          <DataTable
            card={false}
            columns={orgColumns}
            rows={orgs}
            loading={loading}
            error={error}
            onRetry={load}
            empty={{ icon: 'fa-solid fa-building-columns', title: '暂无组织', hint: '点击右上角「新增组织」创建第一个组织' }}
          />
        </div>
      )}

      {tab === 'currencies' && (
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <h3>币种与汇率</h3>
            {canManage && (
              <button className="btn btn-primary" onClick={() => openCurrencyModal()}>
                <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新增币种
              </button>
            )}
          </div>
          <DataTable
            card={false}
            columns={currencyColumns}
            rows={currencies}
            loading={loading}
            error={error}
            onRetry={load}
            empty={{ icon: 'fa-solid fa-money-bill-transfer', title: '暂无币种', hint: '点击右上角「新增币种」添加外币' }}
          />
          <div style={{ padding: '12px 16px', fontSize: 12.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}>
            单据金额按所选币种记录，同时按汇率折算为本位币（base_total）用于财务统计与经营洞察汇总。汇率方向为「1 单位外币折合多少本位币」，列表显示 4 位小数，编辑时保留输入精度；金额按 2 位小数展示。
          </div>
        </div>
      )}

      {/* 组织弹窗 */}
      <Modal
        open={modal === 'org'}
        title={form.id ? '编辑组织' : '新增组织'}
        size={520}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveOrg} disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="org-code">组织编码 *</label>
            <TextInput id="org-code"  value={form.code || ''} disabled={!!form.id}
              onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase() }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="org-name">组织名称 *</label>
            <TextInput id="org-name"  value={form.name || ''}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="org-short">简称</label>
            <TextInput id="org-short"  value={form.short_name || ''}
              onChange={e => setForm(f => ({ ...f, short_name: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="org-currency">本位币</label>
            <SelectInput id="org-currency"  value={form.base_currency || 'CNY'}
              onChange={e => setForm(f => ({ ...f, base_currency: e.target.value }))}>
              {BASE_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </SelectInput>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="org-tax">税号</label>
            <TextInput id="org-tax"  value={form.tax_no || ''}
              onChange={e => setForm(f => ({ ...f, tax_no: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="org-phone">联系电话</label>
            <TextInput id="org-phone"  value={form.phone || ''}
              onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
          </div>
          <div className="form-group" style={{ gridColumn: '1/-1' }}>
            <label className="form-label" htmlFor="org-address">地址</label>
            <TextInput id="org-address"  value={form.address || ''}
              onChange={e => setForm(f => ({ ...f, address: e.target.value }))} />
          </div>
        </div>
      </Modal>

      {/* 币种弹窗 */}
      <Modal
        open={modal === 'currency'}
        title={currencies.some(c => c.code === form.code) ? '编辑币种' : '新增币种'}
        size={440}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveCurrency} disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="currency-code">币种代码 *</label>
            <TextInput id="currency-code"  value={form.code || ''}
              disabled={currencies.some(c => c.code === form.code)}
              placeholder="如 GBP"
              onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase() }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="currency-name">名称 *</label>
            <TextInput id="currency-name"  value={form.name || ''}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="currency-symbol">符号</label>
            <TextInput id="currency-symbol"  value={form.symbol || ''}
              onChange={e => setForm(f => ({ ...f, symbol: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="currency-rate">折算汇率 *</label>
            <NumberInput id="currency-rate"  type="number" min="0" step="0.0001"
              disabled={!!form.is_base}
              value={form.rate_to_base ?? ''}
              onChange={e => setForm(f => ({ ...f, rate_to_base: e.target.value }))} />
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          折算汇率表示 1 单位该币种折合多少本位币（人民币），例如 USD = 7.2。
        </div>
      </Modal>
    </div>
  )
}
