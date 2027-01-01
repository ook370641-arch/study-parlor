import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  listPeople, upsertPeople, removePeople, getSpeakerMap, setSpeakerDisplayName,
  formatPeopleForPrompt, buildPeopleTurnContext,
} from '../electron/lib/echo/people-store'
import { clearEchoWorkspaceData } from '../electron/lib/echo/reset-data'

describe('people-store：people.json 人名词表与说话人映射', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-people-store-')) })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('文件不存在或损坏 JSON 时返回空数组/空映射且不抛异常', () => {
    expect(listPeople(lib)).toEqual([])
    expect(getSpeakerMap(lib, 'm1')).toEqual({})
    const dir = path.join(lib, '点亮灯火')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'people.json'), '{broken json', 'utf8')
    expect(listPeople(lib)).toEqual([])
    const prompt = formatPeopleForPrompt(lib, { materialId: 'm1' })
    expect(prompt).toBe('')
  })

  it('upsert 按 trim 后 name 去重合并 aliases（去空白、不含自身）、保留旧 note 并原子写盘', () => {
    upsertPeople(lib, [{ name: ' 方迪 ', aliases: ['邦迪', ' 邦迪 ', '方迪', ''], note: '产品设计师' }], 'onboarding')
    upsertPeople(lib, [{ name: '方迪', aliases: ['方笛'] }], 'rename-gui')
    const people = listPeople(lib)
    expect(people).toHaveLength(1)
    expect(people[0].name).toBe('方迪')
    expect(people[0].aliases).toEqual(['邦迪', '方笛'])
    expect(people[0].note).toBe('产品设计师')
    expect(people[0].source).toBe('rename-gui')

    // 传空 note 不覆盖旧 note
    upsertPeople(lib, [{ name: '方迪', note: '  ' }])
    expect(listPeople(lib)[0].note).toBe('产品设计师')

    // 磁盘 JSON 结构 version=1，顶层只有 version/people/speakerMap
    const raw = JSON.parse(fs.readFileSync(path.join(lib, '点亮灯火', 'people.json'), 'utf8'))
    expect(raw.version).toBe(1)
    expect(Array.isArray(raw.people)).toBe(true)
    expect(raw.speakerMap).toBeTruthy()
  })

  it('alias 撞另一条目 canonical name 时合并为规范条目，不留自相矛盾的双 canonical', () => {
    upsertPeople(lib, [{ name: '方迪', aliases: ['阿迪'], note: '设计' }])
    upsertPeople(lib, [{ name: '邦迪', aliases: ['小邦'], note: '误识名旧条目' }])
    // 把「邦迪」作为「方迪」的别名 upsert：库中已有独立 canonical 条目「邦迪」，必须合并
    const merged = upsertPeople(lib, [{ name: '方迪', aliases: ['邦迪'] }], 'rename-gui')
    expect(merged).toHaveLength(1)
    expect(merged[0].name).toBe('方迪')
    expect(merged[0].aliases).toEqual(expect.arrayContaining(['阿迪', '邦迪', '小邦']))
    expect(merged[0].aliases).not.toContain('方迪')
    expect(merged[0].note).toBe('设计')
    const names = merged.map(p => p.name)
    expect(names).not.toContain('邦迪')
    // 不留其他 canonical 名在某条目 aliases 里
    for (const p of merged) {
      for (const other of merged) if (other !== p) expect(p.aliases || []).not.toContain(other.name)
    }
  })

  it('新 name 已是已有条目 alias 时确定性归并：新 name 提升为 canonical，旧 canonical 收为 alias', () => {
    upsertPeople(lib, [{ name: '洛柯', aliases: ['罗柯'], note: '同事' }])
    const next = upsertPeople(lib, [{ name: '罗柯', note: '确认真名' }])
    expect(next).toHaveLength(1)
    expect(next[0].name).toBe('罗柯')
    expect(next[0].aliases).toContain('洛柯')
    expect(next[0].aliases).not.toContain('罗柯')
    expect(next[0].note).toBe('确认真名')
  })

  it('removePeople：命中 name 删整条目，仅命中 alias 移除对应别名', () => {
    upsertPeople(lib, [{ name: '方迪', aliases: ['邦迪', '阿邦'] }, { name: '李正', aliases: ['小李'] }])
    removePeople(lib, ['邦迪', '李正'])
    const rest = listPeople(lib)
    expect(rest.map(p => p.name)).toEqual(['方迪'])
    expect(rest[0].aliases).toEqual(['阿邦'])
  })

  it('speakerMap 读写、显示名二次改名同步更新旧映射值，且只按 materialId 隔离', () => {
    expect(setSpeakerDisplayName(lib, 'm1', '说话人4', '方迪')['说话人4']).toBe('方迪')
    setSpeakerDisplayName(lib, 'm2', '说话人4', '老板')
    expect(getSpeakerMap(lib, 'm1')['说话人4']).toBe('方迪')
    expect(getSpeakerMap(lib, 'm2')['说话人4']).toBe('老板')
    // 显示名方迪改为李方迪：原映射 value 同步更新
    setSpeakerDisplayName(lib, 'm1', '方迪', '李方迪')
    const m1 = getSpeakerMap(lib, 'm1')
    expect(m1['说话人4']).toBe('李方迪')
    expect(getSpeakerMap(lib, 'm2')['说话人4']).toBe('老板')
    expect(() => setSpeakerDisplayName(lib, 'm1', '  ', '名字')).toThrow()
  })

  it('formatPeopleForPrompt：空词表无映射返回空串；含 <people_glossary>、<speaker_map> 与老板本人指代说明；maxChars 不切断标签', () => {
    expect(formatPeopleForPrompt(lib, { materialId: 'm1' })).toBe('')
    upsertPeople(lib, [{ name: '洛柯', aliases: ['罗柯'], note: '算法组' }])
    setSpeakerDisplayName(lib, 'm1', '说话人4', '我')
    setSpeakerDisplayName(lib, 'm1', '说话人2', '洛柯')
    const prompt = formatPeopleForPrompt(lib, { materialId: 'm1' })
    expect(prompt).toContain('<people_glossary>')
    expect(prompt).toContain('洛柯（易误识为：罗柯）（备注：算法组）')
    expect(prompt).toContain('<speaker_map material_id="m1">')
    expect(prompt).toContain('说话人4 → 老板本人（摘要中自然用「你」指代，无需解释推断依据）')
    expect(prompt).toContain('说话人2 → 洛柯')
    expect(prompt).toContain('仅当前这一条录音内有效')
    // 不传 materialId 时只出 glossary
    expect(formatPeopleForPrompt(lib)).not.toContain('<speaker_map')
    // 无词表但有 speakerMap 时也输出
    const lib2 = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-people-only-map-'))
    try {
      setSpeakerDisplayName(lib2, 'm9', '说话人1', '老板')
      const onlyMap = formatPeopleForPrompt(lib2, { materialId: 'm9' })
      expect(onlyMap).toContain('<speaker_map material_id="m9">')
      expect(onlyMap).not.toContain('<people_glossary>')
    } finally {
      fs.rmSync(lib2, { recursive: true, force: true })
    }
    // 小预算截断：标签仍完整闭合且不超预算
    for (const cap of [40, 60, 90, 130, 200]) {
      const out = formatPeopleForPrompt(lib, { materialId: 'm1', maxChars: cap })
      expect(out.length).toBeLessThanOrEqual(cap)
      if (out.includes('<people_glossary>')) {
        expect(out).toContain('</people_glossary>')
        expect(out.indexOf('</people_glossary>')).toBeLessThan(out.includes('<speaker_map') ? out.indexOf('<speaker_map') : out.length)
      }
      if (out.includes('<speaker_map')) expect(out).toContain('</speaker_map>')
    }
    expect(formatPeopleForPrompt(lib, { materialId: 'm1', maxChars: 10 })).toBe('')
    expect(buildPeopleTurnContext(lib, { materialId: 'm1' })).toMatch(/\n\n$/)
    const emptyLib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-empty-tc-'))
    try { expect(buildPeopleTurnContext(emptyLib)).toBe('') } finally { fs.rmSync(emptyLib, { recursive: true, force: true }) }
  })

  it('reset-data 默认保留 people.json（白名单清理不清 people.json）', () => {
    upsertPeople(lib, [{ name: '方迪', aliases: ['邦迪'] }])
    setSpeakerDisplayName(lib, 'm1', '说话人4', '方迪')
    clearEchoWorkspaceData(lib, { mode: 'all' })
    expect(listPeople(lib)).toHaveLength(1)
    expect(getSpeakerMap(lib, 'm1')['说话人4']).toBe('方迪')
    clearEchoWorkspaceData(lib, { mode: 'analysis-only' })
    expect(listPeople(lib)).toHaveLength(1)
  })
})
