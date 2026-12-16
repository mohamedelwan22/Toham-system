import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { message: string | null };

/**
 * آخر خط دفاع: لو أي شاشة وقعت أثناء الرسم، الصفحة ما تبقاش بيضاء بالكامل
 * من غير أثر. بنمسك الخطأ، بنكتب نصه على الشاشة، وبنعرض طريق رجوع.
 * الشاشة الطبيعية ما بتتغيّرش؛ ده بيظهر بس وقت وقوع خطأ فعلي.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return { message };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // الكونسول هو المكان اللي بنقرا منه السبب لما نوصل لشاشة زي دي.
    console.error('Unhandled render error', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.message === null) return this.props.children;
    return (
      <div className="t-page" role="alert">
        <div className="t-alert">
          <strong>حصل خطأ في الشاشة.</strong>
          <div style={{ marginBlockStart: 8 }}>{this.state.message}</div>
        </div>
        <div className="t-actions">
          <button
            type="button"
            className="t-btn t-btn-primary"
            onClick={() => {
              this.setState({ message: null });
              window.location.reload();
            }}
          >
            إعادة تحميل الصفحة
          </button>
        </div>
      </div>
    );
  }
}
