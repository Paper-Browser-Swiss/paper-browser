# Run on Windows from the repository root after building PaperUpdateWindow.exe.
# Measure the actual WPF content offscreen. Showing the window would start the installer protocol.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
$exe = (Resolve-Path -LiteralPath 'assets/PaperUpdateWindow.exe').Path
$version = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
$type = [Reflection.Assembly]::LoadFrom($exe).GetType('PaperUpdateWindow', $true)
$flags = [Reflection.BindingFlags]'NonPublic,Instance'
$constructor = $type.GetConstructors($flags)[0]

function Get-UpdateField($name) {
    $type.GetField($name, $flags).GetValue($window)
}

function Invoke-UpdateStage($name, $value) {
    $type.GetMethod($name, $flags).Invoke($window, [object[]]@($value))
}

function Measure-UpdateContent {
    $content = $window.Content
    $content.Measure([Windows.Size]::new($window.Width, [double]::PositiveInfinity))
    $content.Arrange([Windows.Rect]::new(0, 0, $window.Width, $content.DesiredSize.Height))
    $content.UpdateLayout()
}

$themes = 'light', 'dark', 'blue', 'blue-dark', 'red', 'red-dark', 'pink', 'pink-dark', 'green', 'green-dark'
$colors = @{}
foreach ($theme in $themes) {
    foreach ($language in 'en', 'de') {
        $values = [string[]]@('apply', "$PID", $exe, $version, ('0' * 64), $theme, $language)
        $window = $constructor.Invoke([object[]]@($values, $PID))
        Invoke-UpdateStage 'Download' 63
        Measure-UpdateContent
        $bar = Get-UpdateField 'progress'
        $plane = $bar.Parent.Children | Where-Object { $_ -is [Windows.Controls.Image] }
        if ($plane.Source -isnot [Windows.Media.DrawingImage]) { throw "Missing vector plane for $theme" }
        $colors[(Get-UpdateField 'fill').Background.ToString()] = $true
        $ratio = (Get-UpdateField 'fill').ActualWidth / $bar.ActualWidth
        if ([math]::Abs($ratio - 0.63) -gt 0.01 -or (Get-UpdateField 'percentage').Text -ne '63%') {
            throw "Incorrect progress for $theme/$language"
        }
        $rotation = Get-UpdateField 'rotation'
        if ($rotation.HasAnimatedProperties -ne [Windows.SystemParameters]::ClientAreaAnimation) {
            throw 'Spinner does not follow the Windows motion preference'
        }

        Invoke-UpdateStage 'Stage' 'Verifying download'
        if ((Get-UpdateField 'percentage').Text -or (Get-UpdateField 'spinner').Visibility -ne 'Visible') {
            throw 'Unmeasured stages should show activity without a percentage'
        }
        Invoke-UpdateStage 'Failure' 'Paper could not finish updating.'
        Measure-UpdateContent
        if ($rotation.HasAnimatedProperties -or (Get-UpdateField 'spinner').Visibility -ne 'Collapsed' -or
            $bar.Visibility -ne 'Collapsed' -or (Get-UpdateField 'close').ActualHeight -le 0) {
            throw 'Failure should stop activity and show a Close button'
        }
    }
}
if (-not [Windows.SystemParameters]::HighContrast -and $colors.Count -ne $themes.Count) {
    throw 'Each theme should have its own progress accent'
}
Write-Output 'Windows updater passed for all ten themes in English and German.'
