import { Empty, ErrorBox, SEVERITY_META } from '../shared'
import OrgDrawer from './OrgDrawer'

export default function OrgHealthDrawer({ open, alerts = [], loading = false, error, onRetry, onClose }) {
  const high = alerts.filter(alert => alert.severity === 'high').length
  const medium = alerts.filter(alert => alert.severity === 'medium').length
  const low = alerts.filter(alert => alert.severity === 'low').length

  return (
    <OrgDrawer
      open={open}
      title="组织健康预警"
      subtitle={`共 ${alerts.length} 项预警`}
      width={480}
      onClose={onClose}
      footer={<button type="button" className="btn btn-primary od-ov-btn" onClick={onClose}>关闭</button>}
    >
      {error ? (
        <ErrorBox error={error} onRetry={onRetry} />
      ) : loading && alerts.length === 0 ? (
        <div className="od-ov-detail-skeleton" aria-label="加载组织健康预警">
          <div className="od-ov-skeleton" style={{ width: '100%', height: 72 }} />
          <div className="od-ov-skeleton" style={{ width: '100%', height: 72 }} />
          <div className="od-ov-skeleton" style={{ width: '100%', height: 72 }} />
        </div>
      ) : alerts.length === 0 ? (
        <Empty text="暂无组织预警" icon="fa-solid fa-circle-check" />
      ) : (
        <>
          <div className="od-ov-health-summary">
            <span className="od-ov-health-pill high">高风险 {high}</span>
            <span className="od-ov-health-pill medium">中风险 {medium}</span>
            <span className="od-ov-health-pill low">低风险 {low}</span>
          </div>
          <div className="od-ov-alert-list">
            {alerts.map(alert => {
              const severity = SEVERITY_META[alert.severity] || { label: alert.severity }
              return (
                <div key={alert.type || alert.title} className={`od-ov-alert-item ${alert.severity || 'low'}`.trim()}>
                  <span className="od-ov-alert-icon"><i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="od-ov-alert-title">
                      {alert.title}
                      <span className="od-ov-alert-severity">{severity.label}</span>
                    </div>
                    <div className="od-ov-alert-detail">{alert.detail}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </OrgDrawer>
  )
}
