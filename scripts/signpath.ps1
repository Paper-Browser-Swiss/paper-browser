param(
    [Parameter(Mandatory)][ValidateSet('helper','app','setup','finish')][string]$Stage,
    [switch]$Rehearse
)
# Invoked in a clean GitHub workspace, or locally with -Rehearse. The token
# belongs solely to the SignPath action. No credential is passed to this file.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
$setup = "Paper-Setup-$version-x64.exe"
$work = 'dist/signpath'
$helper = 'assets/PaperUpdateWindow.exe'
$app = 'dist/win-unpacked/Paper.exe'
$uninstaller = 'dist/windows-parts/Uninstall Paper.exe'

function Invoke-PaperNode {
    & node @args
    if ($LASTEXITCODE -ne 0) { throw "Node command failed with exit code $LASTEXITCODE" }
}

function Add-PaperInput([string]$Group, [string]$File, [string]$Name) {
    $folder = "$work/$Group"
    [void][IO.Directory]::CreateDirectory((Join-Path $PWD $folder))
    $info = (Get-Item -LiteralPath $File).VersionInfo
    if ($info.ProductVersion -cne $version -or $info.ProductName -cne 'Paper') { throw "Wrong metadata for $Name" }
    if ((Get-AuthenticodeSignature -LiteralPath $File).Status -ne 'NotSigned') { throw "Expected unsigned $Name" }
    Copy-Item -LiteralPath $File -Destination "$folder/$Name"
}

function Test-PaperRequest([string]$Group, [string[]]$Expected) {
    $files = @(Get-ChildItem -LiteralPath "$work/$Group" -Force)
    if (($files.Count -ne $Expected.Count) -or (Compare-Object -CaseSensitive $Expected $files.Name)) {
        throw "Unexpected signing inputs for $Group"
    }
    [xml]$config = Get-Content -Raw -LiteralPath ".github/signpath/paper-$Group.xml"
    $root = $config.DocumentElement
    $entries = @($root.'zip-file'.'pe-file')
    if ($root.NamespaceURI -ne 'http://signpath.io/artifact-configuration/v1' -or
        $root.parameters.parameter.name -cne 'version' -or $root.parameters.parameter.required -cne 'true' -or
        $entries.Count -ne $Expected.Count -or (Compare-Object -CaseSensitive $Expected $entries.path)) {
        throw "Wrong SignPath configuration for $Group"
    }
    foreach ($entry in $entries) {
        if ($entry.'product-name' -cne 'Paper' -or $entry.'product-version' -cne '${version}' -or
            $entry.'authenticode-sign'.'hash-algorithm' -cne 'sha256') { throw 'Missing metadata restrictions' }
    }
}

function Receive-PaperSignature([string]$Group, [string]$Name, [string]$Destination) {
    $inputFile = "$work/$Group/$Name"
    if ($Rehearse) {
        $result = $inputFile
    } else {
        $result = "$work/signed-$Group/$Name"
        $signature = Get-AuthenticodeSignature -LiteralPath $result
        if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or
            $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -cne 'SignPath Foundation') {
            throw "Missing trusted, timestamped SignPath Foundation signature on $Name"
        }
        $tool = Get-ChildItem -Path "${env:ProgramFiles(x86)}/Windows Kits/10/bin/*/x64/signtool.exe" |
            Sort-Object FullName -Descending | Select-Object -First 1
        if (!$tool) { throw 'Windows SDK SignTool is required' }
        & $tool.FullName verify /pa /all /tw $result
        if ($LASTEXITCODE) { throw "SignTool verification failed for $Name" }
        Invoke-PaperNode scripts/check-payload.cjs compare $inputFile $result
    }
    Copy-Item -LiteralPath $result -Destination $Destination -Force
}

if (!$Rehearse -and ($env:GITHUB_ACTIONS -ne 'true' -or $env:GITHUB_REF -cne "refs/tags/v$version" -or
    $env:GITHUB_REPOSITORY -cne 'Paper-Browser-Swiss/paper-browser' -or $env:GITHUB_REF_PROTECTED -ne 'true')) {
    throw 'Production requires a protected release tag in the Paper repository'
}
switch ($Stage) {
    'helper' {
        Invoke-PaperNode scripts/compile-filters.cjs
        Invoke-PaperNode scripts/build-update-window.cjs
        Add-PaperInput helper $helper 'PaperUpdateWindow.exe'
        Test-PaperRequest helper @('PaperUpdateWindow.exe')
    }
    'app' {
        Receive-PaperSignature helper 'PaperUpdateWindow.exe' $helper
        # Do not run npm's predist here. It would rebuild the signed helper.
        Invoke-PaperNode node_modules/electron-builder/cli.js --win nsis --x64 --publish never
        Add-PaperInput app $app 'Paper.exe'
        Add-PaperInput app $uninstaller 'Uninstall Paper.exe'
        Test-PaperRequest app @('Paper.exe', 'Uninstall Paper.exe')
    }
    'setup' {
        Receive-PaperSignature app 'Paper.exe' $app
        Receive-PaperSignature app 'Uninstall Paper.exe' $uninstaller
        # The first pass already supplied elevate.exe. Keep those bytes.
        $env:PAPER_REUSE_UNINSTALLER = '1'
        try {
            Invoke-PaperNode node_modules/electron-builder/cli.js --win nsis --x64 --publish never --prepackaged dist/win-unpacked --config.nsis.packElevateHelper=false
        } finally {
            Remove-Item Env:PAPER_REUSE_UNINSTALLER
        }
        Add-PaperInput setup "dist/$setup" 'Paper-Setup.exe'
        Test-PaperRequest setup @('Paper-Setup.exe')
    }
    'finish' {
        Receive-PaperSignature setup 'Paper-Setup.exe' "dist/$setup"
        & "$PSScriptRoot/check-windows.ps1"
        Invoke-PaperNode scripts/check-payload.cjs
        if (!$Rehearse) {
            [void][IO.Directory]::CreateDirectory((Join-Path $PWD "$work/verified"))
            Copy-Item -LiteralPath "dist/$setup" -Destination "$work/verified/$setup"
        }
        Get-FileHash -LiteralPath "dist/$setup" | Format-List
    }
}
