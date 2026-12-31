$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $root "dist"

$manifest = Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json
$version = $manifest.version

if (Test-Path $dist) {
  Remove-Item $dist -Recurse -Force
}

$targets = @(
  @{ Name = "chrome-edge"; Manifest = "manifest.json"; Zip = "career-studio-chrome-edge-v$version.zip" },
  @{ Name = "firefox"; Manifest = "manifest.firefox.json"; Zip = "career-studio-firefox-v$version.zip" }
)

foreach ($target in $targets) {
  $dir = Join-Path $dist $target.Name
  New-Item -ItemType Directory -Path (Join-Path $dir "icons") -Force | Out-Null

  Copy-Item (Join-Path $root $target.Manifest) (Join-Path $dir "manifest.json")
  Copy-Item (Join-Path $root "popup.html") $dir
  Copy-Item (Join-Path $root "popup.css") $dir
  Copy-Item (Join-Path $root "popup.js") $dir
  Copy-Item (Join-Path $root "icons\*") (Join-Path $dir "icons") -Force

  $zipPath = Join-Path $dist $target.Zip
  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

  # Write POSIX forward-slash entry names (Firefox AMO rejects Windows backslashes).
  $zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $prefixLen = $dir.TrimEnd('\', '/').Length + 1
    Get-ChildItem -Path $dir -Recurse -File | ForEach-Object {
      $entryName = $_.FullName.Substring($prefixLen).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        $_.FullName,
        $entryName,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  } finally {
    $zip.Dispose()
  }

  Write-Output "Built: $zipPath"
}
