// Keeps pore. on Windows up to date by itself: it looks for a newer release on GitHub,
// downloads Pore-Setup.exe in the background, checks it against the SHA-256 GitHub lists
// for it, and installs it silently once you have stopped using the PC for a moment. The
// installer closes the app, replaces its files and opens it again in the tray; notes live
// outside the install folder, so they are not touched.
//
// The repository is private, so GitHub only shows its releases to someone signed in. The
// app asks once for a fine-grained token of your own (read-only access to this repository's
// contents). It is kept on this PC only, encrypted with your Windows account (DPAPI), and
// sent to api.github.com only. Nothing is built into Pore.exe.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace PoreDesktop
{
    internal sealed class UpdateInfo
    {
        public string Version;      // 1.0.66
        public string AssetApiUrl;
        public long Size;
        public string Sha256;       // lowercase hex
        public string PageUrl;
    }

    internal sealed class Updater : IDisposable
    {
        private const string Owner = "PerfeitoChaves";
        private const string Repo = "pore-notes";
        private const string LatestUrl = "https://api.github.com/repos/" + Owner + "/" + Repo + "/releases/latest";
        public const string TokenPageUrl = "https://github.com/settings/personal-access-tokens/new";
        private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{6D1B3C52-8F0E-4C7A-9B1E-5A2F7C0D9E41}_is1";
        private const string SettingsKey = @"Software\PoreNotes";
        private const string AssetName = "Pore-Setup.exe";
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("pore.update.v1");
        private static readonly TimeSpan CheckEvery = TimeSpan.FromHours(6);
        private static readonly TimeSpan IdleBeforeInstall = TimeSpan.FromMinutes(2);

        private readonly NotifyIcon tray;
        private readonly Action quitForUpdate;
        private readonly Control invoker;
        private readonly System.Windows.Forms.Timer timer;
        private readonly string dataDir;
        private DateTime nextCheckUtc;
        private int busy;
        private string readyInstaller;   // downloaded and verified, waiting for an idle moment
        private string readyVersion;
        private bool announcedReady;
        private bool disposed;
        private bool lastBalloonIsHint;

        public event Action StateChanged;

        public Updater(NotifyIcon tray, Action quitForUpdate)
        {
            this.tray = tray;
            this.quitForUpdate = quitForUpdate;
            dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PoreNotes");
            invoker = new Control();
            IntPtr created = invoker.Handle;
            tray.BalloonTipClicked += OnBalloonClicked;
            // First look shortly after start, so it never slows the app opening.
            nextCheckUtc = DateTime.UtcNow.AddSeconds(45);
            timer = new System.Windows.Forms.Timer();
            timer.Interval = 30000;
            timer.Tick += (s, e) => Tick();
            timer.Start();
        }

        // ---------------------------------------------------------------- state

        public static string InstalledVersion()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(UninstallKey))
                {
                    if (key == null) return null;
                    return key.GetValue("DisplayVersion") as string;
                }
            }
            catch
            {
                return null;
            }
        }

        /// <summary>Only a copy put there by the installer updates itself, not a dev build.</summary>
        public static bool IsInstalledCopy()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(UninstallKey))
                {
                    if (key == null) return false;
                    string location = key.GetValue("InstallLocation") as string;
                    if (string.IsNullOrEmpty(location)) return false;
                    string a = Path.GetFullPath(location).TrimEnd('\\');
                    string b = Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd('\\');
                    return string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
                }
            }
            catch
            {
                return false;
            }
        }

        public bool AutoUpdate
        {
            get
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(SettingsKey))
                    {
                        object v = key == null ? null : key.GetValue("AutoUpdate");
                        return v == null || Convert.ToInt32(v) != 0;
                    }
                }
                catch
                {
                    return true;
                }
            }
            set
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.CreateSubKey(SettingsKey))
                    {
                        key.SetValue("AutoUpdate", value ? 1 : 0, RegistryValueKind.DWord);
                    }
                }
                catch
                {
                    // best effort
                }
                RaiseChanged();
            }
        }

        public bool HasToken
        {
            get { return LoadToken() != null; }
        }

        public string ReadyVersion
        {
            get { return readyInstaller != null ? readyVersion : null; }
        }

        private string TokenPath
        {
            get { return Path.Combine(dataDir, "github-update.bin"); }
        }

        public string LoadToken()
        {
            try
            {
                if (!File.Exists(TokenPath)) return null;
                byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(TokenPath), Entropy, DataProtectionScope.CurrentUser);
                string token = Encoding.UTF8.GetString(plain).Trim();
                return token.Length == 0 ? null : token;
            }
            catch
            {
                return null;
            }
        }

        public void SaveToken(string token)
        {
            Directory.CreateDirectory(dataDir);
            byte[] sealedBytes = ProtectedData.Protect(Encoding.UTF8.GetBytes(token.Trim()), Entropy, DataProtectionScope.CurrentUser);
            string tmp = TokenPath + ".tmp";
            File.WriteAllBytes(tmp, sealedBytes);
            if (File.Exists(TokenPath)) File.Delete(TokenPath);
            File.Move(tmp, TokenPath);
            nextCheckUtc = DateTime.UtcNow.AddSeconds(2);
            RaiseChanged();
        }

        public void ForgetToken()
        {
            try
            {
                if (File.Exists(TokenPath)) File.Delete(TokenPath);
            }
            catch
            {
                // best effort
            }
            RaiseChanged();
        }

        private void RaiseChanged()
        {
            Action handler = StateChanged;
            if (handler != null) handler();
        }

        // ---------------------------------------------------------------- loop

        private void Tick()
        {
            if (disposed) return;
            if (readyInstaller != null)
            {
                if (AutoUpdate && IdleFor() >= IdleBeforeInstall) InstallNow();
                return;
            }
            if (DateTime.UtcNow < nextCheckUtc) return;
            nextCheckUtc = DateTime.UtcNow + CheckEvery;
            if (!AutoUpdate || !IsInstalledCopy()) return;
            string token = LoadToken();
            if (token == null)
            {
                OfferConnectOnce();
                return;
            }
            CheckInBackground(token, false);
        }

        /// <summary>The tray's "look now": always reports what it found.</summary>
        public void CheckNow()
        {
            if (!IsInstalledCopy())
            {
                Balloon("Este pore. nao foi instalado pelo instalador (copia de desenvolvimento), entao nao se atualiza sozinho.", ToolTipIcon.Info);
                return;
            }
            string token = LoadToken();
            if (token == null)
            {
                UpdateTokenForm.Ask(this);
                return;
            }
            if (readyInstaller != null)
            {
                InstallNow();
                return;
            }
            CheckInBackground(token, true);
        }

        private void CheckInBackground(string token, bool report)
        {
            if (Interlocked.CompareExchange(ref busy, 1, 0) != 0)
            {
                if (report) Balloon("Ja estou procurando ou baixando uma atualizacao.", ToolTipIcon.Info);
                return;
            }
            string installed = InstalledVersion();
            ThreadPool.QueueUserWorkItem(_ =>
            {
                string message = null;
                ToolTipIcon icon = ToolTipIcon.Info;
                string file = null;
                string version = null;
                try
                {
                    UpdateInfo info = FetchLatest(token);
                    if (CompareVersions(info.Version, installed) <= 0)
                    {
                        if (report) message = "Voce ja esta na versao mais nova (" + installed + ").";
                    }
                    else
                    {
                        file = Download(dataDir, token, info);
                        version = info.Version;
                    }
                }
                catch (UpdateException ex)
                {
                    if (report || ex.TellUser) { message = ex.Message; icon = ToolTipIcon.Warning; }
                }
                catch (Exception ex)
                {
                    if (report) { message = "Nao deu para procurar atualizacao: " + ex.Message; icon = ToolTipIcon.Warning; }
                }
                finally
                {
                    Interlocked.Exchange(ref busy, 0);
                }
                Post(() =>
                {
                    if (file != null)
                    {
                        readyInstaller = file;
                        readyVersion = version;
                        RaiseChanged();
                        if (!announcedReady || report)
                        {
                            announcedReady = true;
                            Balloon("A versao " + version + " foi baixada. Ela instala sozinha quando voce der uma pausa de 2 minutos; clique aqui para instalar agora.", ToolTipIcon.Info);
                        }
                    }
                    else if (message != null)
                    {
                        Balloon(message, icon);
                    }
                });
            });
        }

        // Without a token nothing happens, so say once how to turn updates on.
        private void OfferConnectOnce()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(SettingsKey))
                {
                    if (key.GetValue("UpdateHintShown") != null) return;
                    key.SetValue("UpdateHintShown", 1, RegistryValueKind.DWord);
                }
            }
            catch
            {
                return;
            }
            Balloon("Quer que o pore. se atualize sozinho? Clique aqui para conectar ao GitHub (uma vez so). Tambem fica no menu da bandeja, em Atualizacoes.", ToolTipIcon.Info);
            lastBalloonIsHint = true;
        }

        private void OnBalloonClicked(object sender, EventArgs e)
        {
            if (readyInstaller != null) InstallNow();
            else if (lastBalloonIsHint) UpdateTokenForm.Ask(this);
        }

        public void InstallNow()
        {
            string file = readyInstaller;
            if (file == null || !File.Exists(file))
            {
                readyInstaller = null;
                RaiseChanged();
                return;
            }
            readyInstaller = null;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(file);
                psi.Arguments = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /PORE-REOPEN /LOG=\"" +
                    Path.Combine(dataDir, "update-install.log") + "\"";
                psi.UseShellExecute = false;
                psi.WorkingDirectory = Path.GetDirectoryName(file);
                // Close our window first so the page writes what is pending, then start the
                // installer and leave: it waits for nothing of ours and reopens the app.
                quitForUpdate();
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                Balloon("Nao consegui abrir o instalador da atualizacao: " + ex.Message, ToolTipIcon.Warning);
                return;
            }
            Application.Exit();
        }

        // ---------------------------------------------------------------- GitHub

        private sealed class UpdateException : Exception
        {
            public readonly bool TellUser;
            public UpdateException(string message, bool tellUser) : base(message)
            {
                TellUser = tellUser;
            }
        }

        private static HttpWebRequest Api(string url, string token, string accept)
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "pore-desktop-updater";
            req.Accept = accept;
            req.Headers["Authorization"] = "Bearer " + token;
            req.Headers["X-GitHub-Api-Version"] = "2022-11-28";
            req.Timeout = 20000;
            req.ReadWriteTimeout = 60000;
            return req;
        }

        /// <summary>Asks GitHub for the newest release; also used to test a token.</summary>
        public static UpdateInfo FetchLatest(string token)
        {
            HttpWebRequest req = Api(LatestUrl, token, "application/vnd.github+json");
            string body;
            try
            {
                using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
                using (StreamReader reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                {
                    body = reader.ReadToEnd();
                }
            }
            catch (WebException ex)
            {
                HttpWebResponse res = ex.Response as HttpWebResponse;
                int code = res == null ? 0 : (int)res.StatusCode;
                if (code == 401)
                    throw new UpdateException("O GitHub recusou o token das atualizacoes (expirou ou foi apagado). Conecte de novo pelo menu do pore. na bandeja.", true);
                if (code == 404 || code == 403)
                    throw new UpdateException("O token nao tem acesso ao repositorio do pore. Crie um com acesso a " + Repo + " (Contents: Read-only).", true);
                throw new UpdateException("Sem conexao com o GitHub agora; tento de novo mais tarde.", false);
            }

            JavaScriptSerializer json = new JavaScriptSerializer();
            Dictionary<string, object> release = json.Deserialize<Dictionary<string, object>>(body);
            string tag = release.ContainsKey("tag_name") ? release["tag_name"] as string : null;
            if (string.IsNullOrEmpty(tag)) throw new UpdateException("Resposta do GitHub sem versao.", false);

            UpdateInfo info = new UpdateInfo();
            info.Version = tag.TrimStart('v', 'V');
            info.PageUrl = release.ContainsKey("html_url") ? release["html_url"] as string : null;
            ArrayList assets = release.ContainsKey("assets") ? release["assets"] as ArrayList : null;
            if (assets != null)
            {
                foreach (object o in assets)
                {
                    Dictionary<string, object> a = o as Dictionary<string, object>;
                    if (a == null || (a["name"] as string) != AssetName) continue;
                    info.AssetApiUrl = a["url"] as string;
                    info.Size = Convert.ToInt64(a["size"]);
                    string digest = a.ContainsKey("digest") ? a["digest"] as string : null;
                    if (digest != null && digest.StartsWith("sha256:", StringComparison.OrdinalIgnoreCase))
                        info.Sha256 = digest.Substring(7).ToLowerInvariant();
                }
            }
            if (info.AssetApiUrl == null) throw new UpdateException("A versao " + info.Version + " nao tem o instalador do Windows.", false);
            if (info.Sha256 == null) throw new UpdateException("O GitHub nao informou a assinatura (SHA-256) do instalador; por seguranca nao vou instalar.", false);
            return info;
        }

        /// <summary>Downloads and verifies the installer; returns its path.</summary>
        private static string Download(string dataDir, string token, UpdateInfo info)
        {
            string dir = Path.Combine(dataDir, "updates");
            Directory.CreateDirectory(dir);
            string target = Path.Combine(dir, "Pore-Setup-" + info.Version + ".exe");
            foreach (string old in Directory.GetFiles(dir))
            {
                if (!string.Equals(old, target, StringComparison.OrdinalIgnoreCase))
                {
                    try { File.Delete(old); } catch { }
                }
            }
            if (File.Exists(target) && Sha256Of(target) == info.Sha256) return target;

            // GitHub answers the asset request with a redirect to its file storage, which must
            // not get the token (and refuses a request that carries two kinds of credentials).
            HttpWebRequest req = Api(info.AssetApiUrl, token, "application/octet-stream");
            req.AllowAutoRedirect = false;
            string location;
            using (HttpWebResponse res = GetResponseAllowingRedirect(req))
            {
                int code = (int)res.StatusCode;
                if (code >= 300 && code < 400)
                {
                    location = res.Headers["Location"];
                }
                else if (code == 200)
                {
                    location = null;
                    SaveVerified(res, target, info);
                    return target;
                }
                else
                {
                    throw new UpdateException("O GitHub nao entregou o instalador (HTTP " + code + ").", false);
                }
            }
            if (string.IsNullOrEmpty(location) || !location.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                throw new UpdateException("Endereco de download inesperado.", false);

            HttpWebRequest file = (HttpWebRequest)WebRequest.Create(location);
            file.UserAgent = "pore-desktop-updater";
            file.Timeout = 30000;
            file.ReadWriteTimeout = 120000;
            using (HttpWebResponse res = (HttpWebResponse)file.GetResponse())
            {
                SaveVerified(res, target, info);
            }
            return target;
        }

        private static HttpWebResponse GetResponseAllowingRedirect(HttpWebRequest req)
        {
            try
            {
                return (HttpWebResponse)req.GetResponse();
            }
            catch (WebException ex)
            {
                HttpWebResponse res = ex.Response as HttpWebResponse;
                if (res != null) return res;
                throw new UpdateException("Sem conexao com o GitHub agora; tento de novo mais tarde.", false);
            }
        }

        private static void SaveVerified(HttpWebResponse res, string target, UpdateInfo info)
        {
            string part = target + ".part";
            using (Stream input = res.GetResponseStream())
            using (FileStream output = new FileStream(part, FileMode.Create, FileAccess.Write))
            {
                input.CopyTo(output);
            }
            long size = new FileInfo(part).Length;
            string sha = Sha256Of(part);
            if (size != info.Size || sha != info.Sha256)
            {
                try { File.Delete(part); } catch { }
                throw new UpdateException("O instalador baixado nao confere com o do GitHub (tamanho ou SHA-256); descartei.", false);
            }
            if (File.Exists(target)) File.Delete(target);
            File.Move(part, target);
        }

        private static string Sha256Of(string path)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream f = File.OpenRead(path))
            {
                byte[] hash = sha.ComputeHash(f);
                StringBuilder sb = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash) sb.Append(b.ToString("x2"));
                return sb.ToString();
            }
        }

        /// <summary>
        /// Pore.exe --check-update: looks and downloads like the background check, without
        /// installing, and writes what happened to update-check.txt. Used by the CI smoke test.
        /// </summary>
        public static int CheckOnce()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PoreNotes");
            Directory.CreateDirectory(dir);
            string report = Path.Combine(dir, "update-check.txt");
            string result;
            int code;
            try
            {
                string token = null;
                string tokenPath = Path.Combine(dir, "github-update.bin");
                if (File.Exists(tokenPath))
                {
                    token = Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(tokenPath), Entropy, DataProtectionScope.CurrentUser)).Trim();
                }
                if (string.IsNullOrEmpty(token)) throw new UpdateException("no token", false);
                string installed = InstalledVersion();
                UpdateInfo info = FetchLatest(token);
                if (CompareVersions(info.Version, installed) <= 0)
                {
                    result = "current " + installed + " latest " + info.Version;
                }
                else
                {
                    string file = Download(dir, token, info);
                    result = "ready " + info.Version + " " + Sha256Of(file) + " " + file;
                }
                code = 0;
            }
            catch (Exception ex)
            {
                result = "error " + ex.Message;
                code = 2;
            }
            File.WriteAllText(report, result);
            return code;
        }

        /// <summary>Compares dotted versions number by number; a missing version is oldest.</summary>
        public static int CompareVersions(string a, string b)
        {
            if (string.IsNullOrEmpty(a)) return string.IsNullOrEmpty(b) ? 0 : -1;
            if (string.IsNullOrEmpty(b)) return 1;
            string[] pa = a.Split('.');
            string[] pb = b.Split('.');
            for (int i = 0; i < Math.Max(pa.Length, pb.Length); i++)
            {
                int na = 0, nb = 0;
                if (i < pa.Length) int.TryParse(pa[i], out na);
                if (i < pb.Length) int.TryParse(pb[i], out nb);
                if (na != nb) return na < nb ? -1 : 1;
            }
            return 0;
        }

        // ---------------------------------------------------------------- helpers

        [StructLayout(LayoutKind.Sequential)]
        private struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        [DllImport("user32.dll")]
        private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        private static TimeSpan IdleFor()
        {
            LASTINPUTINFO info = new LASTINPUTINFO();
            info.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
            if (!GetLastInputInfo(ref info)) return TimeSpan.Zero;
            uint idleMs = unchecked((uint)Environment.TickCount - info.dwTime);
            return TimeSpan.FromMilliseconds(idleMs);
        }

        private void Post(Action action)
        {
            if (disposed || invoker.IsDisposed) return;
            try
            {
                invoker.BeginInvoke(action);
            }
            catch
            {
                // closing
            }
        }

        public void Balloon(string text, ToolTipIcon icon)
        {
            lastBalloonIsHint = false;
            try
            {
                tray.ShowBalloonTip(8000, "pore.", text, icon);
            }
            catch
            {
                // no tray
            }
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            timer.Stop();
            timer.Dispose();
            tray.BalloonTipClicked -= OnBalloonClicked;
            invoker.Dispose();
        }
    }

    /// <summary>Asks once for the GitHub token the updater needs, and tests it.</summary>
    internal sealed class UpdateTokenForm : Form
    {
        private static UpdateTokenForm open;
        private readonly Updater updater;
        private readonly TextBox tokenBox;
        private readonly Label status;
        private readonly Button connect;

        public static void Ask(Updater updater)
        {
            if (open != null && !open.IsDisposed)
            {
                open.Activate();
                return;
            }
            open = new UpdateTokenForm(updater);
            open.FormClosed += (s, e) => open = null;
            open.Show();
            open.Activate();
        }

        private UpdateTokenForm(Updater updater)
        {
            this.updater = updater;
            Text = "pore. - Atualizacoes automaticas";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = new Font("Segoe UI", 9.5f);
            ClientSize = new Size(560, 380);
            Padding = new Padding(18);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Label intro = new Label();
            intro.AutoSize = false;
            intro.SetBounds(18, 16, 524, 128);
            intro.Text =
                "Para o pore. achar e instalar as versoes novas sozinho, ele precisa ler as releases do " +
                "repositorio no GitHub, que e privado. Crie um token so de leitura e cole aqui:\r\n\r\n" +
                "1. Abra o link abaixo (precisa estar logado no GitHub).\r\n" +
                "2. Repository access: Only select repositories -> " + "pore-notes" + ".\r\n" +
                "3. Permissions -> Repository -> Contents: Read-only. Mais nada.\r\n" +
                "4. Generate token, copie e cole abaixo.";
            Controls.Add(intro);

            LinkLabel link = new LinkLabel();
            link.AutoSize = true;
            link.Location = new Point(18, 150);
            link.Text = "Criar o token no GitHub";
            link.LinkClicked += (s, e) =>
            {
                try { Process.Start(new ProcessStartInfo(Updater.TokenPageUrl) { UseShellExecute = true }); } catch { }
            };
            Controls.Add(link);

            tokenBox = new TextBox();
            tokenBox.SetBounds(18, 182, 524, 28);
            tokenBox.UseSystemPasswordChar = true;
            Controls.Add(tokenBox);

            Label privacy = new Label();
            privacy.AutoSize = false;
            privacy.SetBounds(18, 216, 524, 54);
            privacy.ForeColor = SystemColors.GrayText;
            privacy.Text = "O token fica so neste PC, criptografado com a sua conta do Windows, e so e enviado ao " +
                "api.github.com. Ele nao da acesso a nada alem de ler este repositorio, e voce pode apaga-lo no GitHub quando quiser.";
            Controls.Add(privacy);

            status = new Label();
            status.AutoSize = false;
            status.SetBounds(18, 276, 524, 44);
            Controls.Add(status);

            connect = new Button();
            connect.Text = "Conectar";
            connect.SetBounds(332, 330, 100, 32);
            connect.Click += (s, e) => TryConnect();
            Controls.Add(connect);
            AcceptButton = connect;

            Button cancel = new Button();
            cancel.Text = "Fechar";
            cancel.SetBounds(442, 330, 100, 32);
            cancel.Click += (s, e) => Close();
            Controls.Add(cancel);
            CancelButton = cancel;

            if (updater.HasToken)
            {
                status.Text = "Ja conectado. Colar um token novo substitui o atual.";
                Button forget = new Button();
                forget.Text = "Desconectar";
                forget.SetBounds(18, 330, 110, 32);
                forget.Click += (s, e) =>
                {
                    updater.ForgetToken();
                    status.Text = "Desconectado. O pore. nao procura mais atualizacoes ate voce conectar de novo.";
                };
                Controls.Add(forget);
            }
        }

        private void TryConnect()
        {
            string token = tokenBox.Text.Trim();
            if (token.Length < 20)
            {
                status.ForeColor = Color.Firebrick;
                status.Text = "Cole o token inteiro (comeca com github_pat_).";
                return;
            }
            connect.Enabled = false;
            status.ForeColor = SystemColors.ControlText;
            status.Text = "Testando com o GitHub...";
            ThreadPool.QueueUserWorkItem(_ =>
            {
                string error = null;
                string latest = null;
                try
                {
                    latest = Updater.FetchLatest(token).Version;
                }
                catch (Exception ex)
                {
                    error = ex.Message;
                }
                try
                {
                    BeginInvoke((Action)(() =>
                    {
                        connect.Enabled = true;
                        if (error != null)
                        {
                            status.ForeColor = Color.Firebrick;
                            status.Text = error;
                            return;
                        }
                        try
                        {
                            updater.SaveToken(token);
                        }
                        catch (Exception ex)
                        {
                            status.ForeColor = Color.Firebrick;
                            status.Text = "Nao consegui guardar o token: " + ex.Message;
                            return;
                        }
                        tokenBox.Text = "";
                        status.ForeColor = Color.SeaGreen;
                        string installed = Updater.InstalledVersion();
                        status.Text = "Conectado. Versao mais nova no GitHub: " + latest +
                            (installed != null ? " (voce tem a " + installed + ")." : ".") +
                            " O pore. agora se atualiza sozinho.";
                    }));
                }
                catch
                {
                    // form closed meanwhile
                }
            });
        }
    }
}
