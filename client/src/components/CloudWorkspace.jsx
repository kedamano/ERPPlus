import { useMemo } from 'react'
import './CloudWorkspace.css'

/**
 * 云业务工作区壳：左侧分组模块导航 + 右侧内容区。
 * 用于财务云 / 组织发展云 / 核心人力云，替代单页卡片堆叠，支持二级/三级导航与模块级授权。
 */
export default function CloudWorkspace({
  title,
  subtitle,
  icon,
  badges = [],
  modules = [],
  groups = [],
  activeId,
  onSelect,
  navLabel = '模块导航',
  className = '',
  children,
}) {
  const active = useMemo(() => modules.find(m => m.id === activeId) || modules[0], [modules, activeId])
  const grouped = useMemo(() => {
    if (groups.length > 0) {
      return groups.map(group => ({
        ...group,
        items: group.ids.map(id => modules.find(m => m.id === id)).filter(Boolean),
      })).filter(group => group.items.length > 0)
    }
    return [{ id: 'all', label: '全部模块', items: modules }]
  }, [groups, modules])

  return (
    <div className={`cloud-page fs-page ${className}`.trim()}>
      <header className="page-header cloud-header">
        <div className="cloud-header-main">
          <div className="cloud-header-icon"><i className={icon} aria-hidden="true" /></div>
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
        </div>
        {badges.length > 0 ? (
          <div className="fs-header-badges">
            {badges.map((badge, index) => (
              <span className="fs-header-badge" key={`${badge.label}-${index}`}>
                <i className={badge.icon} aria-hidden="true" /> {badge.label}
              </span>
            ))}
          </div>
        ) : null}
      </header>

      <div className="cloud-layout">
        <aside className="cloud-nav" aria-label={navLabel}>
          <div className="cloud-nav-head">
            <span>模块导航</span>
            <span className="cloud-nav-count">{modules.length}</span>
          </div>
          {grouped.length === 0 ? (
            <div className="cloud-nav-empty">
              <i className="fa-solid fa-lock" aria-hidden="true" />
              <span>暂无可访问模块</span>
            </div>
          ) : grouped.map(group => (
            <div className="cloud-nav-group" key={group.id || group.label}>
              <div className="cloud-nav-group-label">{group.label}</div>
              <div className="cloud-nav-items">
                {group.items.map(mod => (
                  <button
                    key={mod.id}
                    type="button"
                    className={`cloud-nav-item ${active?.id === mod.id ? 'active' : ''}`.trim()}
                    aria-pressed={active?.id === mod.id}
                    aria-current={active?.id === mod.id ? 'page' : undefined}
                    onClick={() => onSelect?.(mod.id)}
                  >
                    <span className="cloud-nav-no">{mod.no}</span>
                    <span className="cloud-nav-icon"><i className={mod.icon} aria-hidden="true" /></span>
                    <span className="cloud-nav-text">
                      <span className="cloud-nav-name">{mod.name}</span>
                      <span className="cloud-nav-desc">{mod.desc}</span>
                    </span>
                    <i className="fa-solid fa-chevron-right cloud-nav-arrow" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </aside>

        <main className="cloud-main">
          {active ? (
            <div className="cloud-active-head">
              <div className="cloud-active-title">
                <span className="cloud-active-no">{active.no}</span>
                <div>
                  <h2>{active.name}</h2>
                  <p>{active.desc}</p>
                </div>
              </div>
              <div className="cloud-active-caps">
                {(active.capabilities || []).map(cap => <span className="fs-tag" key={cap}>{cap}</span>)}
              </div>
            </div>
          ) : null}
          <div className="cloud-content">{children}</div>
        </main>
      </div>
    </div>
  )
}
