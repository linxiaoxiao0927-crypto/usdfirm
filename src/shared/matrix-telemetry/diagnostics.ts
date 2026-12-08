import type { DiagnosticFinding, TelemetryLiveSnapshot } from './types';

export type DiagnosticLang = 'zh' | 'en';

export function buildLiveDiagnostics(
  metrics: TelemetryLiveSnapshot['metrics'],
  lang: DiagnosticLang = 'zh',
): { healthScore: number; findings: DiagnosticFinding[] } {
  let score = 100;
  const findings: DiagnosticFinding[] = [];
  const isZh = lang === 'zh';

  if (metrics.jsErrors > 0) {
    score -= Math.min(30, metrics.jsErrors * 10);
    findings.push({
      id: 'js-errors',
      severity: 'critical',
      layer: 'L2_UX_PERF',
      title: isZh ? `检测到 ${metrics.jsErrors} 次页面脚本报错` : `${metrics.jsErrors} runtime script error(s) detected`,
      detail: isZh
        ? '用户操作过程中触发了未捕获异常，可能直接导致按钮失效或流程中断。'
        : 'Uncaught runtime errors occurred during user interaction and may break key flows.',
      action: isZh
        ? '优先查看最近事件流中的报错路由，补齐异常兜底与防空校验。'
        : 'Inspect the failing route in the event stream and add defensive guards.',
    });
  }

  if (metrics.rageClicks > 0) {
    score -= Math.min(20, metrics.rageClicks * 6);
    findings.push({
      id: 'rage-clicks',
      severity: 'warning',
      layer: 'L1_MICRO',
      title: isZh ? `捕捉到 ${metrics.rageClicks} 次高频狂点` : `${metrics.rageClicks} rage-click burst(s) captured`,
      detail: isZh
        ? '用户在 1 秒内连续狂点同一位置，说明反馈太慢、按钮卡死或没有即时响应。'
        : 'Rapid repeated clicks on the same target signal slow feedback or unresponsive controls.',
      action: isZh
        ? '为该按钮补齐乐观更新即时反馈（16 毫秒内变态），消除等待卡顿感。'
        : 'Add immediate optimistic UI feedback (<16ms) to eliminate perceived lag.',
    });
  }

  if (metrics.deadClicks > 0) {
    score -= Math.min(12, metrics.deadClicks * 4);
    findings.push({
      id: 'dead-clicks',
      severity: 'warning',
      layer: 'L1_MICRO',
      title: isZh ? `发现 ${metrics.deadClicks} 次无效误点` : `${metrics.deadClicks} dead click(s) detected`,
      detail: isZh
        ? '用户点击了看起来可交互的元素，但界面没有任何变化，存在视觉误导。'
        : 'Users clicked elements that appeared interactive without any visible state change.',
      action: isZh
        ? '检查被点击元素的样式与绑定事件，避免静态标签长得像可点按钮。'
        : 'Audit the clicked element styling or attach the expected interaction handler.',
    });
  }

  if (metrics.formHesitations > 0 || metrics.ctaHesitations > 0) {
    const total = metrics.formHesitations + metrics.ctaHesitations;
    score -= Math.min(10, total * 3);
    findings.push({
      id: 'hesitation',
      severity: 'warning',
      layer: 'L1_MICRO',
      title: isZh
        ? `识别到 ${total} 次转化犹豫信号`
        : `${total} conversion hesitation signal(s) detected`,
      detail: isZh
        ? '用户在输入框反复修改或在主转化按钮上长时间停留未点，存在价格或信任顾虑。'
        : 'Users paused or repeatedly edited inputs near primary conversion actions.',
      action: isZh
        ? '在对应位置补充透明报价说明或一键示例，并用对照实验验证转化提升。'
        : 'Clarify pricing/trust cues near the hesitation point and run an A/B test.',
    });
  }

  if ((metrics.lcpMs !== null && metrics.lcpMs > 2500) || (metrics.inpMs !== null && metrics.inpMs > 200)) {
    score -= 15;
    findings.push({
      id: 'web-vitals',
      severity: 'warning',
      layer: 'L2_UX_PERF',
      title: isZh ? '核心加载或点击响应偏慢' : 'Core loading or interaction latency is elevated',
      detail: isZh
        ? `当前首屏主内容 ${metrics.lcpMs ?? '--'} 毫秒，交互响应 ${metrics.inpMs ?? '--'} 毫秒，超出丝滑标准线。`
        : `LCP is ${metrics.lcpMs ?? '--'}ms and INP is ${metrics.inpMs ?? '--'}ms, above the silky threshold.`,
      action: isZh
        ? '开启首屏资源预加载、压缩大图并排查主线程耗时任务。'
        : 'Preload hero assets, compress media, and trim main-thread blocking work.',
    });
  }

  if (metrics.fpsDrops > 2 || metrics.longTasks > 3) {
    score -= 10;
    findings.push({
      id: 'jank-120hz',
      severity: 'warning',
      layer: 'L2_UX_PERF',
      title: isZh ? '监测到滚动掉帧或主线程卡顿' : 'Scroll frame drops or main-thread jank detected',
      detail: isZh
        ? `累计主线程长任务 ${metrics.longTasks} 次、帧率跌落 ${metrics.fpsDrops} 次，影响 120Hz 原生手感。`
        : `Observed ${metrics.longTasks} long task(s) and ${metrics.fpsDrops} frame-drop burst(s).`,
      action: isZh
        ? '确保拖拽与滚动动画仅驱动合成属性，避免手势过程中触发组件重渲染。'
        : 'Drive scroll/gesture animations via GPU-composited transforms without React re-renders.',
    });
  }

  if (metrics.aiCalls > 0 && metrics.netMarginUsd < 0) {
    score -= 15;
    findings.push({
      id: 'negative-margin',
      severity: 'critical',
      layer: 'L4_UNIT_ECON',
      title: isZh ? 'AI 算力单笔净毛利为负' : 'Negative unit margin on AI skill calls',
      detail: isZh
        ? `当前累计调用 ${metrics.aiCalls} 次，算力成本大于直接收入，存在持续失血风险。`
        : `Across ${metrics.aiCalls} AI call(s), compute cost exceeds attributed revenue.`,
      action: isZh
        ? '收紧提示词长度、启用轻量模型路由或开启高频结果边缘缓存。'
        : 'Trim prompt length, route to lighter models, or cache repeated outputs at the edge.',
    });
  }

  if (findings.length === 0) {
    findings.push({
      id: 'all-healthy',
      severity: 'healthy',
      layer: 'L6_DIAGNOSTIC',
      title: isZh ? '全链路体验与转化状态健康' : 'All 6 telemetry layers are healthy',
      detail: isZh
        ? '未检测到狂点、脚本报错、明显掉帧或算力失血异常，采集管道静默运行中。'
        : 'No rage clicks, runtime errors, severe frame drops, or negative margins observed.',
      action: isZh
        ? '可继续保持静默观测，并在关键入口开启对照实验持续挖潜。'
        : 'Keep passive monitoring active and run targeted A/B experiments on core funnels.',
    });
  }

  return {
    healthScore: Math.max(0, Math.min(100, score)),
    findings,
  };
}
