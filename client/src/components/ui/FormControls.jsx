import { forwardRef, useEffect, useId, useMemo, useRef, useState } from 'react'
import './controls.css'

const cx = (...parts) => parts.filter(Boolean).join(' ')

export function FormField({ label, hint, error, required = false, children, className = '', htmlFor }) {
  const labelNode = label ? (
    <span className="ui-field-label">
      {label}
      {required ? <span className="ui-field-required" aria-hidden="true">*</span> : null}
    </span>
  ) : null
  const body = (
    <>
      {labelNode}
      {children}
      {error ? <span className="ui-field-error" role="alert">{error}</span> : hint ? <span className="ui-field-hint">{hint}</span> : null}
    </>
  )
  if (htmlFor) {
    return (
      <div className={cx('ui-field', className)}>
        {label ? <label className="ui-field-label" htmlFor={htmlFor}>{label}{required ? <span className="ui-field-required" aria-hidden="true">*</span> : null}</label> : null}
        {children}
        {error ? <span className="ui-field-error" role="alert">{error}</span> : hint ? <span className="ui-field-hint">{hint}</span> : null}
      </div>
    )
  }
  return <label className={cx('ui-field', className)}>{body}</label>
}

export const TextInput = forwardRef(function TextInput({ className = '', ...props }, ref) {
  return <input ref={ref} className={cx('ui-control', className)} {...props} />
})

export const NumberInput = forwardRef(function NumberInput({ className = '', prefix, suffix, ...props }, ref) {
  const input = <input ref={ref} type="number" className={cx('ui-control ui-number', className)} {...props} />
  if (!prefix && !suffix) return input
  return (
    <span className="ui-input-affix">
      {prefix ? <span className="ui-input-affix-text">{prefix}</span> : null}
      {input}
      {suffix ? <span className="ui-input-affix-text">{suffix}</span> : null}
    </span>
  )
})

export const TextArea = forwardRef(function TextArea({ className = '', rows = 3, ...props }, ref) {
  return <textarea ref={ref} rows={rows} className={cx('ui-control ui-textarea', className)} {...props} />
})

export const SelectInput = forwardRef(function SelectInput({ className = '', options, placeholder, children, style, selectStyle, ...props }, ref) {
  return (
    <span className="ui-select-wrap" style={style}>
      <select ref={ref} className={cx('ui-control ui-select', className)} style={selectStyle} {...props}>
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options
          ? options.map(opt => {
            const value = typeof opt === 'string' ? opt : opt.value
            const label = typeof opt === 'string' ? opt : opt.label
            return <option key={value} value={value} disabled={typeof opt === 'object' && opt.disabled}>{label}</option>
          })
          : children}
      </select>
      <i className="fa-solid fa-chevron-down ui-select-caret" aria-hidden="true" />
    </span>
  )
})

