# 本地离线语音识别模型（SenseVoice INT8 · 随安装包分发）

- **对用户完全免费、离线可用、无需 API Key**：运行时通过 `sherpa-onnx-node`（Apache-2.0 原生扩展）在用户本机 CPU 上推理，音频不上传任何云端。
- **大文件不进 Git 历史**：`model.int8.onnx`（约 228MB）、`silero_vad.onnx`（约 630KB）与 `tokens.txt` 在 `.gitignore` 中忽略，由 `node scripts/prepare-local-asr.cjs` 按本目录 `MODEL_MANIFEST.json` 中的固定 **SHA-256** 下载/校验到本目录。
- **开箱即用**：`npm run build` / `npm run package` 会通过 `prebuild` / `prepackage` 自动执行 `prepare-local-asr.cjs`；`electron-builder.yml` 的 `extraResources` 把本目录原样打进安装包 `resources/models/local-asr/`。开发模式若要立即本地转写，先手动运行一次 `node scripts/prepare-local-asr.cjs`（本仓库开发机若已在 `~/.studyparlor/models/sense-voice-int8` 下载过，可直接拷贝过来免重下）。
- **许可证与署名（重要合规要求）**：模型权重遵循 `licenses/FunASR-MODEL_LICENSE.txt`（《FunASR 模型开源协议 v1.1》，§2.2 要求注明作者与出处并保留模型名称 SenseVoice），本目录 `licenses/` 内的全部许可文本会随 `extraResources` 一并打进安装包，UI 本地模式卡片中也展示模型名称与作者出处。
- Windows 本地 m4a/mp3 解码用的 **LGPL 版 ffmpeg** 由 `prepare-local-asr.cjs` 在 Windows 上自动准备到 `resources/asr-bin/win-x64/`（不含 nonfree 组件，并附 `LICENSE-LGPL.txt`）；macOS 使用系统自带 `/usr/bin/afconvert`，无需额外二进制。
