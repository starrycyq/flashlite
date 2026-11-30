# FlashLite

A lightweight local library for Flash games and animations, built with **Tauri 2** and **Ruffle**.

> This repository contains only the **application source code**. It ships no SWF content and no Adobe Flash Player. You provide your own files.

## Features

- Browse and search collections of `.swf` titles, with a grid UI and full-screen player
- Import / export collection manifests (JSON) for backup, migration, or scripted generation
- Play offline through bundled Ruffle (WebAssembly), no Flash installation required
- Import SWF files by drag-and-drop; parse version / size / frame rate automatically
- Download archived SWF by SHA256 from a public archive, with hash verification
- Manage save entries (`.sol` data) with backup / restore / export
- Optional native Flash Player support: if you supply `FlashPlayer.exe` yourself, the app detects it and offers an "open with Flash Player" button

## Content & copyright

- No SWF files are included. `frontend/collections/` only holds metadata; media files are git-ignored.
- The app ships with no collections; the first launch shows an onboarding screen. Import SWF files, download by hash, or load a collection manifest.
- All SWF copyrights belong to their original authors. Use them for personal archiving and study only.
- Adobe Flash Player is not distributed. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Download

Windows installers are available on the [Releases](https://github.com/starrycyq/flashlite/releases/latest) page:

- `FlashLite_x.x.x_x64-setup.exe` — NSIS installer (per-user, no admin required)
- `FlashLite_x.x.x_x64_zh-CN.msi` — WiX installer

The installers are unsigned; Windows SmartScreen may warn you.

## Requirements

- Windows 10/11 (packaging targets: `msi`, `nsis`; macOS/Linux code paths exist but are untested)
- Node.js 18+
- Rust stable
- Visual Studio 2022 Build Tools with the "Desktop development with C++" workload
- WebView2 Runtime (usually preinstalled on Windows 10/11)

## Develop

```powershell
npm install
npm run dev
```

## Build

```powershell
npm run build
# or a single bundle:
npx tauri build --bundles msi
```

Outputs go to `src-tauri/target/release/bundle/`.

## CLI & agent integration

Two Node tools are included in the repository (not bundled in the installer):

- `cli/flashlite-cli.mjs` — scan, import, download by hash, merge manifests
- `mcp/server.mjs` — MCP stdio server exposing the same operations

```powershell
node cli/flashlite-cli.mjs scan D:\flash --collection "My Games" --copy --out manifest.json
node cli/flashlite-cli.mjs import a.swf --collection "My Games" --out manifest.json
```

Import the generated manifest in the GUI (`+ Import → Collection manifest`). MCP tools: `get_paths`, `scan_swf`, `import_swf`, `download_by_hash`, `merge_manifests`.

## Providing Flash Player (optional)

Place `FlashPlayer.exe` in one of:

1. the app resource directory (`resources/` next to the installed app)
2. the directory containing `FlashLite.exe`
3. `src-tauri/resources/FlashPlayer.exe` during development

When found, the native-player button appears; otherwise it stays hidden and only Ruffle is used.

## Data locations

- Imported SWF: `%APPDATA%\com.flashlite.desktop\_imports\`
- Custom collections and save entries: WebView2 localStorage
- Network access happens only when you request a SHA256 download

## License

[MIT](LICENSE) © 2025-2026 FlashLite contributors

See [README.md](README.md) (Chinese) for the full documentation.

> AI生成
