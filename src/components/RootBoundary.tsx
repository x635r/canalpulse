import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  error: Error | null
}

/**
 * Last-resort boundary at the very root of the tree.
 *
 * The per-surface boundaries only cover the chart and the data rail, so any
 * throw in Header / Rail / Dock / Footer — or in App itself while resolving a
 * bookmarked URL — unmounted the whole tree and left a blank page with only a
 * console message. This keeps a recoverable screen on top instead.
 */
export class RootBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[CanalPulse] root render failed', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="root-fault" role="alert">
        <div className="root-fault__card">
          <span className="root-fault__kicker">CHART SYSTEM FAULT</span>
          <strong className="root-fault__title">海图无法载入</strong>
          <p className="root-fault__message">{error.message || '未捕获的渲染错误'}</p>
          <div className="root-fault__actions">
            <button type="button" onClick={() => window.location.reload()}>
              重新载入
            </button>
            <button
              type="button"
              className="is-secondary"
              onClick={() => {
                // A bad shareable URL is the most likely cause, so offer a
                // recovery that drops the query string instead of reloading it.
                window.location.replace(window.location.pathname)
              }}
            >
              以默认视图打开
            </button>
          </div>
          <em className="root-fault__hint">
            若问题持续，请检查浏览器 WebGL 支持；本页只做态势参考，不可用于航行。
          </em>
        </div>
      </div>
    )
  }
}
