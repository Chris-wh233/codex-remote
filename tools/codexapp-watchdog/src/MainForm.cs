using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace CodexAppWatchdog
{
    internal sealed class ToggleSwitch : CheckBox
    {
        public ToggleSwitch()
        {
            AutoSize = false;
            Size = new Size(48, 26);
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
                | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnPaint(PaintEventArgs eventArgs)
        {
            eventArgs.Graphics.SmoothingMode =
                System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            Rectangle track = new Rectangle(1, 3, Width - 2, Height - 6);
            Color trackColor = Checked
                ? Color.FromArgb(13, 148, 136)
                : Color.FromArgb(203, 213, 225);

            using (SolidBrush trackBrush = new SolidBrush(trackColor))
            {
                eventArgs.Graphics.FillRoundedRectangle(trackBrush, track, track.Height);
            }

            int knobSize = track.Height - 4;
            int knobX = Checked ? track.Right - knobSize - 2 : track.Left + 2;
            using (SolidBrush knobBrush = new SolidBrush(Color.White))
            {
                eventArgs.Graphics.FillEllipse(
                    knobBrush,
                    new Rectangle(knobX, track.Top + 2, knobSize, knobSize));
            }
        }
    }

    internal static class GraphicsExtensions
    {
        public static void FillRoundedRectangle(
            this Graphics graphics,
            Brush brush,
            Rectangle bounds,
            int radius)
        {
            int diameter = radius;
            using (System.Drawing.Drawing2D.GraphicsPath path =
                new System.Drawing.Drawing2D.GraphicsPath())
            {
                path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
                path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
                path.AddArc(
                    bounds.Right - diameter,
                    bounds.Bottom - diameter,
                    diameter,
                    diameter,
                    0,
                    90);
                path.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
                path.CloseFigure();
                graphics.FillPath(brush, path);
            }
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly ProcessSupervisor supervisor = new ProcessSupervisor();
        private readonly EndpointHealthProbe healthProbe = new EndpointHealthProbe();
        private readonly AppSettings settings;
        private readonly System.Windows.Forms.Timer monitorTimer;
        private readonly RestartBudget restartBudget =
            new RestartBudget(5, TimeSpan.FromMinutes(30));

        private ToggleSwitch runToggle;
        private Label statusLabel;
        private TextBox npxPathTextBox;
        private NumericUpDown portInput;
        private NumericUpDown intervalInput;
        private CheckBox tunnelCheckBox;
        private TextBox passwordTextBox;
        private TextBox tunnelUrlTextBox;
        private Label pidValueLabel;
        private Label localUrlValueLabel;
        private Label nextCheckValueLabel;
        private RichTextBox logTextBox;
        private Button copyUrlButton;
        private Button openUrlButton;
        private Uri currentTunnelUrl;
        private int actualPort;
        private DateTime? nextCheckAt;
        private string cachedPassword = string.Empty;
        private bool requestedRunning;
        private bool checkInProgress;
        private bool restartInProgress;
        private int consecutiveFailures;
        private bool closing;

        public MainForm()
        {
            settings = SettingsStore.Load();
            monitorTimer = new System.Windows.Forms.Timer { Interval = 1000 };
            InitializeWindow();
            BuildLayout();
            LoadSettingsIntoControls();
            WireEvents();
            SetStatus("已停止", Color.FromArgb(100, 116, 139));
        }

        private void InitializeWindow()
        {
            Text = "CodexApp Watchdog";
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(920, 660);
            Size = new Size(980, 720);
            BackColor = Color.FromArgb(241, 245, 249);
            Font = new Font("Segoe UI", 9F);
            Icon = SystemIcons.Application;
        }

        private void BuildLayout()
        {
            Panel header = new Panel
            {
                Dock = DockStyle.Top,
                Height = 78,
                BackColor = Color.White,
                Padding = new Padding(24, 15, 24, 12)
            };

            Label title = new Label
            {
                Text = "CodexApp Watchdog",
                Font = new Font("Segoe UI Semibold", 17F),
                AutoSize = true,
                Location = new Point(24, 13),
                ForeColor = Color.FromArgb(15, 23, 42)
            };
            Label subtitle = new Label
            {
                Text = "本地启动、隧道监测与受控恢复",
                AutoSize = true,
                Location = new Point(26, 45),
                ForeColor = Color.FromArgb(100, 116, 139)
            };
            statusLabel = new Label
            {
                TextAlign = ContentAlignment.MiddleCenter,
                AutoSize = false,
                Size = new Size(92, 28),
                Anchor = AnchorStyles.Top | AnchorStyles.Right,
                Location = new Point(744, 24),
                BackColor = Color.FromArgb(241, 245, 249),
                ForeColor = Color.FromArgb(71, 85, 105)
            };
            runToggle = new ToggleSwitch
            {
                Anchor = AnchorStyles.Top | AnchorStyles.Right,
                Location = new Point(862, 25)
            };
            Label runLabel = new Label
            {
                Text = "运行",
                AutoSize = true,
                Anchor = AnchorStyles.Top | AnchorStyles.Right,
                Location = new Point(914, 31),
                ForeColor = Color.FromArgb(51, 65, 85)
            };

            header.Controls.Add(title);
            header.Controls.Add(subtitle);
            header.Controls.Add(statusLabel);
            header.Controls.Add(runToggle);
            header.Controls.Add(runLabel);
            header.Resize += delegate
            {
                statusLabel.Left = header.ClientSize.Width - 236;
                runToggle.Left = header.ClientSize.Width - 118;
                runLabel.Left = header.ClientSize.Width - 66;
            };
            Controls.Add(header);

            TableLayoutPanel body = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                Padding = new Padding(20),
                ColumnCount = 2,
                RowCount = 2,
                BackColor = BackColor
            };
            body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 48F));
            body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 52F));
            body.RowStyles.Add(new RowStyle(SizeType.Absolute, 300F));
            body.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            Controls.Add(body);

            GroupBox settingsGroup = CreateGroup("启动设置");
            settingsGroup.Dock = DockStyle.Fill;
            settingsGroup.Padding = new Padding(18, 22, 18, 14);
            body.Controls.Add(settingsGroup, 0, 0);

            TableLayoutPanel settingsLayout = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 3,
                RowCount = 6
            };
            settingsLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 94F));
            settingsLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            settingsLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 74F));
            for (int row = 0; row < 6; row++)
            {
                settingsLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40F));
            }

            npxPathTextBox = CreateTextBox();
            Button browseNpxButton = CreateButton("浏览");
            browseNpxButton.Click += BrowseNpx;
            AddSettingRow(settingsLayout, 0, "npx.cmd", npxPathTextBox, browseNpxButton);

            portInput = new NumericUpDown
            {
                Minimum = 1024,
                Maximum = 65535,
                Width = 120,
                BorderStyle = BorderStyle.FixedSingle
            };
            AddSettingRow(settingsLayout, 1, "本地端口", portInput, null);

            intervalInput = new NumericUpDown
            {
                Minimum = 1,
                Maximum = 120,
                Width = 120,
                BorderStyle = BorderStyle.FixedSingle
            };
            AddSettingRow(settingsLayout, 2, "检测间隔", intervalInput, CreateSuffixLabel("分钟"));

            tunnelCheckBox = new CheckBox
            {
                Text = "启动 TryCloudflare 临时隧道",
                AutoSize = true,
                ForeColor = Color.FromArgb(51, 65, 85)
            };
            AddSettingRow(settingsLayout, 3, "远程访问", tunnelCheckBox, null);

            passwordTextBox = CreateTextBox();
            passwordTextBox.UseSystemPasswordChar = true;
            Button showPasswordButton = CreateButton("显示");
            showPasswordButton.MouseDown += delegate { passwordTextBox.UseSystemPasswordChar = false; };
            showPasswordButton.MouseUp += delegate { passwordTextBox.UseSystemPasswordChar = true; };
            showPasswordButton.MouseLeave += delegate { passwordTextBox.UseSystemPasswordChar = true; };
            AddSettingRow(settingsLayout, 4, "访问密码", passwordTextBox, showPasswordButton);

            Label passwordHint = new Label
            {
                Text = "密码仅缓存在本程序内存中，关闭程序后即失效。",
                AutoSize = true,
                ForeColor = Color.FromArgb(100, 116, 139),
                Margin = new Padding(3, 8, 3, 0)
            };
            settingsLayout.Controls.Add(passwordHint, 1, 5);
            settingsLayout.SetColumnSpan(passwordHint, 2);
            settingsGroup.Controls.Add(settingsLayout);

            GroupBox statusGroup = CreateGroup("运行状态");
            statusGroup.Dock = DockStyle.Fill;
            statusGroup.Padding = new Padding(18, 22, 18, 14);
            body.Controls.Add(statusGroup, 1, 0);

            TableLayoutPanel statusLayout = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 3,
                RowCount = 6
            };
            statusLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 94F));
            statusLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            statusLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 78F));
            for (int row = 0; row < 6; row++)
            {
                statusLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40F));
            }

            pidValueLabel = CreateValueLabel("-");
            AddSettingRow(statusLayout, 0, "进程 PID", pidValueLabel, null);
            localUrlValueLabel = CreateValueLabel("-");
            AddSettingRow(statusLayout, 1, "本地地址", localUrlValueLabel, null);
            nextCheckValueLabel = CreateValueLabel("监测尚未开始");
            AddSettingRow(statusLayout, 2, "下次检测", nextCheckValueLabel, null);

            tunnelUrlTextBox = CreateTextBox();
            tunnelUrlTextBox.ReadOnly = true;
            copyUrlButton = CreateButton("复制");
            copyUrlButton.Enabled = false;
            copyUrlButton.Click += delegate
            {
                if (!string.IsNullOrWhiteSpace(tunnelUrlTextBox.Text))
                {
                    Clipboard.SetText(tunnelUrlTextBox.Text);
                }
            };
            AddSettingRow(statusLayout, 3, "临时域名", tunnelUrlTextBox, copyUrlButton);

            openUrlButton = CreateButton("打开");
            openUrlButton.Enabled = false;
            openUrlButton.Click += OpenTunnelUrl;
            statusLayout.Controls.Add(openUrlButton, 2, 4);

            Label recoveryHint = new Label
            {
                Text = "连续探测失败后才会恢复，避免一次网络抖动触发重启。",
                AutoSize = true,
                ForeColor = Color.FromArgb(100, 116, 139),
                Margin = new Padding(3, 8, 3, 0)
            };
            statusLayout.Controls.Add(recoveryHint, 1, 5);
            statusLayout.SetColumnSpan(recoveryHint, 2);
            statusGroup.Controls.Add(statusLayout);

            GroupBox logGroup = CreateGroup("事件日志");
            logGroup.Dock = DockStyle.Fill;
            logGroup.Padding = new Padding(12, 22, 12, 12);
            body.Controls.Add(logGroup, 0, 1);
            body.SetColumnSpan(logGroup, 2);

            logTextBox = new RichTextBox
            {
                Dock = DockStyle.Fill,
                ReadOnly = true,
                BorderStyle = BorderStyle.None,
                BackColor = Color.FromArgb(15, 23, 42),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Cascadia Mono", 9F),
                DetectUrls = false
            };
            logGroup.Controls.Add(logTextBox);
        }

        private void WireEvents()
        {
            runToggle.CheckedChanged += RunToggleChanged;
            monitorTimer.Tick += MonitorTimerTick;
            tunnelCheckBox.CheckedChanged += delegate
            {
                passwordTextBox.Enabled = tunnelCheckBox.Checked || !runToggle.Checked;
            };
            supervisor.LogLine += delegate(string line)
            {
                SafeUi(delegate { AppendLog(line); });
            };
            supervisor.TunnelUrlDiscovered += delegate(Uri uri)
            {
                SafeUi(delegate
                {
                    tunnelUrlTextBox.Text = uri.AbsoluteUri;
                    currentTunnelUrl = uri;
                    copyUrlButton.Enabled = true;
                    openUrlButton.Enabled = true;
                    SetStatus("隧道已建立", Color.FromArgb(13, 148, 136));
                    ScheduleCheck(TimeSpan.FromSeconds(3));
                });
            };
            supervisor.BoundPortDiscovered += delegate(int port)
            {
                SafeUi(delegate
                {
                    actualPort = port;
                    localUrlValueLabel.Text = "http://127.0.0.1:" + port;
                    if (!tunnelCheckBox.Checked)
                    {
                        ScheduleCheck(TimeSpan.FromSeconds(2));
                    }
                });
            };
            supervisor.ProcessExited += delegate(int exitCode)
            {
                SafeUi(delegate
                {
                    if (requestedRunning && !restartInProgress)
                    {
                        BeginUnexpectedExitRecovery(exitCode);
                    }
                });
            };
            FormClosing += HandleFormClosing;
        }

        private async void RunToggleChanged(object sender, EventArgs eventArgs)
        {
            if (runToggle.Checked)
            {
                try
                {
                    ValidateStartInputs();
                    SaveControlsToSettings();
                    requestedRunning = true;
                    cachedPassword = passwordTextBox.Text;
                    actualPort = Decimal.ToInt32(portInput.Value);
                    currentTunnelUrl = null;
                    consecutiveFailures = 0;
                    restartBudget.Reset();
                    SetControlsEnabled(false);
                    tunnelUrlTextBox.Clear();
                    copyUrlButton.Enabled = false;
                    openUrlButton.Enabled = false;
                    SetStatus("正在启动", Color.FromArgb(217, 119, 6));
                    StartSupervisedProcess();
                    pidValueLabel.Text = supervisor.ProcessId.HasValue
                        ? supervisor.ProcessId.Value.ToString()
                        : "-";
                    localUrlValueLabel.Text =
                        "http://127.0.0.1:" + Decimal.ToInt32(portInput.Value);
                }
                catch (Exception error)
                {
                    requestedRunning = false;
                    AppendLog("启动失败：" + error.Message);
                    SetStatus("启动失败", Color.FromArgb(220, 38, 38));
                    runToggle.Checked = false;
                    SetControlsEnabled(true);
                }
            }
            else
            {
                requestedRunning = false;
                monitorTimer.Stop();
                nextCheckAt = null;
                checkInProgress = false;
                SetStatus("正在停止", Color.FromArgb(217, 119, 6));
                SetControlsEnabled(false);
                await supervisor.StopAsync();
                pidValueLabel.Text = "-";
                localUrlValueLabel.Text = "-";
                nextCheckValueLabel.Text = "监测尚未开始";
                tunnelUrlTextBox.Clear();
                currentTunnelUrl = null;
                copyUrlButton.Enabled = false;
                openUrlButton.Enabled = false;
                SetStatus("已停止", Color.FromArgb(100, 116, 139));
                if (!closing)
                {
                    SetControlsEnabled(true);
                }
            }
        }

        private void StartSupervisedProcess()
        {
            supervisor.Start(new LaunchOptions
            {
                NpxPath = npxPathTextBox.Text.Trim(),
                Port = Decimal.ToInt32(portInput.Value),
                UseTunnel = tunnelCheckBox.Checked,
                Password = cachedPassword
            });
        }

        private async void MonitorTimerTick(object sender, EventArgs eventArgs)
        {
            if (!requestedRunning || checkInProgress || restartInProgress)
            {
                return;
            }

            if (!nextCheckAt.HasValue)
            {
                return;
            }

            TimeSpan remaining = nextCheckAt.Value - DateTime.Now;
            if (remaining > TimeSpan.Zero)
            {
                nextCheckValueLabel.Text = FormatRemaining(remaining);
                return;
            }

            await RunHealthCheckAsync();
        }

        private async Task RunHealthCheckAsync()
        {
            if (checkInProgress || !requestedRunning)
            {
                return;
            }

            checkInProgress = true;
            nextCheckAt = null;
            nextCheckValueLabel.Text = "正在检测";
            SetStatus("正在检测", Color.FromArgb(2, 132, 199));

            try
            {
                Uri localUri = new Uri("http://127.0.0.1:" + actualPort + "/");
                HealthProbeResult localResult = await healthProbe.ProbeAsync(
                    localUri,
                    CancellationToken.None);
                AppendProbeLog("本地", localResult);

                HealthProbeResult tunnelResult = null;
                if (localResult.Success && tunnelCheckBox.Checked)
                {
                    if (currentTunnelUrl == null)
                    {
                        tunnelResult = HealthProbeResult.Failed(
                            null,
                            TimeSpan.Zero,
                            "尚未捕获临时域名");
                    }
                    else
                    {
                        tunnelResult = await healthProbe.ProbeAsync(
                            currentTunnelUrl,
                            CancellationToken.None);
                    }
                    AppendProbeLog("Tunnel", tunnelResult);
                }

                bool healthy = localResult.Success
                    && (!tunnelCheckBox.Checked
                        || (tunnelResult != null && tunnelResult.Success));
                if (healthy)
                {
                    consecutiveFailures = 0;
                    SetStatus("运行正常", Color.FromArgb(13, 148, 136));
                    ScheduleCheck(TimeSpan.FromMinutes(
                        Decimal.ToInt32(intervalInput.Value)));
                    return;
                }

                consecutiveFailures++;
                if (consecutiveFailures == 1)
                {
                    SetStatus("等待复核", Color.FromArgb(217, 119, 6));
                    AppendLog("检测失败，将在 10 秒后复核；暂不重启。");
                    ScheduleCheck(TimeSpan.FromSeconds(10));
                    return;
                }

                await RestartAfterFailureAsync(
                    localResult.Success ? "公网 Tunnel 不可用" : "本地服务不可用");
            }
            finally
            {
                checkInProgress = false;
            }
        }

        private async Task RestartAfterFailureAsync(string reason)
        {
            if (!requestedRunning || restartInProgress)
            {
                return;
            }

            if (!restartBudget.CanRestart(DateTime.Now))
            {
                SetStatus("自动恢复已暂停", Color.FromArgb(220, 38, 38));
                AppendLog("30 分钟内已自动重启 5 次。为避免重启循环，自动恢复已暂停。");
                nextCheckValueLabel.Text = "请手动关闭后重试";
                return;
            }

            restartInProgress = true;
            try
            {
                SetStatus("正在恢复", Color.FromArgb(217, 119, 6));
                AppendLog(reason + "，正在执行受控重启。");
                nextCheckAt = null;
                await supervisor.StopAsync();
                if (!requestedRunning)
                {
                    return;
                }

                await Task.Delay(2000);
                currentTunnelUrl = null;
                tunnelUrlTextBox.Clear();
                copyUrlButton.Enabled = false;
                openUrlButton.Enabled = false;
                consecutiveFailures = 0;
                restartBudget.Record(DateTime.Now);
                StartSupervisedProcess();
                pidValueLabel.Text = supervisor.ProcessId.HasValue
                    ? supervisor.ProcessId.Value.ToString()
                    : "-";
                SetStatus("等待新隧道", Color.FromArgb(217, 119, 6));
                ScheduleCheck(TimeSpan.FromSeconds(45));
            }
            catch (Exception error)
            {
                AppendLog("自动重启失败：" + error.Message);
                SetStatus("恢复失败", Color.FromArgb(220, 38, 38));
                ScheduleCheck(TimeSpan.FromSeconds(30));
            }
            finally
            {
                restartInProgress = false;
            }
        }

        private async void BeginUnexpectedExitRecovery(int exitCode)
        {
            if (!requestedRunning || restartInProgress)
            {
                return;
            }

            consecutiveFailures = 2;
            await RestartAfterFailureAsync("codexapp 意外退出，退出码 " + exitCode);
        }

        private void ScheduleCheck(TimeSpan delay)
        {
            if (!requestedRunning)
            {
                return;
            }

            nextCheckAt = DateTime.Now.Add(delay);
            nextCheckValueLabel.Text = FormatRemaining(delay);
            monitorTimer.Start();
        }

        private void AppendProbeLog(string target, HealthProbeResult result)
        {
            string code = result.StatusCode.HasValue
                ? "HTTP " + result.StatusCode.Value
                : "无 HTTP 响应";
            AppendLog(
                target
                + "检测："
                + (result.Success ? "正常" : "失败")
                + "，"
                + code
                + "，"
                + Math.Round(result.Elapsed.TotalSeconds, 2)
                + " 秒，"
                + result.Detail);
        }

        private static string FormatRemaining(TimeSpan remaining)
        {
            int totalSeconds = Math.Max(0, (int)Math.Ceiling(remaining.TotalSeconds));
            if (totalSeconds < 60)
            {
                return totalSeconds + " 秒后";
            }

            int minutes = totalSeconds / 60;
            int seconds = totalSeconds % 60;
            return minutes + " 分 " + seconds + " 秒后";
        }

        private void ValidateStartInputs()
        {
            if (string.IsNullOrWhiteSpace(npxPathTextBox.Text)
                || !File.Exists(npxPathTextBox.Text.Trim()))
            {
                throw new InvalidOperationException("请选择有效的 npx.cmd。");
            }

            if (tunnelCheckBox.Checked && string.IsNullOrWhiteSpace(passwordTextBox.Text))
            {
                throw new InvalidOperationException("启用 Tunnel 时必须输入访问密码。");
            }
        }

        private void LoadSettingsIntoControls()
        {
            npxPathTextBox.Text = settings.NpxPath ?? string.Empty;
            portInput.Value = Math.Max(portInput.Minimum, Math.Min(portInput.Maximum, settings.Port));
            intervalInput.Value = Math.Max(
                intervalInput.Minimum,
                Math.Min(intervalInput.Maximum, settings.MonitorIntervalMinutes));
            tunnelCheckBox.Checked = settings.UseTunnel;
        }

        private void SaveControlsToSettings()
        {
            settings.NpxPath = npxPathTextBox.Text.Trim();
            settings.Port = Decimal.ToInt32(portInput.Value);
            settings.MonitorIntervalMinutes = Decimal.ToInt32(intervalInput.Value);
            settings.UseTunnel = tunnelCheckBox.Checked;
            SettingsStore.Save(settings);
        }

        private void SetControlsEnabled(bool enabled)
        {
            npxPathTextBox.Enabled = enabled;
            portInput.Enabled = enabled;
            intervalInput.Enabled = enabled;
            tunnelCheckBox.Enabled = enabled;
            passwordTextBox.Enabled = enabled;
        }

        private void SetStatus(string text, Color accent)
        {
            statusLabel.Text = text;
            statusLabel.ForeColor = accent;
            statusLabel.BackColor = Color.FromArgb(
                245,
                Math.Min(255, accent.R + 225),
                Math.Min(255, accent.G + 225),
                Math.Min(255, accent.B + 225));
        }

        private void AppendLog(string line)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                return;
            }

            string timestamped = DateTime.Now.ToString("HH:mm:ss") + "  " + line.Trim();
            logTextBox.AppendText(timestamped + Environment.NewLine);
            if (logTextBox.Lines.Length > 600)
            {
                string[] lines = logTextBox.Lines;
                logTextBox.Lines = new ArraySegment<string>(
                    lines,
                    lines.Length - 500,
                    500).ToArray();
            }
            logTextBox.SelectionStart = logTextBox.TextLength;
            logTextBox.ScrollToCaret();
        }

        private async void HandleFormClosing(object sender, FormClosingEventArgs eventArgs)
        {
            if (closing)
            {
                return;
            }

            closing = true;
            eventArgs.Cancel = true;
            requestedRunning = false;
            monitorTimer.Stop();
            runToggle.Enabled = false;
            await supervisor.StopAsync();
            passwordTextBox.Clear();
            cachedPassword = string.Empty;
            healthProbe.Dispose();
            monitorTimer.Dispose();
            supervisor.Dispose();
            eventArgs.Cancel = false;
            Close();
        }

        private void BrowseNpx(object sender, EventArgs eventArgs)
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = "选择 npx.cmd";
                dialog.Filter = "npx.cmd|npx.cmd|命令脚本 (*.cmd)|*.cmd|所有文件 (*.*)|*.*";
                if (dialog.ShowDialog(this) == DialogResult.OK)
                {
                    npxPathTextBox.Text = dialog.FileName;
                }
            }
        }

        private void OpenTunnelUrl(object sender, EventArgs eventArgs)
        {
            if (string.IsNullOrWhiteSpace(tunnelUrlTextBox.Text))
            {
                return;
            }

            Process.Start(new ProcessStartInfo
            {
                FileName = tunnelUrlTextBox.Text,
                UseShellExecute = true
            });
        }

        private void SafeUi(Action action)
        {
            if (IsDisposed || Disposing)
            {
                return;
            }

            if (InvokeRequired)
            {
                BeginInvoke(action);
            }
            else
            {
                action();
            }
        }

        private static GroupBox CreateGroup(string title)
        {
            return new GroupBox
            {
                Text = title,
                Font = new Font("Segoe UI Semibold", 10F),
                ForeColor = Color.FromArgb(30, 41, 59),
                BackColor = Color.White,
                Margin = new Padding(6)
            };
        }

        private static TextBox CreateTextBox()
        {
            return new TextBox
            {
                Dock = DockStyle.Fill,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Segoe UI", 9F),
                Margin = new Padding(3, 5, 3, 5)
            };
        }

        private static Button CreateButton(string text)
        {
            return new Button
            {
                Text = text,
                FlatStyle = FlatStyle.Flat,
                Height = 28,
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(248, 250, 252),
                ForeColor = Color.FromArgb(51, 65, 85),
                Margin = new Padding(4, 4, 2, 4)
            };
        }

        private static Label CreateValueLabel(string text)
        {
            return new Label
            {
                Text = text,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                ForeColor = Color.FromArgb(51, 65, 85),
                AutoEllipsis = true
            };
        }

        private static Label CreateSuffixLabel(string text)
        {
            return new Label
            {
                Text = text,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                ForeColor = Color.FromArgb(100, 116, 139)
            };
        }

        private static void AddSettingRow(
            TableLayoutPanel layout,
            int row,
            string label,
            Control value,
            Control trailing)
        {
            Label nameLabel = new Label
            {
                Text = label,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                ForeColor = Color.FromArgb(71, 85, 105),
                Font = new Font("Segoe UI", 9F)
            };
            layout.Controls.Add(nameLabel, 0, row);
            layout.Controls.Add(value, 1, row);
            if (trailing != null)
            {
                layout.Controls.Add(trailing, 2, row);
            }
        }
    }
}
