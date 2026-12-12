using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;

internal sealed class PaperUpdateWindow : Window
{
    private const double TrackWidth = 302;
    private const double ShadowMargin = 16;
    private readonly string folder = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string[] args;
    private readonly TextBlock heading;
    private readonly TextBlock status;
    private readonly TextBlock percentage;
    private readonly Border fill;
    private readonly Border progress;
    private readonly Grid spinner;
    private readonly RotateTransform rotation = new RotateTransform();
    private readonly Button close;
    private bool canClose;
    private readonly bool german;

    [STAThread]
    private static void Main(string[] args)
    {
        bool applying = (args.Length == 6 || args.Length == 7) && args[0] == "apply";
        bool legacy = args.Length == 4 && args[0] == "legacy";
        int processId;
        if (!(applying || legacy) || !Int32.TryParse(args[1], out processId) || processId <= 0 ||
            !Path.IsPathRooted(args[2]) || !Regex.IsMatch(args[3], @"^\d{1,5}\.\d{1,5}\.\d{1,5}(-beta\.[1-9]\d{0,4})?$") ||
            (applying && !Regex.IsMatch(args[4], "^[a-f0-9]{64}$"))) return;
        new Application().Run(new PaperUpdateWindow(args, processId));
    }

    private PaperUpdateWindow(string[] arguments, int processId)
    {
        args = arguments;
        german = args.Length == 7 && args[6] == "de";
        string palette = args[0] == "legacy" ? "blue" : args[5];
        bool dark = palette == "dark" || palette.EndsWith("-dark", StringComparison.Ordinal);
        Brush bodyPaint, wing;
        PlaneColors(palette, out bodyPaint, out wing);
        Brush accent = SystemParameters.HighContrast ? SystemColors.HighlightBrush : dark ? wing : bodyPaint;
        Brush surface = Paint(dark ? "#1B1F29" : "#FCFDFF", SystemColors.WindowBrush);
        Brush ink = Paint(dark ? "#F3F6FF" : "#161F33", SystemColors.WindowTextBrush);
        Brush muted = Paint(dark ? "#C2CBDB" : "#526078", SystemColors.WindowTextBrush);
        Brush trackPaint = Paint(dark ? "#343B49" : "#E6EBF3", SystemColors.ControlDarkBrush);
        Brush rim = Paint(dark ? "#39414F" : "#DAE1EB", SystemColors.WindowTextBrush);

        Title = german ? "Paper-Update" : "Paper update";
        Width = TrackWidth + 2 * (ShadowMargin + 25);
        SizeToContent = SizeToContent.Height;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        Topmost = true;
        UseLayoutRounding = true;
        SnapsToDevicePixels = true;
        FontFamily = new FontFamily("Segoe UI");
        Closing += (sender, eventArgs) => { eventArgs.Cancel = !canClose; };

        var body = new StackPanel { Margin = new Thickness(24, 20, 24, 17) };
        body.Children.Add(Plane(bodyPaint, wing));
        heading = new TextBlock {
            Text = german ? "Paper wird aktualisiert" : "Updating Paper",
            FontSize = 21, FontWeight = FontWeights.SemiBold, Foreground = ink,
            TextAlignment = TextAlignment.Center, Margin = new Thickness(0, 8, 0, 0)
        };
        body.Children.Add(heading);
        body.Children.Add(new TextBlock {
            Text = args[3].Replace("-beta.", " Beta "), Foreground = muted,
            FontSize = 13, TextAlignment = TextAlignment.Center, Margin = new Thickness(0, 2, 0, 19)
        });

        fill = new Border { Width = 0, CornerRadius = new CornerRadius(3), Background = accent,
            HorizontalAlignment = HorizontalAlignment.Left };
        progress = new Border { Height = 5, CornerRadius = new CornerRadius(3), Background = trackPaint,
            ClipToBounds = true, Child = fill };
        body.Children.Add(progress);

        var labels = new DockPanel { Margin = new Thickness(0, 10, 0, 0) };
        spinner = ActivityRing(accent, trackPaint);
        DockPanel.SetDock(spinner, Dock.Left);
        labels.Children.Add(spinner);
        percentage = new TextBlock { Foreground = ink, FontSize = 13, FontWeight = FontWeights.SemiBold,
            VerticalAlignment = VerticalAlignment.Center };
        DockPanel.SetDock(percentage, Dock.Right);
        labels.Children.Add(percentage);
        status = new TextBlock { Foreground = muted, FontSize = 13, TextWrapping = TextWrapping.Wrap,
            VerticalAlignment = VerticalAlignment.Center };
        System.Windows.Automation.AutomationProperties.SetLiveSetting(status, System.Windows.Automation.AutomationLiveSetting.Polite);
        labels.Children.Add(status);
        body.Children.Add(labels);

        close = new Button { Content = german ? "Schließen" : "Close", Visibility = Visibility.Collapsed,
            Foreground = ink, Background = surface, BorderBrush = rim, Padding = new Thickness(14, 4, 14, 4),
            Cursor = System.Windows.Input.Cursors.Hand, HorizontalAlignment = HorizontalAlignment.Right,
            Margin = new Thickness(0, 12, 0, 0), IsDefault = true, IsCancel = true };
        close.Click += (sender, eventArgs) => Finish();
        body.Children.Add(close);

        // Apply the shadow only to the surface. Rasterizing the entire visual tree blurs text and the plane.
        var card = new Grid { Margin = new Thickness(ShadowMargin) };
        card.Children.Add(new Border { CornerRadius = new CornerRadius(16), Background = surface,
            Effect = SystemParameters.HighContrast ? null :
                new DropShadowEffect { Color = Color.FromRgb(8, 15, 31), Opacity = .24, ShadowDepth = 3, BlurRadius = 16 } });
        var tint = new Border { CornerRadius = new CornerRadius(16), BorderBrush = rim, BorderThickness = new Thickness(1),
            Child = body };
        if (!SystemParameters.HighContrast)
        {
            Color glow = ((SolidColorBrush)accent).Color;
            var start = Color.FromArgb(dark ? (byte)27 : (byte)19, glow.R, glow.G, glow.B);
            var end = Color.FromArgb(0, glow.R, glow.G, glow.B);
            tint.Background = new RadialGradientBrush(start, end) { Center = new Point(.5, 0),
                GradientOrigin = new Point(.5, 0), RadiusX = .65, RadiusY = .73 };
        }
        card.Children.Add(tint);
        Content = card;
        if (args[0] == "legacy") Stage(german ? "Update wird installiert" : "Installing update");
        else Download(0);
        ContentRendered += async (sender, eventArgs) =>
        {
            try
            {
                if (args[0] == "legacy") await WatchLegacy(processId);
                else await FollowDownload(processId);
            }
            catch
            {
                Failure(german ? "Update fehlgeschlagen." : "Paper couldn’t finish updating.");
            }
        };
    }

