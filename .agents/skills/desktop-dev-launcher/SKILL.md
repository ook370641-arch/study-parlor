---
name: desktop-dev-launcher
description: Use when Windows 用户需要创建或更新“学者夜话（开发）”桌面图标，希望不打开终端直接运行 npm run dev，或桌面启动器缺少配置。
---

# 桌面开发启动器

在仓库根目录执行：

```bash
node .agents/skills/desktop-dev-launcher/scripts/install.cjs
```

脚本会把 `resources/dev-launcher/StudyParlorDev.exe` 复制为桌面的「学者夜话（开发）」，并写入当前仓库与 npm 路径配置。

- 安装后由用户双击 EXE；不要在应用已运行时自动重复启动。
- 更新正在使用的 EXE 前，先请用户关闭应用；若提示文件占用，结束残留的旧启动器后重试。
- 日志位于 `%USERPROFILE%\.studyparlor\dev-launcher\`。