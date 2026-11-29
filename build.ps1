# 构建 FlashLite 安装包
# 用法：
#   .\build.ps1            # 同时构建 msi + nsis
#   .\build.ps1 msi        # 只构建 msi
#   .\build.ps1 nsis       # 只构建 nsis
param(
    [ValidateSet('all', 'msi', 'nsis')]
    [string]$Bundle = 'all'
)

$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (-not (Test-Path 'node_modules')) {
        npm install
    }
    if ($Bundle -eq 'all') {
        npx tauri build
    } else {
        npx tauri build --bundles $Bundle
    }
    Write-Host "`n构建完成，产物位于 src-tauri/target/release/bundle/" -ForegroundColor Green
}
finally {
    Pop-Location
}