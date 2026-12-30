using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace PoreDesktop
{
    internal static class Program
    {
        private const string BaseUrl = "http://127.0.0.1:45771";
        private const string PingUrl = BaseUrl + "/__pore_ping";
        private const string HeartbeatUrl = BaseUrl + "/__pore_heartbeat";
        private const string ByeUrl = BaseUrl + "/__pore_bye";
        private const string QuickCaptureUrl = BaseUrl + "/__pore_quick_capture";
        private const string CofreUrl = BaseUrl + "/__pore_cofre/";
        private const string AppUrl = BaseUrl + "/?desktop=1";
        private const string ExtensionsStoreUrl = "https://chromewebstore.google.com/search/QuillBot";
        private const string TrayMutexName = "Local\\PoreNotesTrayApp_v1";
        private const string ShowWindowEventName = "Local\\PoreNotesShowWindow_v1";
        private const string StartupRunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string StartupValueName = "PoreNotes";

        private static QuickCaptureForm activeCaptureForm = null;
        private static PoreMainWindow activeMainWindow = null;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string lpPathName);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        internal static extern bool SetForegroundWindow(IntPtr hWnd);

        [STAThread]
        private static int Main(string[] args)
        {
            SetProcessDPIAware();
            ConfigureAssemblyAndNativePaths(AppDomain.CurrentDomain.BaseDirectory);
            return RunCore(args);
        }

        private static void ConfigureAssemblyAndNativePaths(string exeDir)
        {
            string libDir = Path.Combine(exeDir, "desktop", "lib");
            try
            {
                if (Directory.Exists(libDir))
                {
                    SetDllDirectory(libDir);
                }
            }
            catch
            {
                // fallback to default probing
            }

            AppDomain.CurrentDomain.AssemblyResolve += (sender, eventArgs) =>
            {
                try
                {
                    AssemblyName name = new AssemblyName(eventArgs.Name);
                    string candidate = Path.Combine(libDir, name.Name + ".dll");
                    if (File.Exists(candidate))
                    {
                        return Assembly.LoadFrom(candidate);
                    }
                }
                catch
                {
                    // ignore and let CLR resolve
                }
                return null;
            };
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int RunCore(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string distIndex = Path.Combine(exeDir, "dist", "index.html");
            string serverScript = Path.Combine(exeDir, "desktop", "pore-server.mjs");

            if (!File.Exists(distIndex) || !File.Exists(serverScript))
            {
                MessageBox.Show(
                    "Build de producao nao encontrado em dist/.\nExecute 'npm run desktop:build' na pasta do projeto.",
                    "pore.",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                return 1;
            }

            if (!EnsureServerAlive(exeDir, serverScript))
            {
                MessageBox.Show(
                    "Nao foi possivel iniciar o servidor local do pore. (verifique se o Node.js esta instalado).",
                    "pore.",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            bool captureOnly = HasArg(args, "--capture");
            bool openOnly = HasArg(args, "--open-only");
            bool trayOnly = HasArg(args, "--tray-only");

            if (captureOnly)
            {
                ShowQuickCaptureDialog();
                return 0;
            }

            bool createdNew;
            using (Mutex trayMutex = new Mutex(true, TrayMutexName, out createdNew))
            {
                if (!createdNew)
                {
                    if (trayOnly)
                    {
                        return 0;
                    }

                    try
                    {
                        using (EventWaitHandle existingSignal = EventWaitHandle.OpenExisting(ShowWindowEventName))
                        {
                            existingSignal.Set();
                            return 0;
                        }
                    }
                    catch
                    {
                        using (PoreMainWindow standalone = new PoreMainWindow(true))
                        {
                            activeMainWindow = standalone;
                            Application.Run(standalone);
                            activeMainWindow = null;
                        }
                        return 0;
                    }
                }

                if (openOnly)
                {
                    using (PoreMainWindow standalone = new PoreMainWindow(true))
                    {
                        activeMainWindow = standalone;
                        Application.Run(standalone);
                        activeMainWindow = null;
                    }
                    return 0;
                }

                using (EventWaitHandle showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, ShowWindowEventName))
                {
                    if (!trayOnly)
                    {
                        ShowOrFocusMainWindow(false);
                    }
                    RunTrayLoop(showSignal);
                }
            }

            return 0;
        }

        internal static void ShowOrFocusMainWindow(bool exitOnClose)
        {
            if (activeMainWindow != null && !activeMainWindow.IsDisposed)
            {
                activeMainWindow.RestoreAndActivate();
                return;
            }

            activeMainWindow = new PoreMainWindow(exitOnClose);
            activeMainWindow.FormClosed += (s, e) =>
            {
                if (ReferenceEquals(activeMainWindow, s))
                {
                    activeMainWindow = null;
                }
            };
            activeMainWindow.Show();
            activeMainWindow.RestoreAndActivate();
        }

        private static bool HasArg(string[] args, string flag)
        {
            if (args == null) return false;
            foreach (string a in args)
            {
                if (string.Equals(a, flag, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            return false;
        }

        private static bool EnsureServerAlive(string exeDir, string serverScript)
        {
            if (IsServerAlive()) return true;
            if (!StartLocalServer(exeDir, serverScript)) return false;

            DateTime deadline = DateTime.UtcNow.AddSeconds(5);
            while (DateTime.UtcNow < deadline && !IsServerAlive())
            {
                Thread.Sleep(90);
            }
            return IsServerAlive();
        }

        private static void RunTrayLoop(EventWaitHandle showSignal)
        {
            Icon appIcon = null;
            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                appIcon = SystemIcons.Application;
            }

            NotifyIcon trayIcon = new NotifyIcon();
            trayIcon.Icon = appIcon ?? SystemIcons.Application;
            trayIcon.Text = "pore. — Ctrl+Alt+N nota · Ctrl+Alt+V cópias";

            // The tray menu, in the same dark style as the clipboard window (ClipboardPicker.cs).
            ContextMenuStrip menu = PoreMenu.Create();
            MenuHeader header = new MenuHeader(appIcon);
            header.Click += (s, e) => ShowOrFocusMainWindow(false);

            ToolStripMenuItem openItem = PoreMenu.Item("Abrir o pore.", "window", "Ctrl+Alt+Shift+P");
            openItem.Font = ClipUi.StrongFont;
            openItem.Click += (s, e) => ShowOrFocusMainWindow(false);

            ToolStripMenuItem captureItem = PoreMenu.Item("Captura rápida", "edit", "Ctrl+Alt+N");
            captureItem.Click += (s, e) => ShowQuickCaptureDialog();

            ToolStripMenuItem vaultItem = PoreMenu.Item("Abrir pasta das notas", "folder", null);
            vaultItem.Click += (s, e) => OpenVaultFolder();

            ToolStripMenuItem extensionsItem = PoreMenu.Item("Extensões e corretor", "grid", null);
            extensionsItem.ToolTipText = "QuillBot e extensões da Chrome Web Store";
            extensionsItem.Click += (s, e) => LaunchExtensionsWindow();

            ToolStripMenuItem desktopShortcutItem = PoreMenu.Item("Criar atalho na Área de Trabalho", "monitor", null);
            desktopShortcutItem.Click += (s, e) =>
            {
                if (CreateDesktopShortcut())
                {
                    trayIcon.ShowBalloonTip(2500, "pore.", "Atalho criado na Área de Trabalho.", ToolTipIcon.Info);
                }
            };

            ToolStripMenuItem autoStartItem = PoreMenu.Toggle("Iniciar com o Windows", "power");
            autoStartItem.Checked = IsStartupEnabled();
            autoStartItem.Click += (s, e) =>
            {
                bool ok = SetStartupEnabled(autoStartItem.Checked);
                if (!ok)
                {
                    autoStartItem.Checked = IsStartupEnabled();
                }
            };

            // Every Ctrl+C, kept on this PC only and encrypted (see ClipboardHistory.cs).
            ClipboardStore clipStore = new ClipboardStore(ClipboardStore.DefaultPath);
            ClipboardWatcher clipWatcher = new ClipboardWatcher(clipStore);

            ToolStripMenuItem clipItem = PoreMenu.Item("Histórico de cópias", "paste", "Ctrl+Alt+V");
            clipItem.Click += (s, e) => ClipboardPickerForm.ShowPicker(clipStore);

            ToolStripMenuItem clipPauseItem = PoreMenu.Toggle("Pausar histórico de cópias", "pause");
            clipPauseItem.Checked = clipStore.Paused;
            clipPauseItem.Click += (s, e) => clipStore.Paused = clipPauseItem.Checked;
            // The picker's settings and Windows startup registry can change too: show the current state each time.
            menu.Opening += (s, e) =>
            {
                autoStartItem.Checked = IsStartupEnabled();
                clipPauseItem.Checked = clipStore.Paused;
                int count = clipStore.Items.Count;
                header.Paused = clipStore.Paused;
                header.Status = clipStore.Paused
                    ? "Histórico de cópias pausado"
                    : "Guardando cópias  ·  " + count.ToString("N0", ClipUi.PtBr) + (count == 1 ? " item" : " itens");
            };

            ToolStripMenuItem clipClearItem = PoreMenu.Item("Limpar cópias não fixadas", "trash", null);
            clipClearItem.Tag = "danger";
            clipClearItem.Click += (s, e) =>
            {
                DialogResult answer = MessageBox.Show(
                    "Apagar todo o histórico de cópias? Os itens fixados ficam.",
                    "pore.",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question,
                    MessageBoxDefaultButton.Button2);
                if (answer == DialogResult.Yes)
                {
                    clipStore.ClearUnpinned();
                    clipStore.SaveNow();
                }
            };

            ToolStripMenuItem exitItem = PoreMenu.Item("Sair do pore.", "exit", null);

            menu.Items.Add(header);
            menu.Items.Add(PoreMenu.Section("Notas"));
            menu.Items.Add(openItem);
            menu.Items.Add(captureItem);
            menu.Items.Add(vaultItem);
            menu.Items.Add(extensionsItem);
            menu.Items.Add(PoreMenu.Section("Cópias"));
            menu.Items.Add(clipItem);
            menu.Items.Add(clipPauseItem);
            menu.Items.Add(clipClearItem);
            menu.Items.Add(PoreMenu.Section("Sistema"));
            menu.Items.Add(desktopShortcutItem);
            menu.Items.Add(autoStartItem);
            menu.Items.Add(PoreMenu.Separator());
            menu.Items.Add(exitItem);

            trayIcon.ContextMenuStrip = menu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += (s, e) => ShowOrFocusMainWindow(false);

            HotkeyWindow hotkeyWindow = new HotkeyWindow(
                () => ShowQuickCaptureDialog(),
                () => ShowOrFocusMainWindow(false),
                () => ClipboardPickerForm.ShowPicker(clipStore)
            );

            System.Windows.Forms.Timer ipcTimer = new System.Windows.Forms.Timer();
            ipcTimer.Interval = 220;
            ipcTimer.Tick += (s, e) =>
            {
                try
                {
                    if (showSignal != null && showSignal.WaitOne(0))
                    {
                        ShowOrFocusMainWindow(false);
                    }
                }
                catch
                {
                    // ignore wait handle errors
                }
            };
            ipcTimer.Start();

            System.Windows.Forms.Timer heartbeatTimer = new System.Windows.Forms.Timer();
            heartbeatTimer.Interval = 15000;
            string trayExeDir = AppDomain.CurrentDomain.BaseDirectory;
            string trayServerScript = Path.Combine(trayExeDir, "desktop", "pore-server.mjs");
            int heartbeatBusy = 0;
            // Runs off the UI thread so a dead or slow server never freezes the window,
            // and relaunches the local server if it stopped responding.
            heartbeatTimer.Tick += (s, e) =>
            {
                if (Interlocked.CompareExchange(ref heartbeatBusy, 1, 0) != 0) return;
                ThreadPool.QueueUserWorkItem(_ =>
                {
                    try
                    {
                        if (!IsServerAlive())
                        {
                            EnsureServerAlive(trayExeDir, trayServerScript);
                        }
                        PostSimple(HeartbeatUrl);
                    }
                    catch
                    {
                        // best effort
                    }
                    finally
                    {
                        Interlocked.Exchange(ref heartbeatBusy, 0);
                    }
                });
            };
            heartbeatTimer.Start();

            exitItem.Click += (s, e) =>
            {
                ipcTimer.Stop();
                heartbeatTimer.Stop();
                hotkeyWindow.Dispose();
                clipWatcher.Dispose();
                clipStore.SaveNow();
                if (activeMainWindow != null && !activeMainWindow.IsDisposed)
                {
                    activeMainWindow.ForceShutdown();
                }
                trayIcon.Visible = false;
                PostSimple(ByeUrl);
                Application.Exit();
            };

            // Windows shutting down or signing out ends the loop too: keep the last copies.
            Application.ApplicationExit += (s, e) => clipStore.SaveNow();
            Microsoft.Win32.SystemEvents.SessionEnding += (s, e) => clipStore.SaveNow();
            Microsoft.Win32.SystemEvents.SessionSwitch += (s, e) =>
            {
                if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionLock ||
                    e.Reason == Microsoft.Win32.SessionSwitchReason.ConsoleDisconnect ||
                    e.Reason == Microsoft.Win32.SessionSwitchReason.RemoteDisconnect)
                {
                    LockCofreWhenDone();
                }
            };
            // At once: a PC going to sleep may write its memory to the disk, and the key would go along.
            Microsoft.Win32.SystemEvents.PowerModeChanged += (s, e) =>
            {
                if (e.Mode == Microsoft.Win32.PowerModes.Suspend)
                {
                    ClipboardWatcher.SuppressCapture = false;
                    PostSimple(CofreUrl + "lock");
                }
            };

            Application.Run();
            ipcTimer.Dispose();
            heartbeatTimer.Dispose();
            hotkeyWindow.Dispose();
            clipWatcher.Dispose();
            clipStore.SaveNow();
            trayIcon.Dispose();
            menu.Dispose();
        }

        private static void ShowQuickCaptureDialog()
        {
            if (activeCaptureForm != null && !activeCaptureForm.IsDisposed)
            {
                activeCaptureForm.WindowState = FormWindowState.Normal;
                activeCaptureForm.BringToFront();
                activeCaptureForm.Activate();
                return;
            }

            using (QuickCaptureForm form = new QuickCaptureForm())
            {
                activeCaptureForm = form;
                form.ShowDialog();
                activeCaptureForm = null;
            }
        }

        private static bool IsStartupEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(StartupRunKey, false))
                {
                    if (key == null) return false;
                    object val = key.GetValue(StartupValueName);
                    return val is string && !string.IsNullOrEmpty((string)val);
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool SetStartupEnabled(bool enable)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(StartupRunKey))
                {
                    if (key == null) return false;
                    if (enable)
                    {
                        string cmd = string.Format("\"{0}\" --tray-only", Application.ExecutablePath);
                        key.SetValue(StartupValueName, cmd, RegistryValueKind.String);
                    }
                    else
                    {
                        key.DeleteValue(StartupValueName, false);
                    }
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool CreateDesktopShortcut()
        {
            try
            {
                string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string lnkPath = Path.Combine(desktopDir, "pore.lnk");
                string exePath = Application.ExecutablePath.Replace("'", "''");
                string workDir = AppDomain.CurrentDomain.BaseDirectory.Replace("'", "''");
                string escapedLnk = lnkPath.Replace("'", "''");

                string script = string.Format(
                    "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('{0}'); $s.TargetPath = '{1}'; $s.WorkingDirectory = '{2}'; $s.Description = 'pore. — Notas Locais'; $s.Save()",
                    escapedLnk,
                    exePath,
                    workDir
                );

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "powershell.exe";
                psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command \"" + script + "\"";
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                using (Process p = Process.Start(psi))
                {
                    p.WaitForExit(4000);
                    return p.ExitCode == 0 && File.Exists(lnkPath);
                }
            }
            catch
            {
                return false;
            }
        }

        private static void OpenVaultFolder()
        {
            if (PostBool(BaseUrl + "/__pore_vault/open-folder"))
            {
                return;
            }
            string vaultDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                "PoreVault"
            );
            try
            {
                Directory.CreateDirectory(vaultDir);
                Process.Start(new ProcessStartInfo("explorer.exe", "\"" + vaultDir + "\"") { UseShellExecute = true });
            }
            catch
            {
                // ignore shell errors
            }
        }

        internal static void LaunchLegacyBrowserWindow()
        {
            string browserPath = FindChromiumRuntime();
            if (!string.IsNullOrEmpty(browserPath))
            {
                string profileDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PoreNotes",
                    "DesktopProfile"
                );
                Directory.CreateDirectory(profileDir);

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browserPath;
                psi.Arguments = string.Format(
                    "--app=\"{0}\" --user-data-dir=\"{1}\" --lang=pt-BR --disable-sync --no-first-run --no-default-browser-check",
                    BaseUrl + "/?desktop=1",
                    profileDir
                );
                psi.UseShellExecute = false;
                Process.Start(psi);
                return;
            }

            Process.Start(new ProcessStartInfo(BaseUrl + "/?desktop=1") { UseShellExecute = true });
        }

        internal static void LaunchExtensionsWindow()
        {
            string browserPath = FindChromiumRuntime();
            if (!string.IsNullOrEmpty(browserPath))
            {
                string profileDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PoreNotes",
                    "DesktopProfile"
                );
                Directory.CreateDirectory(profileDir);

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browserPath;
                psi.Arguments = string.Format(
                    "--user-data-dir=\"{0}\" --lang=pt-BR --no-first-run --no-default-browser-check \"{1}\"",
                    profileDir,
                    ExtensionsStoreUrl
                );
                psi.UseShellExecute = false;
                Process.Start(psi);
                return;
            }

            Process.Start(new ProcessStartInfo(ExtensionsStoreUrl) { UseShellExecute = true });
        }

        private static bool IsBlockedIpAddress(IPAddress rawIp)
        {
            if (rawIp == null) return true;
            IPAddress ip = rawIp.IsIPv4MappedToIPv6 ? rawIp.MapToIPv4() : rawIp;

            if (ip.AddressFamily == AddressFamily.InterNetwork)
            {
                byte[] b = ip.GetAddressBytes();
                if (b[0] == 0 || b[0] == 10 || b[0] == 127) return true;
                if (b[0] == 100 && b[1] >= 64 && b[1] <= 127) return true;
                if (b[0] == 169 && b[1] == 254) return true;
                if (b[0] == 172 && b[1] >= 16 && b[1] <= 31) return true;
                if (b[0] == 192 && b[1] == 168) return true;
                if (b[0] == 192 && b[1] == 0 && (b[2] == 0 || b[2] == 2)) return true;
                if (b[0] == 192 && b[1] == 88 && b[2] == 99) return true;
                if (b[0] == 198 && (b[1] == 18 || b[1] == 19)) return true;
                if (b[0] == 198 && b[1] == 51 && b[2] == 100) return true;
                if (b[0] == 203 && b[1] == 0 && b[2] == 113) return true;
                if (b[0] >= 224) return true;
                return false;
            }

            if (ip.AddressFamily == AddressFamily.InterNetworkV6)
            {
                if (IPAddress.IsLoopback(ip) ||
                    ip.Equals(IPAddress.IPv6Any) ||
                    ip.Equals(IPAddress.IPv6None) ||
                    ip.IsIPv6LinkLocal ||
                    ip.IsIPv6SiteLocal ||
                    ip.IsIPv6Multicast ||
                    ip.IsIPv6Teredo)
                {
                    return true;
                }
                byte[] b = ip.GetAddressBytes();
                // ULA fc00::/7, link-local fe80::/10, multicast ff00::/8
                if ((b[0] & 0xFE) == 0xFC) return true;
                if (b[0] == 0xFE && (b[1] & 0xC0) == 0x80) return true;
                if (b[0] == 0xFF) return true;
                // 64:ff9b::/96, 64:ff9b:1::/48, 100::/64, 2001:db8::/32, 2002::/16
                if (b[0] == 0x00 && b[1] == 0x64 && b[2] == 0xFF && b[3] == 0x9B) return true;
                if (b[0] == 0x01 && b[1] == 0x00 && b[2] == 0x00 && b[3] == 0x00 &&
                    b[4] == 0x00 && b[5] == 0x00 && b[6] == 0x00 && b[7] == 0x00) return true;
                if (b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0D && b[3] == 0xB8) return true;
                if (b[0] == 0x20 && b[1] == 0x02) return true;
                // IPv4-compatible ::/96
                bool topZero = true;
                for (int i = 0; i < 12; i++)
                {
                    if (b[i] != 0)
                    {
                        topZero = false;
                        break;
                    }
                }
                if (topZero)
                {
                    IPAddress v4 = new IPAddress(new byte[] { b[12], b[13], b[14], b[15] });
                    return IsBlockedIpAddress(v4);
                }
                return false;
            }

            return true;
        }

        internal static bool IsSafeExternalHttpUrl(string rawUrl)
        {
            if (string.IsNullOrEmpty(rawUrl)) return false;
            for (int i = 0; i < rawUrl.Length; i++)
            {
                if (char.IsControl(rawUrl[i])) return false;
            }
            Uri uri;
            if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out uri)) return false;
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            if (!string.IsNullOrEmpty(uri.UserInfo)) return false;
            if (uri.IsLoopback) return false;
            string host = (uri.DnsSafeHost ?? uri.Host ?? "").Trim().Trim('[', ']').TrimEnd('.').ToLowerInvariant();
            if (string.IsNullOrEmpty(host) ||
                host == "localhost" ||
                host.EndsWith(".localhost", StringComparison.Ordinal) ||
                host.EndsWith(".local", StringComparison.Ordinal) ||
                host.EndsWith(".internal", StringComparison.Ordinal))
            {
                return false;
            }
            IPAddress parsedIp;
            if (IPAddress.TryParse(host, out parsedIp))
            {
                return !IsBlockedIpAddress(parsedIp);
            }
            return true;
        }

        internal static bool IsLocalPoreHostUrl(string rawUrl)
        {
            if (string.IsNullOrEmpty(rawUrl)) return false;
            Uri uri;
            if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out uri)) return false;
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase)) return false;
            return (string.Equals(uri.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)) &&
                   uri.Port == 45771;
        }

        internal static string GetAppStartUrl()
        {
            return AppUrl;
        }

        private static bool IsServerAlive()
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(PingUrl);
                req.Method = "GET";
                req.Timeout = 450;
                req.ReadWriteTimeout = 450;
                req.Headers.Add("X-Pore-Client", "1");
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    if (resp.StatusCode != HttpStatusCode.OK) return false;
                    using (Stream stream = resp.GetResponseStream())
                    {
                        if (stream == null) return false;
                        using (StreamReader reader = new StreamReader(stream, Encoding.UTF8))
                        {
                            string body = reader.ReadToEnd();
                            return body.IndexOf("\"app\":\"pore.\"", StringComparison.Ordinal) >= 0 ||
                                   body.IndexOf("\"app\": \"pore.\"", StringComparison.Ordinal) >= 0;
                        }
                    }
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool PostBool(string url)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "POST";
                req.ContentLength = 0;
                req.Timeout = 1000;
                req.Headers.Add("X-Pore-Client", "1");
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void PostSimple(string url)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "POST";
                req.ContentLength = 0;
                req.Timeout = 800;
                req.Headers.Add("X-Pore-Client", "1");
                using (req.GetResponse()) { }
            }
            catch
            {
                // best effort
            }
        }

        /// <summary>Locks the Cofre (cofre.mjs), after what is going in or out of it. Does not wait for that.</summary>
        internal static void LockCofreWhenDone()
        {
            ClipboardWatcher.SuppressCapture = false;
            ThreadPool.QueueUserWorkItem(_ => PostSimple(CofreUrl + "away"));
        }

        internal static bool SendQuickCapture(string title, string content)
        {
            try
            {
                string json = string.Format(
                    "{{\"title\":\"{0}\",\"content\":\"{1}\"}}",
                    EscapeJsonString(title),
                    EscapeJsonString(content)
                );
                byte[] bytes = Encoding.UTF8.GetBytes(json);
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(QuickCaptureUrl);
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = bytes.Length;
                req.Timeout = 1500;
                req.Headers.Add("X-Pore-Client", "1");
                using (Stream reqStream = req.GetRequestStream())
                {
                    reqStream.Write(bytes, 0, bytes.Length);
                }
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        private static string EscapeJsonString(string input)
        {
            if (string.IsNullOrEmpty(input)) return "";
            StringBuilder sb = new StringBuilder(input.Length + 16);
            foreach (char c in input)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ')
                        {
                            sb.AppendFormat("\\u{0:X4}", (int)c);
                        }
                        else
                        {
                            sb.Append(c);
                        }
                        break;
                }
            }
            return sb.ToString();
        }

        private static bool StartLocalServer(string workingDir, string serverScript)
        {
            try
            {
                string nodeExe = FindNodeExecutable() ?? "node";
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = nodeExe;
                psi.Arguments = string.Format("\"{0}\" --managed", serverScript);
                psi.WorkingDirectory = workingDir;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.UseShellExecute = false;
                Process.Start(psi);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static string FindNodeExecutable()
        {
            string[] candidates = new[]
            {
                // The installer ships its own Node next to Pore.exe, so no separate install is needed.
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "node", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe"),
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }
            return null;
        }

        private static string FindChromiumRuntime()
        {
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);

            string[] candidates = new[]
            {
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(localApp, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
            };

            foreach (string path in candidates)
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                {
                    return path;
                }
            }
            return null;
        }
    }

    internal sealed class PoreMainWindow : Form
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private readonly bool exitOnClose;
        private readonly WebView2 uiWebView;
        private readonly JavaScriptSerializer json;

        private CoreWebView2Environment sharedEnv;
        private bool forceClosing;
        private bool webViewsReady;
        private bool isDarkTitleBar = true;
        // The app's frame colour (its rail, #0c0c0d in the light theme), so the title bar
        // reads as part of the window before the page reports its own.
        private Color frameColor = Color.FromArgb(12, 12, 13);
        private Color frameTextColor = Color.FromArgb(232, 232, 232);
        private bool recoveryAttempted;

        public PoreMainWindow(bool exitOnClose)
        {
            this.exitOnClose = exitOnClose;
            this.json = new JavaScriptSerializer();
            this.json.MaxJsonLength = 16 * 1024 * 1024;

            Text = "pore.";
            Width = 1360;
            Height = 880;
            MinimumSize = new Size(840, 540);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = frameColor;
            ForeColor = Color.FromArgb(245, 245, 245);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                // optional icon
            }

            SetImmersiveDarkTitleBar(true);

            uiWebView = new WebView2();
            uiWebView.Dock = DockStyle.Fill;
            uiWebView.DefaultBackgroundColor = frameColor;
            Controls.Add(uiWebView);

            Load += (s, e) => InitializeWebViewsAsync();
            FormClosing += HandleFormClosing;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            SetImmersiveDarkTitleBar(isDarkTitleBar);
            ApplyFrameColors();
        }

        public void ForceShutdown()
        {
            forceClosing = true;
            if (!IsDisposed)
            {
                Close();
            }
        }

        public void RestoreAndActivate()
        {
            if (IsDisposed) return;
            if (!Visible)
            {
                Show();
            }
            if (WindowState == FormWindowState.Minimized)
            {
                WindowState = FormWindowState.Normal;
            }
            BringToFront();
            Activate();
            Program.SetForegroundWindow(Handle);
        }

        private void SetImmersiveDarkTitleBar(bool dark)
        {
            isDarkTitleBar = dark;
            try
            {
                if (IsHandleCreated)
                {
                    int val = dark ? 1 : 0;
                    DwmSetWindowAttribute(Handle, 20, ref val, sizeof(int));
                }
            }
            catch
            {
                // ignore on older Windows builds
            }
        }

        private static int ToColorRef(Color c)
        {
            return c.R | (c.G << 8) | (c.B << 16);
        }

        // Windows 11 paints the title bar, its text and the window border in these colours,
        // so the bar joins the app's frame. Older Windows ignores them and keeps the
        // dark or light title bar set above.
        private void ApplyFrameColors()
        {
            if (!IsHandleCreated) return;
            try
            {
                int caption = ToColorRef(frameColor);
                int border = caption;
                int text = ToColorRef(frameTextColor);
                DwmSetWindowAttribute(Handle, 35, ref caption, sizeof(int)); // DWMWA_CAPTION_COLOR
                DwmSetWindowAttribute(Handle, 34, ref border, sizeof(int));  // DWMWA_BORDER_COLOR
                DwmSetWindowAttribute(Handle, 36, ref text, sizeof(int));    // DWMWA_TEXT_COLOR
            }
            catch
            {
                // ignore on older Windows builds
            }
        }

        private static bool TryParseHexColor(object value, out Color color)
        {
            color = Color.Empty;
            string hex = value as string;
            if (hex == null || hex.Length != 7 || hex[0] != '#') return false;
            int rgb;
            if (!int.TryParse(hex.Substring(1), System.Globalization.NumberStyles.HexNumber, null, out rgb)) return false;
            color = Color.FromArgb((rgb >> 16) & 0xFF, (rgb >> 8) & 0xFF, rgb & 0xFF);
            return true;
        }

        private void ApplyWindowFrameMessage(Dictionary<string, object> msg)
        {
            Color frame;
            Color text;
            if (!msg.ContainsKey("color") || !TryParseHexColor(msg["color"], out frame)) return;
            if (!msg.ContainsKey("text") || !TryParseHexColor(msg["text"], out text)) return;
            frameColor = frame;
            frameTextColor = text;
            BackColor = frame;
            bool dark = msg.ContainsKey("dark") && msg["dark"] is bool && (bool)msg["dark"];
            SetImmersiveDarkTitleBar(dark);
            ApplyFrameColors();
        }

        private void HandleFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!exitOnClose && !forceClosing && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                Program.LockCofreWhenDone();
                return;
            }
            try
            {
                uiWebView.Dispose();
            }
            catch
            {
                // ignore teardown errors
            }
        }

        private async void InitializeWebViewsAsync()
        {
            try
            {
                string profileFolder = exitOnClose ? "WebView2DataStandalone" : "WebView2Data";
                string userDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PoreNotes",
                    profileFolder
                );
                Directory.CreateDirectory(userDataDir);

                CoreWebView2EnvironmentOptions envOpts = new CoreWebView2EnvironmentOptions();
                envOpts.AreBrowserExtensionsEnabled = false;

                sharedEnv = await CoreWebView2Environment.CreateAsync(null, userDataDir, envOpts);
                await uiWebView.EnsureCoreWebView2Async(sharedEnv);

                // Security isolation: UI WebView stays locked to the local app origin and never loads extensions.
                uiWebView.CoreWebView2.Settings.IsWebMessageEnabled = true;
                uiWebView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                uiWebView.CoreWebView2.NavigationStarting += UiWebView_NavigationStarting;
                uiWebView.CoreWebView2.NavigationCompleted += (s, ev) =>
                {
                    if (ev.IsSuccess && Program.IsLocalPoreHostUrl(uiWebView.CoreWebView2.Source))
                    {
                        recoveryAttempted = false;
                    }
                };
                uiWebView.CoreWebView2.ProcessFailed += UiWebView_ProcessFailed;
                uiWebView.CoreWebView2.WebMessageReceived += UiWebView_WebMessageReceived;
                uiWebView.CoreWebView2.NewWindowRequested += UiWebView_NewWindowRequested;
                uiWebView.CoreWebView2.PermissionRequested += UiWebView_PermissionRequested;

                webViewsReady = true;
                uiWebView.CoreWebView2.Navigate(Program.GetAppStartUrl());
            }
            catch
            {
                Program.LaunchLegacyBrowserWindow();
                forceClosing = true;
                Close();
            }
        }

        private void UiWebView_NavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            string target = e.Uri ?? "";
            if (string.Equals(target, "about:blank", StringComparison.OrdinalIgnoreCase) ||
                Program.IsLocalPoreHostUrl(target))
            {
                return;
            }
            e.Cancel = true;
            if (Program.IsSafeExternalHttpUrl(target))
            {
                try
                {
                    Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
                }
                catch
                {
                    // ignore shell failure
                }
            }
        }

        private void UiWebView_ProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (IsDisposed || uiWebView.IsDisposed) return;
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                Program.LaunchLegacyBrowserWindow();
                forceClosing = true;
                Close();
                return;
            }
            if (!recoveryAttempted && uiWebView.CoreWebView2 != null)
            {
                recoveryAttempted = true;
                try
                {
                    uiWebView.CoreWebView2.Navigate(Program.GetAppStartUrl());
                }
                catch
                {
                    // ignore recovery error
                }
            }
        }

        private void UiWebView_NewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (Program.IsSafeExternalHttpUrl(e.Uri))
            {
                try
                {
                    Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
                catch
                {
                    // ignore shell failure
                }
            }
        }

        private bool cofreOpen;

        /// <summary>
        /// Files the user picked can be deleted once their copies are in the Cofre. The app asks for that once;
        /// Edge would then ask again for each of the files.
        /// </summary>
        private void UiWebView_PermissionRequested(object sender, CoreWebView2PermissionRequestedEventArgs e)
        {
            if (e.PermissionKind == CoreWebView2PermissionKind.FileReadWrite &&
                cofreOpen &&
                e.IsUserInitiated &&
                Program.IsLocalPoreHostUrl(e.Uri))
            {
                e.State = CoreWebView2PermissionState.Allow;
            }
        }

        private void UiWebView_WebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!webViewsReady || uiWebView.CoreWebView2 == null) return;
            if (!Program.IsLocalPoreHostUrl(e.Source) || !Program.IsLocalPoreHostUrl(uiWebView.CoreWebView2.Source))
            {
                return;
            }

            try
            {
                string raw = e.TryGetWebMessageAsString();
                if (string.IsNullOrEmpty(raw)) return;
                Dictionary<string, object> msg = json.Deserialize<Dictionary<string, object>>(raw);
                if (msg == null || !msg.ContainsKey("type")) return;
                string type = msg["type"] as string;
                if (type == "window-frame")
                {
                    ApplyWindowFrameMessage(msg);
                }
                else if (type == "cofre-state" && msg.ContainsKey("open") && msg["open"] is bool)
                {
                    cofreOpen = (bool)msg["open"];
                    ClipboardWatcher.SuppressCapture = cofreOpen;
                }
            }
            catch
            {
                // ignore malformed messages
            }
        }
    }

    internal sealed class HotkeyWindow : NativeWindow, IDisposable
    {
        private const int WM_HOTKEY = 0x0312;
        private const uint MOD_ALT = 0x0001;
        private const uint MOD_CONTROL = 0x0002;
        private const uint MOD_SHIFT = 0x0004;
        private const int ID_CAPTURE = 1;
        private const int ID_OPEN = 2;
        private const int ID_CLIPBOARD = 3;

        [DllImport("user32.dll")]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        private readonly Action onCapture;
        private readonly Action onOpen;
        private readonly Action onClipboard;
        private bool disposed;

        public HotkeyWindow(Action onCapture, Action onOpen, Action onClipboard)
        {
            this.onCapture = onCapture;
            this.onOpen = onOpen;
            this.onClipboard = onClipboard;
            CreateHandle(new CreateParams());
            RegisterHotKey(Handle, ID_CAPTURE, MOD_CONTROL | MOD_ALT, (uint)Keys.N);
            RegisterHotKey(Handle, ID_OPEN, MOD_CONTROL | MOD_ALT | MOD_SHIFT, (uint)Keys.P);
            RegisterHotKey(Handle, ID_CLIPBOARD, MOD_CONTROL | MOD_ALT, (uint)Keys.V);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY)
            {
                int id = m.WParam.ToInt32();
                if (id == ID_CAPTURE && onCapture != null)
                {
                    onCapture();
                }
                else if (id == ID_OPEN && onOpen != null)
                {
                    onOpen();
                }
                else if (id == ID_CLIPBOARD && onClipboard != null)
                {
                    onClipboard();
                }
            }
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            if (Handle != IntPtr.Zero)
            {
                UnregisterHotKey(Handle, ID_CAPTURE);
                UnregisterHotKey(Handle, ID_OPEN);
                UnregisterHotKey(Handle, ID_CLIPBOARD);
                DestroyHandle();
            }
        }
    }

    internal sealed class QuickCaptureForm : Form
    {
        private readonly TextBox titleBox;
        private readonly TextBox bodyBox;
        private readonly Button saveBtn;
        private readonly Button cancelBtn;

        public QuickCaptureForm()
        {
            Text = "pore. — Captura rapida";
            Width = 460;
            Height = 290;
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            TopMost = true;
            BackColor = Color.FromArgb(14, 14, 14);
            ForeColor = Color.FromArgb(248, 248, 248);
            Font = new Font("Segoe UI", 9.5f);
            KeyPreview = true;

            Label hint = new Label();
            hint.Text = "Anotacao rapida (Ctrl+Enter para salvar)";
            hint.ForeColor = Color.FromArgb(150, 150, 150);
            hint.Location = new Point(16, 12);
            hint.Size = new Size(416, 18);

            titleBox = new TextBox();
            titleBox.Location = new Point(16, 36);
            titleBox.Size = new Size(416, 26);
            titleBox.BackColor = Color.FromArgb(24, 24, 24);
            titleBox.ForeColor = Color.FromArgb(250, 250, 250);
            titleBox.BorderStyle = BorderStyle.FixedSingle;
            titleBox.Font = new Font("Segoe UI Semibold", 10.5f);
            titleBox.Text = "";

            bodyBox = new TextBox();
            bodyBox.Location = new Point(16, 70);
            bodyBox.Size = new Size(416, 130);
            bodyBox.Multiline = true;
            bodyBox.AcceptsReturn = true;
            bodyBox.ScrollBars = ScrollBars.Vertical;
            bodyBox.BackColor = Color.FromArgb(24, 24, 24);
            bodyBox.ForeColor = Color.FromArgb(245, 245, 245);
            bodyBox.BorderStyle = BorderStyle.FixedSingle;

            saveBtn = new Button();
            saveBtn.Text = "Salvar no pore.";
            saveBtn.Location = new Point(302, 212);
            saveBtn.Size = new Size(130, 30);
            saveBtn.FlatStyle = FlatStyle.Flat;
            saveBtn.BackColor = Color.FromArgb(250, 250, 250);
            saveBtn.ForeColor = Color.FromArgb(12, 12, 12);
            saveBtn.Click += (s, e) => SubmitCapture();

            cancelBtn = new Button();
            cancelBtn.Text = "Cancelar (Esc)";
            cancelBtn.Location = new Point(182, 212);
            cancelBtn.Size = new Size(112, 30);
            cancelBtn.FlatStyle = FlatStyle.Flat;
            cancelBtn.BackColor = Color.FromArgb(28, 28, 28);
            cancelBtn.ForeColor = Color.FromArgb(215, 215, 215);
            cancelBtn.Click += (s, e) => Close();

            KeyDown += (s, e) =>
            {
                if (e.KeyCode == Keys.Escape)
                {
                    Close();
                }
                else if (e.Control && e.KeyCode == Keys.Enter)
                {
                    e.SuppressKeyPress = true;
                    SubmitCapture();
                }
            };

            Controls.Add(hint);
            Controls.Add(titleBox);
            Controls.Add(bodyBox);
            Controls.Add(cancelBtn);
            Controls.Add(saveBtn);
            ActiveControl = bodyBox;
        }

        private void SubmitCapture()
        {
            string t = titleBox.Text.Trim();
            string b = bodyBox.Text.Trim();
            if (string.IsNullOrEmpty(t) && string.IsNullOrEmpty(b))
            {
                Close();
                return;
            }
            if (Program.SendQuickCapture(t, b))
            {
                Close();
            }
            else
            {
                MessageBox.Show(
                    "Nao foi possivel enviar para o servidor local do pore.",
                    "pore.",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }
        }
    }
}
