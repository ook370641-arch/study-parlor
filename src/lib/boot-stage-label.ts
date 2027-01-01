/**
 * 启动阶段展示文案：与主进程广播 rawStage 解耦（主进程在 p=65 就会广播「就绪」）。
 * 未真正完成（p < 99.5）绝不显示「就绪」。与 index.html 原生 splash 的 formatStageLabel 规则保持一致。
 */
export function formatBootStageLabel(p: number, _rawStage?: string): string {
  if (p >= 99.5) return '就绪'
  if (p < 15) return '注册服务'
  if (p < 45) return '探活模型'
  if (p < 75) return '扫描学习库'
  return '初始化状态'
}