export function SearchInput({
  value = '',
  onChange,
  onSearch,
  onClear,
  placeholder = '搜索...',
  className = '',
  inputClassName = '',
  style,
  inputStyle,
  disabled = false,
  'aria-label': ariaLabel,
  onKeyDown,
  ...props
}) {
  const clear = () => {
    onChange?.({ target: { value: '' } })
    onClear?.()
  }
  return (
    <div className={cx('ui-search', className)} style={style}>
      <i className="fa-solid fa-magnifying-glass ui-search-icon" aria-hidden="true" />
      <input
        type="search"
        className={cx('ui-control ui-search-input', inputClassName)}
        style={inputStyle}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        onChange={onChange}
        onKeyDown={e => {
          onKeyDown?.(e)
          if (e.defaultPrevented) return
          if (e.key === 'Enter') {
            e.preventDefault()
            onSearch?.(value)
          }
          if (e.key === 'Escape' && value) clear()
        }}
        {...props}
      />
      {value && !disabled ? (
        <button type="button" className="ui-search-clear" onClick={clear} aria-label="清空搜索">
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

export function MasterDataSelect({
  value = '',
  onChange,
  options = [],
  placeholder = '请选择',
  searchPlaceholder = '搜索基础资料...',
  emptyText = '没有匹配的基础资料',
  disabled = false,
  clearable = true,
  loading = false,
  filterable = true,
  id,
  className = '',
  ariaLabel,
  onSearch,
  renderOption,
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef(null)
  const searchRef = useRef(null)
  const listId = useId()

  const normalized = useMemo(() => options.map(opt => {
    if (typeof opt === 'string') return { value: opt, label: opt }
    return {
      ...opt,
      value: String(opt.value ?? ''),
      label: String(opt.label ?? opt.name ?? opt.value ?? ''),
    }
  }), [options])

  const selected = normalized.find(opt => String(opt.value) === String(value))

  const filtered = useMemo(() => {
    if (!filterable || !query.trim()) return normalized
    const q = query.trim().toLowerCase()
    return normalized.filter(opt => [opt.label, opt.code, opt.description, opt.meta].some(v => String(v || '').toLowerCase().includes(q)))
  }, [normalized, query, filterable])

  const enabledIndexes = useMemo(
    () => filtered.map((opt, idx) => (opt.disabled ? -1 : idx)).filter(idx => idx >= 0),
    [filtered]
  )

  const moveActive = (delta) => {
    if (!enabledIndexes.length) return
    const pos = enabledIndexes.indexOf(activeIndex)
    const nextPos = pos === -1
      ? (delta > 0 ? 0 : enabledIndexes.length - 1)
      : Math.min(enabledIndexes.length - 1, Math.max(0, pos + delta))
    setActiveIndex(enabledIndexes[nextPos])
  }

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActiveIndex(0)
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => searchRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [open])

  useEffect(() => {
    if (activeIndex >= filtered.length) setActiveIndex(Math.max(0, filtered.length - 1))
  }, [filtered.length, activeIndex])

  const choose = (opt) => {
    if (opt.disabled) return
    onChange?.(opt.value, opt)
    setOpen(false)
  }

  const clear = (e) => {
    e.stopPropagation()
    onChange?.('', null)
  }

  const onKeyDown = (e) => {
    if (disabled) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setActiveIndex(enabledIndexes[0] ?? 0)
      } else {
        moveActive(1)
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setActiveIndex(enabledIndexes[enabledIndexes.length - 1] ?? 0)
      } else {
        moveActive(-1)
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && filtered[activeIndex] && !filtered[activeIndex].disabled) choose(filtered[activeIndex])
      else if (!open) {
        setOpen(true)
        setActiveIndex(enabledIndexes[0] ?? 0)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={rootRef} className={cx('ui-master', className)}>
      <div className="ui-master-control">
        <button
          type="button"
          id={id}
          className={cx('ui-control ui-master-trigger', open && 'is-open')}
          disabled={disabled}
          onClick={() => setOpen(v => !v)}
          onKeyDown={onKeyDown}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && filtered[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined}
          aria-label={ariaLabel || placeholder}
        >
          <span className={cx('ui-master-value', !selected && 'is-placeholder')}>
            {selected ? (
              <>
                <span className="ui-master-label">{selected.label}</span>
                {selected.code ? <span className="ui-master-code">{selected.code}</span> : null}
              </>
            ) : placeholder}
          </span>
        </button>
        {clearable && selected && !disabled ? (
          <button type="button" className="ui-master-clear" onClick={clear} aria-label="清除选择">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        ) : null}
        <i className="fa-solid fa-chevron-down ui-master-caret" aria-hidden="true" />
      </div>
      {open ? (
        <div className="ui-master-popover">
          {filterable ? (
            <div className="ui-master-search">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
              <input
                ref={searchRef}
                className="ui-control ui-master-search-input"
                value={query}
                placeholder={searchPlaceholder}
                onChange={e => { setQuery(e.target.value); onSearch?.(e.target.value); setActiveIndex(0) }}
                onKeyDown={onKeyDown}
                aria-label={searchPlaceholder}
                aria-activedescendant={open && filtered[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined}
              />
            </div>
          ) : null}
          <div id={listId} className="ui-master-list" role="listbox">
            {loading ? <div className="ui-master-empty">加载中...</div> : filtered.length === 0 ? <div className="ui-master-empty">{emptyText}</div> : filtered.map((opt, idx) => (
              <button
                key={opt.value || idx}
                id={`${listId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={String(opt.value) === String(value)}
                className={cx('ui-master-option', idx === activeIndex && 'is-active', String(opt.value) === String(value) && 'is-selected')}
                disabled={opt.disabled}
                onMouseEnter={() => { if (!opt.disabled) setActiveIndex(idx) }}
                onClick={() => choose(opt)}
              >
                {renderOption ? renderOption(opt) : (
                  <>
                    <span className="ui-master-option-main">
                      <span className="ui-master-option-label">{opt.label}</span>
                      {opt.description ? <span className="ui-master-option-desc">{opt.description}</span> : null}
                    </span>
                    {opt.code ? <span className="ui-master-option-code">{opt.code}</span> : null}
                  </>
                )}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function formatAccept(accept) {
  if (!accept) return ''
  const labels = { webp: 'WebP', jpeg: 'JPEG', jpg: 'JPG', png: 'PNG', pdf: 'PDF' }
  return accept.split(',').map(part => part.trim()).filter(Boolean).map(part => {
    if (part.startsWith('image/')) {
      const ext = part.slice(6).toLowerCase()
      return labels[ext] || ext.toUpperCase()
    }
    if (part === 'application/pdf') return 'PDF'
    if (part.startsWith('.')) {
      const ext = part.slice(1).toLowerCase()
      return labels[ext] || ext.toUpperCase()
    }
    return part
  }).join(' / ')
}

export function AttachmentPanel({
  value,
  onChange,
  onFilesSelected,
  accept,
  multiple = true,
  maxSizeMB = 10,
  maxFiles = 5,
  disabled = false,
  title = '附件',
  hint,
  emptyText = '点击或拖拽文件到此处上传',
  className = '',
  previewAlt = '附件预览',
}) {
  const [internal, setInternal] = useState([])
  const files = value ?? internal
  const inputRef = useRef(null)
  const [error, setError] = useState('')
  const [dragOver, setDragOver] = useState(false)

  const update = (next) => {
    if (value === undefined) setInternal(next)
    onChange?.(next)
  }

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || [])
    if (!incoming.length) return
    setError('')
    const accepted = []
    for (const file of incoming) {
      if (maxSizeMB && file.size > maxSizeMB * 1024 * 1024) {
        setError(`文件「${file.name}」超过 ${maxSizeMB}MB 限制`)
        continue
      }
      accepted.push(file)
    }
    const room = Math.max(0, maxFiles - files.length)
    if (accepted.length > room) setError(`最多上传 ${maxFiles} 个附件`)
    const chosen = accepted.slice(0, room)
    if (!chosen.length) return
    const meta = chosen.map(file => ({
      id: `${file.name}-${file.size}-${file.lastModified || Date.now()}`,
      name: file.name,
      size: file.size,
      type: file.type,
      url: file.type?.startsWith('image/') && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : null,
    }))
    update([...files, ...meta])
    onFilesSelected?.(chosen)
  }

  const remove = (id) => {
    const target = files.find(f => f.id === id)
    if (target?.url && typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(target.url)
    update(files.filter(f => f.id !== id))
  }

  const full = files.length >= maxFiles

  return (
    <div className={cx('ui-attachment', className)}>
      <div className="ui-attachment-head">
        <span className="ui-attachment-title"><i className="fa-solid fa-paperclip" aria-hidden="true" /> {title}</span>
        <span className="ui-attachment-count">{files.length}/{maxFiles}</span>
      </div>
      {hint ? <div className="ui-attachment-hint">{hint}</div> : null}
      <input
        ref={inputRef}
        type="file"
        className="ui-attachment-input"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={e => { addFiles(e.target.files); e.target.value = '' }}
      />
      <button
        type="button"
        className={cx('ui-attachment-drop', dragOver && 'is-dragover')}
        disabled={disabled || full}
        onClick={() => inputRef.current?.click()}
        onDragOver={e => { e.preventDefault(); if (!disabled && !full) setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); if (!disabled && !full) addFiles(e.dataTransfer.files) }}
      >
        <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" />
        <span>{full ? `已达到 ${maxFiles} 个附件上限` : emptyText}</span>
        <small>{accept ? `支持 ${formatAccept(accept)}` : '支持图片、PDF、Office 文档'} · 单个不超过 {maxSizeMB}MB</small>
      </button>
      {error ? <div className="ui-attachment-error" role="alert">{error}</div> : null}
      {files.length > 0 ? (
        <ul className="ui-attachment-list">
          {files.map(file => (
            <li key={file.id} className="ui-attachment-item">
              {file.url && String(file.type || '').startsWith('image/') ? (
                <img className="ui-attachment-thumb" src={file.url} alt={previewAlt} />
              ) : (
                <span className="ui-attachment-icon"><i className="fa-solid fa-file-lines" aria-hidden="true" /></span>
              )}
              <span className="ui-attachment-meta">
                <span className="ui-attachment-name">{file.name}</span>
                <span className="ui-attachment-size">{formatBytes(file.size)}</span>
              </span>
              {!disabled ? (
                <button type="button" className="ui-attachment-remove" onClick={() => remove(file.id)} aria-label={`移除 ${file.name}`}>
                  <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export function Toolbar({ children, className = '' }) {
  return <div className={cx('ui-toolbar', className)}>{children}</div>
}
