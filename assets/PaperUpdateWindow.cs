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
using System.Windows.Media.Imaging;

internal sealed class PaperUpdateWindow : Window
{
    private const double TrackWidth = 318;
    private readonly string folder = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string[] args;
    private readonly TextBlock status;
    private readonly TextBlock percentage;
    private readonly Border fill;
    private readonly TranslateTransform movement = new TranslateTransform();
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
        bool dark = args[0] == "apply" && args[5] == "dark";
        Brush surface = Paint(dark ? "#20232E" : "#F7F9FE", SystemColors.WindowBrush);
        Brush ink = Paint(dark ? "#F1F4FC" : "#18223B", SystemColors.WindowTextBrush);
        Brush muted = Paint(dark ? "#BAC3DA" : "#52607A", SystemColors.WindowTextBrush);
        Brush accent = Paint(dark ? "#A9BDFF" : "#315FDE", SystemColors.HighlightBrush);
        Brush trackPaint = Paint(dark ? "#363C4E" : "#E2E9FA", SystemColors.ControlDarkBrush);
        Brush rim = Paint(dark ? "#465068" : "#D7E0F2", SystemColors.WindowTextBrush);
        Title = german ? "Paper-Update" : "Paper update";
        Width = 398;
        Height = 238;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        Topmost = true;
        UseLayoutRounding = true;
        SnapsToDevicePixels = true;
        Closing += (sender, eventArgs) => { eventArgs.Cancel = !canClose; };

        var body = new StackPanel { Width = TrackWidth, Margin = new Thickness(0, 18, 0, 14) };
        var logo = new Image { Width = 56, Height = 47, HorizontalAlignment = HorizontalAlignment.Center,
            Stretch = Stretch.Uniform, Source = LoadLogo() };
        var heading = new TextBlock { Text = german ? "Paper wird aktualisiert" : "Updating Paper", FontSize = 23, FontWeight = FontWeights.SemiBold,
            Foreground = ink, TextAlignment = TextAlignment.Center, Margin = new Thickness(0, 1, 0, 0) };
        var version = new TextBlock { Text = args[3].Replace("-beta.", " Beta "), Foreground = muted,
            FontSize = 12, TextAlignment = TextAlignment.Center, Margin = new Thickness(0, 3, 0, 16) };
        body.Children.Add(logo);
        body.Children.Add(heading);
        body.Children.Add(version);

        fill = new Border { Width = 0, CornerRadius = new CornerRadius(3), Background = accent,
            HorizontalAlignment = HorizontalAlignment.Left, RenderTransform = movement };
        body.Children.Add(new Border { Height = 6, CornerRadius = new CornerRadius(3), Background = trackPaint,
            ClipToBounds = true, Child = fill });
        status = new TextBlock { Foreground = muted, FontSize = 12 };
        percentage = new TextBlock { Foreground = ink, FontSize = 12, HorizontalAlignment = HorizontalAlignment.Right };
        var labels = new Grid { Margin = new Thickness(0, 8, 0, 0) };
        labels.Children.Add(status);
        labels.Children.Add(percentage);
        body.Children.Add(labels);
        close = new Button { Content = "Close", Visibility = Visibility.Collapsed, Foreground = ink, Background = surface,
            BorderBrush = rim, Padding = new Thickness(12, 3, 12, 3), HorizontalAlignment = HorizontalAlignment.Right,
            Margin = new Thickness(0, 8, 0, 0) };
        close.Click += (sender, eventArgs) => Finish();
        body.Children.Add(close);

        Content = new Border { Margin = new Thickness(12), CornerRadius = new CornerRadius(16), Background = surface,
            BorderBrush = rim, BorderThickness = new Thickness(1), Child = body,
            Effect = new DropShadowEffect { Color = Colors.Black, Opacity = 0.23, ShadowDepth = 3, BlurRadius = 17 } };
        FontFamily = new FontFamily("Segoe UI");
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

    private BitmapImage LoadLogo()
    {
        string themeLogo = Path.Combine(folder, "logo.png");
        try
        {
            using (Stream source = File.Exists(themeLogo) ? File.OpenRead(themeLogo) :
                typeof(PaperUpdateWindow).Assembly.GetManifestResourceStream("PaperLogo"))
            {
                var bitmap = new BitmapImage();
                bitmap.BeginInit();
                bitmap.CacheOption = BitmapCacheOption.OnLoad;
                bitmap.StreamSource = source;
                bitmap.EndInit();
                return bitmap;
            }
        }
        catch { return null; }
    }

    private void Download(int percent)
    {
        status.Text = german ? "Update wird geladen" : "Downloading update";
        percentage.Text = percent.ToString(CultureInfo.InvariantCulture) + "%";
        fill.Width = TrackWidth * percent / 100;
    }

    private void Stage(string text)
    {
        status.Text = text;
        percentage.Text = "";
        if (movement.HasAnimatedProperties) return;
        fill.Width = SystemParameters.ClientAreaAnimation ? 76 : TrackWidth / 2;
        if (SystemParameters.ClientAreaAnimation)
            movement.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-76, TrackWidth,
                new Duration(TimeSpan.FromSeconds(1.35))) { RepeatBehavior = RepeatBehavior.Forever });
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
        else Failure(installed ? german ? "Paper braucht länger zum Starten." : "Paper is taking longer to open." : german ? "Installation fehlgeschlagen." : "Paper couldn’t install this update.");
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
        movement.BeginAnimation(TranslateTransform.XProperty, null);
        fill.Width = 0;
        status.Text = text;
        percentage.Text = "";
        close.Visibility = Visibility.Visible;
        canClose = true;
    }

    private void Finish()
    {
        canClose = true;
        Close();
    }

    protected override void OnClosed(EventArgs e)
    {
        if (args[0] == "apply")
        {
            TryDelete(Path.Combine(folder, "logo.png"));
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
