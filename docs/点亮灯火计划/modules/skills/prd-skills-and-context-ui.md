---
status: current
verified: 2026-12-26
---

> 拆分来源：原《初期版本PRD与设计稿》。配置页「上下文与提示词 / 技能」规格（由原 PRD §8 原样搬移；现行 Tab 还含团队子 Tab，见模块 README）。原始章节正文逐字保留。

## 8. 第一期「配置」页规格（两个子 Tab，照 Muse Connectors 分组容器）

- 顶部纯文字子 Tab：`技能` | `上下文与提示词`（默认打开 `上下文与提示词` 或记住上次，默认 `技能` 也可以——统一默认 `上下文与提示词`，与 V3 图一致）。

### 8.1 `上下文与提示词` 子 Tab（照 `muse-04` Connectors 结构：组外小标题 + 一个分组圆角白容器 + 容器内行与分隔线）
- 左列（或上下通栏两栏网格，桌面宽屏用左右两栏 `grid-cols-2 gap-8`，栏内都用下面这种分组容器）：
  - **组 1「系统提示词」**：外面一个白底 `12px` 圆角容器（`bg-white/85 border border-black/5`），里面 4 个列表行（行间内缩 1px 细线、每行 padding `12px 16px`）：
    1. 行：`基础角色与整理规则`（右侧灰字 `可编辑 ›`）→ 点击原地展开/收起一个 textarea + `保存` / `恢复默认` 按钮（存 `prompts/base.md`）。
    2. 行：`学习者卷宗（画像、侧写与你的要求）`（右侧灰字 `全局同步 · 只读 ›`）→ 点击原地展开显示当前 `profile_text`、`preferred_topics` 原文，底部放链接 `去 设置 → 卷宗 修改`（跳转并定位到卷宗）。
    3. 行：`技能索引层`（右侧灰字 `自动生成 ›`）→ 点击原地展开只读展示自动生成的技能索引文本。
    4. 行：`安全与数据边界`（右侧灰字 `锁定 ›`）→ 点击展开只读说明。
    - 容器下方放一个轻按钮 `预览组装后的完整 messages`：弹出干净白底弹窗展示干跑组装的 system 全文、messages 条数和估算 token（不调用 API）。
  - **组 2「允许检索的夜航简报」**（右侧灰字 `只读，不回写`）：一个分组容器内 5 行，每行左名称 + 下方一行小灰字目录名，右侧一个干净的开关（`role="switch"`）：学习笔记与主题资料 / 苏格拉底学习报告 / 书籍笔记 / 写作草稿 / Anthropic 博客。持久化在 `settings.json` 的 `disabledDomains`，直接影响 `search_parlor_context` 的可搜范围。
  - **组 3「工具开关」**：一个分组容器内 8 行（可排成内部两列或单列紧凑），每行工具中文名 + mono 小字英文名 + 右侧开关。停用的工具不传给 LLM（`disabledTools` 持久化）。
- 全局设置页（`Settings → 点亮灯火`）保持第 5.1 节三张卡规格不变（系统设置面向配置表单，沿用现有 Settings 卡片样式最统一）。

### 8.2 `技能` 子 Tab（沿用 V3 清爽版，收进一个 Tab 内）
- 左侧 2 列白底圆角技能卡（约 6–8 张内置技能：5 上下文 + 3 整理模板），卡片左上小灰字类型、右上 6px 启用小圆点，标题 + 两行灰字简介。
- 右侧详情白底容器：标题 + 类型 id + 按钮 `编辑` / `去对话里试用`；下方轻量三格关系条（触发方式 → SKILL.md → 用到的工具，由 frontmatter `tools` 自动映射中文名）+ `SKILL.md` 的 Markdown 预览。点「编辑」切源码 textarea 保存（`gray-matter` 校验 frontmatter 的 `name` 与 `tools` 合法后写 `点亮灯火/skills/<id>/SKILL.md`），支持「恢复默认」。
- 内置 8 个技能（手写 `SKILL.md`，代码内置）：上下文 `parlor-notes`（学习笔记与资料）、`parlor-study`（苏格拉底报告）、`parlor-books`（书籍）、`parlor-writing`（写作草稿）、`parlor-anthropic`（Anthropic 博客）；整理模板 `ingest-recording`（录音整理成事件卡）、`expand-inspiration`（灵感扩大纲存 `drafts/`）、`weekly-review`（每周回响草稿存 `drafts/`）。

---

