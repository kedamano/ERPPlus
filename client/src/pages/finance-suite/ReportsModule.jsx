import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { normalizeCurrencyList } from '../../utils/currency'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { SelectInput, TextInput } from '../../components/ui/FormControls'

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function ReportsModule() {
  const [period, setPeriod] = useState(currentPeriod())
  const [queryPeriod, setQueryPeriod] = useState(currentPeriod())
  const { values, setParams } = useQueryState({ tab: 'balance', org: '', currency: '' })
  const tab = values.tab
  const orgFilter = values.org || ''
  const currency = values.currency || ''
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [customCode, setCustomCode] = useState('')

  // 组织：本页按所选组织取数（请求级 X-Org-Id 覆盖）；默认跟随顶栏组织切换器
  const orgs = useLoad(() => api.get('/organizations').catch(() => []), [])
  const orgList = Array.isArray(orgs.data) ? orgs.data : []
  // 币种：报表以本位币记账，可选任一已配置币种按汇率折算展示
  const currencies = useLoad(() => api.get('/currencies').then(r => normalizeCurrencyList(r)).catch(() => []), [])
  const currencyList = Array.isArray(currencies.data) ? currencies.data : []
  const baseCurrency = currencyList.find(c => c.is_base)?.code || 'CNY'
  const displayCurrency = currency || baseCurrency

  const reportConfig = (extraParams = {}) => {
    const cfg = { params: { period: queryPeriod, ...(currency ? { currency } : {}), ...extraParams } }
    if (orgFilter) cfg._orgId = orgFilter
    return cfg
  }
  const orgConfig = orgFilter ? { _orgId: orgFilter } : {}

  const summary = useLoad(() => api.get('/finance/reports/summary', reportConfig()), [queryPeriod, currency, orgFilter])
  const balance = useLoad(() => api.get('/finance/reports/balance-sheet', reportConfig()), [queryPeriod, currency, orgFilter])
  const income = useLoad(() => api.get('/finance/reports/income-statement', reportConfig()), [queryPeriod, currency, orgFilter])
  const cash = useLoad(() => api.get('/finance/reports/cash-flow', reportConfig()), [queryPeriod, currency, orgFilter])
  const templates = useLoad(() => api.get('/finance/reports/templates', orgConfig), [orgFilter])

  const customTemplates = useMemo(() => (templates.data || []).filter(t => t.type === 'custom'), [templates.data])
  const activeCode = customCode || customTemplates[0]?.code || ''
  const custom = useLoad(
    () => activeCode ? api.get(`/finance/reports/custom/${activeCode}`, reportConfig()) : Promise.resolve(null),
    [activeCode, queryPeriod, currency, orgFilter]
  )

  const applyPeriod = () => setQueryPeriod(period)
  const s = summary.data || {}

  const bs = balance.data
  const is = income.data
  const cf = cash.data

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="资产总计" value={<Money value={s.total_assets || 0} currency={displayCurrency} />} hint={s.balanced ? '资产负债表平衡' : '资产负债表不平衡'} icon="fa-solid fa-building-columns" />
        <Kpi label="负债合计" value={<Money value={s.total_liabilities || 0} currency={displayCurrency} />} icon="fa-solid fa-file-contract" tone="warning" />
        <Kpi label="所有者权益" value={<Money value={s.total_equity || 0} currency={displayCurrency} />} icon="fa-solid fa-scale-balanced" tone="info" />
        <Kpi label="本期净利润" value={<Money value={s.net_profit || 0} currency={displayCurrency} />} hint={`收入 ${(s.total_revenue || 0).toLocaleString()} · 费用 ${(s.total_expense || 0).toLocaleString()}`} icon="fa-solid fa-chart-line" tone={(s.net_profit || 0) >= 0 ? 'success' : 'danger'} />
      </div>

      <div className="fs-toolbar">
        <Field label="组织">
          <SelectInput value={orgFilter} onChange={e => setParams({ org: e.target.value }, { replace: false })} aria-label="报表组织">
            <option value="">当前账套（顶栏切换）</option>
            {orgList.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectInput>
        </Field>
        <Field label="报表期间">
          <TextInput type="month" value={period} onChange={e => setPeriod(e.target.value)} aria-label="报表期间" />
        </Field>
        <Field label="币种">
          <SelectInput
            value={displayCurrency}
            onChange={e => setParams({ currency: e.target.value === baseCurrency ? '' : e.target.value }, { replace: false })}
            aria-label="报表币种"
          >
            {(currencyList.length ? currencyList : [{ code: baseCurrency, name: baseCurrency }]).map(c => (
              <option key={c.code} value={c.code}>{`${c.code}${c.is_base ? ' 本位币' : ''}`}</option>
            ))}
          </SelectInput>
        </Field>
        <Field label="报表类型">
          <SelectInput value={tab} onChange={e => setTab(e.target.value)} aria-label="报表类型">
            <option value="balance">资产负债表</option>
            <option value="income">利润表</option>
            <option value="cash">现金流量表</option>
            <option value="custom">自定义报表</option>
          </SelectInput>
        </Field>
        <button type="button" className="btn btn-primary" onClick={applyPeriod}><i className="fa-solid fa-magnifying-glass-chart" /> 查询报表</button>
        <button type="button" className="btn btn-secondary" onClick={() => { summary.reload(); balance.reload(); income.reload(); cash.reload(); custom.reload() }} title="刷新报表数据" aria-label="刷新报表数据"><i className="fa-solid fa-rotate-right" /> 刷新报表数据</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'balance', label: '资产负债表', icon: 'fa-solid fa-scale-balanced' },
          { id: 'income', label: '利润表', icon: 'fa-solid fa-chart-line' },
          { id: 'cash', label: '现金流量表', icon: 'fa-solid fa-money-bill-transfer' },
          { id: 'custom', label: '自定义报表', icon: 'fa-solid fa-table-columns' },
        ]}
      />

      {tab === 'balance' ? (
        <Section title="资产负债表" subtitle={`期间 ${bs?.period || queryPeriod} · 币种 ${bs?.currency || displayCurrency}`} actions={<Badge tone={bs?.balanced ? 'success' : 'danger'}>{bs?.balanced ? '借贷平衡' : '不平衡'}</Badge>}>
          {balance.error ? <ErrorBox error={balance.error} onRetry={balance.reload} updatedAt={balance.updatedAt} /> : (
            <div className="fs-report-grid">
              <div>
                <h4 className="fs-report-title">资产</h4>
                <Table
                  loading={balance.loading}
                  rows={bs?.assets || []}
                  empty="暂无资产数据"
                  columns={[
                    { key: 'code', title: '科目', width: 80 },
                    { key: 'name', title: '项目' },
                    { key: 'amount', title: '期末余额', align: 'right', render: r => <Money value={r.amount} currency={displayCurrency} /> },
                  ]}
                />
                <div className="fs-total-row"><span>资产总计</span><strong><Money value={bs?.total_assets || 0} currency={displayCurrency} /></strong></div>
              </div>
              <div>
                <h4 className="fs-report-title">负债和所有者权益</h4>
                <Table
                  rows={[...(bs?.liabilities || []).map(r => ({ ...r, group: '负债' })), ...(bs?.equity || []).map(r => ({ ...r, group: '权益' }))]}
                  empty="暂无负债与权益数据"
                  columns={[
                    { key: 'code', title: '科目', width: 80 },
                    { key: 'name', title: '项目' },
                    { key: 'amount', title: '期末余额', align: 'right', render: r => <Money value={r.amount} currency={displayCurrency} /> },
                  ]}
                />
                <div className="fs-total-row"><span>负债和所有者权益总计</span><strong><Money value={bs?.total_liabilities_equity || 0} currency={displayCurrency} /></strong></div>
              </div>
            </div>
          )}
        </Section>
      ) : null}

      {tab === 'income' ? (
        <Section title="利润表" subtitle={`期间 ${is?.period || queryPeriod} · 币种 ${is?.currency || displayCurrency}`}>
          {income.error ? <ErrorBox error={income.error} onRetry={income.reload} updatedAt={income.updatedAt} /> : (
            <div className="fs-report-grid">
              <div>
                <h4 className="fs-report-title">营业收入</h4>
                <Table
                  loading={income.loading}
                  rows={is?.revenue || []}
                  empty="本期暂无收入发生额"
                  columns={[
                    { key: 'code', title: '科目', width: 80 },
                    { key: 'name', title: '项目' },
                    { key: 'amount', title: '本期金额', align: 'right', render: r => <Money value={r.amount} currency={displayCurrency} /> },
                  ]}
                />
                <div className="fs-total-row"><span>营业收入合计</span><strong><Money value={is?.total_revenue || 0} currency={displayCurrency} /></strong></div>
              </div>
              <div>
                <h4 className="fs-report-title">营业成本与费用</h4>
                <Table
                  rows={is?.expenses || []}
                  empty="本期暂无费用发生额"
                  columns={[
                    { key: 'code', title: '科目', width: 80 },
                    { key: 'name', title: '项目' },
                    { key: 'amount', title: '本期金额', align: 'right', render: r => <Money value={r.amount} currency={displayCurrency} /> },
                  ]}
                />
                <div className="fs-total-row"><span>成本费用合计</span><strong><Money value={is?.total_expense || 0} currency={displayCurrency} /></strong></div>
                <div className="fs-total-row fs-total-strong"><span>净利润</span><strong><Money value={is?.net_profit || 0} currency={displayCurrency} /></strong></div>
              </div>
            </div>
          )}
        </Section>
      ) : null}

      {tab === 'cash' ? (
        <Section title="现金流量表" subtitle={`期间 ${cf?.period || queryPeriod} · 币种 ${cf?.currency || displayCurrency}`}>
          {cash.error ? <ErrorBox error={cash.error} onRetry={cash.reload} updatedAt={cash.updatedAt} /> : (
            <>
              <div className="fs-kpi-grid fs-kpi-grid-3">
                <Kpi label="现金流入" value={<Money value={cf?.receipts || 0} currency={displayCurrency} />} icon="fa-solid fa-arrow-down" tone="success" />
                <Kpi label="现金流出" value={<Money value={cf?.payments || 0} currency={displayCurrency} />} icon="fa-solid fa-arrow-up" tone="danger" />
                <Kpi label="现金净流量" value={<Money value={cf?.net_flow || 0} currency={displayCurrency} />} hint={`期末现金余额 ${(cf?.cash_balance || 0).toLocaleString()}`} icon="fa-solid fa-money-bill-transfer" tone="info" />
              </div>
              <Table
                loading={cash.loading}
                rows={cf?.by_reference || []}
                empty="本期暂无现金收支"
                columns={[
                  { key: 'reference_type', title: '业务来源', render: r => ({ ar_receipt: '应收收款', ap_payment: '应付付款', expense_claim: '费用报销', other: '其他' }[r.reference_type] || r.reference_type) },
                  { key: 'receipt', title: '流入', align: 'right', render: r => <Money value={r.receipt} currency={displayCurrency} /> },
                  { key: 'payment', title: '流出', align: 'right', render: r => <Money value={r.payment} currency={displayCurrency} /> },
                  { key: 'net', title: '净额', align: 'right', render: r => <Money value={r.net} currency={displayCurrency} /> },
                ]}
              />
            </>
          )}
        </Section>
      ) : null}

      {tab === 'custom' ? (
        <Section
          title="自定义报表"
          subtitle={`按科目组合与取数规则生成管理报表 · 币种 ${custom.data?.currency || displayCurrency}`}
          actions={(
            <SelectInput className="fs-inline-select" value={activeCode} onChange={e => setCustomCode(e.target.value)} aria-label="选择报表模板">
              {customTemplates.length === 0 ? <option value="">暂无自定义模板</option> : null}
              {customTemplates.map(t => <option key={t.code} value={t.code}>{t.name}</option>)}
            </SelectInput>
          )}
        >
          {custom.error ? <ErrorBox error={custom.error} onRetry={custom.reload} updatedAt={custom.updatedAt} /> : custom.data ? (
            <>
              <Table
                loading={custom.loading}
                rows={custom.data.lines || []}
                empty="模板未配置取数行"
                columns={[
                  { key: 'label', title: '项目' },
                  { key: 'account_codes', title: '取数科目', render: r => (r.account_codes || []).join('、') },
                  { key: 'amount', title: '金额', align: 'right', render: r => <Money value={r.amount} currency={displayCurrency} /> },
                ]}
              />
              <div className="fs-total-row"><span>合计</span><strong><Money value={custom.data.total || 0} currency={displayCurrency} /></strong></div>
            </>
          ) : <div className="fs-empty"><i className="fa-solid fa-table-columns" /><span>请选择自定义报表模板</span></div>}
        </Section>
      ) : null}
    </div>
  )
}
