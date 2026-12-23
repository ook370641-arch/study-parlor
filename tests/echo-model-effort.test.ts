import { describe, expect, it } from 'vitest'
import { staticCapabilityForModel, formatModelButtonLabel } from '@/lib/echo-model-capabilities'
import { buildEchoChatBody } from '@electron/lib/echo/echo-llm'
import { resolveEchoCreds } from '@electron/lib/echo/creds'
import { DEFAULT_ECHO_SETTINGS } from '@electron/lib/echo/storage'
import type { AgentMessage } from '@shared/echo'

const msgs: AgentMessage[] = [{ role: 'user', content: 'hi' }]

describe('按模型能力发送思考强度参数（真实 API 验证过的格式）', () => {
  it('Kimi 系列发 temperature=1 + 顶层 reasoning_effort，档位按模型 supportedEfforts 归一', () => {
    const b1 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.2-flash', reasoningEffort: 'max' }, msgs)
    expect(b1.temperature).toBe(1)
    expect(b1.reasoning_effort).toBe('max')
    expect(b1.thinking).toBeUndefined()

    const b2 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro', reasoningEffort: 'low' }, msgs)
    expect(b2.reasoning_effort).toBe('low')
    expect(b2.thinking).toBeUndefined()

    // 目标模型只支持 high/max 时，传入 low 自动归到默认 high
    const b3 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://x/v1', model: 'custom-two', reasoningEffort: 'low', supportedEfforts: ['high', 'max'], effortStyle: 'kimi-effort' }, msgs)
    expect(b3.reasoning_effort).toBe('high')

    const bAlias = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3.1-pro' }, msgs)
    expect(bAlias.temperature).toBe(1)
    expect(['low', 'high', 'max']).toContain(bAlias.reasoning_effort)
  })

  it('K2.7 Highspeed 固定思考开启不传 reasoning_effort，绝不发 disabled', () => {
    const bHs = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-for-coding-highspeed', reasoningEffort: 'low' }, msgs)
    expect(bHs.thinking).toEqual({ type: 'enabled' })
    expect(bHs.reasoning_effort).toBeUndefined()
    expect(bHs.temperature).toBe(1)
  })

  it('DeepSeek 按 effort.supported_levels 发 thinking.enabled + reasoning_effort 且省略 temperature', () => {
    const bDs = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', reasoningEffort: 'low' }, msgs)
    expect(bDs.thinking).toEqual({ type: 'enabled' })
    expect(bDs.reasoning_effort).toBe('low')
    expect('temperature' in bDs).toBe(false)
  })

  it('resolveEchoCreds 结合模型能力把合法默认档位传给 loop', () => {
    const configs = [{ id: 'c1', apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro' }]
    const r1 = resolveEchoCreds(configs, 'c1', { ...DEFAULT_ECHO_SETTINGS, reasoningEffort: 'low' })
    expect(r1.reasoningEffort).toBe('low')
    const r2 = resolveEchoCreds(configs, 'c1', { ...DEFAULT_ECHO_SETTINGS, model: 'kimi-for-coding', reasoningEffort: 'low' }, () => staticCapabilityForModel('kimi-for-coding'))
    expect(r2.reasoningEffort).toBe('low')
    const r3 = resolveEchoCreds(configs, 'c1', { ...DEFAULT_ECHO_SETTINGS }, () => staticCapabilityForModel('kimi-for-coding-highspeed'))
    expect(r3.reasoningEffort).toBeNull()
  })

  it('按钮标签：支持档位的显示「模型名 + 档位」，不支持档位的只显示模型名', () => {
    expect(formatModelButtonLabel('k3.2-flash', 'high')).toBe('K3.2 Flash High')
    expect(formatModelButtonLabel('k3.1-pro', 'low')).toBe('K3.1 Pro Low')
    expect(formatModelButtonLabel('deepseek-flash', 'low', { id: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash', efforts: ['low', 'high', 'max'], defaultEffort: 'high', thinkingOnly: false, style: 'deepseek-effort' })).toBe('DeepSeek-V4.1-Flash Low')
    expect(formatModelButtonLabel('kimi-for-coding-highspeed', 'low')).toBe('K2.7 Code Highspeed')
  })
})
