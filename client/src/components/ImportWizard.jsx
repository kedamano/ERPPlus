import { useState } from 'react'
import api from '../utils/api'
import { AttachmentPanel } from './ui/FormControls'

/**
 * 批量导入向导（弹窗）
 *
 * 两步式：先预览（不落库）→ 再确认写库。
 * 预览结果里的每一行都带行号与错误原因，用户能直接对照 Excel 改。
 *
 * props:
 *   entity  实体键（products / suppliers / customers / employees，与后端 specs 一致）
 *   label   实体中文名，用于标题与按钮文案
 *   onClose 关闭弹窗
 *   onDone  导入成功后回调（一般是刷新列表）
 */
export default function ImportWizard({ entity, label, onClose, onDone }) {
  const [step, setStep] = useState('upload')      // upload | preview | done
  const [file, setFile] = useState(null)
  const [strategy, setStrategy] = useState('skip') // skip | update
  const [preview, setPreview] = useState(null)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [templateLoading, setTemplateLoading] = useState('')
  const [error, setError] = useState('')

  const downloadTemplate = async (format) => {
    if (templateLoading) return
    setError('')
    setTemplateLoading(format)
    try {
      const blob = await api.get(`/import/${entity}/template`, { params: { format }, responseType: 'blob' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${label}导入模板.${format}`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(e?.error || e?.message || '模板下载失败')
    } finally {
      setTemplateLoading('')
    }
  }

  const pickFile = (f) => {
    setFile(f || null)
    setError('')
    setPreview(null)
  }

  /** 上传并解析；不传文件则复用已选的文件（切换重复策略时会重跑） */
  const analyze = async (nextStrategy = strategy) => {
    if (!file) { setError('请先选择要导入的文件'); return }
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      setError('仅支持 .xlsx / .xls / .csv 文件')
      return
    }
    setLoading(true)
    setError('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await api.post(`/import/${entity}/analyze`, fd, { params: { strategy: nextStrategy } })
      setPreview(res)
      setStrategy(nextStrategy)
      setStep('preview')
    } catch (e) {
      setError(e?.error || e?.message || '文件解析失败')
      setPreview(null)
    } finally {
      setLoading(false)
    }
  }

  const runImport = async () => {
    if (!preview) return
    setLoading(true)
    setError('')
    try {
      const res = await api.post(`/import/${entity}/commit`, { rows: preview.rows || [], strategy })
      setResult(res)
      setStep('done')
    } catch (e) {
      setError(e?.error || e?.message || '导入失败')
    } finally {
      setLoading(false)
    }
  }

  const summary = {
    total: preview?.summary?.total ?? preview?.rows?.length ?? 0,
    valid: preview?.summary?.valid ?? 0,
    invalid: preview?.summary?.invalid ?? 0,
    willCreate: preview?.summary?.willCreate ?? 0,
    willUpdate: preview?.summary?.willUpdate ?? 0,
    willSkip: preview?.summary?.willSkip ?? 0,
  }
  const previewColumns = preview?.columns || []
  const previewRows = preview?.rows || []
  const ACTION_BADGE = { create: ['新增', 'badge-success'], update: ['覆盖', 'badge-warning'], skip: ['已存在·跳过', 'badge-secondary'] }

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !loading) onClose() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`批量导入${label}`} style={{ maxWidth: 980, width: '94%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2><i className="fa-solid fa-file-import" style={{ marginRight: 8, color: 'var(--primary)' }} />批量导入{label}</h2>
          <button className="modal-close" onClick={onClose} disabled={loading} aria-label="关闭">×</button>
        </div>

        <div className="modal-body">
          {error && (
            <div role="alert" style={{ padding: '10px 14px', marginBottom: 16, borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13 }}>
              <i className="fa-solid fa-circle-exclamation" style={{ marginRight: 6 }} />{error}
            </div>
          )}

          {step === 'upload' && (
            <>
              <ol style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 16px 18px', lineHeight: 1.9 }}>
                <li>下载模板，按表头填写数据（红色表头为必填列）</li>
                <li>选择填好的文件，系统会先校验并展示预览，<strong>此时不会写入任何数据</strong></li>
                <li>确认预览无误后点击「确认导入」才会真正落库</li>
              </ol>

              <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
                <button className="btn btn-secondary btn-sm" onClick={() => downloadTemplate('xlsx')} disabled={!!templateLoading}>
                  <i className="fa-solid fa-file-excel" style={{ marginRight: 6, color: 'var(--success)' }} />{templateLoading === 'xlsx' ? '下载中…' : '下载 Excel 模板'}
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => downloadTemplate('csv')} disabled={!!templateLoading}>
                  <i className="fa-solid fa-file-csv" style={{ marginRight: 6, color: 'var(--primary)' }} />{templateLoading === 'csv' ? '下载中…' : '下载 CSV 模板'}
                </button>
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label className="form-label">重复数据处理</label>
                <div style={{ display: 'flex', gap: 20, fontSize: 13, marginTop: 6 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input type="radio" name={`strategy-${entity}`} checked={strategy === 'skip'} onChange={() => setStrategy('skip')} />
                    跳过已存在的记录（默认，只新增）
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input type="radio" name={`strategy-${entity}`} checked={strategy === 'update'} onChange={() => setStrategy('update')} />
                    覆盖已存在的记录
                  </label>
                </div>
              </div>

              <AttachmentPanel
                value={file ? [{ id: file.name, name: file.name, size: file.size, type: file.type }] : []}
                onChange={next => { if (!next.length) pickFile(null) }}
                onFilesSelected={files => pickFile(files[0])}
                accept=".xlsx,.xls,.csv"
                multiple={false}
                maxFiles={1}
                maxSizeMB={50}
                title="导入文件"
                hint="支持 .xlsx / .xls / .csv，单次最多 5000 行"
                emptyText="点击或拖拽上传 Excel / CSV 文件"
              />
            </>
          )}

          {step === 'preview' && preview && (
            <>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 14, fontSize: 13 }}>
                <span className="badge badge-info">共 {summary.total} 行</span>
                <span className="badge badge-success">可导入 {summary.valid}</span>
                <span className="badge badge-danger">有错误 {summary.invalid}</span>
                <span className="badge badge-primary">将新增 {summary.willCreate}</span>
                {summary.willUpdate > 0 && <span className="badge badge-warning">将覆盖 {summary.willUpdate}</span>}
                {summary.willSkip > 0 && <span className="badge badge-secondary">将跳过 {summary.willSkip}</span>}
              </div>

              {summary.invalid > 0 && (
                <div style={{ padding: '10px 14px', marginBottom: 12, borderRadius: 8, background: 'var(--warning-soft)', color: 'var(--warning)', fontSize: 13 }}>
                  <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: 6 }} />
                  有 {summary.invalid} 行未通过校验，这些行不会被写入。请在文件中修正后重新上传。
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 10, fontSize: 13 }}>
                <span style={{ color: 'var(--text-muted)' }}>重复策略：</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="radio" checked={strategy === 'skip'} onChange={() => analyze('skip')} disabled={loading} />跳过
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="radio" checked={strategy === 'update'} onChange={() => analyze('update')} disabled={loading} />覆盖
                </label>
                {loading && <span style={{ color: 'var(--text-muted)' }}>重新校验中…</span>}
              </div>

              <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 60 }}>行号</th>
                      <th style={{ width: 110 }}>状态</th>
                      {previewColumns.map(c => <th key={c.key}>{c.label}{c.required ? ' *' : ''}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map(row => {
                      const rowErrors = row.errors || []
                      const bad = rowErrors.length > 0
                      const [badgeText, badgeClass] = bad ? ['错误', 'badge-danger'] : ACTION_BADGE[row.action] || ['—', 'badge-secondary']
                      return (
                        <tr key={row.rowNo} style={bad ? { background: 'var(--danger-soft)' } : undefined}>
                          <td style={{ fontFamily: 'monospace', color: bad ? '#b91c1c' : 'var(--text-muted)' }}>{row.rowNo}</td>
                          <td>
                            <span className={`badge ${badgeClass}`}>{badgeText}</span>
                            {bad && (
                              <div style={{ fontSize: 12, color: 'var(--danger)', marginTop: 4 }}>
                                {rowErrors.map((msg, i) => <div key={i}>· {msg}</div>)}
                              </div>
                            )}
                          </td>
                          {previewColumns.map(c => (
                            <td key={c.key} style={{ fontSize: 13, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.data?.[c.key] ?? ''}
                            </td>
                          ))}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                行号与 Excel 中的行号一致（表头为第 1 行），可直接定位到出错位置。
              </div>
            </>
          )}

          {step === 'done' && result && (
            <div style={{ textAlign: 'center', padding: '20px 0' }}>
              <i className="fa-solid fa-circle-check" style={{ fontSize: 48, color: 'var(--success)' }} />
              <h3 style={{ margin: '16px 0 8px', fontSize: 18 }}>导入完成</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
                新增 {result.created ?? 0} 条 · 更新 {result.updated ?? 0} 条 · 跳过 {result.skipped ?? 0} 条
              </p>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {step === 'upload' && (
            <>
              <button className="btn btn-secondary" onClick={onClose} disabled={loading}>取消</button>
              <button className="btn btn-primary" onClick={() => analyze(strategy)} disabled={loading || !file}>
                {loading ? '解析中…' : '开始预览'}
              </button>
            </>
          )}

          {step === 'preview' && (
            <>
              <button className="btn btn-secondary" onClick={() => { setStep('upload'); setPreview(null) }} disabled={loading}>重新选择</button>
              <button className="btn btn-primary" onClick={runImport} disabled={loading || !summary?.valid}>
                {loading ? '导入中…' : `确认导入 ${summary?.valid || 0} 条`}
              </button>
            </>
          )}

          {step === 'done' && (
            <button className="btn btn-primary" onClick={() => { onDone?.(); onClose() }}>完成</button>
          )}
        </div>
      </div>
    </div>
  )
}
