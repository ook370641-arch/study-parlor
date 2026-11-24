---
status: current
verified: 2026-11-24
---

# 书籍 PDF 原封面设计

## 目标

PDF 书籍使用原件的真实封面，不再依赖 AI 生成内容符号封面；书籍列与书籍笔记共同复用这张封面。Markdown 文档序列没有 PDF，维持现有无封面/生成封面行为。

## 技术验证与选择

2026-11-23 用现有三本 PDF 实测首页渲染：《Decision Analysis for the Professional》《Intercom on Jobs-to-be-Done》《Shape Up》第 1 页均为正确封面。只抽内嵌图片无法覆盖纯文字/矢量封面，因此不采用；固定完整渲染 PDF 第 1 页，不调用模型，不扫描后续页。

## 实现

- 主进程使用现有 `pdfjs-dist` 与其官方支持的 `@napi-rs/canvas` 渲染首页，输出最长边适合列表展示的 `cover.png`。
- `book.json.cover` 记录 `{ file: 'cover.png', sourcePage: 1 }`；渲染失败不阻断导入，也不伪造封面。
- 新 PDF 导入后生成封面；`books:list` 对已有 PDF 书惰性补齐，扫描时只读取书目录内的 `cover.png` 并转为安全 data URL。
- `BookEntry.coverUrl` 传给书籍列。书卡采用左封面缩略图、右书名与章节信息；无封面不保留图片占位，既有排序、展开、导读、重解析与删除交互不变。
- 书籍笔记扫描到对应 PDF 原封面时优先于旧生成封面；已有 PDF 封面的书籍笔记不再显示重新生成入口。

## 验证

- 用无内嵌图片的矢量 PDF fixture 验证首页确实被渲染为非空 PNG。
- 验证封面元数据读写、安全 data URL、旧书回填及失败降级。
- 验证书籍列有图/无图两种状态，以及书籍笔记原封面优先。
- 跑定向 Vitest、`npx electron-vite build`、`npm run docs:check`；不启动第二个 Electron 实例。
