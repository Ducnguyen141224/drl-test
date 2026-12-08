$ErrorActionPreference = 'Stop'
$relayRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$stagePath = [IO.Path]::GetFullPath((Join-Path $relayRoot ('.private/package-' + [guid]::NewGuid().ToString('N'))))
if (-not $stagePath.StartsWith($relayRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid staging folder' }
New-Item -ItemType Directory -Path $stagePath -Force | Out-Null
foreach ($item in @('src', 'certs', 'host.json', 'package.json', 'package-lock.json')) {
    Copy-Item -LiteralPath (Join-Path $relayRoot $item) -Destination $stagePath -Recurse
}
$dependencyPaths = & node (Join-Path $PSScriptRoot 'list-package-dependencies.mjs') (Join-Path $relayRoot 'package-lock.json')
if ($LASTEXITCODE -ne 0) { throw 'Unable to read dependency lockfile' }
foreach ($dependency in $dependencyPaths) {
    if ($dependency -notmatch '^node_modules/(?:@[a-z0-9-]+/)?[a-z0-9-]+$') { throw 'Unexpected dependency path' }
    $dependencyTarget = Join-Path $stagePath $dependency
    New-Item -ItemType Directory -Path (Split-Path -Parent $dependencyTarget) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $relayRoot $dependency) -Destination $dependencyTarget -Recurse
}
$zipPath = $stagePath + '.zip'
Compress-Archive -LiteralPath (Get-ChildItem -LiteralPath $stagePath -Force | Select-Object -ExpandProperty FullName) -DestinationPath $zipPath
[pscustomobject]@{ package = $zipPath; bytes = (Get-Item -LiteralPath $zipPath).Length } | ConvertTo-Json -Compress