    private static Brush Paint(string color, Brush highContrast)
    {
        return SystemParameters.HighContrast ? highContrast : new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
    }

    // Body and upper fold follow scripts/make-icon.py, including the default light and dark themes.
    private static void PlaneColors(string palette, out Brush body, out Brush wing)
    {
        string lower, upper;
        switch (palette)
        {
            case "pink":       lower = "#C52077"; upper = "#FFB8DD"; break;
            case "red":        lower = "#D13945"; upper = "#FFB4BA"; break;
            case "green":      lower = "#137C54"; upper = "#A6EAC4"; break;
            case "light":      lower = "#596982"; upper = "#C8D5E2"; break;
            case "dark":       lower = "#EEF2FF"; upper = "#AABAFF"; break;
            case "pink-dark":  lower = "#FFF0F9"; upper = "#F694CF"; break;
            case "blue-dark":  lower = "#EDF4FF"; upper = "#94B8FF"; break;
            case "red-dark":   lower = "#FFF0F2"; upper = "#FF9DA9"; break;
            case "green-dark": lower = "#E9FFF4"; upper = "#83DFAC"; break;
            default:           lower = "#2878F1"; upper = "#80CCFF"; break;
        }
        body = Paint(lower, SystemColors.WindowTextBrush);
        wing = Paint(upper, SystemColors.HighlightBrush);
    }

