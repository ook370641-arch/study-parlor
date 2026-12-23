import { describe, expect, it } from 'vitest'
import {
  supportsEchoEffort, defaultEffortForModel, modelDisplayName, formatModelButtonLabel,
  buildCuratedModelChoices, normalizeReasoningEffort,
} from '@/lib/echo-model'
import { buildEchoChatBody } from '@electron/lib/echo/echo-llm'
import { resolveEchoCreds } from '@electron/lib/echo/creds'
import { DEFAULT_ECHO_SETTINGS } from '@electron/lib/echo/storage'
import type { AgentMessage } from '@shared/echo'

const msgs: AgentMessage[] = [{ role: 'user', content: 'hi' }]

describe('Kimi 官方思考程度规则（models.html#effort-mapping）', () => {
  it('三档 low/high/max 仅对官方支持的模型开放', () => {
    for (const m of ['k3.2-flash', 'k3.1-pro', 'k3.1-pro-highspeed', 'k3', 'k3-256k', 'kimi-for-coding', 'kimi-k3.1-pro']) {
      expect(supportsEchoEffort(m)).toBe(true)
    }
    for (const m of ['kimi-for-coding-highspeed', 'deepseek-flash', 'deepseek-chat']) {
      expect(supportsEchoEffort(m)).toBe(false)
    }
  })

  it('默认档位：K3/K3.1/K3.2 默认 high，K2.8 Preview (kimi-for-coding) 默认 max', () => {
    expect(defaultEffortForModel('k3.2-flash')).toBe('high')
    expect(defaultEffortForModel('k3.1-pro')).toBe('high')
    expect(defaultEffortForModel('k3')).toBe('high')
    expect(defaultEffortForModel('kimi-for-coding')).toBe('max')
    expect(normalizeReasoningEffort('bogus', 'k3.1-pro')).toBe('high')
  })

  it('buildEchoChatBody 对官方裸 ID 与旧别名都发送 temperature=1 和合法 reasoning_effort，绝不对 K3.1/K3.2 关思考', () => {
    const b1 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.2-flash', reasoningEffort: 'max' }, msgs)
    expect(b1.temperature).toBe(1)
    expect(b1.reasoning_effort).toBe('max')
    expect(b1.thinking).toBeUndefined()

    const b2 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro', reasoningEffort: 'low' }, msgs)
    expect(b2.temperature).toBe(1)
    expect(b2.reasoning_effort).toBe('low')
    expect(b2.thinking).toBeUndefined()

    const b3 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro', reasoningEffort: 'xhigh' as never }, msgs)
    expect(b3.reasoning_effort).toBe('high')

    const bAlias = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3.1-pro', reasoningEffort: 'high' }, msgs)
    expect(bAlias.temperature).toBe(1)
    expect(bAlias.reasoning_effort).toBe('high')

    const b28 = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-for-coding', reasoningEffort: null }, msgs)
    expect(b28.temperature).toBe(1)
    expect(b28.reasoning_effort).toBe('max')

    const bHs = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-for-coding-highspeed', reasoningEffort: 'low' }, msgs)
    expect(bHs.thinking).toEqual({ type: 'enabled' })
    expect(bHs.reasoning_effort).toBeUndefined()
    expect(bHs.temperature).toBe(1)

    const bDs = buildEchoChatBody({ apiKey: 'k', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', reasoningEffort: 'low' }, msgs)
    expect(bDs.reasoning_effort).toBeUndefined()
  })

  it('resolveEchoCreds 把 Echo 独立思考强度传给 Agent loop 的 creds', () => {
    const configs = [{ id: 'c1', apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro' }]
    const r = resolveEchoCreds(configs, 'c1', { ...DEFAULT_ECHO_SETTINGS, reasoningEffort: 'low' })
    expect(r.reasoningEffort).toBe('low')
  })
})

describe('Codex 式精简模型列表与标签', () => {
  const options = [
    { id: 'c1', label: 'Kimi', model: 'kimi-k3.1-pro', models: ['k3', 'k3-256k', 'k3.1-pro', 'k3.1-pro-highspeed', 'kimi-for-coding', 'kimi-for-coding-highspeed'] },
    { id: 'c2', label: 'DeepSeek', model: 'deepseek-flash', models: ['deepseek-flash', 'deepseek-v4-pro'] },
  ]

  it('只给主力模型与其他服务默认模型：不含下线 k3、高速版或别名重复项', () => {
    const list = buildCuratedModelChoices(options, 'c1', 'kimi-k3.1-pro', null)
    expect(list.map(x => x.model)).toEqual(['k3.2-flash', 'k3.1-pro', 'deepseek-flash'])
    expect(list.map(x => x.label)).toEqual(['K3.2 Flash', 'K3.1 Pro', 'deepseek-flash'])
  })

  it('当前自定义模型不在精简列表时补一行兜底', () => {
    const list = buildCuratedModelChoices(options, 'c1', 'my-custom-model', 'c2')
    expect(list.some(x => x.model === 'my-custom-model')).toBe(true)
  })

  it('标签按 Codex 形式显示「模型名 + 档位」，不支持调档的模型只显示模型名', () => {
    expect(formatModelButtonLabel('k3.2-flash', 'high')).toBe('K3.2 Flash High')
    expect(formatModelButtonLabel('k3.1-pro', 'low')).toBe('K3.1 Pro Low')
    expect(modelDisplayName('k3.1-pro-highspeed')).toBe('K3.1 Pro 高速')
    expect(formatModelButtonLabel('deepseek-flash', 'high')).toBe('deepseek-flash')
  })
})
