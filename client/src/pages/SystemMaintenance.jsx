import { useState } from 'react'
import api from '../utils/api'
import { notifyError, notifySuccess } from '../utils/feedback'
import { ErrorState, LoadingState } from '../components/ui/StateView'
import { useLoad } from './finance-suite/shared'
import './SharedPages.css'

function formatSize(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function formatTime(value) {
  if (!value) return '-'
  return String(value).replace('T', ' ').slice(0, 19)
}

export default function SystemMaintenance() {
  const [busy, setBusy] = useState('')
  const [verifyResult, setVerifyResult] = useState(null)
  const { data, loading, error, reload } = useLoad(() => api.get('/system/backups'), [])
  const backups = Array.isArray(data) ? data : (data?.data || [])

  const createBackup = async () => {
    setBusy('create')
    try {
      const res = await api.post('/system/backups', { keep: 14 })
      notifySuccess(res.message || '数据库备份成功')
      reload()
    } catch (err) { notifyError(err, '创建备份失败') } finally { setBusy('') }
  }

  const verify = async (name) => {
    setBusy(`verify-${name}`)
    try {
      const res = await api.post('/system/backups/verify', { name })
      setVerifyResult({ name, ok: res.ok, result: res.result || [] })
      if (res.ok) notifySuccess('备份文件校验通过')
      else notifyError(null, '备份文件校验失败')
    } catch (err) { notifyError(err, '校验备份失败') } finally { setBusy('') }
  }

  const restore = async (name) => {
    if (!window.confirm(`确定从备份「${name}」恢复数据库吗？当前数据将被覆盖，系统会自动创建恢复前安全备份。`)) return
    setBusy(`restore-${name}`)
    try {
      const res = await api.post('/system/backups/restore', { name })
      notifySuccess(res.message || '数据库已恢复，请重启服务使连接生效')
    } catch (err) { notifyError(err, '恢复备份失败') } finally { setBusy('') }
  }

  return (
    <div className="shared-page">
      <div className="page-header page-header-row">
        <div>
          <h2><i className="fa-solid fa-database" style={{ marginRight: 8 }} />数据备份与恢复</h2>
          <p className="page-subtitle">在线创建 SQLite 数据库备份、校验完整性，并在需要时恢复到指定备份版本</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={createBackup} disabled={busy === 'create'}>
          <i className="fa-solid fa-cloud-arrow-up" style={{ marginRight: 6 }} />{busy === 'create' ? '备份中...' : '立即备份'}
        </button>
      </div>

      <div className="card" style={{ padding: 14, marginBottom: 14, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <i className="fa-solid fa-circle-info" style={{ color: 'var(--primary)', marginTop: 2 }} aria-hidden="true" />
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          备份采用 SQLite 在线备份 API，服务运行中即可执行，完成后自动做完整性校验并保留最近 14 份。
          恢复操作会先为当前数据库创建 <code>pre-restore</code> 安全备份，恢复完成后请重启后端服务使数据库连接生效。
        </div>
      </div>

      {verifyResult ? (
        <div className={`alert ${verifyResult.ok ? 'alert-success' : 'alert-error'}`} role="status" style={{ marginBottom: 14 }}>
          <strong>{verifyResult.name}</strong>：{verifyResult.ok ? '完整性校验通过' : `校验失败（${(verifyResult.result || []).join('; ')}）`}
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 10 }} onClick={() => setVerifyResult(null)}>关闭</button>
        </div>
      ) : null}

      {loading ? <LoadingState text="正在加载备份列表..." /> : error ? <ErrorState message={error?.error || error?.message || '加载备份列表失败'} onRetry={reload} /> : (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>备份文件</th>
                  <th>大小</th>
                  <th>创建时间</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {backups.length === 0 ? (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>暂无备份文件，点击右上角“立即备份”创建第一份备份。</td></tr>
                ) : backups.map(item => (
                  <tr key={item.name}>
                    <td><i className="fa-solid fa-file-shield" style={{ color: 'var(--primary)', marginRight: 6 }} aria-hidden="true" /><strong>{item.name}</strong></td>
                    <td>{formatSize(item.size)}</td>
                    <td>{formatTime(item.mtime)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="fs-row-actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => verify(item.name)} disabled={busy === `verify-${item.name}`}>
                          {busy === `verify-${item.name}` ? '校验中...' : '校验'}
                        </button>
                        <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => restore(item.name)} disabled={busy === `restore-${item.name}`}>
                          {busy === `restore-${item.name}` ? '恢复中...' : '恢复'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
