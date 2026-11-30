# FlashLite — Agent Guide

FlashLite is a local Flash library: Ruffle plays SWF files, collections and settings live in plain JSON files.
This file is written for agents. Use the interfaces below; do not modify the frontend.

## In one minute

- The GUI **plays and displays**; the agent **finds, imports, organizes**.
- GUI, CLI and MCP read/write the same files under `%LOCALAPPDATA%\FlashLite\data\`:
  - `collections.json` — collections and entries (single source of truth)
  - `app-config.json` — appearance and layout (agent-editable)
  - `_imports\*.swf` — the actual files
- After external edits, the GUI refreshes when its window regains focus.

## Install for the user

Windows installers are on GitHub Releases (`starrycyq/flashlite`), installed to `%LOCALAPPDATA%\FlashLite`.
The data layout above applies as-is; no extra setup.

## Connect MCP (recommended)

`mcp/server.mjs` is a stdio MCP server. Register it:

```json
{
  "mcpServers": {
    "flashlite": {
      "command": "node",
      "args": ["<repo>/mcp/server.mjs"]
    }
  }
}
```

Tools:

| Tool | Purpose |
|---|---|
| `list_collections` | list collections and counts (`detail:true` for entries) |
| `add_swf_to_collection` | import files/directories straight into a collection, dedupe by sha256 |
| `search_archive` | search flash.zczc.cz by keyword, returns archive IDs and titles |
| `search_oldswf` | search oldswf.com by keyword, returns game IDs and Chinese titles |
| `search_archive_dot_org` | search Internet Archive by keyword, returns identifiers and titles |
| `import_from_url` | give a link: auto-detects source (czc / oldswf / Archive.org), resolves title, downloads, adds to collection |
| `get_config` / `set_config` | read/write appearance config (`ui.columns=3` or a preset) |
| `rename_game` | rename an entry |
| `export_collection` | copy SWFs and write manifest.json |

Errors come back as `{"ok":false,"code":"...","error":"..."}`; branch on `code`, not on the message.

## Equivalent CLI

```bash
node cli/flashlite-cli.mjs collections
node cli/flashlite-cli.mjs search "MV" --limit 5
node cli/flashlite-cli.mjs search-oldswf "gold miner" --limit 5
node cli/flashlite-cli.mjs search-archive "gold miner" --limit 5
node cli/flashlite-cli.mjs from-url https://flash.zczc.cz/flash/07N2-2XX1-KZSD --collection "Music MV"
node cli/flashlite-cli.mjs from-url https://oldswf.com/game/2 --collection "Classic Games"
node cli/flashlite-cli.mjs from-url https://archive.org/details/snowy04 --collection "Classic Games"
node cli/flashlite-cli.mjs add D:\swf --collection "My Games"
node cli/flashlite-cli.mjs download <sha256> --collection "My Games" --name "Title"
node cli/flashlite-cli.mjs rename <sha256> --name "Title"
node cli/flashlite-cli.mjs export "Music MV" --out D:\export
node cli/flashlite-cli.mjs config set ui.columns=3 ui.locale=en home.title="My Library"
node cli/flashlite-cli.mjs config preset night
```

All commands print JSON; failures exit 1 with `{"ok":false,"code":"...","error":"..."}`.

## What configuration can change (the DIY boundary)

Only `app-config.json`. Never rewrite code under `frontend/`.

```json
{
  "ui": {
    "accent": "#e11d48",       // #RRGGBB
    "theme": "auto",           // auto | light | dark
    "locale": "auto",          // auto | zh | en
    "columns": "auto",         // auto | 2 | 3 | 4
    "density": "comfortable",  // comfortable | compact
    "sidebar": "expanded",     // expanded | collapsed
    "playerFit": "contain"     // contain | width
  },
  "home": { "title": "My Flash Library", "subtitle": "", "greeting": true },
  "collections": { "order": ["name or id"], "hidden": ["name or id"] }
}
```

Out-of-range values fall back with a warning. The in-app Appearance panel has the same controls plus a reset.

## Resource stations and naming

The app ships with 6 resource station links (the `resources` array in `app-config.json`):

| Station | CLI download | Auto-name | Cover |
|---|---|---|---|
| Flash Archive (czc) | yes (by hash or archive ID) | yes (detail page title) | yes (screenshots.flash.homes) |
| oldswf | yes (by game ID) | yes (page title with Chinese name) | yes (/data/pic) |
| Internet Archive | yes (by identifier) | yes (API returns title) | yes (__ia_thumb.jpg) |
| swfchan | link only | no | no |
| Flashpoint | link only | no (API unavailable) | no |
| Newgrounds | link only | no | no |

Run `flashlite-cli sources` to print the same list at any time.

**Naming flow**:
1. Prefer `from-url` / `import_from_url` (archive links) — auto-extracts the title, name is accurate
2. After `download <SHA>` or `add <local file>`, output includes `nameHint` — if the name looks like a hash or pinyin, it suggests using `rename` to fix it
3. SWF files have no embedded title metadata; names cannot be extracted from the file itself

## Covers and thumbnails

- **Auto on download**: when downloading from czc / oldswf / Internet Archive via CLI, if the station has a cover it is saved to `data/_thumbs/<sha16>.<ext>` and recorded in the entry's `thumb` field (`thumbSource: "cover"`).
- **Manual fallback**: the player toolbar has a "save as cover" button (shown only when no cover exists). Under WebView2+Ruffle the canvas of a first load always reads black (buffer swapped); clicking reloads the current instance once (the screen flashes, the game restarts), then polls and captures a frame into `_thumbs/<sha16>.png` (`thumbSource: "frame"`).
- **Idempotent rule**: an existing `thumb` is never overwritten; a sha already tried once (success or failure) is not retried.
- **No batch generation**: never create Ruffle instances in the background in bulk — it exhausts WebView2's WebGL contexts and WASM memory and crashes the app.
- Card images load via `/thumb/<filename>`, an internal protocol mapping to `data/_thumbs/`.

## Rules

1. **Do not edit code** to restyle the app; express it through configuration.
2. **Never commit SWF content**; archives are copyrighted, keep them in local `data/_imports`.
3. **Never bundle proprietary players**; `FlashPlayer.exe` is detected, never distributed.
4. Large downloads are slow on the archive side; watch `download-progress` or CLI output.
5. `search_archive` parses third-party HTML; when the site changes, `cli/lib.mjs` needs updating.

> AI生成