    private static Image Plane(Brush body, Brush wing)
    {
        var drawing = new DrawingGroup();
        drawing.Children.Add(new GeometryDrawing(wing, null, Geometry.Parse("M5,45 L94,9 56,49 42,53 Z")));
        drawing.Children.Add(new GeometryDrawing(body, null, Geometry.Parse(
            "M94,9 L71,87 58,65 C43,79 26,86 6,89 C25,77 42,63 55,49 Z")));
        // Shift the plane slightly left to balance the visual weight of its lower wing.
        return new Image { Width = 58, Height = 52, Source = new DrawingImage(drawing),
            HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 0, 4, 0),
            Stretch = Stretch.Uniform, SnapsToDevicePixels = false };
    }

    private Grid ActivityRing(Brush accent, Brush track)
    {
        var ring = new Grid { Width = 16, Height = 16, Margin = new Thickness(0, 0, 8, 0),
            VerticalAlignment = VerticalAlignment.Center, SnapsToDevicePixels = false };
        ring.Children.Add(new System.Windows.Shapes.Ellipse { Stroke = track, StrokeThickness = 2 });
        ring.Children.Add(new System.Windows.Shapes.Path {
            Stroke = accent, StrokeThickness = 2, StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round, Data = Geometry.Parse("M8,1 A7,7 0 1 1 1.42,10.39"),
            RenderTransform = rotation, RenderTransformOrigin = new Point(.5, .5)
        });
        if (SystemParameters.ClientAreaAnimation)
            rotation.BeginAnimation(RotateTransform.AngleProperty, new DoubleAnimation(0, 360,
                TimeSpan.FromSeconds(1)) { RepeatBehavior = RepeatBehavior.Forever });
        return ring;
    }

    private void StopSpinner()
    {
        rotation.BeginAnimation(RotateTransform.AngleProperty, null);
        spinner.Visibility = Visibility.Collapsed;
    }

    private void Download(int percent)
    {
        status.Text = german ? "Update wird geladen" : "Downloading update";
        percentage.Text = percent.ToString(CultureInfo.InvariantCulture) + "%";
        fill.Width = TrackWidth * percent / 100;
    }

    private void Stage(string text)
    {
        // The ring alone indicates activity when the remaining work cannot be measured.
        status.Text = text;
        percentage.Text = "";
        fill.Width = TrackWidth;
        fill.Opacity = SystemParameters.HighContrast ? 1 : .38;
    }

    private async Task FollowDownload(int parent)
    {
        Console.Out.WriteLine("ready");
        Console.Out.Flush();
        for (;;)
        {
            string line = await Task.Run(() => Console.In.ReadLine());
            if (line == null || line == "cancel") { Finish(); return; }
            if (line == "verify") Stage(german ? "Download wird geprüft" : "Verifying download");
            if (line == "install")
            {
                Stage(german ? "Update wird installiert" : "Installing update");
                await Install(parent);
                return;
            }
            int percent;
            if (line.StartsWith("bytes ", StringComparison.Ordinal) && Int32.TryParse(line.Substring(6), out percent))
                Download(Math.Max(0, Math.Min(percent, 100)));
        }
    }

    private async Task Install(int parent)
    {
        if (!await WaitForExit(parent, 30000)) { Failure(german ? "Paper ist noch geöffnet. Versuche es erneut." : "Paper is still open. Try the update again."); return; }
        string installer = Path.Combine(folder, "Paper-Setup-" + args[3] + "-x64.exe");
        bool installed = await Task.Run(() => InstallVerified(installer, args[4]));
        if (installed) Stage(german ? "Paper wird geöffnet" : "Opening Paper");
        try { Process.Start(new ProcessStartInfo(args[2], "--updated") {
            UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(args[2]) }); }
        catch { Failure(german ? "Neustart fehlgeschlagen." : "Paper couldn’t reopen."); return; }
        if (await WaitForPaper() && installed) Finish();
        else if (installed) Failure(german ? "Paper braucht länger zum Starten." : "Paper is taking longer to open.");
        else Failure(german ? "Installation fehlgeschlagen." : "Paper couldn’t install this update.");
    }

    private static bool InstallVerified(string installer, string digest)
    {
        try
        {
            Process process;
            using (var file = new FileStream(installer, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var sha256 = SHA256.Create())
            {
                string actual = BitConverter.ToString(sha256.ComputeHash(file)).Replace("-", "").ToLowerInvariant();
                if (actual != digest) return false;
                process = Process.Start(new ProcessStartInfo(installer, "/S --updated --paper-update-window") { UseShellExecute = false });
            }
            using (process)
            {
                process.WaitForExit();
                return process.ExitCode == 0;
            }
        }
        catch { return false; }
        finally { TryDelete(installer); }
    }

    private async Task WatchLegacy(int installer)
    {
        if (!await WaitForExit(installer, 240000) ||
            FileVersionInfo.GetVersionInfo(args[2]).FileVersion != args[3])
        {
            Failure(german ? "Installation fehlgeschlagen." : "Paper couldn’t install this update.");
            return;
        }
        Stage(german ? "Paper wird geöffnet" : "Opening Paper");
        if (await WaitForPaper()) Finish();
        else Failure(german ? "Paper braucht länger zum Starten." : "Paper is taking longer to open.");
    }

    private static Task<bool> WaitForExit(int pid, int timeout)
    {
        return Task.Run(() =>
        {
            try { using (var process = Process.GetProcessById(pid)) { return process.WaitForExit(timeout); } }
            catch (ArgumentException) { return true; }
        });
    }

    private async Task<bool> WaitForPaper()
    {
        string exe = args[2];
        for (int attempt = 0; attempt < 100; attempt++)
        {
            foreach (Process process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe)))
            {
                using (process)
                {
                    try
                    {
                        if (process.MainWindowHandle != IntPtr.Zero && String.Equals(process.MainModule.FileName, exe,
                            StringComparison.OrdinalIgnoreCase)) return true;
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
            await Task.Delay(200);
        }
        return false;
    }

    private void Failure(string text)
    {
        StopSpinner();
        progress.Visibility = Visibility.Collapsed;
        heading.Text = german ? "Update unterbrochen" : "Update interrupted";
        status.TextAlignment = TextAlignment.Center;
        status.Text = text;
        percentage.Text = "";
        close.Visibility = Visibility.Visible;
        close.Focus();
        canClose = true;
    }

    private void Finish()
    {
        canClose = true;
        Close();
    }

    protected override void OnClosed(EventArgs e)
    {
        StopSpinner();
        if (args[0] == "apply")
        {
            try { File.WriteAllText(Path.Combine(folder, "finished"), ""); }
            catch (IOException) { }
        }
        base.OnClosed(e);
    }

    private static void TryDelete(string file)
    {
        try { File.Delete(file); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
