#!/usr/bin/env node
/**
 * Echo（点亮灯火）E2E 一键脚本（隔离构建 + 只跑 Echo specs，不覆盖主工作区 out/，不杀 dev 实例）。
 *
 * 用法：
 *   node scripts/e2e-echo-run.cjs                        # 构建隔离产物并跑全部 Echo E2E
 *   node scripts/e2e-echo-run.cjs --no-build             # 复用已有 .e2e-out 直接跑
 *   node scripts/e2e-echo-run.cjs --real-asr             # 只跑 @real-asr 真 ASR 验收（需 ASR_API_KEY 或已保存 Key）
 *   默认单 worker 串行跑（同一时刻最多 1 套 Electron 树），0 retry；额外参数可透传给 playwright test。
 */
const { spawnSync } = require('node:child_process')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '..')
const outRoot = path.join(repoRoot, '.e2e-out')

const args = process.argv.slice(2)
const realAsr = args.includes('--real-asr')
const noBuild = args.includes('--no-build')
const passthrough = args.filter(a => !['--real-asr', '--no-build', '--'].includes(a))

if (!noBuild) {
  { const r = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'e2e-echo-build.cjs')], { cwd: repoRoot, stdio: 'inherit' }); if (r.status !== 0) process.exit(r.status ?? 1) }
}

const echoSpecs = [
  'e2e/specs/echo-lamp.spec.ts',
  'e2e/specs/echo-session-flow.spec.ts',
  'e2e/specs/echo-chat-composer.spec.ts',
  'e2e/specs/echo-materials-engine.spec.ts',
  'e2e/specs/echo-tools-context.spec.ts',
  'e2e/specs/echo-config-skills.spec.ts',
  'e2e/specs/echo-settings-shell.spec.ts',
]

const env = {
  ...process.env,
  E2E_APP_ENTRY: outRoot,
  // 失败时也生成 HTML 报告文件供事后查看，但不启动 localhost:9323 常驻报告服务器卡住脚本退出。
  PLAYWRIGHT_HTML_OPEN: 'never',
  ...(realAsr ? { ECHO_E2E_REAL_ASR: '1' } : {}),
}

const cliArgs = [
  path.join(repoRoot, 'node_modules', 'playwright', 'cli.js'),
  'test',
  '--config',
  path.join(repoRoot, 'e2e', 'playwright.config.ts'),
  ...(realAsr ? ['e2e/specs/echo-materials-engine.spec.ts', '--grep', '@real-asr', '--retries=0', '--workers=1'] : [...echoSpecs, '--retries=0', '--workers=1', '--timeout=90000', ...passthrough]),
]

// macOS 上用 caffeinate -dims 包裹：防止测试跑几分钟无人操作触发 Idle/Maintenance Sleep 把用例冻结；命令结束自动释放防休眠断言。
const cmd = process.platform === 'darwin' ? 'caffeinate' : process.execPath
const cmdArgs = process.platform === 'darwin' ? ['-dims', process.execPath, ...cliArgs] : cliArgs
const res = spawnSync(cmd, cmdArgs, { cwd: repoRoot, env, stdio: 'inherit' })
process.exit(res.status ?? 1)
