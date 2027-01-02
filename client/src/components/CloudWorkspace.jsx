import { Link } from 'react-router-dom'
import './CloudWorkspace.css'

/**
 * 云业务模块页壳：只承载当前模块内容与返回导航入口，
 * 不再渲染左侧二级模块菜单。
 */
export default function CloudWorkspace({
  title,
  subtitle,
  icon,
  badges = [],
  active,
  backTo,
  backLabel = '返回导航',
  className = '',
  bare = false,
  children,
}) {
  if (bare) {
    return (
      <div className={`cloud-page fs-page ${className}`.trim()}>
        <main className="cloud-main">
          <div className="cloud-content">{children}</div>
        </main>
      </div>
    )
  }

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
        <div className="cloud-header-side">
          {backTo ? (
            <Link to={backTo} className="cloud-back-link">
              <i className="fa-solid fa-arrow-left" aria-hidden="true" /> {backLabel}
            </Link>
          ) : null}
          {badges.length > 0 ? (
            <div className="fs-header-badges">
              {badges.map((badge, index) => (
                <span className="fs-header-badge" key={`${badge.label}-${index}`}>
                  <i className={badge.icon} aria-hidden="true" /> {badge.label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </header>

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
  )
}
