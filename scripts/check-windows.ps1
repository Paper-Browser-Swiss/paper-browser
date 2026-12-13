param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw -LiteralPath (Join-Path $Root 'package.json') | ConvertFrom-Json).version
$numeric = ($version -split '-')[0] + '.0'
$targets = @('assets/PaperUpdateWindow.exe', 'dist/win-unpacked/Paper.exe',
    'dist/windows-parts/Uninstall Paper.exe', "dist/Paper-Setup-$version-x64.exe")
foreach ($relative in $targets) {
    $item = Get-Item -LiteralPath (Join-Path $Root $relative)
    $info = $item.VersionInfo
    $product = "$($info.ProductMajorPart).$($info.ProductMinorPart).$($info.ProductBuildPart).$($info.ProductPrivatePart)"
    $file = "$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart).$($info.FilePrivatePart)"
    if ($info.ProductName -cne 'Paper' -or $info.ProductVersion -cne $version -or $product -ne $numeric -or $file -ne $numeric) {
        throw "Unexpected Windows metadata for $relative ($($info.ProductName), $($info.ProductVersion), $product, $file)"
    }
    Write-Output "$relative matches Paper $version ($numeric)"
}
foreach ($pair in @(@('LICENSE','Paper-LICENSE.txt'), @('docs/THIRD-PARTY.md','Paper-THIRD-PARTY.md'), @('PRIVACY.md','Paper-PRIVACY.md'))) {
    $original = Get-FileHash -LiteralPath (Join-Path $Root $pair[0])
    $bundled = Get-FileHash -LiteralPath (Join-Path $Root "dist/win-unpacked/resources/$($pair[1])")
    if ($original.Hash -ne $bundled.Hash) { throw "Packaged notice differs from $($pair[0])" }
}
