using System.Collections.ObjectModel;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using Microsoft.Win32;
using Forms = System.Windows.Forms;

namespace Vidh.Desktop;

public partial class MainWindow : Window
{
    private const string BaseUrl = "http://127.0.0.1:4177";
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private readonly DispatcherTimer _refreshTimer = new() { Interval = TimeSpan.FromSeconds(20) };
    private readonly ObservableCollection<WorkstreamView> _workstreams = new();
    private readonly ObservableCollection<TaskView> _tasks = new();
    private readonly Forms.NotifyIcon _tray = new();
    private Process? _backend;
    private bool _allowExit;
    private bool _startupReady;
    private string _dataDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vishn", "Vidh", "data");

    public MainWindow()
    {
        InitializeComponent();
        WorkstreamsList.ItemsSource = _workstreams;
        TasksList.ItemsSource = _tasks;
        _tray.Text = "Vishn — Company operator";
        _tray.Icon = System.Drawing.SystemIcons.Application;
        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add("Open Vishn", null, (_, _) => Dispatcher.Invoke(ShowFromTray));
        menu.Items.Add("Run cycle now", null, async (_, _) => await Dispatcher.InvokeAsync(RunCycleAsync));
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, _) => Dispatcher.Invoke(ExitApplication));
        _tray.ContextMenuStrip = menu;
        _tray.DoubleClick += (_, _) => Dispatcher.Invoke(ShowFromTray);
        _refreshTimer.Tick += async (_, _) => await RefreshAsync();
        Loaded += async (_, _) =>
        {
            StartupCheckBox.IsChecked = IsStartupEnabled();
            _startupReady = true;
            if (Environment.GetCommandLineArgs().Contains("--background")) { Hide(); _tray.Visible = true; }
            await StartAsync();
        };
        Closing += OnClosing;
    }

    private string? FindRuntimeRoot()
    {
        var packaged = Path.Combine(AppContext.BaseDirectory, "runtime");
        if (File.Exists(Path.Combine(packaged, "src", "server.js"))) return packaged;
        var current = new DirectoryInfo(AppContext.BaseDirectory);
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName, "src", "server.js"))) return current.FullName;
            current = current.Parent;
        }
        return null;
    }

    private async Task StartAsync()
    {
        Directory.CreateDirectory(_dataDirectory);
        var runtime = FindRuntimeRoot();
        if (runtime is null)
        {
            RuntimeStatus.Text = "Runtime files not found";
            EvidenceText.Text = "The bundled backend is missing. Reinstall the desktop package; do not launch the browser dashboard as a substitute.";
            return;
        }

        var healthy = await IsBackendHealthyAsync();
        if (!healthy)
        {
            var bundledNode = Path.Combine(runtime, "node.exe");
            var node = File.Exists(bundledNode) ? bundledNode : "node";
            var start = new ProcessStartInfo(node, "src/server.js")
            {
                WorkingDirectory = runtime,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            start.Environment["PATH"] = runtime + Path.PathSeparator + (Environment.GetEnvironmentVariable("PATH") ?? "");
            start.Environment["HOST"] = "127.0.0.1";
            start.Environment["PORT"] = "4177";
            start.Environment["SESHA_DATA_DIR"] = _dataDirectory;
            start.Environment["VIDH_OPERATOR_INTERVAL_MS"] = "1800000";
            try
            {
                _backend = Process.Start(start);
                if (_backend is not null)
                {
                    _backend.OutputDataReceived += (_, e) => { if (e.Data is not null) AppendLog(e.Data); };
                    _backend.ErrorDataReceived += (_, e) => { if (e.Data is not null) AppendLog("ERROR: " + e.Data); };
                    _backend.BeginOutputReadLine();
                    _backend.BeginErrorReadLine();
                }
            }
            catch (Exception ex)
            {
                RuntimeStatus.Text = "Could not start local engine";
                EvidenceText.Text = ex.Message;
                return;
            }
        }

        var deadline = DateTime.UtcNow.AddSeconds(35);
        while (DateTime.UtcNow < deadline && !await IsBackendHealthyAsync())
        {
            if (_backend is { HasExited: true })
            {
                RuntimeStatus.Text = "Engine stopped";
                EvidenceText.Text = "The local engine exited during startup. Check the runtime log.";
                return;
            }
            await Task.Delay(500);
        }

        if (!await IsBackendHealthyAsync())
        {
            RuntimeStatus.Text = "Engine unavailable";
            EvidenceText.Text = "The local API did not become ready. Check that port 4177 is free.";
            return;
        }

        RuntimeStatus.Text = "Running on this desktop";
        _refreshTimer.Start();
        await RefreshAsync();
    }

    private async Task<bool> IsBackendHealthyAsync()
    {
        try
        {
            using var response = await _http.GetAsync(BaseUrl + "/api/health");
            return response.IsSuccessStatusCode;
        }
        catch { return false; }
    }

    private async Task RefreshAsync()
    {
        try
        {
            using var response = await _http.GetAsync(BaseUrl + "/api/company/operator");
            response.EnsureSuccessStatusCode();
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var root = document.RootElement;
            CycleCountText.Text = root.TryGetProperty("cycleCount", out var count) ? count.ToString() : "0";
            LastCycleText.Text = root.TryGetProperty("lastCycleAt", out var last) && last.ValueKind == JsonValueKind.String
                ? "Last cycle: " + DateTime.Parse(last.GetString()!).ToLocalTime().ToString("g")
                : "First cycle in progress";
            var latest = root.TryGetProperty("latest", out var latestElement) ? latestElement : default;
            var observation = latest.ValueKind == JsonValueKind.Object && latest.TryGetProperty("observation", out var obs) ? obs : default;
            var product = observation.ValueKind == JsonValueKind.Object && observation.TryGetProperty("product", out var prod) ? prod : default;
            ResponsibilityCountText.Text = product.ValueKind == JsonValueKind.Object && product.TryGetProperty("responsibilityCount", out var rc) ? rc.ToString() : "0";
            AssetCountText.Text = product.ValueKind == JsonValueKind.Object && product.TryGetProperty("assetCount", out var ac) ? ac.ToString() : "0";

            _workstreams.Clear();
            if (root.TryGetProperty("goals", out var goals) && goals.ValueKind == JsonValueKind.Array)
            {
                foreach (var goal in goals.EnumerateArray())
                    _workstreams.Add(new WorkstreamView(ReadString(goal, "title"), ReadString(goal, "status"), "A standing company objective."));
            }

            _tasks.Clear();
            if (root.TryGetProperty("tasks", out var tasks) && tasks.ValueKind == JsonValueKind.Array)
            {
                foreach (var task in tasks.EnumerateArray().Take(100))
                    _tasks.Add(new TaskView(ReadString(task, "title"), ReadString(task, "description"), ReadString(task, "workstream"), ReadString(task, "status")));
            }
            QueueCountText.Text = $"{_tasks.Count} tasks shown · updates every 20 seconds";
            var status = latest.ValueKind == JsonValueKind.Object ? ReadString(latest, "status") : "starting";
            RuntimeStatus.Text = "Running · " + status.Replace('_', ' ');
            var achievements = latest.ValueKind == JsonValueKind.Object && latest.TryGetProperty("verifiedAchievements", out var a) && a.ValueKind == JsonValueKind.Array
                ? string.Join("  ", a.EnumerateArray().Select(x => x.GetString()).Where(x => !string.IsNullOrWhiteSpace(x)))
                : "No verified achievements recorded yet.";
            EvidenceText.Text = achievements;
        }
        catch (Exception ex)
        {
            RuntimeStatus.Text = "Connection interrupted";
            EvidenceText.Text = ex.Message;
        }
    }

    private static string ReadString(JsonElement item, string property) =>
        item.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : "";

    private async void RunCycle_Click(object sender, RoutedEventArgs e) => await RunCycleAsync();

    private async Task RunCycleAsync()
    {
        RunCycleButton.IsEnabled = false;
        try
        {
            using var response = await _http.PostAsync(BaseUrl + "/api/company/operator/cycle", null);
            response.EnsureSuccessStatusCode();
            await RefreshAsync();
        }
        catch (Exception ex) { EvidenceText.Text = "Cycle request failed: " + ex.Message; }
        finally { RunCycleButton.IsEnabled = true; }
    }

    private async void AddTask_Click(object sender, RoutedEventArgs e)
    {
        var title = NewTaskTitle.Text.Trim();
        if (title.Length < 4) { EvidenceText.Text = "Enter a task title of at least four characters."; return; }
        var selected = (NewTaskStream.SelectedItem as ComboBoxItem)?.Content?.ToString() ?? "product";
        try
        {
            using var response = await _http.PostAsJsonAsync(BaseUrl + "/api/company/operator/tasks", new
            {
                title,
                description = "Added from the native desktop operator.",
                workstream = selected,
                priority = 2
            });
            response.EnsureSuccessStatusCode();
            NewTaskTitle.Clear();
            await RefreshAsync();
        }
        catch (Exception ex) { EvidenceText.Text = "Could not add task: " + ex.Message; }
    }

    private bool IsStartupEnabled()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", false);
        return key?.GetValue("VishnCompanyOperator") is string;
    }

    private void Startup_Changed(object sender, RoutedEventArgs e)
    {
        if (!_startupReady) return;
        using var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
        if (StartupCheckBox.IsChecked == true)
            key.SetValue("VishnCompanyOperator", string.Concat("\"", Environment.ProcessPath, "\" --background"));
        else
            key.DeleteValue("VishnCompanyOperator", false);
    }

    private void OpenData_Click(object sender, RoutedEventArgs e)
    {
        Directory.CreateDirectory(_dataDirectory);
        Process.Start(new ProcessStartInfo("explorer.exe", _dataDirectory) { UseShellExecute = true });
    }

    private void ShowFromTray()
    {
        Show();
        WindowState = WindowState.Normal;
        Activate();
    }

    private void OnClosing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (_allowExit) return;
        e.Cancel = true;
        Hide();
        _tray.Visible = true;
        _tray.ShowBalloonTip(1800, "Vishn is still running", "The company operator continues in the system tray.", Forms.ToolTipIcon.Info);
    }

    private void ExitApplication()
    {
        _allowExit = true;
        _refreshTimer.Stop();
        _tray.Visible = false;
        _tray.Dispose();
        try
        {
            if (_backend is { HasExited: false }) _backend.Kill(entireProcessTree: true);
        }
        catch { }
        Dispatcher.Invoke(Close);
    }

    private static void AppendLog(string line)
    {
        try
        {
            var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vishn", "Vidh", "logs");
            Directory.CreateDirectory(directory);
            File.AppendAllText(Path.Combine(directory, "runtime.log"), DateTimeOffset.Now.ToString("O") + " " + line + Environment.NewLine);
        }
        catch { }
    }
}

public sealed record WorkstreamView(string Title, string Status, string Description);
public sealed record TaskView(string Title, string Description, string Workstream, string Status)
{
    public string WorkstreamLabel => Workstream.ToUpperInvariant();
}
