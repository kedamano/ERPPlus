import { useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError } from '../../utils/feedback'
import { Kpi, Section, Badge, useLoad, ErrorBox, Empty } from './shared'

export default function CollaborationModule() {
  const [preview, setPreview] = useState(null)
  const [calling, setCalling] = useState('')
  const collaboration = useLoad(() => api.get('/org-dev/collaboration'))
  const services = useLoad(() => api.get('/org-dev/services'))

  const modules = collaboration.data?.modules || []
  const dataServices = services.data?.data_services || []
  const externalServices = services.data?.external_services || []

  const callService = async (svc) => {
    setCalling(svc.key)
    try {
      const path = String(svc.endpoint || '').replace(/^\/api/, '')
      const res = await api.get(path)
      setPreview({ title: svc.name, endpoint: svc.endpoint, result: res })
    } catch (e) {
      notifyError(e, '服务调用失败')
    } finally { setCalling('') }
  }

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="业务协同模块" value={modules.length} hint="HR / 项目 / 财务协同" icon="fa-solid fa-handshake-angle" />
        <Kpi label="数据服务" value={dataServices.length} hint="开放组织、岗位、编制数据" icon="fa-solid fa-plug" tone="info" />
        <Kpi label="外部服务" value={externalServices.length} hint="行业对标与组织诊断" icon="fa-solid fa-cloud-arrow-down" tone="success" />
        <Kpi label="已连接服务" value={externalServices.filter(s => s.status === 'connected').length} hint="外部服务连接状态" icon="fa-solid fa-link" tone="warning" />
      </div>

      <Section title="业务协同" subtitle="组织发展云与人力资源、项目、财务模块数据联动">
        {collaboration.error ? <ErrorBox error={collaboration.error} onRetry={collaboration.reload} /> : collaboration.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>加载协同模块...</span></div>
        ) : modules.length === 0 ? <Empty text="暂无协同模块" /> : (
          <div className="od-collab-grid">
            {modules.map(mod => (
              <div className="od-collab-card" key={mod.key}>
                <div className="od-chart-head">
                  <span className="od-tree-icon"><i className="fa-solid fa-cubes" aria-hidden="true" /></span>
                  <h4>{mod.name}</h4>
                </div>
                <div className="od-collab-count">{mod.count}</div>
                <p>{mod.description}</p>
                <Link className="btn btn-secondary btn-sm" to={mod.route || '/hr'}>进入模块 <i className="fa-solid fa-arrow-right" /></Link>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="数据服务" subtitle="组织发展云对外开放的数据服务目录，支持一键调用预览">
        {services.error ? <ErrorBox error={services.error} onRetry={services.reload} /> : services.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>加载服务目录...</span></div>
        ) : dataServices.length === 0 ? <Empty text="暂无数据服务" /> : (
          <div className="od-service-grid">
            {dataServices.map(svc => (
              <div className="od-service-card" key={svc.key}>
                <div className="od-service-head">
                  <span className="od-service-method">{svc.method}</span>
                  <h4>{svc.name}</h4>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={calling === svc.key} onClick={() => callService(svc)}>
                    {calling === svc.key ? '调用中...' : '调用'}
                  </button>
                </div>
                <div className="od-service-endpoint">{svc.endpoint}</div>
                <p className="od-service-desc">{svc.description}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="外部服务" subtitle="行业对标与组织诊断服务接入">
        {services.error ? <ErrorBox error={services.error} onRetry={services.reload} /> : services.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>加载外部服务...</span></div>
        ) : externalServices.length === 0 ? <Empty text="暂无外部服务" /> : (
          <div className="od-service-grid">
            {externalServices.map(svc => (
              <div className="od-service-card" key={svc.key}>
                <div className="od-service-head">
                  <span className="od-service-method">{svc.method}</span>
                  <h4>{svc.name}</h4>
                  <Badge tone={svc.status === 'connected' ? 'success' : svc.status === 'error' ? 'danger' : 'neutral'}>{svc.status === 'connected' ? '已连接' : svc.status === 'error' ? '连接异常' : '未连接'}</Badge>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={calling === svc.key} onClick={() => callService(svc)}>
                    {calling === svc.key ? '调用中...' : '调用'}
                  </button>
                </div>
                <div className="od-service-endpoint">{svc.endpoint}</div>
                <p className="od-service-desc">{svc.description}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      {preview ? (
        <Modal
          title={`服务返回 · ${preview.title}`}
          size={760}
          onClose={() => setPreview(null)}
          footer={<button type="button" className="btn btn-secondary" onClick={() => setPreview(null)}>关闭</button>}
        >
          <div className="fs-muted" style={{ marginBottom: 8 }}>{preview.endpoint}</div>
          <pre className="od-json-preview">{JSON.stringify(preview.result, null, 2)}</pre>
        </Modal>
      ) : null}
    </div>
  )
}
