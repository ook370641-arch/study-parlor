/**
 * 思考强度能力与模型发现自动测试脚本（无需 Agent）：
 *   node scripts/verify-echo-model-capabilities.mts              # 离线规则自检 + 对本机已配置 API 只读 GET /models 校验（零对话 token 消耗）
 *   node scripts/verify-echo-model-capabilities.mts --offline    # 只跑离线规则与解析器自检
 *   node scripts/verify-echo-model-capabilities.mts --probe --model k3.2-flash
 *                                                               # 额外发 max_tokens=16 的极小请求，实测指定模型各档位是否被 API 接受（--model 可传多次或逗号分隔）
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseEffortToken, parseModelsPayload, staticCapabilityForModel,
  normalizeEffortForCapability, buildReasoningParams,
} from '../src/lib/echo-model-capabilities.ts'

const args = process.argv.slice(2)
const hasFlag = (f: string) => args.includes(f)
const onlyModels = args.flatMap((a, i) => a === '--model' ? (args[i + 1] || '').split(',') : []).map(s => s.trim()).filter(Boolean)

function runOfflineChecks(): void {
  assert.equal(parseEffortToken('medium'), 'high')
  assert.equal(parseEffortToken('xhigh'), 'max')
  assert.equal(parseEffortToken('minimum'), 'low')
  assert.equal(parseEffortToken('off'), null)

  const k32 = staticCapabilityForModel('k3.2-flash')
  assert.deepEqual(k32.efforts, ['low', 'high', 'max'])
  const hs = staticCapabilityForModel('kimi-for-coding-highspeed')
  assert.deepEqual(hs.efforts, [])
  assert.equal(normalizeEffortForCapability('low', hs), null)

  const bodyKimi = buildReasoningParams('k3.1-pro', 'low')
  assert.deepEqual(bodyKimi, { temperature: 1, reasoning_effort: 'low' })
  const bodyHs = buildReasoningParams('kimi-for-coding-highspeed', 'low')
  assert.equal('reasoning_effort' in bodyHs, false)
  const bodyDs = buildReasoningParams('deepseek-flash', 'low')
  assert.deepEqual(bodyDs, { thinking: { type: 'enabled' }, reasoning_effort: 'low' })
  console.log('✓ 离线规则自检通过（映射、默认值、不可调档模型、请求体 wire 格式）')
}

async function fetchJson(url: string, apiKey: string, method = 'GET', body?: unknown) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 25_000)
  try {
    const r = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'User-Agent': 'claude-code/0.1.0' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: ctl.signal,
    })
    const text = await r.text()
    let json: unknown = null
    try { json = JSON.parse(text) } catch { /* ignore */ }
    return { status: r.status, json, text }
  } finally {
    clearTimeout(timer)
  }
}

async function runLiveChecks(probe: boolean): Promise<void> {
  const stateArg = args.indexOf('--state')
  const statePath = stateArg >= 0 ? args[stateArg + 1] : path.join(os.homedir(), '.studyparlor', 'state.json')
  if (!fs.existsSync(statePath)) {
    console.log(`跳过在线检查：未找到 state.json（${statePath}）`)
    return
  }
  const st = JSON.parse(fs.readFileSync(statePath, 'utf8')) as { llmConfigs?: { id: string; baseUrl: string; apiKey: string; model?: string }[] }
  const configs = st.llmConfigs ?? []
  if (!configs.length) {
    console.log('跳过在线检查：尚未配置模型 API')
    return
  }

  for (const cfg of configs) {
    const base = cfg.baseUrl.replace(/\/+$/, '')
    const res = await fetchJson(`${base}/models`, cfg.apiKey)
    if (res.status !== 200) {
      console.log(`⚠ ${base}/models 返回 HTTP ${res.status}，跳过该配置在线元数据校验`)
      continue
    }
    const rawList = (res.json as { data?: Record<string, unknown>[] })?.data ?? []
    const models = parseModelsPayload(res.json)
    const expectedIds = new Set(rawList.filter(x => x.type === undefined || x.type === 'model').map(x => String(x.id)))
    assert.equal(models.length, expectedIds.size, `解析后模型数应与 API 返回可调用模型数一致（${cfg.baseUrl}）`)

    console.log(`\n== ${base}（共 ${models.length} 个可调用模型）==`)
    for (const m of models) {
      const raw = rawList.find(x => x.id === m.id)
      assert.ok(m.label, `模型 ${m.id} 应有展示名`)
      if (m.efforts.length) assert.ok(m.defaultEffort && m.efforts.includes(m.defaultEffort), `模型 ${m.id} 默认档位必须在支持档位内`)
      else assert.equal(m.defaultEffort, null)

      // 与原始元数据字段逐一比对，确保解析器没有漏读/错读 API 返回的能力
      const te = raw?.think_efforts as { valid_efforts?: string[]; default_effort?: string } | undefined
      if (Array.isArray(te?.valid_efforts)) {
        const normalized = te.valid_efforts.map(parseEffortToken).filter(Boolean)
        assert.deepEqual(m.efforts, ['low', 'high', 'max'].filter(e => normalized.includes(e)), `模型 ${m.id} 的档位应与 API think_efforts 一致`)
      }
      console.log(`  ${m.id.padEnd(28)} 档位=${m.efforts.join('/') || '固定思考(不可调)'}  默认=${m.defaultEffort ?? '-'}`)

      if (probe && (!onlyModels.length || onlyModels.some(p => m.id.includes(p)))) {
        const tiers = m.efforts.length ? m.efforts : [null]
        for (const effort of tiers) {
          const extra = buildReasoningParams(m.id, effort, m.efforts, m.style)
          const r = await fetchJson(`${base}/chat/completions`, cfg.apiKey, 'POST', {
            model: m.id, stream: false, max_tokens: 16, messages: [{ role: 'user', content: 'ping' }], ...extra,
          })
          if (r.status === 200) console.log(`    ✓ effort=${effort ?? '(默认)'} HTTP 200`)
          else if (r.status === 402) console.log(`    ⚠ effort=${effort ?? '(默认)'} 跳过：402 账户余额不足（未进入参数校验）`)
          else throw new Error(`模型 ${m.id} effort=${effort} 实测被拒 HTTP ${r.status}: ${r.text.slice(0, 160)}`)
        }
      }
    }
  }
}

runOfflineChecks()
if (!hasFlag('--offline')) {
  await runLiveChecks(hasFlag('--probe'))
}
