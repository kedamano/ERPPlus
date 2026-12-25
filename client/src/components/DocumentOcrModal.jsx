import { useState, useEffect, useRef } from 'react'
import api from '../utils/api'
import Modal from './ui/Modal'
import './DocumentOcrModal.css'

const DOC_TYPES = [
  { key: 'invoice', label: '发票', icon: 'fa-solid fa-file-invoice-dollar' },
  { key: 'purchase_order', label: '采购订单', icon: 'fa-solid fa-cart-shopping' },
  { key: 'sales_order', label: '销售订单', icon: 'fa-solid fa-file-signature' },
  { key: 'receipt', label: '收据', icon: 'fa-solid fa-receipt' },
]
const MAX_SIZE = 8 * 1024 * 1024
const ACCEPT = 'image/png,image/jpeg,image/webp'

/**
 * AI 单据识别弹窗。
 *
 * 上传发票 / 采购单 / 销售单 / 收据图片，由后端 GLM-4V 抽取字段，
 * 用户在这里核对、修改后点击「应用到表单」，再在业务表单中确认保存。
 * 识别结果不会自动落库。
 */
export default function DocumentOcrModal({ open, onClose, defaultDocType = 'invoice', onApply }) {
  const [status, setStatus] = useState(null)
  const [docType, setDocType] = useState(defaultDocType)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const inputRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setDocType(defaultDocType)
    setFile(null)
    setPreview('')
    setResult(null)
    setError('')
    setLoading(false)
    setDragging(false)
    api.get('/ocr/status').then(setStatus).catch(() => setStatus({ configured: false }))
  }, [open, defaultDocType])

  const pickFile = (f) => {
    setError('')
    setResult(null)
    if (!f) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
      setError('仅支持 PNG / JPEG / WebP 格式的图片')
      return
    }
    if (f.size > MAX_SIZE) {
      setError('图片大小不能超过 8MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setFile({ name: f.name, size: f.size, dataUrl: reader.result })
      setPreview(reader.result)
    }
    reader.onerror = () => setError('读取图片失败，请重试')
    reader.readAsDataURL(f)
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer?.files?.[0]
    if (f) pickFile(f)
  }

  const recognize = async () => {
    if (!file) { setError('请先选择单据图片'); return }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const res = await api.post('/ocr/extract', { image: file.dataUrl, docType })
      setResult(res)
    } catch (e) {
      setError(e?.error || e?.message || '识别失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  const updateField = (key, value) => setResult(r => ({ ...r, [key]: value }))
  const updateItem = (idx, key, value) => setResult(r => ({
    ...r,
    items: (r.items || []).map((it, i) => (i === idx ? { ...it, [key]: value } : it)),
  }))

  const apply = () => {
    if (!result) return
    onApply?.(result)
    onClose?.()
  }

  const configured = status?.configured !== false
  const confidencePct = result ? Math.round((Number(result.confidence) || 0) * 100) : 0

  return (
    <Modal
      open={open}
      title="AI 单据识别"
      size={760}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>取消</button>
          {result ? (
            <button type="button" className="btn btn-primary" onClick={apply}>
              <i className="fa-solid fa-check" /> 应用到表单
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={recognize} disabled={!file || loading || !configured}>
              {loading ? <><i className="fa-solid fa-spinner fa-spin" /> 识别中...</> : <><i className="fa-solid fa-wand-magic-sparkles" /> 开始识别</>}
            </button>
          )}
        </>
      )}
    >
      {status && !status.configured && (
        <div className="alert alert-warning ocr-alert">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>未配置 GLM_API_KEY，单据识别暂不可用；你仍可关闭弹窗后手动填写表单。</span>
        </div>
      )}

      <div className="ocr-type-row" role="tablist" aria-label="单据类型">
        {DOC_TYPES.map(t => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={docType === t.key}
            className={`ocr-type ${docType === t.key ? 'active' : ''}`}
            onClick={() => { setDocType(t.key); setResult(null); setError('') }}
          >
            <i className={t.icon} />{t.label}
          </button>
        ))}
      </div>

      <div
        className={`ocr-dropzone ${dragging ? 'dragging' : ''} ${preview ? 'has-preview' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="ocr-file-input"
          onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = '' }}
        />
        {preview ? (
          <div className="ocr-preview-wrap">
            <img src={preview} alt="单据预览" className="ocr-preview-img" />
            <div className="ocr-file-meta">
              <span className="ocr-file-name"><i className="fa-solid fa-image" /> {file?.name}</span>
              <span className="ocr-file-size">{Math.max(1, Math.round((file?.size || 0) / 1024))} KB · 点击更换图片</span>
            </div>
          </div>
        ) : (
          <div className="ocr-dropzone-empty">
            <div className="ocr-dropzone-icon"><i className="fa-solid fa-cloud-arrow-up" /></div>
            <div className="ocr-dropzone-title">点击或拖拽上传单据图片</div>
            <div className="ocr-dropzone-hint">支持 PNG / JPEG / WebP，最大 {status?.maxSizeMB || 8}MB；图片仅用于本次识别，不落盘</div>
          </div>
        )}
      </div>

      {error && (
        <div className="alert alert-error ocr-alert" role="alert">
          <i className="fa-solid fa-circle-exclamation" />
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="ocr-loading">
          <div className="spinner" />
          <span>AI 正在识别单据字段，请稍候…</span>
        </div>
      )}

      {result && (
        <div className="ocr-result">
          <div className="ocr-result-head">
            <div>
              <div className="ocr-result-title"><i className="fa-solid fa-circle-check" /> 识别结果</div>
              <div className="ocr-result-sub">
                {result.docTypeLabel || result.docType} · {result.model || 'GLM-4V'} · 请核对后应用到表单
              </div>
            </div>
            <span className={`ocr-confidence ${confidencePct >= 85 ? 'high' : confidencePct >= 65 ? 'mid' : 'low'}`}>
              置信度 {confidencePct}%
            </span>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-doc-no">单据号</label>
              <input id="ocr-doc-no" className="form-control" value={result.documentNo || ''} onChange={e => updateField('documentNo', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-counterparty">对方单位</label>
              <input id="ocr-counterparty" className="form-control" value={result.counterparty || ''} onChange={e => updateField('counterparty', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-date">单据日期</label>
              <input id="ocr-date" className="form-control" type="date" value={result.date || ''} onChange={e => updateField('date', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-due">到期 / 交付日</label>
              <input id="ocr-due" className="form-control" type="date" value={result.dueDate || ''} onChange={e => updateField('dueDate', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-amount">不含税金额</label>
              <input id="ocr-amount" className="form-control" type="number" step="0.01" value={result.amount ?? 0} onChange={e => updateField('amount', Number(e.target.value))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-tax">税额</label>
              <input id="ocr-tax" className="form-control" type="number" step="0.01" value={result.tax ?? 0} onChange={e => updateField('tax', Number(e.target.value))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-total">含税合计</label>
              <input id="ocr-total" className="form-control" type="number" step="0.01" value={result.total ?? 0} onChange={e => updateField('total', Number(e.target.value))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ocr-notes">备注</label>
              <input id="ocr-notes" className="form-control" value={result.notes || ''} onChange={e => updateField('notes', e.target.value)} />
            </div>
          </div>

          {result.items?.length > 0 && (
            <div className="ocr-items">
              <div className="ocr-items-title">识别明细（{result.items.length} 项）</div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>名称</th><th style={{ width: 90 }}>数量</th><th style={{ width: 120 }}>单价</th><th style={{ width: 110 }}>小计</th></tr>
                  </thead>
                  <tbody>
                    {result.items.map((item, idx) => (
                      <tr key={idx}>
                        <td><input className="form-control" value={item.name || ''} onChange={e => updateItem(idx, 'name', e.target.value)} /></td>
                        <td><input className="form-control" type="number" min="0" value={item.quantity ?? 0} onChange={e => updateItem(idx, 'quantity', Number(e.target.value))} /></td>
                        <td><input className="form-control" type="number" min="0" step="0.01" value={item.unitPrice ?? 0} onChange={e => updateItem(idx, 'unitPrice', Number(e.target.value))} /></td>
                        <td className="ocr-item-amount">¥{((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
