using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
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
        private const string AppUrl = BaseUrl + "/?desktop=1&wv2=1";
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

        // Definido pelo laço da bandeja: encerra o app de vez.
        private static Action requestAppExit;

        internal static void ShowOrFocusMainWindow(bool exitOnClose)
        {
            if (activeMainWindow != null && !activeMainWindow.IsDisposed)
            {
                activeMainWindow.RestoreAndActivate();
                return;
            }

            // Sempre "fechar = sair": a janela não se esconde mais na bandeja.
            activeMainWindow = new PoreMainWindow(true);
            activeMainWindow.FormClosed += (s, e) =>
            {
                if (ReferenceEquals(activeMainWindow, s))
                {
                    activeMainWindow = null;
                }
                if (requestAppExit != null) requestAppExit();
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
            trayIcon.Text = "pore. — Notas, Navegador & Cofre Local (Ctrl+Alt+N)";

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem openItem = new ToolStripMenuItem("Abrir pore. (Ctrl+Alt+Shift+P)");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => ShowOrFocusMainWindow(false);

            ToolStripMenuItem captureItem = new ToolStripMenuItem("Captura rapida (Ctrl+Alt+N)");
            captureItem.Click += (s, e) => ShowQuickCaptureDialog();

            ToolStripMenuItem vaultItem = new ToolStripMenuItem("Abrir pasta do Cofre");
            vaultItem.Click += (s, e) => OpenVaultFolder();

            ToolStripMenuItem extensionsItem = new ToolStripMenuItem("Extensoes e Corretor (QuillBot / Web Store)");
            extensionsItem.Click += (s, e) => LaunchExtensionsWindow();

            ToolStripMenuItem desktopShortcutItem = new ToolStripMenuItem("Criar atalho na Area de Trabalho");
            desktopShortcutItem.Click += (s, e) =>
            {
                if (CreateDesktopShortcut())
                {
                    trayIcon.ShowBalloonTip(2500, "pore.", "Atalho criado na Area de Trabalho.", ToolTipIcon.Info);
                }
            };

            ToolStripMenuItem autoStartItem = new ToolStripMenuItem("Iniciar na bandeja com o Windows");
            autoStartItem.CheckOnClick = true;
            autoStartItem.Checked = IsStartupEnabled();
            autoStartItem.Click += (s, e) =>
            {
                bool ok = SetStartupEnabled(autoStartItem.Checked);
                if (!ok)
                {
                    autoStartItem.Checked = IsStartupEnabled();
                }
            };

            ToolStripMenuItem exitItem = new ToolStripMenuItem("Sair do pore.");

            menu.Items.Add(openItem);
            menu.Items.Add(captureItem);
            menu.Items.Add(vaultItem);
            menu.Items.Add(extensionsItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(desktopShortcutItem);
            menu.Items.Add(autoStartItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            trayIcon.ContextMenuStrip = menu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += (s, e) => ShowOrFocusMainWindow(false);

            HotkeyWindow hotkeyWindow = new HotkeyWindow(
                () => ShowQuickCaptureDialog(),
                () => ShowOrFocusMainWindow(false)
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
            heartbeatTimer.Tick += (s, e) => PostSimple(HeartbeatUrl);
            heartbeatTimer.Start();

            Action exitApp = () =>
            {
                ipcTimer.Stop();
                heartbeatTimer.Stop();
                hotkeyWindow.Dispose();
                if (activeMainWindow != null && !activeMainWindow.IsDisposed)
                {
                    activeMainWindow.ForceShutdown();
                }
                trayIcon.Visible = false;
                // O servidor local se desliga sozinho alguns segundos depois do "bye".
                PostSimple(ByeUrl);
                Application.Exit();
            };
            exitItem.Click += (s, e) => exitApp();
            // Fechar a janela no X encerra o app inteiro (não fica em segundo plano).
            requestAppExit = exitApp;

            Application.Run();
            ipcTimer.Dispose();
            heartbeatTimer.Dispose();
            hotkeyWindow.Dispose();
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
                Process.Start(new ProcessStartInfo("explorer.exe", vaultDir) { UseShellExecute = true });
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

        internal static bool IsSafeExternalHttpUrl(string rawUrl)
        {
            if (string.IsNullOrEmpty(rawUrl)) return false;
            Uri uri;
            if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out uri)) return false;
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            if (uri.IsLoopback) return false;
            string host = uri.Host.ToLowerInvariant();
            if (string.IsNullOrEmpty(host) ||
                host == "localhost" ||
                host.EndsWith(".localhost") ||
                host == "127.0.0.1" ||
                host == "::1")
            {
                return false;
            }
            return true;
        }

        internal static bool IsLocalPoreHostUrl(string rawUrl)
        {
            if (string.IsNullOrEmpty(rawUrl)) return false;
            Uri uri;
            if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out uri)) return false;
            return string.Equals(uri.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) && uri.Port == 45771;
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
                    return resp.StatusCode == HttpStatusCode.OK;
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
        private const int MaxLiveTabViews = 6;

        // ───────────── Janela sem a barra de título do Windows ─────────────
        // Mantém a moldura "grossa" (redimensionar, sombra, snap, cantos do Win11)
        // e só tira a faixa de título: o app desenha a própria barra em cima.
        private const int WM_NCCALCSIZE = 0x0083;
        private const int SM_CYFRAME = 33;
        private const int SM_CXPADDEDBORDER = 92;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWCP_ROUND = 2;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_FRAMECHANGED = 0x0020;

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int left;
            public int top;
            public int right;
            public int bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NCCALCSIZE_PARAMS
        {
            public RECT rgrc0;
            public RECT rgrc1;
            public RECT rgrc2;
            public IntPtr lppos;
        }

        [DllImport("user32.dll")]
        private static extern int GetSystemMetrics(int nIndex);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);

        [DllImport("user32.dll")]
        private static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool redraw);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr obj);

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        private const int WM_SYSCOMMAND = 0x0112;
        private const int SC_MINIMIZE = 0xF020;
        private const int SC_MAXIMIZE = 0xF030;
        private const int SC_RESTORE = 0xF120;

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int corner = DWMWCP_ROUND;
                DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref corner, sizeof(int));
            }
            catch
            {
                // Windows 10: sem cantos arredondados
            }
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        }

        protected override void WndProc(ref Message m)
        {
            // WM_SIZE, WM_WINDOWPOSCHANGED, WM_SYSCOMMAND, WM_SHOWWINDOW
            if (m.Msg == 0x0005 || m.Msg == 0x0047 || m.Msg == WM_SYSCOMMAND || m.Msg == 0x0018)
            {
                ClearWinFormsRestoreBounds();
            }
            if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                NCCALCSIZE_PARAMS before = (NCCALCSIZE_PARAMS)Marshal.PtrToStructure(m.LParam, typeof(NCCALCSIZE_PARAMS));
                int originalTop = before.rgrc0.top;
                base.WndProc(ref m);
                NCCALCSIZE_PARAMS after = (NCCALCSIZE_PARAMS)Marshal.PtrToStructure(m.LParam, typeof(NCCALCSIZE_PARAMS));
                // Esquerda/direita/baixo ficam como o Windows calculou (bordas invisíveis
                // de redimensionar); o topo sobe até a borda da janela.
                after.rgrc0.top = originalTop;
                if (WindowState == FormWindowState.Maximized)
                {
                    // Maximizada, a janela passa da tela pela espessura da moldura.
                    after.rgrc0.top += GetSystemMetrics(SM_CYFRAME) + GetSystemMetrics(SM_CXPADDEDBORDER);
                }
                Marshal.StructureToPtr(after, m.LParam, false);
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        // ───────────── Tamanho/posição da janela (lembrados entre aberturas) ─────────────

        private sealed class WindowPlacement
        {
            public int X = int.MinValue;
            public int Y = int.MinValue;
            public int W;
            public int H;
            public bool Maximized;
            public int BgArgb;
        }

        private WindowPlacement savedPlacement = new WindowPlacement();

        private static string PlacementFile
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PoreNotes",
                    "window.json");
            }
        }

        private static float GetSystemScale()
        {
            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                {
                    return Math.Max(1f, g.DpiX / 96f);
                }
            }
            catch
            {
                return 1f;
            }
        }

        private WindowPlacement LoadWindowPlacement()
        {
            try
            {
                if (File.Exists(PlacementFile))
                {
                    WindowPlacement wp = json.Deserialize<WindowPlacement>(File.ReadAllText(PlacementFile));
                    if (wp != null) return wp;
                }
            }
            catch
            {
                // arquivo corrompido: usa o padrão
            }
            return new WindowPlacement();
        }

        private void SaveWindowPlacement()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(PlacementFile));
                File.WriteAllText(PlacementFile, json.Serialize(savedPlacement));
            }
            catch
            {
                // sem permissão de escrita: só não lembra
            }
        }

        private void ApplyInitialPlacement(float scale)
        {
            Rectangle work = Screen.PrimaryScreen.WorkingArea;
            Rectangle wanted = Rectangle.Empty;
            if (savedPlacement.W >= 300 && savedPlacement.H >= 200 && savedPlacement.X != int.MinValue)
            {
                Rectangle candidate = new Rectangle(savedPlacement.X, savedPlacement.Y, savedPlacement.W, savedPlacement.H);
                // Só reaproveita se a janela ainda cair numa tela que existe.
                foreach (Screen sc in Screen.AllScreens)
                {
                    Rectangle inter = Rectangle.Intersect(sc.WorkingArea, candidate);
                    if (inter.Width >= 200 && inter.Height >= 120)
                    {
                        wanted = candidate;
                        break;
                    }
                }
            }

            if (wanted == Rectangle.Empty)
            {
                // Primeira vez: 1360x880 "de verdade" (multiplicado pela escala do Windows),
                // sem passar de 92% da área útil da tela.
                int w = Math.Min((int)(1360 * scale), (int)(work.Width * 0.92));
                int h = Math.Min((int)(880 * scale), (int)(work.Height * 0.92));
                wanted = new Rectangle(work.Left + (work.Width - w) / 2, work.Top + (work.Height - h) / 2, w, h);
            }

            StartPosition = FormStartPosition.Manual;
            Bounds = wanted;
            lastNormalBounds = wanted;
            if (savedPlacement.Maximized)
            {
                WindowState = FormWindowState.Maximized;
            }
        }

        // Tamanho/posição "normal" (não maximizada) mais recente, para lembrar ao fechar.
        private Rectangle lastNormalBounds = Rectangle.Empty;

        private void KeepNormalBounds()
        {
            if (WindowState == FormWindowState.Normal)
            {
                lastNormalBounds = Bounds;
            }
        }

        // O WinForms guarda um tamanho "para restaurar" calculado como se a janela
        // tivesse barra de título e o reaplica ao sair de maximizada/minimizada: sem
        // a barra, a janela crescia ~30 px a cada vez. Zerar esse campo faz o Windows
        // restaurar o tamanho certo, que ele mesmo guarda.
        private static readonly System.Reflection.FieldInfo RestoredBoundsSpecifiedField =
            typeof(Form).GetField("restoredWindowBoundsSpecified",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);

        private void ClearWinFormsRestoreBounds()
        {
            try
            {
                if (RestoredBoundsSpecifiedField != null)
                {
                    RestoredBoundsSpecifiedField.SetValue(this, BoundsSpecified.None);
                }
            }
            catch
            {
                // outra versão do .NET: segue sem a correção
            }
        }

        private void RememberPlacement()
        {
            if (WindowState == FormWindowState.Minimized) return;
            Rectangle r = WindowState == FormWindowState.Normal || lastNormalBounds == Rectangle.Empty
                ? Bounds
                : lastNormalBounds;
            if (r.Width < 300 || r.Height < 200) return;
            savedPlacement.X = r.X;
            savedPlacement.Y = r.Y;
            savedPlacement.W = r.Width;
            savedPlacement.H = r.Height;
            savedPlacement.Maximized = WindowState == FormWindowState.Maximized;
            SaveWindowPlacement();
        }

        private static bool TryParseCssRgb(string css, out Color color)
        {
            color = Color.Empty;
            if (string.IsNullOrEmpty(css)) return false;
            System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(
                css, @"rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})");
            if (!m.Success) return false;
            int r = Math.Min(255, int.Parse(m.Groups[1].Value));
            int g = Math.Min(255, int.Parse(m.Groups[2].Value));
            int b = Math.Min(255, int.Parse(m.Groups[3].Value));
            color = Color.FromArgb(r, g, b);
            return true;
        }

        private void ApplyAppBackground(Color bg)
        {
            BackColor = bg;
            try
            {
                uiWebView.DefaultBackgroundColor = bg;
            }
            catch
            {
                // WebView ainda não pronto
            }
        }

        private bool lastPostedMaximized;

        // ───────────── Cantos arredondados do site (como no Edge) ─────────────
        // O site é uma janela nativa: CSS não arredonda e uma região de janela fica
        // serrilhada. Em vez disso, 4 janelinhas transparentes (camadas com alfa)
        // ficam por cima dos cantos e pintam o "lado de fora" da curva na cor da
        // moldura, com borda suavizada.
        private int stageRadiusPx = 0;
        private Color stageCornerColor = Color.Empty;
        // Quais cantos arredondar: "1111" = todos; ordem cima-esq, cima-dir, baixo-esq, baixo-dir.
        private string stageCornerMask = "1111";
        private CornerMask[] cornerMasks;

        private void ApplySiteCorners(WebView2 view)
        {
            UpdateCornerMasks();
        }

        private void HideCornerMasks()
        {
            if (cornerMasks == null) return;
            foreach (CornerMask m in cornerMasks)
            {
                if (m.Visible) m.Visible = false;
            }
        }

        private void UpdateCornerMasks()
        {
            WebView2 view;
            bool show =
                lastStageVisible &&
                stageRadiusPx > 1 &&
                stageCornerColor != Color.Empty &&
                tabViews.TryGetValue(activeTabId, out view) &&
                view.Visible &&
                (view.CoreWebView2 == null || !view.CoreWebView2.ContainsFullScreenElement);
            if (!show)
            {
                HideCornerMasks();
                return;
            }
            view = tabViews[activeTabId];
            if (cornerMasks == null)
            {
                cornerMasks = new CornerMask[4];
                for (int i = 0; i < 4; i++)
                {
                    cornerMasks[i] = new CornerMask(i);
                    cornerMasks[i].Visible = false;
                    Controls.Add(cornerMasks[i]);
                }
            }
            Rectangle r = view.Bounds;
            int rad = Math.Min(stageRadiusPx, Math.Min(r.Width, r.Height) / 2);
            Point[] spots = new Point[]
            {
                new Point(r.Left, r.Top),
                new Point(r.Right - rad, r.Top),
                new Point(r.Left, r.Bottom - rad),
                new Point(r.Right - rad, r.Bottom - rad),
            };
            for (int i = 0; i < 4; i++)
            {
                CornerMask m = cornerMasks[i];
                if (stageCornerMask.Length == 4 && stageCornerMask[i] != '1')
                {
                    if (m.Visible) m.Visible = false;
                    continue;
                }
                m.Render(rad, stageCornerColor);
                if (m.Location != spots[i]) m.Location = spots[i];
                if (!m.Visible) m.Visible = true;
                m.BringToFront();
            }
        }

        private Size lastStageClient = Size.Empty;

        private void FollowResizeWithSite()
        {
            if (!lastStageVisible || lastStageClient.IsEmpty || WindowState == FormWindowState.Minimized) return;
            Size client = uiWebView.ClientSize;
            if (client.Width <= 0 || client.Height <= 0) return;
            int dW = client.Width - lastStageClient.Width;
            int dH = client.Height - lastStageClient.Height;
            if (dW == 0 && dH == 0) return;
            Rectangle r = new Rectangle(
                lastStageRect.X,
                lastStageRect.Y,
                Math.Max(24, lastStageRect.Width + dW),
                Math.Max(24, lastStageRect.Height + dH));
            lastStageRect = r;
            lastStageClient = client;
            WebView2 view;
            if (tabViews.TryGetValue(activeTabId, out view) && view.Visible && view.Bounds != r &&
                (view.CoreWebView2 == null || !view.CoreWebView2.ContainsFullScreenElement))
            {
                view.Bounds = r;
            }
        }

        // ───────────── Pílula de seleção (Citar · Destacar · Ler depois) ─────────────
        private const string SelectionWatchScript =
            "(function(){if(window.__poreSelWatch)return;window.__poreSelWatch=1;window.__poreDown=0;" +
            "addEventListener('mousedown',function(){window.__poreDown=1;},true);" +
            "addEventListener('mouseup',function(){window.__poreDown=0;},true);})();";

        private const string SelectionProbeScript =
            "(function(){if(window.__poreDown)return null;var s=window.getSelection&&window.getSelection();" +
            "if(!s||s.isCollapsed||!s.rangeCount)return null;var t=String(s).trim();if(t.length<2)return null;" +
            "var a=document.activeElement;if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.isContentEditable))return null;" +
            "var r=s.getRangeAt(0).getBoundingClientRect();if(!r||(r.width<1&&r.height<1))return null;" +
            "return{t:t.slice(0,20000),x:r.left,y:r.top,w:r.width,h:r.height,b:r.bottom,dpr:window.devicePixelRatio||1," +
            "vh:window.innerHeight,url:location.href,title:document.title||''};})()";

        private System.Windows.Forms.Timer selectionTimer;
        private SelectionPill selectionPill;
        private bool selectionProbeBusy;
        private string pillText = "";
        private string pillUrl = "";
        private string pillTitle = "";

        private void EnsureSelectionWatcher()
        {
            if (selectionTimer != null) return;
            selectionTimer = new System.Windows.Forms.Timer();
            selectionTimer.Interval = 350;
            selectionTimer.Tick += async (s, e) => await ProbeSelectionAsync();
            selectionTimer.Start();
        }

        private void HideSelectionPill()
        {
            if (selectionPill != null && selectionPill.Visible) selectionPill.Visible = false;
        }

        private async Task ProbeSelectionAsync()
        {
            if (selectionProbeBusy) return;
            WebView2 view;
            if (!lastStageVisible || !ContainsFocus && Form.ActiveForm != this ||
                !tabViews.TryGetValue(activeTabId, out view) || view.CoreWebView2 == null || !view.Visible ||
                view.CoreWebView2.ContainsFullScreenElement)
            {
                HideSelectionPill();
                return;
            }
            selectionProbeBusy = true;
            string raw = "null";
            try
            {
                raw = await view.CoreWebView2.ExecuteScriptAsync(SelectionProbeScript);
            }
            catch
            {
                raw = "null";
            }
            finally
            {
                selectionProbeBusy = false;
            }

            Dictionary<string, object> sel = null;
            try
            {
                if (!string.IsNullOrEmpty(raw) && raw != "null") sel = json.Deserialize<Dictionary<string, object>>(raw);
            }
            catch
            {
                sel = null;
            }
            if (sel == null || !lastStageVisible || !view.Visible)
            {
                HideSelectionPill();
                return;
            }

            double dpr = Convert.ToDouble(sel["dpr"]);
            double x = Convert.ToDouble(sel["x"]) * dpr;
            double y = Convert.ToDouble(sel["y"]) * dpr;
            double w = Convert.ToDouble(sel["w"]) * dpr;
            double bottom = Convert.ToDouble(sel["b"]) * dpr;
            pillText = Convert.ToString(sel["t"]);
            pillUrl = Convert.ToString(sel["url"]);
            pillTitle = Convert.ToString(sel["title"]);
            if (!Program.IsSafeExternalHttpUrl(pillUrl))
            {
                HideSelectionPill();
                return;
            }

            if (selectionPill == null)
            {
                selectionPill = new SelectionPill();
                selectionPill.Visible = false;
                selectionPill.ActionClicked += OnSelectionPillAction;
                Controls.Add(selectionPill);
            }
            selectionPill.EnsureRendered();
            Rectangle vb = view.Bounds;
            Size ps = selectionPill.Size;
            int left = vb.Left + (int)Math.Round(x + w / 2) - ps.Width / 2;
            int top = vb.Top + (int)Math.Round(y) - ps.Height - (int)(8 * dpr);
            if (top < vb.Top + 4) top = vb.Top + (int)Math.Round(bottom) + (int)(8 * dpr); // sem espaço em cima: vai embaixo
            left = Math.Max(vb.Left + 4, Math.Min(left, vb.Right - ps.Width - 4));
            top = Math.Max(vb.Top + 4, Math.Min(top, vb.Bottom - ps.Height - 4));
            Point at = new Point(left, top);
            if (selectionPill.Location != at) selectionPill.Location = at;
            if (!selectionPill.Visible) selectionPill.Visible = true;
            selectionPill.BringToFront();
        }

        private void OnSelectionPillAction(string action)
        {
            HideSelectionPill();
            if (string.IsNullOrEmpty(pillText) && action != "read-later") return;
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-context-action";
            payload["tabId"] = activeTabId;
            payload["action"] = action;
            payload["text"] = pillText;
            payload["url"] = pillUrl;
            payload["title"] = pillTitle;
            payload["linkUrl"] = "";
            PostToUi(payload);
        }

        private void PostWindowState()
        {
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "win-state";
            payload["maximized"] = WindowState == FormWindowState.Maximized;
            payload["frameless"] = true;
            PostToUi(payload);
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll")]
        private static extern short GetKeyState(int nVirtKey);

        private readonly bool exitOnClose;
        private readonly WebView2 uiWebView;
        private readonly JavaScriptSerializer json;
        private readonly Dictionary<string, WebView2> tabViews;
        private readonly Dictionary<string, bool> tabLoadingStates;
        private readonly Dictionary<string, Task<WebView2>> tabInitTasks;
        private readonly List<string> tabOrder;

        private CoreWebView2Environment sharedEnv;
        private bool forceClosing;
        private bool webViewsReady;
        private string activeTabId = "default";
        private Rectangle lastStageRect = new Rectangle(0, 0, 100, 100);
        private bool lastStageVisible = false;
        // Foto do site antes de esconder o WebView (menus/janelas do app por cima).
        private int boundsSeq = 0;
        private bool snapshotInFlight = false;

        // Applied browser settings for profile & new tabs
        private double configuredZoom = 1.0;
        private bool configuredJavaScript = true;
        private bool configuredAutofill = true;
        private bool configuredPasswordSave = true;

        public PoreMainWindow(bool exitOnClose)
        {
            this.exitOnClose = exitOnClose;
            this.json = new JavaScriptSerializer();
            this.json.MaxJsonLength = 16 * 1024 * 1024;
            this.tabViews = new Dictionary<string, WebView2>(StringComparer.Ordinal);
            this.tabLoadingStates = new Dictionary<string, bool>(StringComparer.Ordinal);
            this.tabInitTasks = new Dictionary<string, Task<WebView2>>(StringComparer.Ordinal);
            this.tabOrder = new List<string>();

            Text = "pore. — Notas e Navegador";
            savedPlacement = LoadWindowPlacement();
            float scale = GetSystemScale();
            MinimumSize = new Size((int)(760 * scale), (int)(500 * scale));
            ApplyInitialPlacement(scale);
            Color startBg = savedPlacement.BgArgb != 0 ? Color.FromArgb(savedPlacement.BgArgb) : Color.FromArgb(250, 250, 250);
            BackColor = startBg;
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
            uiWebView.DefaultBackgroundColor = startBg;
            Controls.Add(uiWebView);

            Load += (s, e) => InitializeWebViewsAsync();
            SizeChanged += (s, e) =>
            {
                KeepNormalBounds();
                FollowResizeWithSite();
                bool maxNow = WindowState == FormWindowState.Maximized;
                if (maxNow != lastPostedMaximized)
                {
                    // Só avisa a página quando muda de verdade (antes era a cada pixel).
                    lastPostedMaximized = maxNow;
                    PostWindowState();
                }
            };
            LocationChanged += (s, e) => KeepNormalBounds();
            ResizeEnd += (s, e) => RememberPlacement();
            VisibleChanged += (s, e) => { if (!Visible) RememberPlacement(); };
            FormClosing += (s, e) => RememberPlacement();
            FormClosing += HandleFormClosing;
        }

        private void FinishClose()
        {
            if (closeFlushDone || IsDisposed) return;
            closeFlushDone = true;
            forceClosing = true;
            Close();
        }

        public void ForceShutdown()
        {
            closeFlushDone = true;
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

        private bool closeFlushDone;
        private bool closeFlushRequested;

        private void HandleFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!closeFlushDone && webViewsReady && uiWebView.CoreWebView2 != null &&
                e.CloseReason != CloseReason.WindowsShutDown && e.CloseReason != CloseReason.TaskManagerClosing)
            {
                e.Cancel = true;
                if (closeFlushRequested) return;
                closeFlushRequested = true;
                Hide(); // some na hora pro usuário; o salvamento termina por trás
                Dictionary<string, object> ask = new Dictionary<string, object>();
                ask["type"] = "host-before-close";
                PostToUi(ask);
                System.Windows.Forms.Timer fallback = new System.Windows.Forms.Timer();
                fallback.Interval = 2500;
                fallback.Tick += (s, ev) =>
                {
                    fallback.Stop();
                    fallback.Dispose();
                    FinishClose();
                };
                fallback.Start();
                return;
            }
            if (!exitOnClose && !forceClosing && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideAllTabViews();
                Hide();
                return;
            }
            try
            {
                foreach (KeyValuePair<string, WebView2> kv in tabViews)
                {
                    try
                    {
                        kv.Value.Dispose();
                    }
                    catch
                    {
                        // ignore tab teardown
                    }
                }
                tabViews.Clear();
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
                envOpts.AreBrowserExtensionsEnabled = true;

                sharedEnv = await CoreWebView2Environment.CreateAsync(null, userDataDir, envOpts);
                await uiWebView.EnsureCoreWebView2Async(sharedEnv);

                // Security isolation: external websites NEVER get WebMessage bridge access.
                uiWebView.CoreWebView2.Settings.IsWebMessageEnabled = true;
                uiWebView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                try
                {
                    // WebView2 1.0.2420+: "app-region: drag" vira área de arrastar a janela.
                    System.Reflection.PropertyInfo ncProp =
                        uiWebView.CoreWebView2.Settings.GetType().GetProperty("IsNonClientRegionSupportEnabled");
                    if (ncProp != null) ncProp.SetValue(uiWebView.CoreWebView2.Settings, true, null);
                }
                catch
                {
                    // runtime antigo: sem arrastar pela barra
                }
                uiWebView.CoreWebView2.WebMessageReceived += UiWebView_WebMessageReceived;
                uiWebView.CoreWebView2.NewWindowRequested += UiWebView_NewWindowRequested;

                await EnsureDefaultAssistantExtensionSeededAsync(userDataDir);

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

        private async Task EnsureDefaultAssistantExtensionSeededAsync(string userDataDir)
        {
            try
            {
                string markerPath = Path.Combine(userDataDir, ".pore-assistant-v1.seeded");
                if (File.Exists(markerPath)) return;

                string assistantDir = Path.Combine(
                    AppDomain.CurrentDomain.BaseDirectory,
                    "desktop",
                    "extensions",
                    "pore-assistant"
                );
                if (!File.Exists(Path.Combine(assistantDir, "manifest.json"))) return;

                IReadOnlyList<CoreWebView2BrowserExtension> installed =
                    await uiWebView.CoreWebView2.Profile.GetBrowserExtensionsAsync();
                bool alreadyInstalled = false;
                foreach (CoreWebView2BrowserExtension ext in installed)
                {
                    if (ext != null &&
                        !string.IsNullOrEmpty(ext.Name) &&
                        ext.Name.IndexOf("Assistente de Escrita", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        alreadyInstalled = true;
                        break;
                    }
                }

                if (!alreadyInstalled)
                {
                    await uiWebView.CoreWebView2.Profile.AddBrowserExtensionAsync(assistantDir);
                }
                File.WriteAllText(markerPath, "1");
            }
            catch
            {
                // optional built-in extension seeding
            }
        }

        private void UiWebView_NewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            if (Program.IsSafeExternalHttpUrl(e.Uri))
            {
                e.Handled = true;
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

        private string NormalizeTabId(string rawTabId)
        {
            return string.IsNullOrEmpty(rawTabId) ? "default" : rawTabId;
        }

        private void HideAllTabViews()
        {
            HideCornerMasks();
            HideSelectionPill();
            foreach (KeyValuePair<string, WebView2> kv in tabViews)
            {
                if (kv.Value.Visible) kv.Value.Visible = false;
            }
        }

        private void ApplySettingsToTabView(WebView2 view)
        {
            if (view == null || view.IsDisposed) return;
            try
            {
                view.ZoomFactor = configuredZoom;
                if (view.CoreWebView2 != null)
                {
                    view.CoreWebView2.Settings.IsScriptEnabled = configuredJavaScript;
                    view.CoreWebView2.Settings.IsGeneralAutofillEnabled = configuredAutofill;
                    view.CoreWebView2.Settings.IsPasswordAutosaveEnabled = configuredPasswordSave;
                }
            }
            catch
            {
                // ignore zoom/settings errors during init
            }
        }

        private Task<WebView2> EnsureTabWebViewAsync(string rawTabId, string initialUrl)
        {
            string tabId = NormalizeTabId(rawTabId);
            WebView2 existing;
            if (tabViews.TryGetValue(tabId, out existing) && !existing.IsDisposed)
            {
                TouchTabOrder(tabId);
                return Task.FromResult(existing);
            }

            Task<WebView2> inflight;
            if (tabInitTasks.TryGetValue(tabId, out inflight))
            {
                return inflight;
            }

            Task<WebView2> task = CreateTabWebViewInternalAsync(tabId, initialUrl);
            tabInitTasks[tabId] = task;
            return task;
        }

        private async Task<WebView2> CreateTabWebViewInternalAsync(string tabId, string initialUrl)
        {
            try
            {
                if (tabViews.Count >= MaxLiveTabViews)
                {
                    EvictOldestInactiveTab(tabId);
                }

                WebView2 view = new WebView2();
                view.Visible = false;
                view.Bounds = lastStageRect.Width >= 24 ? lastStageRect : new Rectangle(0, 0, 100, 100);
                view.DefaultBackgroundColor = Color.White;
                Controls.Add(view);
                view.BringToFront();

                await view.EnsureCoreWebView2Async(sharedEnv);

                // Security isolation: external pages NEVER receive WebMessage host bridge access.
                view.CoreWebView2.Settings.IsWebMessageEnabled = false;
                view.CoreWebView2.Settings.IsBuiltInErrorPageEnabled = true;
                view.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                view.CoreWebView2.Settings.IsZoomControlEnabled = true;
                ApplySettingsToTabView(view);
                AttachAcceleratorShortcuts(view, true);

                string capturedId = tabId;
                view.CoreWebView2.NavigationStarting += (s, ev) => Tab_NavigationStarting(capturedId, ev);
                view.CoreWebView2.NavigationCompleted += (s, ev) => Tab_NavigationCompleted(capturedId, ev);
                view.CoreWebView2.SourceChanged += (s, ev) => PostBrowserState(capturedId);
                view.CoreWebView2.DocumentTitleChanged += (s, ev) => PostBrowserState(capturedId);
                view.CoreWebView2.HistoryChanged += (s, ev) => PostBrowserState(capturedId);
                view.CoreWebView2.FaviconChanged += (s, ev) => PostBrowserState(capturedId);
                view.CoreWebView2.IsDocumentPlayingAudioChanged += (s, ev) => PostBrowserState(capturedId);
                view.CoreWebView2.IsMutedChanged += (s, ev) => PostBrowserState(capturedId);
                view.CoreWebView2.ContainsFullScreenElementChanged += (s, ev) =>
                {
                    if (capturedId == activeTabId)
                    {
                        if (view.CoreWebView2.ContainsFullScreenElement)
                        {
                            view.Bounds = new Rectangle(0, 0, uiWebView.ClientSize.Width, uiWebView.ClientSize.Height);
                            view.Visible = true;
                            view.BringToFront();
                        }
                        else if (lastStageVisible)
                        {
                            view.Bounds = lastStageRect;
                        }
                    }
                };
                view.CoreWebView2.DownloadStarting += (s, ev) =>
                {
                    try
                    {
                        Dictionary<string, object> dl = new Dictionary<string, object>();
                        dl["type"] = "wv2-download";
                        dl["tabId"] = capturedId;
                        dl["filePath"] = ev.ResultFilePath ?? "";
                        dl["uri"] = ev.DownloadOperation != null ? (ev.DownloadOperation.Uri ?? "") : "";
                        PostToUi(dl);
                    }
                    catch
                    {
                        // ignore download telemetry error
                    }
                };
                view.CoreWebView2.NewWindowRequested += (s, ev) => Tab_NewWindowRequested(capturedId, ev);
                view.CoreWebView2.ContextMenuRequested += (s, ev) => Tab_ContextMenuRequested(capturedId, view, ev);
                try
                {
                    await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(SelectionWatchScript);
                }
                catch
                {
                    // sem o script a pílula só aparece depois de soltar o mouse do mesmo jeito
                }
                view.SizeChanged += (s, ev) => ApplySiteCorners(view);
                view.LocationChanged += (s, ev) => ApplySiteCorners(view);
                view.VisibleChanged += (s, ev) => ApplySiteCorners(view);
                view.CoreWebView2.ContainsFullScreenElementChanged += (s, ev) => ApplySiteCorners(view);

                tabViews[tabId] = view;
                tabLoadingStates[tabId] = false;
                TouchTabOrder(tabId);

                if (tabId == activeTabId && lastStageVisible && lastStageRect.Width >= 24 && lastStageRect.Height >= 24)
                {
                    view.Bounds = lastStageRect;
                    view.Visible = true;
                    view.BringToFront();
                }

                if (!string.IsNullOrEmpty(initialUrl) && Program.IsSafeExternalHttpUrl(initialUrl))
                {
                    view.CoreWebView2.Navigate(initialUrl);
                }

                return view;
            }
            finally
            {
                tabInitTasks.Remove(tabId);
            }
        }

        private void AttachAcceleratorShortcuts(WebView2 view, bool isSiteTab)
        {
            if (view == null) return;
            try
            {
                FieldInfo field = typeof(WebView2).GetField(
                    "_coreWebView2Controller",
                    BindingFlags.NonPublic | BindingFlags.Instance
                );
                if (field == null) return;
                CoreWebView2Controller controller = field.GetValue(view) as CoreWebView2Controller;
                if (controller == null) return;
                controller.AcceleratorKeyPressed += (s, ev) => HandleAcceleratorKey(ev, isSiteTab);
            }
            catch
            {
                // ignore controller hook failure on older runtimes
            }
        }

        private void HandleAcceleratorKey(CoreWebView2AcceleratorKeyPressedEventArgs ev, bool isSiteTab)
        {
            if (ev == null || !isSiteTab) return;
            if (ev.KeyEventKind != CoreWebView2KeyEventKind.KeyDown &&
                ev.KeyEventKind != CoreWebView2KeyEventKind.SystemKeyDown)
            {
                return;
            }
            if (ev.PhysicalKeyStatus.WasKeyDown != 0) return;

            bool ctrl = (GetKeyState(0x11) & 0x8000) != 0;
            bool shift = (GetKeyState(0x10) & 0x8000) != 0;
            bool alt = (GetKeyState(0x12) & 0x8000) != 0;
            uint vk = ev.VirtualKey;

            // Chrome-like keyboard shortcuts captured natively inside external WebView2 tabs
            if (ctrl && !shift && !alt && vk == 0x54) // Ctrl+T
            {
                ev.Handled = true;
                PostShortcut("new-tab", -1, true);
                return;
            }
            if (ctrl && !shift && !alt && vk == 0x57) // Ctrl+W
            {
                ev.Handled = true;
                PostShortcut("close-tab", -1, false);
                return;
            }
            if (ctrl && shift && !alt && vk == 0x54) // Ctrl+Shift+T
            {
                ev.Handled = true;
                PostShortcut("reopen-closed-tab", -1, false);
                return;
            }
            if (ctrl && shift && !alt && vk == 0x41) // Ctrl+Shift+A
            {
                ev.Handled = true;
                PostShortcut("toggle-tab-manager", -1, true);
                return;
            }
            if ((ctrl && !shift && !alt && vk == 0x4C) || (!ctrl && !shift && alt && vk == 0x44)) // Ctrl+L / Alt+D
            {
                ev.Handled = true;
                PostShortcut("focus-address", -1, true);
                return;
            }
            if (ctrl && !shift && !alt && vk == 0x44) // Ctrl+D
            {
                ev.Handled = true;
                PostShortcut("toggle-bookmark", -1, true);
                return;
            }
            if (ctrl && !shift && !alt && vk == 0x48) // Ctrl+H
            {
                ev.Handled = true;
                PostShortcut("open-history", -1, true);
                return;
            }
            if (ctrl && !shift && !alt && vk == 0x09) // Ctrl+Tab
            {
                ev.Handled = true;
                PostShortcut("next-tab", -1, false);
                return;
            }
            if (ctrl && shift && !alt && vk == 0x09) // Ctrl+Shift+Tab
            {
                ev.Handled = true;
                PostShortcut("prev-tab", -1, false);
                return;
            }
            if (ctrl && !shift && !alt && vk >= 0x31 && vk <= 0x39) // Ctrl+1..9
            {
                ev.Handled = true;
                PostShortcut("select-tab-index", (int)(vk - 0x31), false);
                return;
            }
            if (!ctrl && !shift && alt && vk == 0x25) // Alt+Left
            {
                ev.Handled = true;
                PostShortcut("go-back", -1, false);
                return;
            }
            if (!ctrl && !shift && alt && vk == 0x27) // Alt+Right
            {
                ev.Handled = true;
                PostShortcut("go-forward", -1, false);
                return;
            }
            if ((ctrl && !shift && !alt && vk == 0x52) || (!ctrl && !shift && !alt && vk == 0x74)) // Ctrl+R / F5
            {
                ev.Handled = true;
                PostShortcut("reload-tab", -1, false);
            }
        }

        private void PostShortcut(string action, int index, bool focusUi)
        {
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-shortcut";
            payload["action"] = action;
            if (index >= 0)
            {
                payload["index"] = index;
            }
            PostToUi(payload);
            if (focusUi)
            {
                try
                {
                    uiWebView.Focus();
                }
                catch
                {
                    // ignore focus transition error
                }
            }
        }

        private void TouchTabOrder(string tabId)
        {
            tabOrder.Remove(tabId);
            tabOrder.Add(tabId);
        }

        private void EvictOldestInactiveTab(string keepTabId)
        {
            string victimId = null;
            foreach (string id in tabOrder)
            {
                if (id == keepTabId || id == activeTabId) continue;
                WebView2 candidate;
                if (tabViews.TryGetValue(id, out candidate) && candidate.CoreWebView2 != null)
                {
                    if (!candidate.CoreWebView2.IsDocumentPlayingAudio)
                    {
                        victimId = id;
                        break;
                    }
                    if (victimId == null) victimId = id;
                }
                else
                {
                    victimId = id;
                    break;
                }
            }

            if (victimId != null)
            {
                DisposeTabView(victimId);
            }
        }

        private void DisposeTabView(string rawTabId)
        {
            string tabId = NormalizeTabId(rawTabId);
            tabOrder.Remove(tabId);
            tabLoadingStates.Remove(tabId);
            WebView2 view;
            if (tabViews.TryGetValue(tabId, out view))
            {
                tabViews.Remove(tabId);
                try
                {
                    view.Visible = false;
                    Controls.Remove(view);
                    view.Dispose();
                }
                catch
                {
                    // ignore dispose failure
                }
            }
        }

        private void Tab_NavigationStarting(string tabId, CoreWebView2NavigationStartingEventArgs e)
        {
            string target = e.Uri ?? "";
            if (string.Equals(target, "about:blank", StringComparison.OrdinalIgnoreCase))
            {
                tabLoadingStates[tabId] = true;
                PostBrowserState(tabId);
                return;
            }
            if (!Program.IsSafeExternalHttpUrl(target))
            {
                e.Cancel = true;
                return;
            }
            tabLoadingStates[tabId] = true;
            PostBrowserState(tabId);
        }

        private void Tab_NavigationCompleted(string tabId, CoreWebView2NavigationCompletedEventArgs e)
        {
            tabLoadingStates[tabId] = false;
            PostBrowserState(tabId);
        }

        private async void Tab_NewWindowRequested(string tabId, CoreWebView2NewWindowRequestedEventArgs e)
        {
            string uri = e.Uri ?? "";
            if (!Program.IsSafeExternalHttpUrl(uri))
            {
                e.Handled = true;
                return;
            }

            bool isAuthOrSizedPopup =
                e.WindowFeatures != null &&
                (e.WindowFeatures.HasSize || e.WindowFeatures.HasPosition);

            if (!isAuthOrSizedPopup)
            {
                e.Handled = true;
                try
                {
                    WebView2 tabView;
                    if (tabViews.TryGetValue(tabId, out tabView) && tabView.CoreWebView2 != null)
                    {
                        tabView.CoreWebView2.Navigate(uri);
                    }
                }
                catch
                {
                    // ignore navigation failure
                }
                return;
            }

            CoreWebView2Deferral deferral = e.GetDeferral();
            try
            {
                PorePopupWindow popup = new PorePopupWindow();
                popup.Show(this);
                await popup.WebView.EnsureCoreWebView2Async(sharedEnv);
                popup.WebView.CoreWebView2.Settings.IsWebMessageEnabled = false;
                popup.WebView.CoreWebView2.NavigationStarting += (ps, pe) =>
                {
                    if (!string.Equals(pe.Uri, "about:blank", StringComparison.OrdinalIgnoreCase) &&
                        !Program.IsSafeExternalHttpUrl(pe.Uri))
                    {
                        pe.Cancel = true;
                    }
                };
                popup.WebView.CoreWebView2.WindowCloseRequested += (ps, pe) =>
                {
                    if (!popup.IsDisposed) popup.Close();
                };
                e.NewWindow = popup.WebView.CoreWebView2;
                e.Handled = true;
            }
            catch
            {
                e.Handled = true;
            }
            finally
            {
                deferral.Complete();
            }
        }

        private async void UiWebView_WebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!webViewsReady || uiWebView.CoreWebView2 == null) return;
            if (!Program.IsLocalPoreHostUrl(uiWebView.CoreWebView2.Source)) return;

            Dictionary<string, object> msg = null;
            try
            {
                string raw = e.TryGetWebMessageAsString();
                if (string.IsNullOrEmpty(raw)) return;
                msg = json.Deserialize<Dictionary<string, object>>(raw);
            }
            catch
            {
                return;
            }

            if (msg == null || !msg.ContainsKey("type")) return;
            string type = Convert.ToString(msg["type"]);
            string targetTabId = msg.ContainsKey("tabId") ? NormalizeTabId(Convert.ToString(msg["tabId"])) : activeTabId;

            // Mesmo caminho do Windows (duplo clique na barra, Win+↑): WM_SYSCOMMAND.
            // O setter WindowState do WinForms "restaura" um tamanho calculado como se
            // a janela tivesse barra de título e ela crescia a cada vez.
            if (type == "win-minimize")
            {
                SendMessage(Handle, WM_SYSCOMMAND, (IntPtr)SC_MINIMIZE, IntPtr.Zero);
                return;
            }

            if (type == "win-toggle-maximize")
            {
                int cmd = WindowState == FormWindowState.Maximized ? SC_RESTORE : SC_MAXIMIZE;
                SendMessage(Handle, WM_SYSCOMMAND, (IntPtr)cmd, IntPtr.Zero);
                return;
            }

            if (type == "win-close")
            {
                Close();
                return;
            }

            if (type == "win-query")
            {
                PostWindowState();
                return;
            }

            if (type == "host-ready-to-close")
            {
                FinishClose();
                return;
            }

            if (type == "win-bg")
            {
                Color bg;
                if (TryParseCssRgb(msg.ContainsKey("color") ? Convert.ToString(msg["color"]) : "", out bg))
                {
                    ApplyAppBackground(bg);
                    savedPlacement.BgArgb = bg.ToArgb();
                    SaveWindowPlacement();
                }
                return;
            }

            if (type == "wv2-ping")
            {
                Dictionary<string, object> payload = new Dictionary<string, object>();
                payload["type"] = "wv2-ready";
                payload["browserVersion"] = sharedEnv != null ? sharedEnv.BrowserVersionString : "";
                PostToUi(payload);
                return;
            }

            if (type == "wv2-bounds")
            {
                bool hiding = !(msg.ContainsKey("visible") && Convert.ToBoolean(msg["visible"]));
                bool wantsSnapshot = msg.ContainsKey("snapshot") && Convert.ToBoolean(msg["snapshot"]);
                if (hiding && snapshotInFlight)
                {
                    // A foto em andamento já vai esconder o WebView quando terminar.
                    return;
                }
                int seq = ++boundsSeq;
                if (hiding && wantsSnapshot && lastStageVisible)
                {
                    snapshotInFlight = true;
                    try
                    {
                        await PostSnapshotAsync(activeTabId);
                    }
                    finally
                    {
                        snapshotInFlight = false;
                    }
                    // Se nesse meio tempo pediram para mostrar de novo, não esconde.
                    if (seq != boundsSeq) return;
                }
                ApplyBoundsMessage(msg);
                return;
            }

            if (type == "wv2-activate-tab")
            {
                activeTabId = targetTabId;
                string initialUrl = msg.ContainsKey("url") ? Convert.ToString(msg["url"]) : "";
                HideAllTabViews();
                if (Program.IsSafeExternalHttpUrl(initialUrl) || tabViews.ContainsKey(activeTabId))
                {
                    WebView2 tabView = await EnsureTabWebViewAsync(activeTabId, "");
                    if (Program.IsSafeExternalHttpUrl(initialUrl) &&
                        string.IsNullOrEmpty(tabView.CoreWebView2.Source) ||
                        string.Equals(tabView.CoreWebView2.Source, "about:blank", StringComparison.OrdinalIgnoreCase))
                    {
                        if (Program.IsSafeExternalHttpUrl(initialUrl))
                        {
                            tabView.CoreWebView2.Navigate(initialUrl);
                        }
                    }
                    if (lastStageVisible && lastStageRect.Width >= 24 && lastStageRect.Height >= 24)
                    {
                        tabView.Bounds = lastStageRect;
                        tabView.Visible = true;
                        tabView.BringToFront();
                    }
                    PostBrowserState(activeTabId);
                }
                return;
            }

            if (type == "wv2-close-tab")
            {
                DisposeTabView(targetTabId);
                return;
            }

            if (type == "wv2-navigate")
            {
                string targetUrl = msg.ContainsKey("url") ? Convert.ToString(msg["url"]) : "";
                if (!Program.IsSafeExternalHttpUrl(targetUrl)) return;
                activeTabId = targetTabId;
                WebView2 tabView = await EnsureTabWebViewAsync(targetTabId, "");
                string currentSource = tabView.CoreWebView2.Source ?? "";
                if (!string.Equals(currentSource, targetUrl, StringComparison.Ordinal))
                {
                    tabView.CoreWebView2.Navigate(targetUrl);
                }
                return;
            }

            if (type == "wv2-theme")
            {
                bool dark = msg.ContainsKey("dark") && Convert.ToBoolean(msg["dark"]);
                SetImmersiveDarkTitleBar(dark);
                return;
            }

            if (type == "wv2-focus-ui")
            {
                try
                {
                    uiWebView.Focus();
                }
                catch
                {
                    // ignore focus transition error
                }
                return;
            }

            if (type == "wv2-open-downloads")
            {
                try
                {
                    string dlDir = uiWebView.CoreWebView2.Profile.DefaultDownloadFolderPath;
                    if (string.IsNullOrEmpty(dlDir))
                    {
                        dlDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
                    }
                    Process.Start(new ProcessStartInfo("explorer.exe", dlDir) { UseShellExecute = true });
                }
                catch
                {
                    // ignore shell failure
                }
                return;
            }

            if (type == "wv2-open-webstore")
            {
                Program.LaunchExtensionsWindow();
                return;
            }

            if (type == "wv2-apply-settings")
            {
                ApplyBrowserSettings(msg);
                return;
            }

            if (type == "wv2-clear-data")
            {
                await HandleClearBrowsingDataAsync(msg);
                return;
            }

            if (type == "wv2-list-extensions")
            {
                await SendExtensionsSnapshotAsync();
                return;
            }

            if (type == "wv2-install-extension")
            {
                string srcPath = msg.ContainsKey("sourcePath") ? Convert.ToString(msg["sourcePath"]) : "";
                await InstallExtensionFromFolderAsync(srcPath);
                return;
            }

            if (type == "wv2-pick-extension-folder")
            {
                await PickAndInstallExtensionFolderAsync();
                return;
            }

            if (type == "wv2-toggle-extension")
            {
                string extId = msg.ContainsKey("id") ? Convert.ToString(msg["id"]) : "";
                bool enabled = msg.ContainsKey("enabled") && Convert.ToBoolean(msg["enabled"]);
                await ToggleExtensionAsync(extId, enabled);
                return;
            }

            if (type == "wv2-remove-extension")
            {
                string extId = msg.ContainsKey("id") ? Convert.ToString(msg["id"]) : "";
                await RemoveExtensionAsync(extId);
                return;
            }

            WebView2 activeView;
            if (!tabViews.TryGetValue(targetTabId, out activeView) || activeView.CoreWebView2 == null)
            {
                return;
            }

            if (type == "wv2-back")
            {
                if (activeView.CoreWebView2.CanGoBack) activeView.CoreWebView2.GoBack();
                return;
            }
            if (type == "wv2-forward")
            {
                if (activeView.CoreWebView2.CanGoForward) activeView.CoreWebView2.GoForward();
                return;
            }
            if (type == "wv2-reload")
            {
                activeView.CoreWebView2.Reload();
                return;
            }
            if (type == "wv2-stop")
            {
                activeView.CoreWebView2.Stop();
                return;
            }
            if (type == "wv2-mute")
            {
                bool muted = msg.ContainsKey("muted") && Convert.ToBoolean(msg["muted"]);
                activeView.CoreWebView2.IsMuted = muted;
                PostBrowserState(targetTabId);
                return;
            }
            if (type == "wv2-zoom")
            {
                double zoom = msg.ContainsKey("zoom") ? Convert.ToDouble(msg["zoom"]) : 1.0;
                if (zoom < 0.5) zoom = 0.5;
                if (zoom > 2.5) zoom = 2.5;
                configuredZoom = zoom;
                activeView.ZoomFactor = zoom;
                return;
            }
            if (type == "wv2-devtools")
            {
                try
                {
                    activeView.CoreWebView2.OpenDevToolsWindow();
                }
                catch
                {
                    // ignore if DevTools unavailable
                }
                return;
            }
            if (type == "wv2-snapshot-only")
            {
                await PostSnapshotAsync(targetTabId);
                return;
            }

            if (type == "wv2-media")
            {
                string mediaAction = msg.ContainsKey("action") ? Convert.ToString(msg["action"]) : "info";
                await HandleMediaCommandAsync(targetTabId, mediaAction);
                return;
            }

            if (type == "wv2-apply-highlights")
            {
                await ApplyHighlightsAsync(targetTabId, msg);
                return;
            }

            if (type == "wv2-extract")
            {
                string requestId = msg.ContainsKey("requestId") ? Convert.ToString(msg["requestId"]) : "";
                await HandleExtractCommandAsync(targetTabId, requestId);
                return;
            }
        }

        private void ApplyBrowserSettings(Dictionary<string, object> msg)
        {
            if (uiWebView.CoreWebView2 == null) return;
            CoreWebView2Profile profile = uiWebView.CoreWebView2.Profile;

            try
            {
                if (msg.ContainsKey("trackingPrevention"))
                {
                    string tp = Convert.ToString(msg["trackingPrevention"]);
                    if (tp == "None") profile.PreferredTrackingPreventionLevel = CoreWebView2TrackingPreventionLevel.None;
                    else if (tp == "Basic") profile.PreferredTrackingPreventionLevel = CoreWebView2TrackingPreventionLevel.Basic;
                    else if (tp == "Strict") profile.PreferredTrackingPreventionLevel = CoreWebView2TrackingPreventionLevel.Strict;
                    else profile.PreferredTrackingPreventionLevel = CoreWebView2TrackingPreventionLevel.Balanced;
                }

                if (msg.ContainsKey("colorScheme"))
                {
                    string cs = Convert.ToString(msg["colorScheme"]);
                    if (cs == "Dark") profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Dark;
                    else if (cs == "Light") profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Light;
                    else profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Auto;
                }

                if (msg.ContainsKey("defaultZoom"))
                {
                    double z = Convert.ToDouble(msg["defaultZoom"]);
                    if (z < 0.5) z = 0.5;
                    if (z > 2.0) z = 2.0;
                    configuredZoom = z;
                }
                if (msg.ContainsKey("enableJavaScript"))
                {
                    configuredJavaScript = Convert.ToBoolean(msg["enableJavaScript"]);
                }
                if (msg.ContainsKey("enableAutofill"))
                {
                    configuredAutofill = Convert.ToBoolean(msg["enableAutofill"]);
                    profile.IsGeneralAutofillEnabled = configuredAutofill;
                }
                if (msg.ContainsKey("enablePasswordSave"))
                {
                    configuredPasswordSave = Convert.ToBoolean(msg["enablePasswordSave"]);
                    profile.IsPasswordAutosaveEnabled = configuredPasswordSave;
                }

                foreach (KeyValuePair<string, WebView2> kv in tabViews)
                {
                    ApplySettingsToTabView(kv.Value);
                }
            }
            catch
            {
                // ignore unsupported setting on older WebView2 runtime
            }
        }

        private async Task HandleClearBrowsingDataAsync(Dictionary<string, object> msg)
        {
            if (uiWebView.CoreWebView2 == null) return;
            string scope = msg.ContainsKey("scope") ? Convert.ToString(msg["scope"]) : "all";
            try
            {
                CoreWebView2Profile profile = uiWebView.CoreWebView2.Profile;
                if (scope == "cache")
                {
                    await profile.ClearBrowsingDataAsync(
                        CoreWebView2BrowsingDataKinds.DiskCache | CoreWebView2BrowsingDataKinds.CacheStorage
                    );
                }
                else if (scope == "cookies")
                {
                    await profile.ClearBrowsingDataAsync(
                        CoreWebView2BrowsingDataKinds.Cookies | CoreWebView2BrowsingDataKinds.AllDomStorage
                    );
                }
                else
                {
                    await profile.ClearBrowsingDataAsync();
                }

                Dictionary<string, object> payload = new Dictionary<string, object>();
                payload["type"] = "wv2-cleared";
                payload["scope"] = scope;
                PostToUi(payload);
            }
            catch
            {
                // ignore clear failure
            }
        }

        private async Task SendExtensionsSnapshotAsync()
        {
            if (uiWebView.CoreWebView2 == null) return;

            List<Dictionary<string, object>> installedList = new List<Dictionary<string, object>>();
            try
            {
                IReadOnlyList<CoreWebView2BrowserExtension> installed =
                    await uiWebView.CoreWebView2.Profile.GetBrowserExtensionsAsync();
                foreach (CoreWebView2BrowserExtension ext in installed)
                {
                    Dictionary<string, object> item = new Dictionary<string, object>();
                    item["id"] = ext.Id ?? "";
                    item["name"] = string.IsNullOrEmpty(ext.Name) ? "Extensao Web" : ext.Name;
                    item["isEnabled"] = ext.IsEnabled;
                    installedList.Add(item);
                }
            }
            catch
            {
                // extension API failed or disabled
            }

            List<Dictionary<string, object>> builtinList = DiscoverBuiltinExtensions();
            List<Dictionary<string, object>> discoveredList = DiscoverLocalBrowserExtensions();

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-extensions";
            payload["installed"] = installedList;
            payload["builtin"] = builtinList;
            payload["discovered"] = discoveredList;
            PostToUi(payload);
        }

        private List<Dictionary<string, object>> DiscoverBuiltinExtensions()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            string extRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "desktop", "extensions");
            if (!Directory.Exists(extRoot)) return list;

            string[] dirs;
            try
            {
                dirs = Directory.GetDirectories(extRoot);
            }
            catch
            {
                return list;
            }

            foreach (string dir in dirs)
            {
                Dictionary<string, object> meta = ReadExtensionManifestMeta(dir, "pore. Nativa");
                if (meta != null)
                {
                    list.Add(meta);
                }
            }
            return list;
        }

        private List<Dictionary<string, object>> DiscoverLocalBrowserExtensions()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[][] sources = new string[][]
            {
                new string[] { "Perfil pore.", Path.Combine(localApp, "PoreNotes", "DesktopProfile", "Default", "Extensions") },
                new string[] { "Microsoft Edge", Path.Combine(localApp, "Microsoft", "Edge", "User Data", "Default", "Extensions") },
                new string[] { "Google Chrome", Path.Combine(localApp, "Google", "Chrome", "User Data", "Default", "Extensions") },
                new string[] { "Brave", Path.Combine(localApp, "BraveSoftware", "Brave-Browser", "User Data", "Default", "Extensions") },
            };

            HashSet<string> seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (string[] src in sources)
            {
                string browserLabel = src[0];
                string rootDir = src[1];
                if (!Directory.Exists(rootDir)) continue;

                string[] idDirs;
                try
                {
                    idDirs = Directory.GetDirectories(rootDir);
                }
                catch
                {
                    continue;
                }

                foreach (string idDir in idDirs)
                {
                    string dirName = Path.GetFileName(idDir);
                    if (string.Equals(dirName, "Temp", StringComparison.OrdinalIgnoreCase)) continue;

                    string manifestFolder = ResolveManifestFolder(idDir);
                    if (string.IsNullOrEmpty(manifestFolder)) continue;

                    Dictionary<string, object> meta = ReadExtensionManifestMeta(manifestFolder, browserLabel);
                    if (meta == null) continue;

                    string extName = Convert.ToString(meta["name"]);
                    if (string.IsNullOrEmpty(extName) || seenNames.Contains(extName)) continue;
                    seenNames.Add(extName);
                    meta["extensionId"] = dirName;
                    list.Add(meta);
                }
            }

            return list;
        }

        private string ResolveManifestFolder(string folder)
        {
            if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder)) return null;
            if (File.Exists(Path.Combine(folder, "manifest.json"))) return folder;

            try
            {
                string[] subdirs = Directory.GetDirectories(folder);
                Array.Sort(subdirs, StringComparer.OrdinalIgnoreCase);
                for (int i = subdirs.Length - 1; i >= 0; i--)
                {
                    if (File.Exists(Path.Combine(subdirs[i], "manifest.json")))
                    {
                        return subdirs[i];
                    }
                }
            }
            catch
            {
                // ignore IO failure
            }
            return null;
        }

        private Dictionary<string, object> ReadExtensionManifestMeta(string folder, string sourceLabel)
        {
            try
            {
                string manifestPath = Path.Combine(folder, "manifest.json");
                if (!File.Exists(manifestPath)) return null;

                string raw = File.ReadAllText(manifestPath, Encoding.UTF8);
                Dictionary<string, object> parsed = json.Deserialize<Dictionary<string, object>>(raw);
                if (parsed == null) return null;

                string name = parsed.ContainsKey("name") ? Convert.ToString(parsed["name"]) : Path.GetFileName(folder);
                string desc = parsed.ContainsKey("description") ? Convert.ToString(parsed["description"]) : "";
                string version = parsed.ContainsKey("version") ? Convert.ToString(parsed["version"]) : "";

                name = ResolveManifestLocalizedString(folder, name);
                desc = ResolveManifestLocalizedString(folder, desc);

                if (string.IsNullOrEmpty(name))
                {
                    name = Path.GetFileName(folder);
                }

                Dictionary<string, object> meta = new Dictionary<string, object>();
                meta["name"] = name;
                meta["description"] = desc ?? "";
                meta["version"] = version ?? "";
                meta["source"] = sourceLabel;
                meta["path"] = folder;
                return meta;
            }
            catch
            {
                return null;
            }
        }

        private string ResolveManifestLocalizedString(string extFolder, string rawValue)
        {
            if (string.IsNullOrEmpty(rawValue)) return "";
            if (!rawValue.StartsWith("__MSG_", StringComparison.Ordinal) || !rawValue.EndsWith("__", StringComparison.Ordinal))
            {
                return rawValue;
            }

            string keyName = rawValue.Substring(6, rawValue.Length - 8);
            string[] locales = new[] { "pt_BR", "pt", "en", "en_US" };
            foreach (string loc in locales)
            {
                try
                {
                    string msgFile = Path.Combine(extFolder, "_locales", loc, "messages.json");
                    if (!File.Exists(msgFile)) continue;
                    string rawJson = File.ReadAllText(msgFile, Encoding.UTF8);
                    Dictionary<string, object> dict = json.Deserialize<Dictionary<string, object>>(rawJson);
                    if (dict == null) continue;

                    foreach (KeyValuePair<string, object> kv in dict)
                    {
                        if (!string.Equals(kv.Key, keyName, StringComparison.OrdinalIgnoreCase)) continue;
                        Dictionary<string, object> entry = kv.Value as Dictionary<string, object>;
                        if (entry != null && entry.ContainsKey("message"))
                        {
                            string msgVal = Convert.ToString(entry["message"]);
                            if (!string.IsNullOrEmpty(msgVal)) return msgVal;
                        }
                    }
                }
                catch
                {
                    // try next locale
                }
            }
            return keyName;
        }

        private async Task InstallExtensionFromFolderAsync(string rawSourcePath)
        {
            try
            {
                string resolvedSource = ResolveManifestFolder(rawSourcePath);
                if (string.IsNullOrEmpty(resolvedSource))
                {
                    PostExtensionToast("Pasta invalida: nenhum manifest.json encontrado.");
                    return;
                }

                string builtinRoot = Path.GetFullPath(
                    Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "desktop", "extensions")
                );
                string fullResolved = Path.GetFullPath(resolvedSource);

                string installTarget = fullResolved;
                if (!fullResolved.StartsWith(builtinRoot, StringComparison.OrdinalIgnoreCase))
                {
                    string safeName = SanitizeFolderName(Path.GetFileName(fullResolved));
                    string parentName = Path.GetFileName(Path.GetDirectoryName(fullResolved));
                    if (!string.IsNullOrEmpty(parentName) && parentName.Length >= 16)
                    {
                        safeName = SanitizeFolderName(parentName);
                    }
                    string installedRoot = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "PoreNotes",
                        "InstalledExtensions"
                    );
                    installTarget = Path.Combine(installedRoot, safeName + "_" + DateTime.UtcNow.Ticks);
                    CopyDirectoryRecursive(fullResolved, installTarget);
                }

                CoreWebView2BrowserExtension ext =
                    await uiWebView.CoreWebView2.Profile.AddBrowserExtensionAsync(installTarget);

                await SendExtensionsSnapshotAsync();
                string extName = ext != null && !string.IsNullOrEmpty(ext.Name) ? ext.Name : "Extensao";
                PostExtensionToast(string.Format("{0} instalada e ativada no pore.!", extName));
            }
            catch (Exception ex)
            {
                PostExtensionToast(string.Format("Nao foi possivel instalar a extensao: {0}", ex.Message));
            }
        }

        private async Task PickAndInstallExtensionFolderAsync()
        {
            string chosen = null;
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "Selecione a pasta da extensao desempacotada (contendo manifest.json)";
                dlg.ShowNewFolderButton = false;
                if (dlg.ShowDialog(this) == DialogResult.OK)
                {
                    chosen = dlg.SelectedPath;
                }
            }

            if (!string.IsNullOrEmpty(chosen))
            {
                await InstallExtensionFromFolderAsync(chosen);
            }
        }

        private async Task ToggleExtensionAsync(string extId, bool enabled)
        {
            if (uiWebView.CoreWebView2 == null || string.IsNullOrEmpty(extId)) return;
            try
            {
                IReadOnlyList<CoreWebView2BrowserExtension> installed =
                    await uiWebView.CoreWebView2.Profile.GetBrowserExtensionsAsync();
                foreach (CoreWebView2BrowserExtension ext in installed)
                {
                    if (string.Equals(ext.Id, extId, StringComparison.Ordinal))
                    {
                        await ext.EnableAsync(enabled);
                        break;
                    }
                }
                await SendExtensionsSnapshotAsync();
            }
            catch (Exception ex)
            {
                PostExtensionToast(string.Format("Erro ao alterar extensao: {0}", ex.Message));
            }
        }

        private async Task RemoveExtensionAsync(string extId)
        {
            if (uiWebView.CoreWebView2 == null || string.IsNullOrEmpty(extId)) return;
            try
            {
                IReadOnlyList<CoreWebView2BrowserExtension> installed =
                    await uiWebView.CoreWebView2.Profile.GetBrowserExtensionsAsync();
                foreach (CoreWebView2BrowserExtension ext in installed)
                {
                    if (string.Equals(ext.Id, extId, StringComparison.Ordinal))
                    {
                        await ext.RemoveAsync();
                        break;
                    }
                }
                await SendExtensionsSnapshotAsync();
                PostExtensionToast("Extensao removida do pore.");
            }
            catch (Exception ex)
            {
                PostExtensionToast(string.Format("Erro ao remover extensao: {0}", ex.Message));
            }
        }

        private void PostExtensionToast(string message)
        {
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-extension-toast";
            payload["message"] = message;
            PostToUi(payload);
        }

        private static string SanitizeFolderName(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "ext";
            StringBuilder sb = new StringBuilder(raw.Length);
            foreach (char c in raw)
            {
                if (char.IsLetterOrDigit(c) || c == '-' || c == '_') sb.Append(c);
            }
            return sb.Length > 0 ? sb.ToString() : "ext";
        }

        private static void CopyDirectoryRecursive(string sourceDir, string targetDir)
        {
            Directory.CreateDirectory(targetDir);
            foreach (string file in Directory.GetFiles(sourceDir))
            {
                string dest = Path.Combine(targetDir, Path.GetFileName(file));
                File.Copy(file, dest, true);
            }
            foreach (string dir in Directory.GetDirectories(sourceDir))
            {
                string destSub = Path.Combine(targetDir, Path.GetFileName(dir));
                CopyDirectoryRecursive(dir, destSub);
            }
        }

        // ───────────── Navegador ↔ notas: menu do botão direito e destaques ─────────────

        private void Tab_ContextMenuRequested(string tabId, WebView2 view, CoreWebView2ContextMenuRequestedEventArgs e)
        {
            try
            {
                if (view.CoreWebView2 == null || sharedEnv == null) return;
                string pageUrl = view.CoreWebView2.Source ?? "";
                if (!Program.IsSafeExternalHttpUrl(pageUrl)) return;
                string pageTitle = view.CoreWebView2.DocumentTitle ?? "";
                CoreWebView2ContextMenuTarget target = e.ContextMenuTarget;
                List<CoreWebView2ContextMenuItem> added = new List<CoreWebView2ContextMenuItem>();

                bool hasSelection = target.HasSelection && !string.IsNullOrWhiteSpace(target.SelectionText);
                bool hasLink = target.HasLinkUri && Program.IsSafeExternalHttpUrl(target.LinkUri);

                if (hasSelection)
                {
                    string sel = target.SelectionText;
                    added.Add(MakePoreMenuItem("Enviar para a nota da página (pore.)", tabId, "clip", sel, pageUrl, pageTitle, ""));
                    added.Add(MakePoreMenuItem("Destacar no pore.", tabId, "highlight", sel, pageUrl, pageTitle, ""));
                }
                if (hasLink)
                {
                    added.Add(MakePoreMenuItem("Salvar link em Ler depois (pore.)", tabId, "read-later-link", target.LinkText ?? "", pageUrl, pageTitle, target.LinkUri));
                }
                if (!hasSelection && !hasLink)
                {
                    added.Add(MakePoreMenuItem("Ler depois (pore.)", tabId, "read-later", "", pageUrl, pageTitle, ""));
                    added.Add(MakePoreMenuItem("Notas desta página (pore.)", tabId, "open-notes", "", pageUrl, pageTitle, ""));
                }
                if (added.Count == 0) return;

                IList<CoreWebView2ContextMenuItem> items = e.MenuItems;
                int index = 0;
                foreach (CoreWebView2ContextMenuItem item in added)
                {
                    items.Insert(index, item);
                    index++;
                }
                items.Insert(index, sharedEnv.CreateContextMenuItem("", null, CoreWebView2ContextMenuItemKind.Separator));
            }
            catch
            {
                // nunca quebrar o menu nativo por causa dos itens extras
            }
        }

        private CoreWebView2ContextMenuItem MakePoreMenuItem(string label, string tabId, string action, string text, string url, string title, string linkUrl)
        {
            CoreWebView2ContextMenuItem item = sharedEnv.CreateContextMenuItem(label, null, CoreWebView2ContextMenuItemKind.Command);
            item.CustomItemSelected += (s, a) =>
            {
                Dictionary<string, object> payload = new Dictionary<string, object>();
                payload["type"] = "wv2-context-action";
                payload["tabId"] = tabId;
                payload["action"] = action;
                payload["text"] = text.Length > 20000 ? text.Substring(0, 20000) : text;
                payload["url"] = url;
                payload["title"] = title;
                payload["linkUrl"] = linkUrl;
                PostToUi(payload);
            };
            return item;
        }

        // Script injetado no site para pintar os destaques salvos. Só recebe texto
        // (serializado em JSON) e só mexe em <mark data-pore-hl>.
        private const string HighlightScript =
            "(function(texts){" +
            "var ATTR='data-pore-hl';" +
            "function clear(){var olds=document.querySelectorAll('mark['+ATTR+']');" +
            "for(var i=0;i<olds.length;i++){var m=olds[i];var p=m.parentNode;if(!p)continue;" +
            "while(m.firstChild)p.insertBefore(m.firstChild,m);p.removeChild(m);p.normalize();}}" +
            // Compara sem espaços: quebras de linha/blocos viram espaços de jeitos
            // diferentes no texto selecionado e no DOM.
            "function norm(s){return String(s).replace(/\\s+/g,'');}" +
            "function apply(){" +
            "clear();if(!texts.length||!document.body)return 0;" +
            "var skip={SCRIPT:1,STYLE:1,NOSCRIPT:1,TEXTAREA:1,INPUT:1};" +
            "var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:function(n){" +
            "var p=n.parentNode;return(!p||skip[p.nodeName])?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;}});" +
            "var nodes=[],full='',mapN=[],mapO=[],n;" +
            "while((n=w.nextNode())){var t=n.nodeValue,idx=nodes.length;nodes.push(n);" +
            "for(var i=0;i<t.length;i++){var c=t.charAt(i);if(/\\s/.test(c))continue;" +
            "full+=c;mapN.push(idx);mapO.push(i);}}" +
            "var segs={},found=0;" +
            "for(var k=0;k<texts.length;k++){var q=norm(texts[k]);if(q.length<2)continue;" +
            "var at=full.indexOf(q);if(at<0)continue;found++;var end=at+q.length-1;" +
            "for(var j=at;j<=end;j++){var ni=mapN[j];var o=mapO[j];var s=segs[ni]||(segs[ni]=[]);" +
            "var last=s[s.length-1];if(last&&last.k===k){last.e=o+1;}else{s.push({k:k,s:o,e:o+1});}}}" +
            "for(var key in segs){var node=nodes[key];var list=segs[key].sort(function(a,b){return b.s-a.s;});var minS=Infinity;" +
            "for(var x=0;x<list.length;x++){var g=list[x];if(g.e>minS)continue;" +
            "if(!/\\S/.test(node.nodeValue.slice(g.s,g.e)))continue;" +
            "try{var r=document.createRange();r.setStart(node,g.s);r.setEnd(node,g.e);" +
            "var mk=document.createElement('mark');mk.setAttribute(ATTR,'1');" +
            "mk.style.cssText='background:#fde68a;color:inherit;border-radius:2px;padding:0;box-shadow:none';" +
            "r.surroundContents(mk);minS=g.s;}catch(err){}}}" +
            "return found;}" +
            "var got=apply();" +
            "if(got<texts.length){setTimeout(function(){if(apply()<texts.length)setTimeout(apply,3000);},1500);}" +
            "})(__TEXTS__);";

        // ───────────── Mini player: controla o <video>/<audio> da aba ─────────────

        // Só aceita estas ações; o texto vai fixo no script (nada vindo da página).
        private static readonly HashSet<string> MediaActions =
            new HashSet<string>(new string[] { "info", "toggle", "next", "prev", "stop" });

        private const string MediaScript =
            "(function(action){" +
            "var list=[].slice.call(document.querySelectorAll('video,audio'));var m=null,i;" +
            "for(i=0;i<list.length;i++){if(!list[i].paused&&!list[i].ended){m=list[i];break;}}" +
            "if(!m){for(i=0;i<list.length;i++){if(list[i].currentTime>0){m=list[i];break;}}}" +
            "if(!m&&list.length)m=list[0];" +
            "var host=location.hostname;" +
            "try{" +
            "if(action==='toggle'&&m){if(m.paused){var pr=m.play();if(pr&&pr.catch)pr.catch(function(){});}else m.pause();}" +
            "else if(action==='next'){var nb=document.querySelector('.ytp-next-button');" +
            "if(nb&&host.indexOf('youtube.')>=0&&location.pathname.indexOf('/shorts')!==0&&nb.offsetParent){nb.click();}" +
            "else if(host.indexOf('tiktok.')>=0||location.pathname.indexOf('/shorts')===0){" +
            "document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',code:'ArrowDown',keyCode:40,bubbles:true}));}" +
            "else if(m){m.currentTime=isFinite(m.duration)?Math.min(m.duration,m.currentTime+10):m.currentTime+10;}}" +
            "else if(action==='prev'&&m){m.currentTime=Math.max(0,m.currentTime-10);}" +
            "else if(action==='stop'){for(i=0;i<list.length;i++){try{list[i].pause();}catch(e){}}}" +
            "}catch(e){}" +
            "var md=navigator.mediaSession&&navigator.mediaSession.metadata;" +
            "var art='';if(md&&md.artwork&&md.artwork.length){art=md.artwork[md.artwork.length-1].src||'';}" +
            "var color='';" +
            "try{if(m&&m.tagName==='VIDEO'&&m.videoWidth){var c=document.createElement('canvas');c.width=8;c.height=8;" +
            "var x=c.getContext('2d');x.drawImage(m,0,0,8,8);var d=x.getImageData(0,0,8,8).data;var r=0,g=0,b=0,n=0;" +
            "for(i=0;i<d.length;i+=4){r+=d[i];g+=d[i+1];b+=d[i+2];n++;}" +
            "r=Math.round(r/n);g=Math.round(g/n);b=Math.round(b/n);if(r+g+b>36)color='rgb('+r+','+g+','+b+')';}}catch(e){}" +
            "var tc=document.querySelector('meta[name=\"theme-color\"]');" +
            "return{hasMedia:!!m,paused:m?(m.paused||m.ended):true,title:String((md&&md.title)||document.title||''),artist:String((md&&md.artist)||'')," +
            "artwork:String(art),frameColor:color,themeColor:tc?String(tc.getAttribute('content')||''):''," +
            "host:host,url:location.href,currentTime:m?m.currentTime:0,duration:(m&&isFinite(m.duration))?m.duration:0};" +
            "})(__ACTION__);";

        private async Task HandleMediaCommandAsync(string tabId, string action)
        {
            if (!MediaActions.Contains(action)) return;
            string rawResult = "null";
            WebView2 view;
            if (tabViews.TryGetValue(tabId, out view) &&
                view.CoreWebView2 != null &&
                Program.IsSafeExternalHttpUrl(view.CoreWebView2.Source))
            {
                try
                {
                    rawResult = await view.CoreWebView2.ExecuteScriptAsync(
                        MediaScript.Replace("__ACTION__", "'" + action + "'"));
                }
                catch
                {
                    rawResult = "null";
                }
            }

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-media-info";
            payload["tabId"] = tabId;
            payload["action"] = action;
            payload["isPlayingAudio"] = view != null && view.CoreWebView2 != null && view.CoreWebView2.IsDocumentPlayingAudio;
            payload["rawResult"] = rawResult.Length > 200000 ? "null" : rawResult;
            PostToUi(payload);
        }

        private async Task ApplyHighlightsAsync(string tabId, Dictionary<string, object> msg)
        {
            WebView2 view;
            if (!tabViews.TryGetValue(tabId, out view) || view.CoreWebView2 == null) return;
            if (!Program.IsSafeExternalHttpUrl(view.CoreWebView2.Source)) return;

            List<string> texts = new List<string>();
            object raw;
            if (msg.TryGetValue("texts", out raw) && raw != null && !(raw is string))
            {
                System.Collections.IEnumerable list = raw as System.Collections.IEnumerable;
                if (list != null)
                {
                    foreach (object o in list)
                    {
                        string t = Convert.ToString(o);
                        if (!string.IsNullOrEmpty(t) && t.Length <= 2000) texts.Add(t);
                        if (texts.Count >= 200) break;
                    }
                }
            }

            try
            {
                string script = HighlightScript.Replace("__TEXTS__", json.Serialize(texts));
                await view.CoreWebView2.ExecuteScriptAsync(script);
            }
            catch
            {
                // a página pode ter navegado no meio do caminho
            }
        }

        private async Task HandleExtractCommandAsync(string tabId, string requestId)
        {
            string rawResult = "null";
            try
            {
                WebView2 view;
                if (tabViews.TryGetValue(tabId, out view) &&
                    view.CoreWebView2 != null &&
                    Program.IsSafeExternalHttpUrl(view.CoreWebView2.Source))
                {
                    string script =
                        "(function(){" +
                        "var sel = window.getSelection ? String(window.getSelection()) : '';" +
                        "var ogSite = document.querySelector('meta[property=\"og:site_name\"]');" +
                        "var desc = document.querySelector('meta[name=\"description\"]');" +
                        "var html = document.documentElement ? document.documentElement.outerHTML : '';" +
                        "if (html.length > 1200000) html = html.slice(0, 1200000);" +
                        "return {" +
                        "  url: location.href," +
                        "  title: document.title || ''," +
                        "  selection: sel," +
                        "  siteName: ogSite ? (ogSite.getAttribute('content') || '') : ''," +
                        "  description: desc ? (desc.getAttribute('content') || '') : ''," +
                        "  html: html" +
                        "};" +
                        "})();";
                    rawResult = await view.CoreWebView2.ExecuteScriptAsync(script);
                }
            }
            catch
            {
                rawResult = "null";
            }

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-extracted";
            payload["tabId"] = tabId;
            payload["requestId"] = requestId;
            payload["rawResult"] = rawResult;
            PostToUi(payload);
        }

        private async Task PostSnapshotAsync(string tabId)
        {
            WebView2 view;
            if (!tabViews.TryGetValue(tabId, out view) || view.CoreWebView2 == null || !view.Visible) return;
            try
            {
                using (MemoryStream ms = new MemoryStream())
                {
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Jpeg, ms);
                    if (ms.Length == 0 || ms.Length > 12 * 1024 * 1024) return;
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["type"] = "wv2-snapshot";
                    payload["tabId"] = tabId;
                    payload["dataUrl"] = "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
                    PostToUi(payload);
                }
                // Dá tempo do app pintar a foto por baixo antes de esconder o site (evita piscar).
                await Task.Delay(90);
            }
            catch
            {
                // sem foto: o app mostra o aviso de texto no lugar
            }
        }

        private void ApplyBoundsMessage(Dictionary<string, object> msg)
        {
            bool visible = msg.ContainsKey("visible") && Convert.ToBoolean(msg["visible"]);
            double x = msg.ContainsKey("x") ? Convert.ToDouble(msg["x"]) : 0;
            double y = msg.ContainsKey("y") ? Convert.ToDouble(msg["y"]) : 0;
            double w = msg.ContainsKey("width") ? Convert.ToDouble(msg["width"]) : 0;
            double h = msg.ContainsKey("height") ? Convert.ToDouble(msg["height"]) : 0;
            double vw = msg.ContainsKey("viewportW") ? Convert.ToDouble(msg["viewportW"]) : 0;
            double vh = msg.ContainsKey("viewportH") ? Convert.ToDouble(msg["viewportH"]) : 0;

            Size client = uiWebView.ClientSize;
            if (WindowState == FormWindowState.Minimized || client.Width <= 0 || client.Height <= 0)
            {
                // Minimizando: a página "encolhe" pra zero e pediria pra esconder o
                // site. Ignora, pra ele já estar lá quando a janela voltar.
                return;
            }

            if (!visible || w < 24 || h < 24 || vw <= 0 || vh <= 0)
            {
                lastStageVisible = false;
                HideAllTabViews();
                return;
            }

            // Escala pelo devicePixelRatio da página (não pela razão janela/viewport,
            // que fica errada enquanto a janela está sendo redimensionada).
            double dpr = msg.ContainsKey("dpr") ? Convert.ToDouble(msg["dpr"]) : 0;
            double scaleX = dpr > 0.2 ? dpr : (double)client.Width / vw;
            double scaleY = dpr > 0.2 ? dpr : (double)client.Height / vh;
            double radiusCss = msg.ContainsKey("radius") ? Convert.ToDouble(msg["radius"]) : 0;
            stageRadiusPx = Math.Max(0, Math.Min(40, (int)Math.Round(radiusCss * scaleX)));
            string maskSpec = msg.ContainsKey("cornerMask") ? Convert.ToString(msg["cornerMask"]) : "1111";
            stageCornerMask = System.Text.RegularExpressions.Regex.IsMatch(maskSpec ?? "", "^[01]{4}$") ? maskSpec : "1111";
            Color cornerColor;
            if (TryParseCssRgb(msg.ContainsKey("cornerColor") ? Convert.ToString(msg["cornerColor"]) : "", out cornerColor))
            {
                stageCornerColor = cornerColor;
            }

            int pxX = Math.Max(0, (int)Math.Round(x * scaleX));
            int pxY = Math.Max(0, (int)Math.Round(y * scaleY));
            int pxW = Math.Max(24, (int)Math.Round(w * scaleX));
            int pxH = Math.Max(24, (int)Math.Round(h * scaleY));

            if (pxX + pxW > client.Width) pxW = Math.Max(24, client.Width - pxX);
            if (pxY + pxH > client.Height) pxH = Math.Max(24, client.Height - pxY);

            if (lastStageRect != new Rectangle(pxX, pxY, pxW, pxH)) HideSelectionPill();
            lastStageRect = new Rectangle(pxX, pxY, pxW, pxH);
            lastStageVisible = true;
            EnsureSelectionWatcher();
            lastStageClient = client;

            foreach (KeyValuePair<string, WebView2> kv in tabViews)
            {
                if (kv.Key == activeTabId)
                {
                    if (kv.Value.CoreWebView2 != null && kv.Value.CoreWebView2.ContainsFullScreenElement)
                    {
                        kv.Value.Bounds = new Rectangle(0, 0, client.Width, client.Height);
                    }
                    else if (kv.Value.Bounds != lastStageRect)
                    {
                        kv.Value.Bounds = lastStageRect;
                    }
                    ApplySiteCorners(kv.Value);
                    if (!kv.Value.Visible)
                    {
                        kv.Value.Visible = true;
                        kv.Value.BringToFront();
                    }
                }
                else if (kv.Value.Visible)
                {
                    kv.Value.Visible = false;
                }
            }
        }

        private void PostBrowserState(string tabId)
        {
            WebView2 view;
            if (uiWebView.CoreWebView2 == null || !tabViews.TryGetValue(tabId, out view) || view.CoreWebView2 == null)
            {
                return;
            }

            string current = view.CoreWebView2.Source ?? "";
            if (!Program.IsSafeExternalHttpUrl(current)) current = "";

            string favicon = view.CoreWebView2.FaviconUri ?? "";
            if (!Program.IsSafeExternalHttpUrl(favicon)) favicon = "";

            bool isLoading = false;
            tabLoadingStates.TryGetValue(tabId, out isLoading);

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "wv2-state";
            payload["tabId"] = tabId;
            payload["url"] = current;
            payload["title"] = view.CoreWebView2.DocumentTitle ?? "";
            payload["faviconUrl"] = favicon;
            payload["isLoading"] = isLoading;
            payload["canGoBack"] = view.CoreWebView2.CanGoBack;
            payload["canGoForward"] = view.CoreWebView2.CanGoForward;
            payload["isMuted"] = view.CoreWebView2.IsMuted;
            payload["isPlayingAudio"] = view.CoreWebView2.IsDocumentPlayingAudio;
            PostToUi(payload);
        }

        private void PostToUi(Dictionary<string, object> payload)
        {
            if (uiWebView.IsDisposed || uiWebView.CoreWebView2 == null) return;
            try
            {
                uiWebView.CoreWebView2.PostWebMessageAsString(json.Serialize(payload));
            }
            catch
            {
                // ignore during shutdown
            }
        }
    }

    /// <summary>
    /// Pedacinho de canto (quadrado do tamanho do raio) desenhado com alfa por
    /// pixel: opaco fora da curva, transparente dentro, borda suavizada.
    /// Pixels transparentes deixam o clique passar pro site.
    /// </summary>
    /// <summary>
    /// Pílula escura com 3 ações, desenhada com alfa por pixel. Fica por cima
    /// do site (janela nativa), perto do texto selecionado.
    /// </summary>
    internal sealed class SelectionPill : Control
    {
        private const int WS_EX_LAYERED = 0x00080000;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private static readonly string[] Labels = new string[] { "Citar na nota", "Destacar", "Ler depois" };
        private static readonly string[] Actions = new string[] { "clip", "highlight", "read-later" };
        private Rectangle[] segments = new Rectangle[0];
        private int hover = -1;
        private bool rendered;
        public event Action<string> ActionClicked;

        public SelectionPill()
        {
            TabStop = false;
            SetStyle(ControlStyles.Selectable, false);
            Cursor = Cursors.Hand;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_LAYERED | WS_EX_NOACTIVATE;
                return cp;
            }
        }

        public void EnsureRendered()
        {
            if (!rendered || !IsHandleCreated) Render();
        }

        private void Render()
        {
            if (!IsHandleCreated) CreateControl();
            float scale;
            using (Graphics sg = Graphics.FromHwnd(IntPtr.Zero)) scale = Math.Max(1f, sg.DpiX / 96f);
            using (Font font = new Font("Segoe UI", 12.5f * scale, FontStyle.Regular, GraphicsUnit.Pixel))
            {
                int padX = (int)(11 * scale), gap = (int)(2 * scale), padY = (int)(4 * scale);
                int segH = (int)(30 * scale);
                int[] widths = new int[Labels.Length];
                int total = padY;
                using (Bitmap probe = new Bitmap(1, 1))
                using (Graphics pg = Graphics.FromImage(probe))
                {
                    for (int i = 0; i < Labels.Length; i++)
                    {
                        widths[i] = (int)Math.Ceiling(pg.MeasureString(Labels[i], font).Width) + padX * 2;
                        total += widths[i] + gap;
                    }
                }
                total += padY - gap;
                int height = segH + padY * 2;
                Size = new Size(total, height);
                segments = new Rectangle[Labels.Length];
                int cx = padY;
                for (int i = 0; i < Labels.Length; i++)
                {
                    segments[i] = new Rectangle(cx, padY, widths[i], segH);
                    cx += widths[i] + gap;
                }

                using (Bitmap bmp = new Bitmap(total, height, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
                {
                    using (Graphics g = Graphics.FromImage(bmp))
                    {
                        g.Clear(Color.Transparent);
                        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                        int radius = height / 2;
                        using (System.Drawing.Drawing2D.GraphicsPath bg = Rounded(new Rectangle(0, 0, total - 1, height - 1), radius))
                        using (SolidBrush b = new SolidBrush(Color.FromArgb(240, 27, 26, 24)))
                        {
                            g.FillPath(b, bg);
                        }
                        for (int i = 0; i < segments.Length; i++)
                        {
                            if (i == hover)
                            {
                                using (System.Drawing.Drawing2D.GraphicsPath hp = Rounded(segments[i], segH / 2))
                                using (SolidBrush hb = new SolidBrush(Color.FromArgb(46, 255, 255, 255)))
                                {
                                    g.FillPath(hb, hp);
                                }
                            }
                            using (StringFormat sf = new StringFormat())
                            {
                                sf.Alignment = StringAlignment.Center;
                                sf.LineAlignment = StringAlignment.Center;
                                g.DrawString(Labels[i], font, Brushes.White, segments[i], sf);
                            }
                        }
                    }
                    CornerMask.PushLayered(Handle, bmp);
                }
            }
            rendered = true;
        }

        private static System.Drawing.Drawing2D.GraphicsPath Rounded(Rectangle r, int radius)
        {
            System.Drawing.Drawing2D.GraphicsPath path = new System.Drawing.Drawing2D.GraphicsPath();
            int d = Math.Max(2, radius * 2);
            path.AddArc(r.Left, r.Top, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Top, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private int HitSegment(Point p)
        {
            for (int i = 0; i < segments.Length; i++)
            {
                if (segments[i].Contains(p)) return i;
            }
            return -1;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int h = HitSegment(e.Location);
            if (h != hover)
            {
                hover = h;
                Render();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (hover != -1)
            {
                hover = -1;
                Render();
            }
        }

        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            int h = HitSegment(e.Location);
            if (h >= 0 && ActionClicked != null) ActionClicked(Actions[h]);
        }
    }

    internal sealed class CornerMask : Control
    {
        private const int WS_EX_LAYERED = 0x00080000;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const int ULW_ALPHA = 0x00000002;

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT { public int X; public int Y; }

        [StructLayout(LayoutKind.Sequential)]
        private struct SIZE { public int CX; public int CY; }

        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        private struct BLENDFUNCTION
        {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, IntPtr pptDst, ref SIZE psize,
            IntPtr hdcSrc, ref POINT pptSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        private static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);

        private readonly int corner; // 0 cima-esq, 1 cima-dir, 2 baixo-esq, 3 baixo-dir
        private string renderedKey = "";

        public CornerMask(int corner)
        {
            this.corner = corner;
            TabStop = false;
            SetStyle(ControlStyles.Selectable, false);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_LAYERED | WS_EX_NOACTIVATE;
                return cp;
            }
        }

        public void Render(int radius, Color color)
        {
            if (radius < 2) return;
            string key = radius + "|" + color.ToArgb();
            if (key == renderedKey && IsHandleCreated) return;
            if (!IsHandleCreated) CreateControl();
            renderedKey = key;
            Size = new Size(radius, radius);

            using (Bitmap bmp = new Bitmap(radius, radius, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp))
                using (System.Drawing.Drawing2D.GraphicsPath path = new System.Drawing.Drawing2D.GraphicsPath())
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(255, color)))
                {
                    g.Clear(Color.Transparent);
                    g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                    g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                    // Quadrado menos o quarto de círculo (preenchimento alternado = "XOR").
                    path.FillMode = System.Drawing.Drawing2D.FillMode.Alternate;
                    path.AddRectangle(new Rectangle(0, 0, radius, radius));
                    int d = radius * 2;
                    int cx = (corner == 0 || corner == 2) ? 0 : -radius;
                    int cy = (corner == 0 || corner == 1) ? 0 : -radius;
                    path.AddEllipse(new Rectangle(cx, cy, d, d));
                    g.FillPath(brush, path);
                }
                Push(bmp);
            }
        }

        private void Push(Bitmap bmp)
        {
            PushLayered(Handle, bmp);
        }

        internal static void PushLayered(IntPtr hwnd, Bitmap bmp)
        {
            IntPtr screenDc = GetDC(IntPtr.Zero);
            IntPtr memDc = CreateCompatibleDC(screenDc);
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr old = IntPtr.Zero;
            try
            {
                hBitmap = bmp.GetHbitmap(Color.FromArgb(0));
                old = SelectObject(memDc, hBitmap);
                SIZE size = new SIZE();
                size.CX = bmp.Width;
                size.CY = bmp.Height;
                POINT src = new POINT();
                BLENDFUNCTION blend = new BLENDFUNCTION();
                blend.BlendOp = 0;            // AC_SRC_OVER
                blend.SourceConstantAlpha = 255;
                blend.AlphaFormat = 1;        // AC_SRC_ALPHA
                UpdateLayeredWindow(hwnd, screenDc, IntPtr.Zero, ref size, memDc, ref src, 0, ref blend, ULW_ALPHA);
            }
            finally
            {
                if (old != IntPtr.Zero) SelectObject(memDc, old);
                if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
                DeleteDC(memDc);
                ReleaseDC(IntPtr.Zero, screenDc);
            }
        }
    }

    internal sealed class PorePopupWindow : Form
    {
        public readonly WebView2 WebView;

        public PorePopupWindow()
        {
            Text = "Autenticacao / Navegador Externo — pore.";
            Width = 880;
            Height = 680;
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Color.FromArgb(14, 14, 14);

            WebView = new WebView2();
            WebView.Dock = DockStyle.Fill;
            Controls.Add(WebView);

            FormClosed += (s, e) =>
            {
                try
                {
                    WebView.Dispose();
                }
                catch
                {
                    // ignore
                }
            };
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

        [DllImport("user32.dll")]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        private readonly Action onCapture;
        private readonly Action onOpen;
        private bool disposed;

        public HotkeyWindow(Action onCapture, Action onOpen)
        {
            this.onCapture = onCapture;
            this.onOpen = onOpen;
            CreateHandle(new CreateParams());
            RegisterHotKey(Handle, ID_CAPTURE, MOD_CONTROL | MOD_ALT, (uint)Keys.N);
            RegisterHotKey(Handle, ID_OPEN, MOD_CONTROL | MOD_ALT | MOD_SHIFT, (uint)Keys.P);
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
            hint.Text = "Anotacao rapida para o cofre (Ctrl+Enter para salvar)";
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
