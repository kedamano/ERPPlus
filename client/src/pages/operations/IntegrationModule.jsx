import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import Modal from '../../components/ui/Modal'
import { FormField, NumberInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'
import {
  Badge, Empty, ErrorBox, Field, Kpi, Loading, Section, Table, useCanManage, useLoad,
  CONNECTOR_STATUS, formatDateTime, listOf,
} from './shared'

const TABS = [
  { id: 'overview', label: '集成概览', icon: 'fa-solid fa-plug' },
  { id: 'clients', label: 'API 客户端', icon: 'fa-solid fa-key' },
  { id: 'connectors', label: '第三方连接器', icon: 'fa-solid fa-link' },
  { id: 'fields', label: '自定义字段', icon: 'fa-solid fa-table-columns' },
  { id: 'forms', label: '自定义表单', icon: 'fa-solid fa-rectangle-list' },
  { id: 'webhooks', label: 'Webhook 订阅', icon: 'fa-solid fa-bolt' },
]

const emptyClient = { name: '', client_id: '', scopesText: 'inventory:read', rate_limit: 60, status: 'active', expires_at: '' }
const emptyConnector = { name: '', type: 'erp', provider: '', endpoint: '', auth_type: 'api_key', configText: '{}', status: 'active' }
const emptyField = { entity_type: 'customer', field_key: '', label: '', field_type: 'text', optionsText: '', required: false, enabled: true }
const emptyForm = { name: '', entity_type: 'customer', status: 'draft', fieldsText: '[]' }

const ENTITY_LABELS = { customer: '客户', product: '产品', employee: '员工', project: '项目', production: '生产', supplier: '供应商' }
const FIELD_TYPES = { text: '单行文本', textarea: '多行文本', number: '数字', date: '日期', select: '下拉选项', checkbox: '勾选' }

export default function IntegrationModule() {
  const canManage = useCanManage('integration')
  const { values, setParams } = useQueryState({ tab: 'overview' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [clientModal, setClientModal] = useState(null)
  const [connectorModal, setConnectorModal] = useState(null)
  const [fieldModal, setFieldModal] = useState(null)
  const [formModal, setFormModal] = useState(null)
  const [secretModal, setSecretModal] = useState(null)
  const [saving, setSaving] = useState(false)

  const { data, loading, error, reload } = useLoad(async () => {
    const [summary, clients, connectors, fields, forms, webhooks] = await Promise.all([
      api.get('/operations/integration/summary'),
      api.get('/operations/integration/api-clients?limit=100'),
      api.get('/operations/integration/connectors?limit=100'),
      api.get('/operations/integration/custom-fields?limit=100'),
      api.get('/operations/integration/custom-forms?limit=100'),
      api.get('/operations/integration/webhooks'),
    ])
    return { summary, clients: listOf(clients), connectors: listOf(connectors), fields: listOf(fields), forms: listOf(forms), webhooks: listOf(webhooks) }
  }, [])

  const submitClient = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const form = clientModal.form
      const payload = {
        name: form.name,
        client_id: form.client_id || undefined,
        scopes: String(form.scopesText || '').split(',').map(s => s.trim()).filter(Boolean),
        rate_limit: Number(form.rate_limit) || 60,
        status: form.status,
        expires_at: form.expires_at || null,
      }
      if (clientModal.id) {
        await api.put(`/operations/integration/api-clients/${clientModal.id}`, payload)
        notifySuccess('API 客户端已更新')
      } else {
        const res = await api.post('/operations/integration/api-clients', payload)
        setSecretModal({ title: 'API 客户端创建成功', clientId: res.client_id, secret: res.client_secret })
      }
      setClientModal(null)
      reload()
    } catch (err) { notifyError(err, '保存 API 客户端失败') } finally { setSaving(false) }
  }

  const rotateSecret = async (client) => {
    if (!window.confirm(`确定轮换「${client.name}」的密钥吗？旧密钥将立即失效。`)) return
    try {
      const res = await api.post(`/operations/integration/api-clients/${client.id}/rotate`)
      setSecretModal({ title: '密钥已轮换', clientId: client.client_id, secret: res.client_secret })
      reload()
    } catch (err) { notifyError(err, '轮换密钥失败') }
  }

  const submitConnector = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const form = connectorModal.form
      let config = {}
      try { config = JSON.parse(form.configText || '{}') } catch { notifyError(null, '连接配置必须是有效 JSON'); setSaving(false); return }
      const payload = { name: form.name, type: form.type, provider: form.provider, endpoint: form.endpoint, auth_type: form.auth_type, config, status: form.status }
      if (connectorModal.id) await api.put(`/operations/integration/connectors/${connectorModal.id}`, payload)
      else await api.post('/operations/integration/connectors', payload)
      notifySuccess(connectorModal.id ? '连接器已更新' : '连接器已创建')
      setConnectorModal(null)
      reload()
    } catch (err) { notifyError(err, '保存连接器失败') } finally { setSaving(false) }
  }

  const syncConnector = async (connector) => {
    try {
      await api.post(`/operations/integration/connectors/${connector.id}/sync`)
      notifySuccess('已触发同步，连接状态已恢复')
      reload()
    } catch (err) { notifyError(err, '同步连接器失败') }
  }

  const submitField = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const form = fieldModal.form
      const payload = {
        entity_type: form.entity_type, field_key: form.field_key, label: form.label, field_type: form.field_type,
        options: String(form.optionsText || '').split(',').map(s => s.trim()).filter(Boolean),
        required: !!form.required, enabled: !!form.enabled,
      }
      if (fieldModal.id) await api.put(`/operations/integration/custom-fields/${fieldModal.id}`, payload)
      else await api.post('/operations/integration/custom-fields', payload)
      notifySuccess(fieldModal.id ? '自定义字段已更新' : '自定义字段已创建')
      setFieldModal(null)
      reload()
    } catch (err) { notifyError(err, '保存自定义字段失败') } finally { setSaving(false) }
  }

  const submitForm = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const form = formModal.form
      let fields = []
      try { fields = JSON.parse(form.fieldsText || '[]') } catch { notifyError(null, '表单字段必须是有效 JSON 数组'); setSaving(false); return }
      const payload = { name: form.name, entity_type: form.entity_type, status: form.status, fields }
      if (formModal.id) await api.put(`/operations/integration/custom-forms/${formModal.id}`, payload)
      else await api.post('/operations/integration/custom-forms', payload)
      notifySuccess(formModal.id ? '自定义表单已更新' : '自定义表单已创建')
      setFormModal(null)
      reload()
    } catch (err) { notifyError(err, '保存自定义表单失败') } finally { setSaving(false) }
  }

  const remove = async (url, label) => {
    if (!window.confirm(`确定删除该${label}吗？`)) return
    try {
      await api.delete(url)
      notifySuccess(`${label}已删除`)
      reload()
    } catch (err) { notifyError(err, `删除${label}失败`) }
  }

  const toggleWebhook = async (hook) => {
    try {
      await api.put(`/operations/integration/webhooks/${hook.id}`, { active: !hook.active })
      notifySuccess(hook.active ? 'Webhook 已停用' : 'Webhook 已启用')
      reload()
    } catch (err) { notifyError(err, '更新 Webhook 失败') }
  }

  if (loading) return <Loading text="正在加载集成数据..." />
  if (error) return <ErrorBox error={error} onRetry={reload} />

  const summary = data?.summary || {}
  const clients = data?.clients || []
  const connectors = data?.connectors || []
  const fields = data?.fields || []
  const forms = data?.forms || []
  const webhooks = data?.webhooks || []

  return (
    <div className="ops-module">
      <div className="ops-tabs" role="tablist" aria-label="开放集成模块">
        {TABS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`ops-tab ${tab === item.id ? 'active' : ''}`.trim()} onClick={() => setTab(item.id)}>
            <i className={item.icon} aria-hidden="true" /> {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="API 客户端" value={summary.api_clients?.total || 0} hint={`启用 ${summary.api_clients?.active || 0} 个`} icon="fa-solid fa-key" />
            <Kpi label="第三方连接器" value={summary.connectors?.total || 0} hint={`正常 ${summary.connectors?.active || 0} · 异常 ${summary.connectors?.error || 0}`} icon="fa-solid fa-link" tone={(summary.connectors?.error || 0) > 0 ? 'danger' : 'primary'} />
            <Kpi label="自定义字段" value={summary.custom_fields?.total || 0} hint={`启用 ${summary.custom_fields?.enabled || 0} 个`} icon="fa-solid fa-table-columns" />
            <Kpi label="Webhook 订阅" value={summary.webhooks?.total || 0} hint={`启用 ${summary.webhooks?.active || 0} 个`} icon="fa-solid fa-bolt" />
          </div>
          <div className="ops-grid-2">
            <Section title="最近 API 调用" subtitle="来自系统 API 日志的最新请求记录">
              {(summary.recent_logs || []).length === 0 ? <Empty text="暂无 API 调用记录" /> : (
                <div className="ops-list">
                  {summary.recent_logs.map(log => (
                    <div className="ops-list-item" key={log.id}>
                      <div className="ops-list-main">
                        <div className="ops-list-title"><span className="ops-method">{log.method}</span> {log.path}</div>
                        <div className="ops-list-sub">{log.user_name || '系统'} · {formatDateTime(log.created_at)} · {log.duration_ms || 0} ms</div>
                      </div>
                      <div className="ops-list-side"><Badge tone={log.status_code >= 400 ? 'danger' : 'success'}>{log.status_code}</Badge></div>
                    </div>
                  ))}
                </div>
              )}
            </Section>
            <Section title="连接器状态" subtitle="第三方系统集成健康度" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('connectors')}>管理连接器</button>}>
              {(summary.recent_connectors || []).length === 0 ? <Empty text="暂无连接器" /> : (
                <div className="ops-list">
                  {summary.recent_connectors.map(item => {
                    const meta = CONNECTOR_STATUS[item.status] || { label: item.status, tone: 'neutral' }
                    return (
                      <div className="ops-list-item" key={item.id}>
                        <div className="ops-list-main">
                          <div className="ops-list-title">{item.name} <Badge tone={meta.tone}>{meta.label}</Badge></div>
                          <div className="ops-list-sub">{item.provider} · {item.endpoint}</div>
                        </div>
                        <div className="ops-list-side">{item.last_sync_at ? formatDateTime(item.last_sync_at) : '未同步'}</div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>
          </div>
        </>
      ) : null}

      {tab === 'clients' ? (
        <Section
          title="API 客户端"
          subtitle="开放平台调用凭证，密钥仅在创建或轮换时展示一次"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setClientModal({ id: null, form: { ...emptyClient } })}><i className="fa-solid fa-plus" /> 新建客户端</button> : null}
        >
          <Table
            columns={[
              { key: 'name', title: '客户端名称', render: row => <strong>{row.name}</strong> },
              { key: 'client_id', title: 'Client ID', render: row => <code className="ops-code">{row.client_id}</code> },
              { key: 'secret_prefix', title: '密钥前缀', render: row => <code className="ops-code">{row.secret_prefix}</code> },
              { key: 'scopes', title: '授权范围', render: row => <div className="ops-chip-list">{(row.scopes || []).map(scope => <span className="ops-chip" key={scope}>{scope}</span>)}</div> },
              { key: 'rate_limit', title: '限流/分钟', align: 'right', render: row => row.rate_limit },
              { key: 'status', title: '状态', render: row => <Badge tone={row.status === 'active' ? 'success' : 'neutral'}>{row.status === 'active' ? '启用' : '停用'}</Badge> },
              { key: 'last_used_at', title: '最近调用', render: row => formatDateTime(row.last_used_at) },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => rotateSecret(row)}>轮换密钥</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setClientModal({ id: row.id, form: { ...emptyClient, ...row, scopesText: (row.scopes || []).join(', ') } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/integration/api-clients/${row.id}`, 'API 客户端')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={clients}
            empty="暂无 API 客户端"
          />
        </Section>
      ) : null}

      {tab === 'connectors' ? (
        <Section
          title="第三方连接器"
          subtitle="对接 OA、财务、仓储等外部系统，支持手动触发同步"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setConnectorModal({ id: null, form: { ...emptyConnector } })}><i className="fa-solid fa-plus" /> 新建连接器</button> : null}
        >
          <Table
            columns={[
              { key: 'name', title: '连接器', render: row => <strong>{row.name}</strong> },
              { key: 'type', title: '类型', render: row => ({ oa: '办公协同', finance: '财务', erp: 'ERP', wms: '仓储', crm: '客户' }[row.type] || row.type) },
              { key: 'provider', title: '服务商' },
              { key: 'endpoint', title: '接口地址', render: row => <code className="ops-code">{row.endpoint}</code> },
              { key: 'auth_type', title: '认证方式', render: row => ({ api_key: 'API Key', app_secret: '应用密钥', oauth2: 'OAuth2', basic: '基础认证' }[row.auth_type] || row.auth_type) },
              { key: 'status', title: '状态', render: row => { const meta = CONNECTOR_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'last_sync_at', title: '最近同步', render: row => formatDateTime(row.last_sync_at) },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => syncConnector(row)}>同步</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConnectorModal({ id: row.id, form: { ...emptyConnector, ...row, configText: JSON.stringify(row.config || {}, null, 2) } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/integration/connectors/${row.id}`, '连接器')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={connectors}
            empty="暂无第三方连接器"
          />
        </Section>
      ) : null}

      {tab === 'fields' ? (
        <Section
          title="自定义字段"
          subtitle="为业务实体扩展字段，无需修改数据库结构"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setFieldModal({ id: null, form: { ...emptyField } })}><i className="fa-solid fa-plus" /> 新建字段</button> : null}
        >
          <Table
            columns={[
              { key: 'entity_type', title: '业务实体', render: row => ENTITY_LABELS[row.entity_type] || row.entity_type },
              { key: 'label', title: '字段名称', render: row => <strong>{row.label}</strong> },
              { key: 'field_key', title: '字段标识', render: row => <code className="ops-code">{row.field_key}</code> },
              { key: 'field_type', title: '类型', render: row => FIELD_TYPES[row.field_type] || row.field_type },
              { key: 'options', title: '选项', render: row => (row.options || []).length ? <div className="ops-chip-list">{row.options.map(o => <span className="ops-chip" key={o}>{o}</span>)}</div> : '-' },
              { key: 'required', title: '必填', render: row => row.required ? <Badge tone="warning">必填</Badge> : <Badge tone="neutral">选填</Badge> },
              { key: 'enabled', title: '状态', render: row => <Badge tone={row.enabled ? 'success' : 'neutral'}>{row.enabled ? '启用' : '停用'}</Badge> },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFieldModal({ id: row.id, form: { ...emptyField, ...row, optionsText: (row.options || []).join(', ') } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/integration/custom-fields/${row.id}`, '自定义字段')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={fields}
            empty="暂无自定义字段"
          />
        </Section>
      ) : null}

      {tab === 'forms' ? (
        <Section
          title="自定义表单"
          subtitle="组合自定义字段形成业务表单，支持草稿与发布"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setFormModal({ id: null, form: { ...emptyForm } })}><i className="fa-solid fa-plus" /> 新建表单</button> : null}
        >
          <div className="ops-card-grid">
            {forms.length === 0 ? <Empty text="暂无自定义表单" icon="fa-solid fa-rectangle-list" /> : forms.map(form => (
              <div className="ops-doc-card" key={form.id}>
                <div className="ops-doc-head">
                  <span className="ops-doc-icon"><i className="fa-solid fa-rectangle-list" aria-hidden="true" /></span>
                  <div className="ops-doc-title">
                    <h4>{form.name}</h4>
                    <span>{ENTITY_LABELS[form.entity_type] || form.entity_type || '通用'} · {(form.fields || []).length} 个字段</span>
                  </div>
                  <Badge tone={form.status === 'published' ? 'success' : 'warning'}>{form.status === 'published' ? '已发布' : '草稿'}</Badge>
                </div>
                <div className="ops-chip-list">
                  {(form.fields || []).map((field, index) => <span className="ops-chip" key={index}>{field.label || field.key || `字段 ${index + 1}`}</span>)}
                </div>
                <div className="ops-doc-foot">
                  <span>更新于 {formatDateTime(form.updated_at)}</span>
                  {canManage ? (
                    <div className="fs-row-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFormModal({ id: form.id, form: { ...emptyForm, ...form, fieldsText: JSON.stringify(form.fields || [], null, 2) } })}>编辑</button>
                      <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/integration/custom-forms/${form.id}`, '自定义表单')}>删除</button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {tab === 'webhooks' ? (
        <Section title="Webhook 订阅" subtitle="业务事件实时推送，支持启停与删除；新建订阅请前往系统管理或开放平台">
          <Table
            columns={[
              { key: 'url', title: '回调地址', render: row => <code className="ops-code">{row.url}</code> },
              { key: 'events', title: '订阅事件', render: row => <div className="ops-chip-list">{(row.events || []).map(ev => <span className="ops-chip" key={ev}>{ev}</span>)}</div> },
              { key: 'description', title: '说明', render: row => row.description || '-' },
              { key: 'delivery_count', title: '投递次数', align: 'right', render: row => row.delivery_count || 0 },
              { key: 'failed_count', title: '失败次数', align: 'right', render: row => row.failed_count || 0 },
              { key: 'active', title: '状态', render: row => <Badge tone={row.active ? 'success' : 'neutral'}>{row.active ? '启用' : '停用'}</Badge> },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleWebhook(row)}>{row.active ? '停用' : '启用'}</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/integration/webhooks/${row.id}`, 'Webhook 订阅')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={webhooks}
            empty="暂无 Webhook 订阅"
          />
        </Section>
      ) : null}

      {clientModal ? (
        <Modal open title={clientModal.id ? '编辑 API 客户端' : '新建 API 客户端'} onClose={() => setClientModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setClientModal(null)}>取消</button>
            <button type="submit" form="client-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="client-form" className="fs-form-grid" onSubmit={submitClient}>
            <Field label="客户端名称" className="ops-span-2"><TextInput value={clientModal.form.name || ''} onChange={e => setClientModal(m => ({ ...m, form: { ...m.form, name: e.target.value } }))} required /></Field>
            <Field label="Client ID"><TextInput value={clientModal.form.client_id || ''} onChange={e => setClientModal(m => ({ ...m, form: { ...m.form, client_id: e.target.value } }))} placeholder="留空自动生成" disabled={!!clientModal.id} /></Field>
            <Field label="限流（次/分钟）"><NumberInput min="1" value={clientModal.form.rate_limit || 60} onChange={e => setClientModal(m => ({ ...m, form: { ...m.form, rate_limit: e.target.value } }))} /></Field>
            <Field label="授权范围" className="ops-span-2" hint="多个 scope 用英文逗号分隔，例如 inventory:read, sales:read"><TextInput value={clientModal.form.scopesText || ''} onChange={e => setClientModal(m => ({ ...m, form: { ...m.form, scopesText: e.target.value } }))} /></Field>
            <Field label="状态"><SelectInput value={clientModal.form.status || 'active'} onChange={e => setClientModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={[{ value: 'active', label: '启用' }, { value: 'inactive', label: '停用' }]} /></Field>
            <Field label="过期日期"><TextInput type="date" value={clientModal.form.expires_at || ''} onChange={e => setClientModal(m => ({ ...m, form: { ...m.form, expires_at: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {connectorModal ? (
        <Modal open size={620} title={connectorModal.id ? '编辑连接器' : '新建连接器'} onClose={() => setConnectorModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConnectorModal(null)}>取消</button>
            <button type="submit" form="connector-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="connector-form" className="fs-form-grid" onSubmit={submitConnector}>
            <Field label="连接器名称"><TextInput value={connectorModal.form.name || ''} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, name: e.target.value } }))} required /></Field>
            <Field label="类型"><SelectInput value={connectorModal.form.type || 'erp'} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, type: e.target.value } }))} options={[{ value: 'oa', label: '办公协同' }, { value: 'finance', label: '财务' }, { value: 'erp', label: 'ERP' }, { value: 'wms', label: '仓储' }, { value: 'crm', label: '客户' }]} /></Field>
            <Field label="服务商"><TextInput value={connectorModal.form.provider || ''} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, provider: e.target.value } }))} required /></Field>
            <Field label="认证方式"><SelectInput value={connectorModal.form.auth_type || 'api_key'} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, auth_type: e.target.value } }))} options={[{ value: 'api_key', label: 'API Key' }, { value: 'app_secret', label: '应用密钥' }, { value: 'oauth2', label: 'OAuth2' }, { value: 'basic', label: '基础认证' }]} /></Field>
            <Field label="接口地址" className="ops-span-2"><TextInput value={connectorModal.form.endpoint || ''} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, endpoint: e.target.value } }))} placeholder="https://" required /></Field>
            <Field label="状态"><SelectInput value={connectorModal.form.status || 'active'} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={Object.entries(CONNECTOR_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="连接配置（JSON）" className="ops-span-2"><TextArea rows={5} value={connectorModal.form.configText || ''} onChange={e => setConnectorModal(m => ({ ...m, form: { ...m.form, configText: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {fieldModal ? (
        <Modal open title={fieldModal.id ? '编辑自定义字段' : '新建自定义字段'} onClose={() => setFieldModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setFieldModal(null)}>取消</button>
            <button type="submit" form="field-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="field-form" className="fs-form-grid" onSubmit={submitField}>
            <Field label="业务实体"><SelectInput value={fieldModal.form.entity_type || 'customer'} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, entity_type: e.target.value } }))} options={Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label }))} disabled={!!fieldModal.id} /></Field>
            <Field label="字段标识"><TextInput value={fieldModal.form.field_key || ''} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, field_key: e.target.value } }))} placeholder="例如 industry_segment" disabled={!!fieldModal.id} required /></Field>
            <Field label="字段名称"><TextInput value={fieldModal.form.label || ''} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, label: e.target.value } }))} required /></Field>
            <Field label="字段类型"><SelectInput value={fieldModal.form.field_type || 'text'} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, field_type: e.target.value } }))} options={Object.entries(FIELD_TYPES).map(([value, label]) => ({ value, label }))} /></Field>
            <Field label="选项" className="ops-span-2" hint="下拉选项用英文逗号分隔"><TextInput value={fieldModal.form.optionsText || ''} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, optionsText: e.target.value } }))} /></Field>
            <Field label="是否必填"><SelectInput value={fieldModal.form.required ? '1' : '0'} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, required: e.target.value === '1' } }))} options={[{ value: '0', label: '选填' }, { value: '1', label: '必填' }]} /></Field>
            <Field label="状态"><SelectInput value={fieldModal.form.enabled ? '1' : '0'} onChange={e => setFieldModal(m => ({ ...m, form: { ...m.form, enabled: e.target.value === '1' } }))} options={[{ value: '1', label: '启用' }, { value: '0', label: '停用' }]} /></Field>
          </form>
        </Modal>
      ) : null}

      {formModal ? (
        <Modal open size={620} title={formModal.id ? '编辑自定义表单' : '新建自定义表单'} onClose={() => setFormModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setFormModal(null)}>取消</button>
            <button type="submit" form="custom-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="custom-form" className="fs-form-grid" onSubmit={submitForm}>
            <Field label="表单名称" className="ops-span-2"><TextInput value={formModal.form.name || ''} onChange={e => setFormModal(m => ({ ...m, form: { ...m.form, name: e.target.value } }))} required /></Field>
            <Field label="业务实体"><SelectInput value={formModal.form.entity_type || 'customer'} onChange={e => setFormModal(m => ({ ...m, form: { ...m.form, entity_type: e.target.value } }))} options={Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label }))} /></Field>
            <Field label="状态"><SelectInput value={formModal.form.status || 'draft'} onChange={e => setFormModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={[{ value: 'draft', label: '草稿' }, { value: 'published', label: '已发布' }]} /></Field>
            <Field label="表单字段（JSON 数组）" className="ops-span-2" hint='例如 [{"key":"company_name","label":"客户名称","type":"text","required":true}]'><TextArea rows={8} value={formModal.form.fieldsText || ''} onChange={e => setFormModal(m => ({ ...m, form: { ...m.form, fieldsText: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {secretModal ? (
        <Modal open title={secretModal.title} onClose={() => setSecretModal(null)} footer={<button type="button" className="btn btn-primary" onClick={() => setSecretModal(null)}>我已保存</button>}>
          <div className="ops-secret-box">
            <p><i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> 密钥仅展示一次，关闭后无法再次查看，请立即复制保存。</p>
            <div className="ops-secret-row"><span>Client ID</span><code>{secretModal.clientId}</code></div>
            <div className="ops-secret-row"><span>Client Secret</span><code>{secretModal.secret}</code></div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(secretModal.secret); notifySuccess('密钥已复制') }}><i className="fa-solid fa-copy" /> 复制密钥</button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
