# FlashLite — Agent 使用说明

> English version: [AGENTS.en.md](AGENTS.en.md)
> 英文版：AGENTS.en.md

FlashLite 是一个本地 Flash 内容管理器：用 Ruffle 播放 SWF，合集与配置存在本地文件里。
这个文件写给 agent 看：按下面的接口操作，不要改前端代码。

## 一分钟理解

- 应用（GUI）负责**播放**与**展示**；agent 负责**找资源、入库、整理**。
- GUI 与 CLI/MCP 读写同一份数据：`%LOCALAPPDATA%\FlashLite\data\`
  - `collections.json` —— 合集与条目（唯一真相）
  - `app-config.json` —— 外观与布局（agent 可改）
  - `_imports\*.swf` —— 实际文件
- 改完文件后，GUI 在窗口重新获得焦点时自动刷新。

## 给用户装

Windows 安装包在 GitHub Releases（`starrycyq/flashlite`），默认装到 `%LOCALAPPDATA%\FlashLite`。
装完后数据目录与上面一致，无需额外配置。

## 接入 MCP（推荐）

`mcp/server.mjs` 是一个 stdio MCP 服务，注册即可用：

```json
{
  "mcpServers": {
    "flashlite": {
      "command": "node",
      "args": ["<仓库路径>/mcp/server.mjs"]
    }
  }
}
```

可用工具：

| 工具 | 用途 |
|---|---|
| `list_collections` | 列出合集与条目数（`detail:true` 返回完整条目） |
| `add_swf_to_collection` | 文件/目录入库，直接追加到指定合集，按 sha256 去重 |
| `search_archive` | 按关键词检索 flash.zczc.cz，返回馆藏编号与标题 |
| `import_from_url` | 给链接或馆藏编号：解析标题与哈希、下载、入库 |
| `get_config` / `set_config` | 读写外观配置（`ui.columns=3` 形式或预设） |
| `rename_game` | 改条目显示名 |
| `export_collection` | 复制 SWF + 生成 manifest.json |

## CLI 等价命令

```bash
node cli/flashlite-cli.mjs collections
node cli/flashlite-cli.mjs search "MV" --limit 5
node cli/flashlite-cli.mjs from-url https://flash.zczc.cz/flash/07N2-2XX1-KZSD --collection "经典音乐 MV"
node cli/flashlite-cli.mjs add D:\swf --collection "我的收藏"
node cli/flashlite-cli.mjs download <sha256> --collection "我的收藏" --name "作品名"
node cli/flashlite-cli.mjs rename <sha256> --name "作品名"
node cli/flashlite-cli.mjs export "经典音乐 MV" --out D:\export
node cli/flashlite-cli.mjs config set ui.columns=3 ui.density=compact home.title="我的收藏"
node cli/flashlite-cli.mjs config preset night
```

所有命令输出 JSON；失败时退出码 1 且返回 `{"ok":false,"error":"..."}`。

## 配置能改什么（DIY 的边界）

只能改 `app-config.json`，不要改 `frontend/` 下的代码：

```json
{
  "ui": {
    "accent": "#e11d48",        // #RRGGBB
    "theme": "auto",            // auto | light | dark`n    "locale": "auto",          // auto | zh | en
    "columns": "auto",          // auto | 2 | 3 | 4
    "density": "comfortable",   // comfortable | compact
    "sidebar": "expanded",      // expanded | collapsed
    "playerFit": "contain"      // contain | width
  },
  "home": { "title": "我的 Flash 收藏", "subtitle": "", "greeting": true },
  "collections": { "order": ["合集名或 id"], "hidden": ["合集名或 id"] }
}
```

越界值会被校验回退，GUI 里“外观与布局”面板可一键恢复默认。

## 规则

1. **不改代码**：不要为了换肤去重写 `frontend/`；用配置表达。
2. **不放内容进仓库**：SWF 版权归原作者，只入库到本地 `data/_imports`。
3. **不打包专有播放器**：`FlashPlayer.exe` 不随包分发，仅检测用户自备。
4. 大文件下载慢是正常现象（源站限速），进度看 `download-progress` 事件或 CLI 输出。
5. 站点是第三方存档站，`search_archive` 依赖其 HTML 结构，站点改版时需同步 `cli/lib.mjs`。

> AI生成
