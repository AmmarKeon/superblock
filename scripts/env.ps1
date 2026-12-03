# Points this shell at the project-local Rust toolchain in ./dependencies (if present).
# Usage:  . .\scripts\env.ps1   then   npm run tauri dev
$deps = Join-Path $PSScriptRoot "..\dependencies" | Resolve-Path -ErrorAction SilentlyContinue
if ($deps -and (Test-Path "$deps\cargo\bin\cargo.exe")) {
    $env:RUSTUP_HOME = "$deps\rustup"
    $env:CARGO_HOME = "$deps\cargo"
    $env:PATH = "$deps\cargo\bin;$env:PATH"
    Write-Host "Using project-local Rust from $deps"
} else {
    Write-Host "No local toolchain in ./dependencies; using the system Rust."
}
