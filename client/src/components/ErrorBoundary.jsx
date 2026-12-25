import { Component } from 'react'

/**
 * 全局错误边界组件
 * 捕获子组件树中的 JavaScript 错误，防止整个应用白屏
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null, errorInfo: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo })
    // 在生产环境中这里可以上报到错误监控服务
    console.error('ErrorBoundary caught an error:', error, errorInfo)
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-subtle)',
          padding: 40,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        }}>
          <div style={{
            background: 'white',
            borderRadius: 16,
            padding: '40px 48px',
            boxShadow: '0 4px 24px rgba(0,0,0,.08)',
            maxWidth: 520,
            width: '100%',
            textAlign: 'center'
          }}>
            <div style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              background: 'var(--danger-soft)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 20px'
            }}>
              <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: 28, color: 'var(--danger)' }} />
            </div>
            <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>
              页面出现了一些问题
            </h2>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24, lineHeight: 1.6 }}>
              抱歉，页面发生了意外错误。您可以尝试刷新页面或返回首页。
            </p>

            {import.meta.env.DEV && this.state.error && (
              <details style={{
                textAlign: 'left',
                background: 'var(--bg-subtle)',
                borderRadius: 8,
                padding: 12,
                marginBottom: 20,
                fontSize: 12,
                fontFamily: 'monospace',
                color: 'var(--text-secondary)'
              }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>
                  开发模式：查看错误详情
                </summary>
                <div style={{ marginBottom: 8 }}>
                  <strong>Error:</strong> {this.state.error.toString()}
                </div>
                {this.state.errorInfo && (
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                    {this.state.errorInfo.componentStack}
                  </div>
                )}
              </details>
            )}

            <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
              <button
                onClick={this.handleReset}
                className="btn btn-secondary"
                style={{ minWidth: 120 }}
              >
                <i className="fa-solid fa-rotate-right" style={{ marginRight: 6 }} />
                重试
              </button>
              <button
                onClick={() => window.location.href = '/'}
                className="btn btn-primary"
                style={{ minWidth: 120 }}
              >
                <i className="fa-solid fa-house" style={{ marginRight: 6 }} />
                返回首页
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
