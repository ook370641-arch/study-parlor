#!/usr/bin/env node
/**
 * docs-status.cjs — 轻量文档完整性检查（不强制维护 docs/README.md 索引或历史链）
 *
 * 用法:
 *   node scripts/docs-status.cjs            # 错误 → exit 1，警告不影响
 *   node scripts/docs-status.cjs --strict   # 警告也 → exit 1
 *
 * 检查项（只拦真实会误导/断链的问题，不检查“文档有没有登记”）:
 *   E1 显式 frontmatter status 枚举合法（current/planned/removed/superseded/historical）
 *   E2 显式声明 status: current 必须带 verified 日期（且为合法日期）
 *   E3 superseded → superseded-by、removed → removal：若声明该状态则必填且目标文件存在
 *   E5 AGENTS.md 与 .claude/rules/*.md 中引用的 docs/…md 路径必须存在
 *   W2 显式 current 的 verified 超过 180 天未复核（仅警告）
 *
 * 明确不做：不要求新文档加 frontmatter；不要求 current/planned 出现在 docs/README.md；
 * 不要求无标记历史文档进入历史链；不强制为删除功能写墓碑文档。
 */
const fs = require('fs')
const path = require('path')
const matter = require('gray-matter')

const ROOT = path.resolve(process.env.DOCS_STATUS_ROOT || path.join(__dirname, '..'))
const DOCS_DIR = path.join(ROOT, 'docs')
const STATUSES = new Set(['current', 'planned', 'removed', 'superseded', 'historical'])
const STRICT = process.argv.includes('--strict')

const errors = []
const warnings = []
const counts = {}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/')

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue // 跳过隐藏目录（.tmp 草稿等）
    const full = path.join(dir, name)
    if (fs.statSync(full).isDirectory()) walk(full, out)
    else if (name.endsWith('.md')) out.push(full)
  }
  return out
}

const files = walk(DOCS_DIR)
for (const file of files) {
  const relPath = rel(file)
  const { data } = matter(fs.readFileSync(file, 'utf8'))
  const status = data.status

  if (status === undefined) {
    counts['historical(默认)'] = (counts['historical(默认)'] || 0) + 1
    continue
  }
  if (!STATUSES.has(status)) {
    errors.push(`E1 ${relPath}: 非法 status "${status}"`)
    continue
  }
  counts[status] = (counts[status] || 0) + 1

  if (status === 'current') {
    const v = data.verified
    if (!v) {
      errors.push(`E2 ${relPath}: status: current 必须带 verified 日期`)
    } else {
      const dateStr = v instanceof Date ? v.toISOString().slice(0, 10) : String(v)
      const days = (Date.now() - new Date(dateStr).getTime()) / 86400000
      if (Number.isNaN(days)) {
        errors.push(`E2 ${relPath}: verified 不是合法日期 "${dateStr}"`)
      } else if (days > 180) {
        warnings.push(`W2 ${relPath}: verified ${dateStr} 已 ${Math.round(days)} 天未复核（可选参考，不阻断交付）`)
      }
    }
  }

  const pointerField = status === 'superseded' ? 'superseded-by' : status === 'removed' ? 'removal' : null
  if (pointerField) {
    const target = data[pointerField]
    if (!target) {
      errors.push(`E3 ${relPath}: status: ${status} 必须带 ${pointerField}`)
    } else if (!fs.existsSync(path.join(ROOT, String(target)))) {
      errors.push(`E3 ${relPath}: ${pointerField} 目标不存在 "${target}"`)
    }
  }
}

// E5: 只在 Agent 会顺着 AGENTS.md 去读文档时保证链接不断；不检查索引收没收录。
const refFiles = []
const agentsFile = path.join(ROOT, 'AGENTS.md')
if (fs.existsSync(agentsFile)) refFiles.push(agentsFile)
refFiles.push(...walk(path.join(ROOT, '.claude', 'rules')))
for (const refFile of refFiles) {
  const refs = fs.readFileSync(refFile, 'utf8').match(/docs\/[^\s`'"()（）]+\.md/g) || []
  for (const ref of refs) {
    if (!fs.existsSync(path.join(ROOT, ref))) {
      errors.push(`E5 ${rel(refFile)}: 引用的文档不存在 "${ref}"`)
    }
  }
}

const summary = Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ')
console.log(`[docs-status] 扫描 ${files.length} 份 md（仅完整性检查）；状态分布: ${summary || '无标记'}`)

if (errors.length) {
  console.error(`\n[docs-status] ✗ ${errors.length} 个错误`)
  for (const e of errors) console.error('  ' + e)
}
if (warnings.length) {
  console.warn(`\n[docs-status] ⚠ ${warnings.length} 个警告`)
  for (const w of warnings) console.warn('  ' + w)
}
if (!errors.length && !warnings.length) console.log('[docs-status] ✓ 全部通过')

if (errors.length > 0 || (STRICT && warnings.length > 0)) process.exit(1)
