import { useNavigate } from 'react-router-dom'
import './CloudHub.css'

/**
 * 云业务导航页：只展示当前云下用户有权访问的功能入口，
 * 点击卡片进入独立模块页面，不再使用二级菜单。
 */
export default function CloudHub({
  title,
  subtitle,
  icon,
  badges = [],
  modules = [],
  groups = [],
  basePath,
  className = '',
}) {
  const navigate = useNavigate()
  const grouped = groups.length > 0
    ? groups.map(group => ({
        ...group,
        items: group.ids.map(id => modules.find(m => m.id === id)).filter(Boolean),
      })).filter(group => group.items.length > 0)
    : [{ id: 'all', label: '全部功能', items: modules }]

  return (
    <div className={`cloud-hub-page ${className}`.trim()}>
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

      {modules.length === 0 ? (
        <div className="cloud-hub-empty">
          <i className="fa-solid fa-lock" aria-hidden="true" />
          <h2>暂无可访问功能</h2>
          <p>当前账号还没有该云下的功能权限，请联系管理员授权。</p>
        </div>
      ) : grouped.map(group => (
        <section className="cloud-hub-group" key={group.id || group.label}>
          <div className="cloud-hub-group-head">
            <h2>{group.label}</h2>
            <span className="cloud-hub-group-count">{group.items.length} 个功能</span>
          </div>
          <div className="cloud-hub-grid">
            {group.items.map(mod => (
              <button
                key={mod.id}
                type="button"
                className="cloud-hub-card"
                aria-label={`${mod.name}：${mod.desc}`}
                onClick={() => navigate(`${basePath}/${mod.id}`)}
              >
                <span className="cloud-hub-card-top">
                  <span className="cloud-hub-no">{mod.no}</span>
                  <span className="cloud-hub-icon"><i className={mod.icon} aria-hidden="true" /></span>
                  <i className="fa-solid fa-arrow-right cloud-hub-arrow" aria-hidden="true" />
                </span>
                <span className="cloud-hub-name">{mod.name}</span>
                <span className="cloud-hub-desc">{mod.desc}</span>
                {(mod.capabilities || []).length > 0 ? (
                  <span className="cloud-hub-caps">
                    {(mod.capabilities || []).slice(0, 4).map(cap => (
                      <span key={cap}>{cap}</span>
                    ))}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
