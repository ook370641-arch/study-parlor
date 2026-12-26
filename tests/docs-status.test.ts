import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const script = path.resolve(__dirname, '../scripts/docs-status.cjs')
const dirs: string[] = []

function makeLibRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-status-test-'))
  dirs.push(root)
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true })
  fs.writeFileSync(path.join(root, 'docs', 'README.md'), '# 历史索引（冻结）\n', 'utf8')
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(root, rel)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, content, 'utf8')
  }
  return root
}

function runDocsCheck(root: string, extraArgs: string[] = []) {
  return spawnSync(process.execPath, [script, ...extraArgs], {
    env: { ...process.env, DOCS_STATUS_ROOT: root },
    encoding: 'utf8',
  })
}

afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('docs:check 轻量文档完整性门禁（不再强制全量索引维护）', () => {
  it('在 DOCS_STATUS_ROOT 指定的目录运行，并仍拦截 AGENTS 里的失效文档引用', () => {
    const root = makeLibRoot({ 'AGENTS.md': '参考 `docs/missing-guide.md`\n' })
    const r = runDocsCheck(root)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('E5')
    expect(r.stderr).toContain('docs/missing-guide.md')
  })

  it('新写的 current / planned / 无标记历史文档无需登记到 docs/README.md，也不强制墓碑 frontmatter', () => {
    const root = makeLibRoot({
      'docs/modules/skills/README.md': '---\nstatus: current\nverified: 2026-12-26\n---\n# 模块契约\n',
      'docs/superpowers/specs/2026-12-26-new-design.md': '---\nstatus: planned\n---\n# 新设计（尚未登记索引）\n',
      'docs/superpowers/plans/2026-12-26-new-plan.md': '# 无 frontmatter 历史计划\n',
      'docs/root-loose-note.md': '# 根目录散装草稿（不强制 status）\n',
    })
    const r = runDocsCheck(root)
    expect(r.status).toBe(0)
    expect(r.stdout + r.stderr).not.toMatch(/E4|E6/)
  })

  it('显式声明的 frontmatter 格式与 superseded/removal 指针错误仍会失败', () => {
    const badStatus = runDocsCheck(makeLibRoot({ 'docs/a.md': '---\nstatus: bogus\n---\n' }))
    expect(badStatus.status).toBe(1)
    expect(badStatus.stderr).toContain('E1')

    const noVerified = runDocsCheck(makeLibRoot({ 'docs/a.md': '---\nstatus: current\n---\n' }))
    expect(noVerified.status).toBe(1)
    expect(noVerified.stderr).toContain('E2')

    const brokenSupersede = runDocsCheck(makeLibRoot({
      'docs/a.md': '---\nstatus: superseded\nsuperseded-by: docs/nope.md\n---\n',
    }))
    expect(brokenSupersede.status).toBe(1)
    expect(brokenSupersede.stderr).toContain('E3')
  })
})
