import type { LlmConfig } from '@shared/index'
import type { EchoSettings, EchoReasoningEffort } from '@shared/echo'
import {
  staticCapabilityForModel, normalizeEffortForCapability,
  type EffortWireStyle,
} from '../../../src/lib/echo-model-capabilities'

export function resolveEchoCreds(
  configs: LlmConfig[],
  activeId: string | null | undefined,
  settings: EchoSettings,
  capLookup?: (model: string) => { efforts: EchoReasoningEffort[]; defaultEffort: EchoReasoningEffort | null; style: EffortWireStyle },
): { apiKey: string; baseUrl: string; model: string; reasoningEffort: EchoReasoningEffort | null; supportedEfforts: EchoReasoningEffort[]; effortStyle: EffortWireStyle } {
  if (!configs.length) throw new Error('未找到模型服务配置，请到 设置 → AI 与搜索 添加模型配置')
  const follow = settings.followGlobalModel !== false
  const targetId = follow ? activeId : (settings.llmConfigId || activeId)
  const found = configs.find(c => c.id === targetId) ?? configs.find(c => c.id === activeId) ?? configs[0]
  if (!found) throw new Error('未找到可用的模型配置')
  const model = !follow && settings.model && settings.model.trim() ? settings.model.trim() : found.model
  const cap = capLookup ? capLookup(model) : staticCapabilityForModel(model)
  const reasoningEffort = normalizeEffortForCapability(settings.reasoningEffort, cap)
  return { apiKey: found.apiKey, baseUrl: found.baseUrl, model, reasoningEffort, supportedEfforts: cap.efforts, effortStyle: cap.style }
}

export function makeTestWavBuffer(durationSec = 1.2, freq = 440): Buffer {
  const sampleRate = 16000
  const samples = Math.floor(durationSec * sampleRate)
  const dataSize = samples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 12000)
    buf.writeInt16LE(val, 44 + i * 2)
  }
  return buf
}
