import { useState } from 'react'
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts'
import api from '../utils/api'
import './NLQueryPanel.css'

const QUICK_QUESTIONS = [
  '哪些产品需要补货？',
  '逾期应收有多少？主要欠款客户是谁？',
  '本月销售额和支出情况如何？',
  '销售漏斗转化情况怎么样？',
  '哪些项目存在延期风险？',
  '各部门有多少人？',
]

const CHART_COLORS = ['#4f46e5', '#f59e0b', '#10b981', '#7c3aed']

function formatCell(value, type) {
  if (value === null || value === undefined || value === '') return '-'
  if (type === 'money') {
    const n = Number(value)
    return Number.isFinite(n) ? `¥${n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}` : '-'
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value.toLocaleString('zh-CN') : '-'
  return String(value)
}

function formatTooltipNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'
}

function formatAxis(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(1)}万`
  return String(n)
}

/**
 * 自然语言取数面板：把经营问题映射到白名单查询模板，
 * 返回摘要、表格与图表；不生成自由 SQL，权限与数据范围由后端裁剪。
 */
export default function NLQueryPanel() {
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const ask = async (raw) => {
    const text = String(raw ?? question).trim()
    if (!text || loading) return
    setQuestion(text)
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const res = await api.post('/insights/query', { question: text })
      setResult(res)
    } catch (e) {
      setError(e?.error || e?.message || '查询失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  const renderChart = () => {
    if (!result?.matched || !result.rows?.length || !result.chart) return null
    const { type, xKey, series = [] } = result.chart
    if (type === 'line') {
      return (
        <div className="nlq-chart">
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={result.rows}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={formatAxis} />
              <Tooltip formatter={(v, name) => [`¥${formatTooltipNumber(v)}`, name]} />
              <Legend />
              {series.map((s, i) => (
                <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={2} dot={{ r: 3 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )
    }
    return (
      <div className="nlq-chart">
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={result.rows}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: 'var(--text-muted)' }} interval={0} angle={result.rows.length > 5 ? -18 : 0} textAnchor={result.rows.length > 5 ? 'end' : 'middle'} height={result.rows.length > 5 ? 58 : 30} />
            <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={formatAxis} />
            <Tooltip formatter={(v, name) => [formatTooltipNumber(v), name]} />
            <Legend />
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[6, 6, 0, 0]} maxBarSize={42} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    )
  }

  return (
    <section className="nlq-panel">
      <div className="nlq-head">
        <div>
          <h3><i className="fa-solid fa-comments" /> 自然语言取数</h3>
          <p>用一句话查询经营数据 · 白名单模板 · 按权限与数据范围隔离</p>
        </div>
        <span className="nlq-badge"><i className="fa-solid fa-shield-halved" /> 安全模板</span>
      </div>

      <form className="nlq-form" onSubmit={e => { e.preventDefault(); ask() }}>
        <i className="fa-solid fa-magnifying-glass nlq-form-icon" />
        <input
          className="nlq-input"
          placeholder="例如：哪些产品需要补货？逾期应收有多少？"
          value={question}
          onChange={e => setQuestion(e.target.value)}
          aria-label="自然语言取数问题"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={loading || !question.trim()}>
          {loading ? <span className="btn-spinner" /> : <i className="fa-solid fa-paper-plane" />}
          {loading ? '查询中…' : '查询'}
        </button>
      </form>

      <div className="nlq-quick">
        {QUICK_QUESTIONS.map(q => (
          <button key={q} type="button" className="nlq-chip" onClick={() => ask(q)} disabled={loading}>
            {q}
          </button>
        ))}
      </div>

      {error && <div className="nlq-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</div>}

      {result && !result.matched && (
        <div className="nlq-unmatched">
          <i className="fa-solid fa-lightbulb" />
          <div>
            <strong>没有匹配到查询模板</strong>
            <p>可以试试这些问题：</p>
            <div className="nlq-quick">
              {(result.suggestions || QUICK_QUESTIONS).slice(0, 6).map(q => (
                <button key={q} type="button" className="nlq-chip" onClick={() => ask(q)}>{q}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {result?.matched && (
        <div className="nlq-result">
          <div className="nlq-result-head">
            <span className="nlq-result-title"><i className="fa-solid fa-chart-simple" /> {result.title || '查询结果'}</span>
            <span className="nlq-result-count">{(result.rows || []).length} 条结果</span>
          </div>
          <p className="nlq-summary">{result.summary || '-'}</p>
          {renderChart()}
          {(result.rows || []).length === 0 ? (
            <div className="nlq-unmatched">
              <i className="fa-solid fa-inbox" />
              <div>
                <strong>暂无匹配数据</strong>
                <p>请调整问题或尝试其他查询。</p>
              </div>
            </div>
          ) : (
            <div className="table-wrap nlq-table-wrap">
              <table>
                <thead>
                  <tr>
                    {(result.columns || []).map(col => <th key={col.key}>{col.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {(result.rows || []).map((row, idx) => (
                    <tr key={idx}>
                      {(result.columns || []).map(col => (
                        <td key={col.key} className={col.type === 'money' ? 'nlq-money' : ''}>
                          {formatCell(row[col.key], col.type)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
