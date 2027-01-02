import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { normalizeCurrencyList } from '../../utils/currency'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'
import FieldValue from '../../components/ui/FieldValue'

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const NOTE_STATUS = {
  received: { label: '已收票', tone: 'info' },
  issued: { label: '已开票', tone: 'warning' },
  endorsed: { label: '已背书', tone: 'primary' },
  discounted: { label: '已贴现', tone: 'info' },
  settled: { label: '已结清', tone: 'success' },
  voided: { label: '已作废', tone: 'neutral' },
}

export default function CashModule() {
  const { values, setParams } = useQueryState({ tab: 'accounts' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [saving, setSaving] = useState(false)
  const [accountForm, setAccountForm] = useState({ name: '', type: 'bank', bank_name: '', account_no: '', currency: 'CNY', balance: '' })
  const [txnForm, setTxnForm] = useState({ account_id: '', type: 'receipt', amount: '', currency: 'CNY', txn_date: new Date().toISOString().slice(0, 10), counterparty: '', method: 'bank', notes: '' })
  const [recForm, setRecForm] = useState({ account_id: '', period: currentPeriod(), bank_statement_balance: '', notes: '' })
  const [noteForm, setNoteForm] = useState({ type: 'receipt', account_id: '', amount: '', issue_date: new Date().toISOString().slice(0, 10), due_date: '', drawer: '', payee: '', notes: '' })
  const [accountFilter, setAccountFilter] = useState('')

  const summary = useLoad(() => api.get('/finance/cash/summary'))
  const accounts = useLoad(() => api.get('/finance/cash/accounts'))
  const transactions = useLoad(() => api.get('/finance/cash/transactions', { params: { limit: 50 } }))
  const reconciliations = useLoad(() => api.get('/finance/cash/reconciliations', { params: { limit: 50 } }))
  const notes = useLoad(() => api.get('/finance/cash/notes', { params: { limit: 50 } }))
  const currencies = useLoad(() => api.get('/currencies').then(r => normalizeCurrencyList(r)).catch(() => []))

  const reloadAll = () => { summary.reload(); accounts.reload(); transactions.reload(); reconciliations.reload(); notes.reload() }

  const saveAccount = async () => {
    if (!accountForm.name.trim()) { notifyError(null, '请输入账户名称'); return }
    setSaving(true)
    try {
      await api.post('/finance/cash/accounts', {
        name: accountForm.name.trim(), type: accountForm.type, bank_name: accountForm.bank_name || null,
        account_no: accountForm.account_no || null, currency: accountForm.currency, balance: Number(accountForm.balance) || 0,
      })
      notifySuccess('出纳账户创建成功')
      setModal(null)
      setAccountForm({ name: '', type: 'bank', bank_name: '', account_no: '', currency: 'CNY', balance: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveTxn = async () => {
    if (!txnForm.account_id) { notifyError(null, '请选择出纳账户'); return }
    if (!(Number(txnForm.amount) > 0)) { notifyError(null, '请输入有效的金额'); return }
    setSaving(true)
    try {
      await api.post('/finance/cash/transactions', {
        account_id: txnForm.account_id, type: txnForm.type, amount: Number(txnForm.amount), currency: txnForm.currency,
        txn_date: txnForm.txn_date, counterparty: txnForm.counterparty || null, method: txnForm.method, notes: txnForm.notes || null,
      })
      notifySuccess('现金银行交易登记成功')
      setModal(null)
      setTxnForm({ account_id: '', type: 'receipt', amount: '', currency: 'CNY', txn_date: new Date().toISOString().slice(0, 10), counterparty: '', method: 'bank', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '登记失败') } finally { setSaving(false) }
  }

  const saveRec = async () => {
    if (!recForm.account_id) { notifyError(null, '请选择银行账户'); return }
    setSaving(true)
    try {
      await api.post('/finance/cash/reconciliations', {
        account_id: recForm.account_id, period: recForm.period, bank_statement_balance: Number(recForm.bank_statement_balance) || 0, notes: recForm.notes || null,
      })
      notifySuccess('银行对账单创建成功')
      setModal(null)
      setRecForm({ account_id: '', period: currentPeriod(), bank_statement_balance: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveNote = async () => {
    if (!(Number(noteForm.amount) > 0)) { notifyError(null, '请输入有效的票据金额'); return }
    if (noteForm.issue_date && noteForm.due_date && noteForm.due_date < noteForm.issue_date) { notifyError(null, '到期日不能早于出票日期'); return }
    setSaving(true)
    try {
      await api.post('/finance/cash/notes', {
        type: noteForm.type, account_id: noteForm.account_id || null, amount: Number(noteForm.amount),
        issue_date: noteForm.issue_date, due_date: noteForm.due_date || null, drawer: noteForm.drawer || null,
        payee: noteForm.payee || null, notes: noteForm.notes || null,
      })
      notifySuccess('票据登记成功')
      setModal(null)
      setNoteForm({ type: 'receipt', account_id: '', amount: '', issue_date: new Date().toISOString().slice(0, 10), due_date: '', drawer: '', payee: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '登记失败') } finally { setSaving(false) }
  }

  const confirmRec = async (id) => {
    try {
      await api.post(`/finance/cash/reconciliations/${id}/confirm`)
      notifySuccess('银行对账已确认')
      reloadAll()
    } catch (e) { notifyError(e, '确认失败') }
  }

  const settleNote = async (id) => {
    try {
      await api.post(`/finance/cash/notes/${id}/status`, { status: 'settled' })
      notifySuccess('票据已结清')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const s = summary.data || {}
  const accountList = Array.isArray(accounts.data) ? accounts.data : []
  const currencyList = Array.isArray(currencies.data) ? currencies.data : []
  const txnRows = (transactions.data?.data || []).filter(row => !accountFilter || row.account_id === accountFilter)
  const noteRows = (notes.data?.data || []).filter(row => !accountFilter || row.account_id === accountFilter)

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="资金总余额" value={<Money value={s.total_balance || 0} />} hint={`账户 ${s.accounts_count ?? 0} 个`} icon="fa-solid fa-vault" />
        <Kpi label="库存现金" value={<Money value={s.cash_balance || 0} />} icon="fa-solid fa-money-bill-wave" tone="warning" />
        <Kpi label="银行存款" value={<Money value={s.bank_balance || 0} />} hint={`今日收 ${(s.today_receipts || 0).toLocaleString()} · 付 ${(s.today_payments || 0).toLocaleString()}`} icon="fa-solid fa-building-columns" tone="info" />
        <Kpi label="未结清票据" value={<Money value={s.notes_amount || 0} />} hint={`${s.notes_count ?? 0} 张 · 待对账 ${s.unreconciled_count ?? 0}`} icon="fa-solid fa-file-invoice" tone="success" />
      </div>

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('txn')}><i className="fa-solid fa-plus" /> 登记收支</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('account')}><i className="fa-solid fa-building-columns" /> 新增账户</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('rec')}><i className="fa-solid fa-scale-balanced" /> 银行对账</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('note')}><i className="fa-solid fa-file-invoice" /> 票据登记</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll} title="刷新出纳数据" aria-label="刷新出纳数据"><i className="fa-solid fa-rotate-right" /> 刷新出纳数据</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'accounts', label: '资金账户', icon: 'fa-solid fa-building-columns' },
          { id: 'transactions', label: '收支流水', icon: 'fa-solid fa-money-bill-transfer' },
          { id: 'reconciliations', label: '银行对账', icon: 'fa-solid fa-scale-balanced' },
          { id: 'notes', label: '票据管理', icon: 'fa-solid fa-file-invoice' },
        ]}
      />

      {tab === 'accounts' ? (
        <Section title="资金账户" subtitle="库存现金与银行账户余额实时汇总">
          {accounts.error ? <ErrorBox error={accounts.error} onRetry={accounts.reload} updatedAt={accounts.updatedAt} /> : (
            <div className="fs-account-grid">
              {accountList.map(acc => (
                <article className="fs-account-card" key={acc.id}>
                  <div className="fs-account-head">
                    <div className="fs-account-icon"><i className={acc.type === 'cash' ? 'fa-solid fa-money-bill-wave' : 'fa-solid fa-building-columns'} aria-hidden="true" /></div>
                    <div>
                      <h4>{acc.name}</h4>
                      <span>{acc.bank_name || (acc.type === 'cash' ? '现金账户' : '银行账户')}{acc.account_no ? <> · <FieldValue value={acc.account_no} type="bank" /></> : ''}</span>
                    </div>
                    <Badge tone={acc.status === 'active' ? 'success' : 'neutral'}>{acc.status === 'active' ? '正常' : '停用'}</Badge>
                  </div>
                  <div className="fs-account-balance"><Money value={acc.balance} currency={acc.currency} /></div>
                  <div className="fs-account-meta">{acc.type === 'cash' ? '库存现金' : '银行存款'} · {acc.currency}{acc.updated_at ? ` · 更新于 ${String(acc.updated_at).slice(0, 16)}` : ''}</div>
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setAccountFilter(acc.id); setTab('transactions') }}>查看流水</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setAccountFilter(acc.id); setTab('notes') }}>查看票据</button>
                  </div>
                </article>
              ))}
              {accountList.length === 0 ? <div className="fs-empty"><i className="fa-solid fa-vault" /><span>暂无资金账户</span></div> : null}
            </div>
          )}
        </Section>
      ) : null}

      {tab === 'transactions' ? (
        <Section title="现金银行流水" subtitle={accountFilter ? `当前账户：${accountList.find(a => a.id === accountFilter)?.name || '-'} · 共 ${txnRows.length} 条` : '登记收款、付款并自动更新账户余额'}>
          <div className="fs-toolbar">
            <Field label="账户">
              <SelectInput value={accountFilter} onChange={e => setAccountFilter(e.target.value)} aria-label="按账户筛选流水">
                <option value="">全部账户</option>
                {accountList.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </SelectInput>
            </Field>
          </div>
          {transactions.error ? <ErrorBox error={transactions.error} onRetry={transactions.reload} updatedAt={transactions.updatedAt} /> : (
            <Table
              loading={transactions.loading}
              rows={txnRows}
              empty={accountFilter ? '当前账户暂无收支流水' : '暂无收支流水'}
              columns={[
                { key: 'txn_no', title: '流水号', width: 150 },
                { key: 'txn_date', title: '日期', width: 110 },
                { key: 'account_name', title: '账户', width: 140 },
                { key: 'type', title: '类型', width: 80, render: r => r.type === 'receipt' ? <Badge tone="success">收款</Badge> : <Badge tone="danger">付款</Badge> },
                { key: 'method', title: '方式', width: 80, render: r => r.method === 'bank' ? '银行' : r.method === 'cash' ? '现金' : (r.method || '-') },
                { key: 'counterparty', title: '对方单位' },
                { key: 'amount', title: '金额', align: 'right', render: r => <Money value={r.amount} currency={r.currency} /> },
                { key: 'base_amount', title: '本位币', align: 'right', render: r => <Money value={r.base_amount} /> },
                { key: 'notes', title: '备注' },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'reconciliations' ? (
        <Section title="银行对账" subtitle="核对银行对账单余额与账面余额">
          {reconciliations.error ? <ErrorBox error={reconciliations.error} onRetry={reconciliations.reload} updatedAt={reconciliations.updatedAt} /> : (
            <Table
              loading={reconciliations.loading}
              rows={reconciliations.data?.data || []}
              empty="暂无银行对账记录"
              columns={[
                { key: 'period', title: '期间', width: 90 },
                { key: 'account_name', title: '账户' },
                { key: 'bank_statement_balance', title: '银行对账单余额', align: 'right', render: r => <Money value={r.bank_statement_balance} /> },
                { key: 'book_balance', title: '账面余额', align: 'right', render: r => <Money value={r.book_balance} /> },
                { key: 'difference', title: '差异', align: 'right', render: r => <Money value={r.difference} /> },
                { key: 'status', title: '状态', width: 90, render: r => <Badge tone={r.status === 'confirmed' ? 'success' : 'warning'}>{r.status === 'confirmed' ? '已确认' : '草稿'}</Badge> },
                { key: 'actions', title: '操作', width: 100, render: r => r.status === 'draft' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => confirmRec(r.id)}>确认</button> : <span className="fs-muted">已确认</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'notes' ? (
        <Section title="票据管理" subtitle={accountFilter ? `当前账户：${accountList.find(a => a.id === accountFilter)?.name || '-'} · 共 ${noteRows.length} 张` : '银行承兑汇票、商业承兑汇票的收票、开票与背书'}>
          <div className="fs-toolbar">
            <Field label="账户">
              <SelectInput value={accountFilter} onChange={e => setAccountFilter(e.target.value)} aria-label="按账户筛选票据">
                <option value="">全部账户</option>
                {accountList.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </SelectInput>
            </Field>
          </div>
          {notes.error ? <ErrorBox error={notes.error} onRetry={notes.reload} updatedAt={notes.updatedAt} /> : (
            <Table
              loading={notes.loading}
              rows={noteRows}
              empty={accountFilter ? '当前账户暂无票据' : '暂无票据'}
              columns={[
                { key: 'note_no', title: '票据编号', width: 150 },
                { key: 'type', title: '类型', width: 80, render: r => r.type === 'receipt' ? <Badge tone="info">收票</Badge> : <Badge tone="warning">开票</Badge> },
                { key: 'drawer', title: '出票人' },
                { key: 'payee', title: '收款人' },
                { key: 'amount', title: '金额', align: 'right', render: r => <Money value={r.amount} currency={r.currency} /> },
                { key: 'due_date', title: '到期日', width: 110 },
                { key: 'status', title: '状态', width: 90, render: r => { const st = NOTE_STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 100, render: r => !['settled', 'voided'].includes(r.status) ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => settleNote(r.id)}>结清</button> : <span className="fs-muted">已结束</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'account' ? (
        <Modal
          title="新增出纳账户"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveAccount}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="账户名称 *"><TextInput  value={accountForm.name} onChange={e => setAccountForm({ ...accountForm, name: e.target.value })} placeholder="例如：工商银行基本户" /></Field>
          <Field label="账户类型">
            <SelectInput  value={accountForm.type} onChange={e => setAccountForm({ ...accountForm, type: e.target.value })}>
              <option value="bank">银行存款</option>
              <option value="cash">库存现金</option>
            </SelectInput>
          </Field>
          <Field label="开户银行"><TextInput  value={accountForm.bank_name} onChange={e => setAccountForm({ ...accountForm, bank_name: e.target.value })} /></Field>
          <Field label="银行账号"><TextInput  value={accountForm.account_no} onChange={e => setAccountForm({ ...accountForm, account_no: e.target.value })} /></Field>
          <Field label="币种">
            <SelectInput  value={accountForm.currency} onChange={e => setAccountForm({ ...accountForm, currency: e.target.value })}>
              {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
            </SelectInput>
          </Field>
          <Field label="期初余额"><NumberInput  type="number" value={accountForm.balance} onChange={e => setAccountForm({ ...accountForm, balance: e.target.value })} placeholder="0.00" /></Field>
        </Modal>
      ) : null}

      {modal === 'txn' ? (
        <Modal
          title="登记现金银行收支"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveTxn}>{saving ? '提交中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="出纳账户 *">
              <SelectInput  value={txnForm.account_id} onChange={e => setTxnForm({ ...txnForm, account_id: e.target.value })}>
                <option value="">请选择账户</option>
                {accountList.map(a => <option key={a.id} value={a.id}>{a.name}（{a.balance.toLocaleString()}）</option>)}
              </SelectInput>
            </Field>
            <Field label="收支类型">
              <SelectInput  value={txnForm.type} onChange={e => setTxnForm({ ...txnForm, type: e.target.value })}>
                <option value="receipt">收款</option>
                <option value="payment">付款</option>
              </SelectInput>
            </Field>
            <Field label="金额 *"><NumberInput  type="number" value={txnForm.amount} onChange={e => setTxnForm({ ...txnForm, amount: e.target.value })} placeholder="0.00" /></Field>
            <Field label="币种">
              <SelectInput  value={txnForm.currency} onChange={e => setTxnForm({ ...txnForm, currency: e.target.value })}>
                {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
              </SelectInput>
            </Field>
            <Field label="交易日期"><TextInput  type="date" value={txnForm.txn_date} onChange={e => setTxnForm({ ...txnForm, txn_date: e.target.value })} /></Field>
            <Field label="对方单位"><TextInput  value={txnForm.counterparty} onChange={e => setTxnForm({ ...txnForm, counterparty: e.target.value })} /></Field>
            <Field label="结算方式">
              <SelectInput  value={txnForm.method} onChange={e => setTxnForm({ ...txnForm, method: e.target.value })}>
                <option value="bank">银行转账</option>
                <option value="cash">现金</option>
              </SelectInput>
            </Field>
            <Field label="备注"><TextInput  value={txnForm.notes} onChange={e => setTxnForm({ ...txnForm, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'rec' ? (
        <Modal
          title="新增银行对账"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveRec}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="银行账户 *">
            <SelectInput  value={recForm.account_id} onChange={e => setRecForm({ ...recForm, account_id: e.target.value })}>
              <option value="">请选择账户</option>
              {accountList.filter(a => a.type === 'bank').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="对账期间"><TextInput  type="month" value={recForm.period} onChange={e => setRecForm({ ...recForm, period: e.target.value })} /></Field>
          <Field label="银行对账单余额"><NumberInput  type="number" value={recForm.bank_statement_balance} onChange={e => setRecForm({ ...recForm, bank_statement_balance: e.target.value })} placeholder="0.00" /></Field>
          <Field label="备注"><TextInput  value={recForm.notes} onChange={e => setRecForm({ ...recForm, notes: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'note' ? (
        <Modal
          title="票据登记"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveNote}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="票据类型">
            <SelectInput  value={noteForm.type} onChange={e => setNoteForm({ ...noteForm, type: e.target.value })}>
              <option value="receipt">收票</option>
              <option value="payment">开票</option>
            </SelectInput>
          </Field>
          <Field label="关联账户">
            <SelectInput  value={noteForm.account_id} onChange={e => setNoteForm({ ...noteForm, account_id: e.target.value })}>
              <option value="">不关联账户</option>
              {accountList.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="票据金额 *"><NumberInput  type="number" value={noteForm.amount} onChange={e => setNoteForm({ ...noteForm, amount: e.target.value })} placeholder="0.00" /></Field>
          <Field label="出票日期"><TextInput  type="date" value={noteForm.issue_date} onChange={e => setNoteForm({ ...noteForm, issue_date: e.target.value })} /></Field>
          <Field label="到期日"><TextInput  type="date" value={noteForm.due_date} onChange={e => setNoteForm({ ...noteForm, due_date: e.target.value })} /></Field>
          <Field label="出票人"><TextInput  value={noteForm.drawer} onChange={e => setNoteForm({ ...noteForm, drawer: e.target.value })} /></Field>
          <Field label="收款人"><TextInput  value={noteForm.payee} onChange={e => setNoteForm({ ...noteForm, payee: e.target.value })} /></Field>
          <Field label="备注"><TextInput  value={noteForm.notes} onChange={e => setNoteForm({ ...noteForm, notes: e.target.value })} /></Field>
        </Modal>
      ) : null}
    </div>
  )
}
