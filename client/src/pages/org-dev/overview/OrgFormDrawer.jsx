import { useEffect, useMemo, useState } from 'react'
import {
  FormField, NumberInput, SelectInput, TextArea, TextInput,
} from '../../../components/ui/FormControls'
import { UNIT_TYPES } from '../shared'
import OrgDrawer from './OrgDrawer'
import { buildTreeIndex, collectDescendants, flattenTree } from './utils'

export default function OrgFormDrawer({
  open,
  mode = 'create',
  unit,
  parentId,
  focusParent = false,
  allowedTypes = [],
  treeRoots = [],
  users = [],
  onClose,
  onSubmit,
}) {
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const treeIndex = useMemo(() => buildTreeIndex(treeRoots), [treeRoots])
  const parent = parentId ? treeIndex.byId.get(parentId) : null

  useEffect(() => {
    if (!open) return
    setError('')
    setSaving(false)
    if (mode === 'edit' && unit) {
      setForm({
        id: unit.id,
        code: unit.code || '',
        name: unit.name || '',
        unit_type: unit.unit_type || 'department',
        parent_id: unit.parent_id || '',
        leader_id: unit.leader_id || '',
        cost_center: unit.cost_center || '',
        description: unit.description || '',
        sort_order: unit.sort_order ?? 0,
      })
      return
    }
    let defaultType = 'department'
    if (parent && ['project', 'team'].includes(parent.unit_type) && allowedTypes.includes(parent.unit_type)) {
      defaultType = parent.unit_type
    } else if (!allowedTypes.includes('department') && allowedTypes.length > 0) {
      defaultType = allowedTypes[0]
    }
    setForm({
      code: '',
      name: '',
      unit_type: defaultType,
      parent_id: parentId || '',
      leader_id: '',
      cost_center: '',
      description: '',
      sort_order: 0,
    })
  }, [open, mode, unit, parentId, parent, allowedTypes])

  const parentOptions = useMemo(() => {
    const excluded = new Set()
    if (mode === 'edit' && unit) {
      excluded.add(unit.id)
      collectDescendants(unit).forEach(node => excluded.add(node.id))
    }
    return flattenTree(treeRoots)
      .filter(({ node }) => !excluded.has(node.id))
      .map(({ node, depth }) => ({
        value: node.id,
        label: `${'　'.repeat(depth)}${node.name} (${node.code})`,
      }))
  }, [treeRoots, mode, unit])

  const typeOptions = useMemo(
    () => allowedTypes.map(type => ({ value: type, label: (UNIT_TYPES[type] || {}).label || type })),
    [allowedTypes]
  )
  const leaderOptions = useMemo(
    () => users.map(user => ({ value: user.id, label: user.full_name || user.username || user.id })),
    [users]
  )

  const update = (key, value) => setForm(prev => ({ ...prev, [key]: value }))

  const submit = async () => {
    if (!form.name?.trim()) {
      setError('请填写组织名称')
      return
    }
    if (mode === 'create' && !form.code?.trim()) {
      setError('请填写组织编码')
      return
    }
    if (!form.unit_type) {
      setError('请选择组织类型')
      return
    }
    setSaving(true)
    setError('')
    try {
      const payload = {
        name: form.name.trim(),
        unit_type: form.unit_type,
        parent_id: form.parent_id || null,
        leader_id: form.leader_id || null,
        cost_center: form.cost_center || null,
        description: form.description || null,
        sort_order: Number(form.sort_order) || 0,
      }
      if (mode === 'create') payload.code = form.code.trim()
      if (mode === 'edit' && unit?.id) payload.id = unit.id
      await onSubmit?.(payload, mode)
    } catch (e) {
      setError(e?.error || e?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const title = mode === 'edit' ? '编辑组织' : '新增组织'
  const subtitle = mode === 'edit'
    ? `${unit?.name || ''} · ${unit?.code || ''}`
    : parent
      ? `上级组织：${parent.name}`
      : '创建顶级组织'

  const footer = (
    <>
      <button type="button" className="btn btn-secondary od-ov-btn" onClick={onClose} disabled={saving}>取消</button>
      <button type="button" className="btn btn-primary od-ov-btn" onClick={submit} disabled={saving}>
        {saving ? <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> : <i className="fa-solid fa-check" aria-hidden="true" />}
        保存
      </button>
    </>
  )

  return (
    <OrgDrawer
      open={open}
      title={title}
      subtitle={subtitle}
      width={560}
      onClose={onClose}
      footer={footer}
    >
      <div className="od-ov-form">
        {error ? <div className="od-ov-form-error" role="alert">{error}</div> : null}
        <div className="od-ov-form-grid">
          <FormField label="组织编码" required htmlFor="od-ov-form-code" hint={mode === 'edit' ? '组织编码创建后不可修改' : undefined}>
            <TextInput
              id="od-ov-form-code"
              value={form.code || ''}
              onChange={e => update('code', e.target.value)}
              placeholder="例如：SH-BRANCH"
              disabled={mode === 'edit'}
              autoFocus={mode === 'create'}
            />
          </FormField>
          <FormField label="组织名称" required htmlFor="od-ov-form-name">
            <TextInput
              id="od-ov-form-name"
              value={form.name || ''}
              onChange={e => update('name', e.target.value)}
              placeholder="例如：上海分公司"
              autoFocus={mode === 'edit'}
            />
          </FormField>
          <FormField label="组织类型" required htmlFor="od-ov-form-type">
            <SelectInput
              id="od-ov-form-type"
              value={form.unit_type || ''}
              onChange={e => update('unit_type', e.target.value)}
              options={typeOptions}
            />
          </FormField>
          <FormField label="上级组织" htmlFor="od-ov-form-parent">
            <SelectInput
              id="od-ov-form-parent"
              value={form.parent_id || ''}
              onChange={e => update('parent_id', e.target.value)}
              placeholder="无（顶级组织）"
              options={parentOptions}
              autoFocus={focusParent}
            />
          </FormField>
          <FormField label="负责人" htmlFor="od-ov-form-leader">
            <SelectInput
              id="od-ov-form-leader"
              value={form.leader_id || ''}
              onChange={e => update('leader_id', e.target.value)}
              placeholder="未指定"
              options={leaderOptions}
            />
          </FormField>
          <FormField label="成本中心" htmlFor="od-ov-form-cost">
            <TextInput
              id="od-ov-form-cost"
              value={form.cost_center || ''}
              onChange={e => update('cost_center', e.target.value)}
              placeholder="例如：CC-SH"
            />
          </FormField>
          <FormField label="排序" htmlFor="od-ov-form-sort">
            <NumberInput
              id="od-ov-form-sort"
              value={form.sort_order ?? 0}
              onChange={e => update('sort_order', e.target.value)}
              min={0}
            />
          </FormField>
          <div className="od-ov-form-full">
            <FormField label="组织描述" htmlFor="od-ov-form-desc">
              <TextArea
                id="od-ov-form-desc"
                value={form.description || ''}
                onChange={e => update('description', e.target.value)}
                rows={3}
                placeholder="补充组织职责或说明"
              />
            </FormField>
          </div>
        </div>
      </div>
    </OrgDrawer>
  )
}
