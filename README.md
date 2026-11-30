# FlashLite

一个轻量的本地 Flash 游戏 / 动画收藏管理器，基于 **Tauri 2** 与 **Ruffle**，把散落在硬盘各处的 `.swf` 整理成可浏览、可搜索、可直接游玩的合集。

> 本项目只开源**工具本身**，不包含任何 SWF 作品，也不包含 Adobe Flash Player。内容需要你自备，详见 [关于内容与版权](#关于内容与版权)。

## 功能

- **合集管理**：新建、重命名、删除合集；支持导入/导出合集清单（JSON），用于批量恢复、迁移，或由脚本生成。
- **本地播放**：内置 Ruffle（WebAssembly 版），无需安装 Flash，离线直接运行。
- **导入 SWF**：拖拽或选择文件导入，自动解析版本/尺寸/帧率，重复文件可覆盖；导入后可归入任意合集。
- **按哈希下载**：输入 64 位 SHA256，从 [Flash 保存计划](https://flash.zczc.cz) 的分片 CDN 下载对应存档，并校验哈希。
- **存档管理**：扫描、备份、恢复、删除浏览器侧的 `.sol` 条目，支持导出为 JSON。
- **场景导览（实验）**：在 `app-config.json` 的 `museum` 中配置场景后，可按顺序播放场景类 SWF；默认不启用。
- **可选外部播放器**：检测到用户自备的 `FlashPlayer.exe` 时，可一键用原生播放器打开（兼容 Ruffle 尚未支持的旧作品）。
- **全屏与操作说明**：针对部分老游戏做了画质/性能配置。

## 关于内容与版权

这一点需要说清楚：

1. **仓库不包含任何 SWF 文件，也不内置任何具体作品合集。** 开源版首次打开是空状态引导；`frontend/collections/` 下只有配置文件，实际 `.swf` 被 `.gitignore` 排除。
2. **获取内容的方式**：自己导入本地收藏的 SWF，或在「导入 → 按 SHA256 下载」中填入哈希，从公共存档站按需拉取。SWF 的版权归原作者所有，请仅在个人收藏、学习研究的范围内使用。
3. **不包含 Adobe Flash Player。** `FlashPlayer.exe` 是 Adobe 已停止支持（EOL）的专有软件，本项目不分发。若你需要它，请自行获取并放到安装目录，程序会自动识别。
4. [`examples/collections.example.json`](examples/collections.example.json) 是合集清单的**格式示例**，只有元数据、不含文件，也不会随安装包展示。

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

首次启动是空状态引导：导入 SWF、按哈希下载，或导入一份合集清单。

首次编译 Rust 依赖会比较久，之后增量启动很快。

### 构建安装包

```powershell
npm run build
# 或只打某一种：
npx tauri build --bundles msi
npx tauri build --bundles nsis
```

产物位于 `src-tauri/target/release/bundle/`。

## 合集清单（JSON）

清单只包含元数据，不含 SWF 文件，适合备份、迁移，或由脚本 / agent 批量生成。

```json
{
  "collections": [
    {
      "name": "我的收藏",
      "description": "可选",
      "icon": "📁",
      "color": "#6c5ce7",
      "games": [
        { "name": "游戏名", "file": "game.swf", "sha256": "可选，64 位十六进制" }
      ]
    }
  ]
}
```

- `file` 会被归一为 `_imports/文件名`；把同名 SWF 导入后即可播放。
- 只给 `sha256`、不给 `file` 时，会按 `<哈希前 16 位>.swf` 生成条目，与「按 SHA256 下载」的落盘文件名一致。
- 导入入口：首页「导入合集清单」，或「+ 导入 → 合集清单」；导出入口在同一面板，导出当前全部自定义合集。
- 格式示例见 [`examples/collections.example.json`](examples/collections.example.json)，仅示例、不含文件。

## CLI 与 agent 集成

仓库附带两个 Node 工具（**不随安装包分发**，给开发者和 agent 用）：

- `cli/flashlite-cli.mjs`：扫描目录、导入 SWF、按哈希下载、合并清单
- `mcp/server.mjs`：MCP（stdio）服务器，暴露同一组能力

```powershell
node cli/flashlite-cli.mjs doctor
node cli/flashlite-cli.mjs scan D:\flash --collection "我的收藏" --copy --out manifest.json
node cli/flashlite-cli.mjs import a.swf b.swf --collection "我的收藏" --out manifest.json
node cli/flashlite-cli.mjs download <sha256> --out manifest.json
node cli/flashlite-cli.mjs merge m1.json m2.json --out merged.json
```

生成的清单在 GUI「+ 导入 → 合集清单」导入即可；`import` / `scan --copy` / `download` 会同时把文件写入 `_imports`，导入后能直接播放。

MCP 配置示例（Claude Desktop、TeleAgent 等）：

```json
{
  "mcpServers": {
    "flashlite": {
      "command": "node",
      "args": ["E:/path/to/flashlite/mcp/server.mjs"]
    }
  }
}
```

可用工具：`get_paths`、`scan_swf`、`import_swf`、`download_by_hash`、`merge_manifests`。

## 可选：使用原生 Flash Player

程序启动时会依次查找以下位置的 `FlashPlayer.exe`：

1. 应用资源目录（安装目录下的 `resources/`）
2. `FlashLite.exe` 所在目录
3. 开发时的 `src-tauri/resources/FlashPlayer.exe`

找到就显示「🖥️ 用 Flash Player 打开」按钮；找不到则隐藏该入口，只用 Ruffle。请自行承担使用该 EOL 软件的风险。

## 数据存放位置

- 导入的 SWF：`%LOCALAPPDATA%\FlashLite\data\_imports\`（安装目录下的 `data` 文件夹；不可写时回退到 `%APPDATA%\com.flashlite.desktop\_imports\`）
- 自定义合集、存档备份条目：WebView2 的 localStorage
- 程序本身不联网，只有在「按 SHA256 下载」时才会请求存档站点

## 目录结构

```
flashlite/
├─ frontend/                # 纯静态前端（HTML/CSS/JS）
│  ├─ index.html
│  ├─ js/app.js             # 主逻辑
│  ├─ js/collections.js     # 合集/配置加载与回退
│  ├─ collections/          # 配置文件（默认无合集，SWF 不入库）
│  └─ ruffle/               # Ruffle selfhosted 发行包（WASM）
├─ examples/
│  └─ collections.example.json  # 合集清单格式示例（仅元数据）
├─ cli/                     # Node CLI（扫描/导入/下载/合并清单）
├─ mcp/                     # MCP stdio server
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
- 场景导览默认未启用，需在 `app-config.json` 的 `museum` 中配置场景与文件。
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
