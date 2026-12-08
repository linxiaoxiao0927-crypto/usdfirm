'use client';

import React from 'react';
import { reportMatrixCrash } from '../crash';
import type { DiagnosticLang } from '../diagnostics';

export interface MatrixErrorBoundaryProps {
  children: React.ReactNode;
  lang?: DiagnosticLang;
  fallback?: React.ReactNode | ((error: Error, reset: () => void) => React.ReactNode);
  onError?: (error: Error, info: React.ErrorInfo) => void;
}

interface MatrixErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

const COPY = {
  zh: {
    badge: '界面保护已启动',
    title: '页面渲染遇到意外中断',
    desc: '异常现场已安全加密上报至云端监测中心，您的本地数据不会丢失。请点击下方按钮快速恢复。',
    reload: '重新加载页面',
    retry: '尝试局部恢复',
  },
  en: {
    badge: 'Interface Guard Active',
    title: 'Something went wrong while rendering',
    desc: 'The sanitized crash report has been sent to our cloud monitor. Please reload or retry to recover.',
    reload: 'Reload Page',
    retry: 'Try Again',
  },
} as const;

export class MatrixErrorBoundary extends React.Component<
  MatrixErrorBoundaryProps,
  MatrixErrorBoundaryState
> {
  declare readonly props: Readonly<MatrixErrorBoundaryProps>;
  state: MatrixErrorBoundaryState = { hasError: false, error: null };
  declare setState: <K extends keyof MatrixErrorBoundaryState>(
    state:
      | ((
          prevState: Readonly<MatrixErrorBoundaryState>,
          props: Readonly<MatrixErrorBoundaryProps>,
        ) => Pick<MatrixErrorBoundaryState, K> | MatrixErrorBoundaryState | null)
      | (Pick<MatrixErrorBoundaryState, K> | MatrixErrorBoundaryState | null),
    callback?: () => void,
  ) => void;

  constructor(props: MatrixErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): MatrixErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportMatrixCrash('render', error, {
      severity: 'fatal',
      title: error?.name || 'ReactRenderError',
      componentStack: info?.componentStack || '',
      useBeacon: false,
    });
    if (typeof this.props.onError === 'function') {
      try {
        this.props.onError(error, info);
      } catch {
        // never let secondary callback crash error boundary
      }
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (typeof this.props.fallback === 'function' && this.state.error) {
      return this.props.fallback(this.state.error, this.handleReset);
    }
    if (this.props.fallback && typeof this.props.fallback !== 'function') {
      return this.props.fallback;
    }

    const lang = this.props.lang === 'en' ? 'en' : 'zh';
    const t = COPY[lang];

    return (
      <div
        role="alert"
        data-matrix-telemetry-ui="true"
        style={{
          minHeight: '100dvh',
          backgroundColor: '#000000',
          color: '#F5F5F7',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 16px',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif',
          WebkitTapHighlightColor: 'transparent',
          userSelect: 'none',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            backgroundColor: '#121214',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '20px',
            padding: '24px 20px',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '999px',
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#6EE7B7',
              fontSize: '12px',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              marginBottom: '14px',
            }}
          >
            {t.badge}
          </div>
          <h2
            style={{
              margin: '0 0 8px',
              fontSize: '18px',
              fontWeight: 700,
              lineHeight: 1.35,
              letterSpacing: '-0.01em',
            }}
          >
            {t.title}
          </h2>
          <p
            style={{
              margin: '0 0 20px',
              fontSize: '14px',
              lineHeight: 1.6,
              color: '#A1A1AA',
            }}
          >
            {t.desc}
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'nowrap' }}>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                flex: 1,
                padding: '11px 14px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: '#10B981',
                color: '#000000',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {t.reload}
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                flex: 1,
                padding: '11px 14px',
                borderRadius: '12px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                backgroundColor: '#1C1C1E',
                color: '#F5F5F7',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {t.retry}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
