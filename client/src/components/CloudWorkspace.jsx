import { Link } from 'react-router-dom'
import './CloudWorkspace.css'

/**
 * 云业务模块页壳：只承载当前模块内容与返回导航入口，
 * 不再渲染左侧二级模块菜单，也不在业务页重复云级介绍与能力标签。
 */
export default function CloudWorkspace({
  title,
  subtitle,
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

  const heading = active?.name || title

  return (
    <div className={`cloud-page fs-page ${className}`.trim()}>
      <header className="page-header cloud-header">
        <div className="cloud-header-main">
          <div className="cloud-header-breadcrumb">
            {backTo ? (
              <Link to={backTo} className="cloud-back-link">
                <i className="fa-solid fa-arrow-left" aria-hidden="true" /> {backLabel}
              </Link>
            ) : null}
            {backTo ? <span className="cloud-header-sep" aria-hidden="true">/</span> : null}
            <span className="cloud-header-cloud">{title}</span>
          </div>
          <div className="cloud-header-title-row">
            <h1>{heading}</h1>
            {active?.desc ? <p title={active.desc}>{active.desc}</p> : subtitle ? <p title={subtitle}>{subtitle}</p> : null}
          </div>
        </div>
      </header>

      <main className="cloud-main">
        <div className="cloud-content">{children}</div>
      </main>
    </div>
  )
}
