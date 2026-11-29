# FlashLite

一个轻量的本地 Flash 游戏 / 动画收藏管理器，基于 **Tauri 2** 与 **Ruffle**，把散落在硬盘各处的 `.swf` 整理成可浏览、可搜索、可直接游玩的合集。

> 本项目只开源**工具本身**，不包含任何 SWF 作品，也不包含 Adobe Flash Player。内容需要你自备，详见 [关于内容与版权](#关于内容与版权)。

## 功能

- **合集浏览**：预置 5 个合集（奥比岛、洛克王国、经典中文游戏、经典 MV、经典动画）的元数据结构，支持新建自定义合集。
- **本地播放**：内置 Ruffle（WebAssembly 版），无需安装 Flash，离线直接运行。
- **导入 SWF**：拖拽或选择文件导入，自动解析版本/尺寸/帧率，重复文件可覆盖；导入后可归入任意合集。
- **按哈希下载**：输入 64 位 SHA256，从 [Flash 保存计划](https://flash.zczc.cz) 的主源/备源下载对应存档，并校验哈希。
- **存档管理**：扫描、备份、恢复、删除浏览器侧的 `.sol` 条目，支持导出为 JSON。
- **「博物馆」导览**：按场景顺序浏览洛克王国场景类 SWF（需要对应文件）。
- **可选外部播放器**：检测到用户自备的 `FlashPlayer.exe` 时，可一键用原生播放器打开（兼容 Ruffle 尚未支持的旧作品）。
- **全屏与操作说明**：针对部分老游戏做了画质/性能配置。

## 关于内容与版权

这一点需要说清楚：

1. **仓库不包含任何 SWF 文件。** `frontend/collections/` 下只保留合集与游戏的元数据（名称、简介、分类、文件名等），实际 `.swf` 被 `.gitignore` 排除。你 clone 下来后，预置合集会显示卡片，但点击播放会提示文件缺失，这是预期行为。
2. **获取内容的方式**：自己导入本地收藏的 SWF，或在「导入 → 按 SHA256 下载」中填入哈希，从公共存档站按需拉取。SWF 的版权归原作者所有，请仅在个人收藏、学习研究的范围内使用。
3. **不包含 Adobe Flash Player。** `FlashPlayer.exe` 是 Adobe 已停止支持（EOL）的专有软件，本项目不分发。若你需要它，请自行获取并放到安装目录，程序会自动识别。
4. 预置合集中的游戏名称、简介、来源站点等信息整理自公开网络资料，仅用于检索与展示。

## 下载

Windows 安装包见 [Releases](https://github.com/starrycyq/flashlite/releases/latest)：

- `FlashLite_x.x.x_x64-setup.exe` — NSIS 安装包，当前用户安装，无需管理员
- `FlashLite_x.x.x_x64_zh-CN.msi` — WiX 安装包

安装包未做代码签名，Windows SmartScreen 可能提示，选择「仍要运行」即可。

## 快速开始

### 环境要求

- Windows 10/11（打包目标为 `msi` / `nsis`；Rust 侧保留了 macOS/Linux 分支但未做验证）
- Node.js 18+
- Rust stable
- Visual Studio 2022 Build Tools（勾选「使用 C++ 的桌面开发」）
- WebView2 Runtime（Windows 10/11 通常已自带）

### 开发

```powershell
npm install
npm run dev
```

首次编译 Rust 依赖会比较久，之后增量启动很快。

### 构建安装包

```powershell
npm run build
# 或只打某一种：
npx tauri build --bundles msi
npx tauri build --bundles nsis
```

产物位于 `src-tauri/target/release/bundle/`。

## 可选：使用原生 Flash Player

程序启动时会依次查找以下位置的 `FlashPlayer.exe`：

1. 应用资源目录（安装目录下的 `resources/`）
2. `FlashLite.exe` 所在目录
3. 开发时的 `src-tauri/resources/FlashPlayer.exe`

找到就显示「🖥️ 用 Flash Player 打开」按钮；找不到则隐藏该入口，只用 Ruffle。请自行承担使用该 EOL 软件的风险。

## 数据存放位置

- 导入的 SWF：`%APPDATA%\com.flashlite.desktop\_imports\`（打包后前端目录只读，导入内容统一落到用户数据目录）
- 自定义合集、存档备份条目：WebView2 的 localStorage
- 程序本身不联网，只有在「按 SHA256 下载」时才会请求存档站点

## 目录结构

```
flashlite/
├─ frontend/                # 纯静态前端（HTML/CSS/JS）
│  ├─ index.html
│  ├─ js/app.js             # 主逻辑
│  ├─ js/collections.js     # 合集/配置加载与回退
│  ├─ collections/          # 合集元数据（SWF 不入库）
│  └─ ruffle/               # Ruffle selfhosted 发行包（WASM）
├─ src-tauri/
│  ├─ src/lib.rs            # Tauri 命令：路径校验、SWF 解析、下载等
│  ├─ src/fp_player.rs      # 可选外部播放器检测与启动
│  ├─ tauri.conf.json
│  └─ resources/            # 放置 FlashPlayer.exe 的位置（不入库）
├─ .github/workflows/ci.yml
├─ build.ps1
└─ README.md
```

## 技术实现

- **前端**：原生 JavaScript，无框架；Ruffle 以 selfhosted 方式离线加载。
- **后端**：Tauri 2 + Rust。所有文件操作命令都会校验路径合法性（拒绝 `..`、绝对路径逃逸、非 SWF 签名），下载后强制校验 SHA256。
- **SWF 头解析**：自行解析 `FWS`/`CWS`/`ZWS` 三种签名，支持 zlib 与 LZMA 压缩，提取宽高、帧率、帧数，用于播放器布局。
- **外部播放器**：只做“检测 + 启动”，不内置、不下载。

## 已知限制

- 仅对 Windows 做过打包与运行验证。
- Ruffle 对部分 AVM1/AS2 老作品的兼容性仍不完整，遇到黑屏或报错可尝试外部播放器。
- 「博物馆」模式依赖洛克王国场景文件，未提供内容时不可用。
- 存档管理面向 localStorage 中的 `.sol` 数据条目，不直接改写系统共享对象文件。

## 致谢

- [Ruffle](https://ruffle.rs) — 开源的 Flash 模拟器（MIT / Apache-2.0）
- [Flash 保存计划](https://flash.zczc.cz) — SWF 数字存档与下载源
- [Internet Archive](https://archive.org/details/softwarelibrary_flash)、[Flashpoint](https://bluemaxima.org/flashpoint/)、[Newgrounds](https://www.newgrounds.com) — Flash 文化存档
- 以及所有当年创作这些作品、如今散落各处的闪客与作者

第三方组件的许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 关于 AI 辅助

这个项目在 AI 辅助下完成：需求、功能取舍、验收标准由我确定，AI 参与代码编写、文档整理与问题排查；关键逻辑（路径安全、哈希校验、SWF 解析）都经过实际运行验证。写在这里，是希望交代清楚它是怎么做出来的。

## 许可

[MIT](LICENSE) © 2025-2026 FlashLite contributors

> AI生成
