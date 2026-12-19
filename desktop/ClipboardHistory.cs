// Clipboard history for pore. on Windows: every Ctrl+C is kept, searchable, and pasted back
// with Ctrl+Alt+V. Compared with Win+V it survives restarts, keeps up to 1000 items, shows
// which app each copy came from and pastes with or without formatting.
//
// Privacy: the history stays on this PC only (never synced), encrypted with the Windows
// account (DPAPI), and it skips anything an app marks as not for history, as password
// managers do, using the same clipboard formats Win+V honours.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace PoreDesktop
{
    internal sealed class ClipEntry
    {
        public string Id { get; set; }
        public string Text { get; set; }
        public string Html { get; set; }
        public string Rtf { get; set; }
        public string Source { get; set; }
        public long FirstAt { get; set; }
        public long LastAt { get; set; }
        public int Count { get; set; }
        public bool Pinned { get; set; }
    }

    internal sealed class ClipboardStore
    {
        // Unpinned items kept; pinned ones are never dropped.
        public const int MaxItems = 1000;
        // Larger copies (a whole log, a database dump) are skipped rather than stored.
        private const int MaxTextChars = 1000000;
        private const int MaxRichChars = 2000000;
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("pore.clipboard.v1");
        private const string SettingsKey = @"Software\PoreNotes";
        private const string PausedValue = "ClipboardHistoryPaused";

        private readonly string path;
        private readonly List<ClipEntry> items = new List<ClipEntry>();
        private readonly System.Windows.Forms.Timer saveTimer;
        private bool dirty;

        public event EventHandler Changed;

        public static string DefaultPath
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PoreNotes",
                    "clipboard-history.bin");
            }
        }

        public ClipboardStore(string path)
        {
            this.path = path;
            saveTimer = new System.Windows.Forms.Timer();
            saveTimer.Interval = 800;
            saveTimer.Tick += (s, e) =>
            {
                saveTimer.Stop();
                SaveNow();
            };
            Load();
        }

        public List<ClipEntry> Items
        {
            get { return items; }
        }

        public bool Paused
        {
            get
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(SettingsKey))
                    {
                        object v = key == null ? null : key.GetValue(PausedValue);
                        return v is int && (int)v == 1;
                    }
                }
                catch
                {
                    return false;
                }
            }
            set
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.CreateSubKey(SettingsKey))
                    {
                        key.SetValue(PausedValue, value ? 1 : 0, RegistryValueKind.DWord);
                    }
                }
                catch
                {
                    // the menu falls back to the stored state
                }
            }
        }

        public static long Now()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private void Load()
        {
            if (!File.Exists(path)) return;
            try
            {
                byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser);
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = int.MaxValue;
                List<ClipEntry> loaded = json.Deserialize<List<ClipEntry>>(Encoding.UTF8.GetString(plain));
                if (loaded != null)
                {
                    items.AddRange(loaded.Where(e => e != null && !string.IsNullOrEmpty(e.Text)));
                }
            }
            catch
            {
                // Unreadable (another Windows account, a damaged file): keep it aside, never delete it.
                try
                {
                    File.Move(path, path + ".unreadable-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"));
                }
                catch
                {
                    // ignore
                }
            }
        }

        public void SaveNow()
        {
            if (!dirty) return;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = int.MaxValue;
                byte[] plain = Encoding.UTF8.GetBytes(json.Serialize(items));
                byte[] sealedBytes = ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);
                // Written beside the old file and swapped in, so a crash mid-write never
                // leaves a half-written history.
                string tmp = path + ".tmp";
                File.WriteAllBytes(tmp, sealedBytes);
                if (File.Exists(path))
                {
                    File.Replace(tmp, path, null);
                }
                else
                {
                    File.Move(tmp, path);
                }
                dirty = false;
            }
            catch
            {
                // retried with the next change
            }
        }

        private void Touch()
        {
            dirty = true;
            saveTimer.Stop();
            saveTimer.Start();
            EventHandler handler = Changed;
            if (handler != null) handler(this, EventArgs.Empty);
        }

        /// <summary>Records a copy. The same text again moves to the top instead of repeating.</summary>
        public void Add(string text, string html, string rtf, string source)
        {
            if (string.IsNullOrEmpty(text) || text.Trim().Length == 0) return;
            if (text.Length > MaxTextChars) return;
            if (html != null && html.Length > MaxRichChars) html = null;
            if (rtf != null && rtf.Length > MaxRichChars) rtf = null;

            long now = Now();
            ClipEntry existing = items.FirstOrDefault(e => e.Text == text);
            if (existing != null)
            {
                items.Remove(existing);
                existing.LastAt = now;
                existing.Count += 1;
                if (html != null) existing.Html = html;
                if (rtf != null) existing.Rtf = rtf;
                items.Insert(0, existing);
            }
            else
            {
                ClipEntry entry = new ClipEntry();
                entry.Id = Guid.NewGuid().ToString("N");
                entry.Text = text;
                entry.Html = html;
                entry.Rtf = rtf;
                entry.Source = source;
                entry.FirstAt = now;
                entry.LastAt = now;
                entry.Count = 1;
                items.Insert(0, entry);
            }

            int unpinned = items.Count(e => !e.Pinned);
            for (int i = items.Count - 1; i >= 0 && unpinned > MaxItems; i--)
            {
                if (!items[i].Pinned)
                {
                    items.RemoveAt(i);
                    unpinned--;
                }
            }
            Touch();
        }

        public void Remove(string id)
        {
            if (items.RemoveAll(e => e.Id == id) > 0) Touch();
        }

        public void TogglePin(string id)
        {
            ClipEntry entry = items.FirstOrDefault(e => e.Id == id);
            if (entry == null) return;
            entry.Pinned = !entry.Pinned;
            Touch();
        }

        public int ClearUnpinned()
        {
            int removed = items.RemoveAll(e => !e.Pinned);
            if (removed > 0) Touch();
            return removed;
        }
    }

    /// <summary>Listens to the system clipboard and hands each new copy to the store.</summary>
    internal sealed class ClipboardWatcher : NativeWindow, IDisposable
    {
        private const int WM_CLIPBOARDUPDATE = 0x031D;

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool AddClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RemoveClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern uint RegisterClipboardFormat(string lpszFormat);

        [DllImport("user32.dll")]
        private static extern bool IsClipboardFormatAvailable(uint format);

        [DllImport("user32.dll")]
        private static extern IntPtr GetClipboardOwner();

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

        // The formats password managers and other apps set to keep a copy out of history.
        private static readonly uint ExcludeFormat = RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing");
        private static readonly uint ViewerIgnoreFormat = RegisterClipboardFormat("Clipboard Viewer Ignore");
        private static readonly uint CanIncludeFormat = RegisterClipboardFormat("CanIncludeInClipboardHistory");

        private readonly ClipboardStore store;
        private readonly System.Windows.Forms.Timer readTimer;
        private int attempts;
        private string pendingSource;
        private bool disposed;

        public ClipboardWatcher(ClipboardStore store)
        {
            this.store = store;
            readTimer = new System.Windows.Forms.Timer();
            readTimer.Interval = 60;
            readTimer.Tick += (s, e) => ReadClipboard();
            CreateHandle(new CreateParams());
            AddClipboardFormatListener(Handle);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_CLIPBOARDUPDATE)
            {
                // The source is the owner now; by the time the timer fires it may have changed.
                pendingSource = SourceAppName();
                attempts = 0;
                readTimer.Stop();
                readTimer.Start();
            }
            base.WndProc(ref m);
        }

        private static string SourceAppName()
        {
            try
            {
                IntPtr owner = GetClipboardOwner();
                if (owner == IntPtr.Zero) owner = GetForegroundWindow();
                if (owner == IntPtr.Zero) return null;
                uint pid;
                GetWindowThreadProcessId(owner, out pid);
                if (pid == 0) return null;
                using (Process p = Process.GetProcessById((int)pid))
                {
                    if (p.Id == Process.GetCurrentProcess().Id) return null;
                    string name = p.ProcessName;
                    try
                    {
                        string described = p.MainModule.FileVersionInfo.FileDescription;
                        if (!string.IsNullOrEmpty(described) && described.Length <= 40) name = described;
                    }
                    catch
                    {
                        // a protected process: keep its exe name
                    }
                    return name;
                }
            }
            catch
            {
                return null;
            }
        }

        private static bool MarkedNotForHistory()
        {
            if (IsClipboardFormatAvailable(ExcludeFormat) || IsClipboardFormatAvailable(ViewerIgnoreFormat)) return true;
            if (!IsClipboardFormatAvailable(CanIncludeFormat)) return false;
            try
            {
                object data = Clipboard.GetData("CanIncludeInClipboardHistory");
                MemoryStream ms = data as MemoryStream;
                if (ms == null) return true;
                byte[] b = ms.ToArray();
                return b.Length < 4 || BitConverter.ToInt32(b, 0) == 0;
            }
            catch
            {
                // When unsure, leave it out.
                return true;
            }
        }

        private void ReadClipboard()
        {
            readTimer.Stop();
            if (store.Paused) return;
            try
            {
                if (MarkedNotForHistory()) return;
                if (!Clipboard.ContainsText(TextDataFormat.UnicodeText)) return;
                string text = Clipboard.GetText(TextDataFormat.UnicodeText);
                string html = Clipboard.ContainsText(TextDataFormat.Html) ? Clipboard.GetText(TextDataFormat.Html) : null;
                string rtf = Clipboard.ContainsText(TextDataFormat.Rtf) ? Clipboard.GetText(TextDataFormat.Rtf) : null;
                store.Add(text, html, rtf, pendingSource);
            }
            catch (ExternalException)
            {
                // Another app still holds the clipboard open: try a few more times.
                if (++attempts < 5) readTimer.Start();
            }
            catch
            {
                // ignore anything else; the next copy is read afresh
            }
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            readTimer.Stop();
            readTimer.Dispose();
            if (Handle != IntPtr.Zero)
            {
                RemoveClipboardFormatListener(Handle);
                DestroyHandle();
            }
        }
    }

    /// <summary>The Ctrl+Alt+V window: search the history and paste into the app you were in.</summary>
    internal sealed class ClipboardPickerForm : Form
    {
        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const byte VK_CONTROL = 0x11;
        private const byte VK_SHIFT = 0x10;
        private const byte VK_MENU = 0x12;
        private const byte VK_V = 0x56;
        private const int EM_SETCUEBANNER = 0x1501;

        private static readonly Color Bg = Color.FromArgb(12, 12, 13);
        private static readonly Color Field = Color.FromArgb(26, 26, 27);
        private static readonly Color Ink = Color.FromArgb(236, 236, 236);
        private static readonly Color Muted = Color.FromArgb(140, 140, 145);
        private static readonly Color Selected = Color.FromArgb(38, 38, 40);
        private static readonly Color Line = Color.FromArgb(44, 44, 46);

        private static ClipboardPickerForm open;

        private readonly ClipboardStore store;
        private readonly IntPtr returnTo;
        private readonly TextBox search;
        private readonly ListBox list;
        private readonly Label footer;
        private readonly Font titleFont;
        private readonly Font metaFont;
        private List<ClipEntry> shown = new List<ClipEntry>();
        private bool pasting;

        public static void ShowPicker(ClipboardStore store)
        {
            if (open != null && !open.IsDisposed)
            {
                open.Activate();
                return;
            }
            open = new ClipboardPickerForm(store, GetForegroundWindow());
            open.FormClosed += (s, e) => open = null;
            open.Show();
            open.Activate();
            SetForegroundWindow(open.Handle);
            open.search.Focus();
        }

        private ClipboardPickerForm(ClipboardStore store, IntPtr returnTo)
        {
            this.store = store;
            this.returnTo = returnTo;
            Text = "pore. — Historico de copias";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            KeyPreview = true;
            BackColor = Bg;
            ForeColor = Ink;
            Font = new Font("Segoe UI", 10f);
            titleFont = new Font("Segoe UI", 10f);
            metaFont = new Font("Segoe UI", 8.25f);
            Size = new Size(560, 480);
            Padding = new Padding(1);
            StartPosition = FormStartPosition.Manual;
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            Location = new Point(area.Left + (area.Width - Width) / 2, area.Top + (area.Height - Height) / 3);

            search = new TextBox();
            search.BorderStyle = BorderStyle.None;
            search.BackColor = Field;
            search.ForeColor = Ink;
            search.Font = new Font("Segoe UI", 11f);
            search.Dock = DockStyle.Top;

            Panel searchBox = new Panel();
            searchBox.Dock = DockStyle.Top;
            searchBox.Height = 44;
            searchBox.BackColor = Field;
            searchBox.Padding = new Padding(14, 12, 14, 8);
            searchBox.Controls.Add(search);

            list = new ListBox();
            list.Dock = DockStyle.Fill;
            list.BorderStyle = BorderStyle.None;
            list.BackColor = Bg;
            list.ForeColor = Ink;
            list.DrawMode = DrawMode.OwnerDrawFixed;
            list.ItemHeight = 52;
            list.IntegralHeight = false;
            list.DrawItem += DrawEntry;
            // One click pastes, as in Win+V.
            list.MouseClick += (s, e) =>
            {
                int index = list.IndexFromPoint(e.Location);
                if (index >= 0) PasteSelected(false);
            };

            footer = new Label();
            footer.Dock = DockStyle.Bottom;
            footer.Height = 30;
            footer.ForeColor = Muted;
            footer.BackColor = Field;
            footer.Font = metaFont;
            footer.TextAlign = ContentAlignment.MiddleCenter;
            footer.Text = FooterHint;

            Controls.Add(list);
            Controls.Add(footer);
            Controls.Add(searchBox);

            search.TextChanged += (s, e) => Refill();
            KeyDown += HandleKey;
            Deactivate += (s, e) =>
            {
                if (!pasting) Close();
            };
            store.Changed += StoreChanged;
            FormClosed += (s, e) => store.Changed -= StoreChanged;
            Refill();
        }

        private const string FooterHint =
            "Enter cola  ·  Shift+Enter sem formatacao  ·  Ctrl+1..9  ·  Ctrl+P fixa  ·  Del apaga  ·  Ctrl+S vira nota";

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int round = 2; // DWMWCP_ROUND
                DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));
                int dark = 1;
                DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
            }
            catch
            {
                // older Windows: square corners
            }
            SendMessage(search.Handle, EM_SETCUEBANNER, (IntPtr)1, "Buscar no que voce copiou...");
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen pen = new Pen(Line))
            {
                e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
            }
        }

        private void StoreChanged(object sender, EventArgs e)
        {
            if (!IsDisposed) Refill();
        }

        private static string Fold(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            string d = s.Normalize(NormalizationForm.FormD);
            StringBuilder sb = new StringBuilder(d.Length);
            foreach (char c in d)
            {
                if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(c);
            }
            return sb.ToString().ToLowerInvariant();
        }

        private void Refill()
        {
            string keep = list.SelectedIndex >= 0 && list.SelectedIndex < shown.Count ? shown[list.SelectedIndex].Id : null;
            string[] words = Fold(search.Text).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            IEnumerable<ClipEntry> query = store.Items.Where(e =>
            {
                if (words.Length == 0) return true;
                string hay = Fold(e.Text) + " " + Fold(e.Source);
                return words.All(w => hay.Contains(w));
            });
            // Pinned first while browsing; plain recency once searching.
            shown = words.Length == 0
                ? query.OrderByDescending(e => e.Pinned).ThenByDescending(e => e.LastAt).ToList()
                : query.OrderByDescending(e => e.LastAt).ToList();

            list.BeginUpdate();
            list.Items.Clear();
            foreach (ClipEntry entry in shown) list.Items.Add(entry.Id);
            list.EndUpdate();

            int index = keep == null ? -1 : shown.FindIndex(e => e.Id == keep);
            if (index < 0 && shown.Count > 0) index = 0;
            if (index >= 0) list.SelectedIndex = index;

            if (shown.Count == 0)
            {
                footer.Text = store.Paused
                    ? "Historico pausado (menu do pore. na bandeja)"
                    : store.Items.Count == 0 ? "Nada copiado ainda: tudo que voce copiar com Ctrl+C aparece aqui" : "Nada encontrado";
            }
            else
            {
                footer.Text = FooterHint;
            }
            list.Invalidate();
        }

        private static string Ago(long at)
        {
            TimeSpan d = TimeSpan.FromMilliseconds(Math.Max(0, ClipboardStore.Now() - at));
            if (d.TotalMinutes < 1) return "agora";
            if (d.TotalHours < 1) return "ha " + (int)d.TotalMinutes + " min";
            if (d.TotalDays < 1) return "ha " + (int)d.TotalHours + " h";
            if (d.TotalDays < 30) return "ha " + (int)d.TotalDays + " d";
            return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(at).ToLocalTime().ToString("dd/MM/yyyy");
        }

        private void DrawEntry(object sender, DrawItemEventArgs e)
        {
            if (e.Index < 0 || e.Index >= shown.Count) return;
            ClipEntry entry = shown[e.Index];
            bool selected = (e.State & DrawItemState.Selected) != 0;
            using (SolidBrush bg = new SolidBrush(selected ? Selected : Bg))
            {
                e.Graphics.FillRectangle(bg, e.Bounds);
            }

            string[] lines = entry.Text.Replace("\r\n", "\n").Split('\n');
            string first = lines.Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? string.Empty;
            List<string> meta = new List<string>();
            if (entry.Pinned) meta.Add("Fixado");
            if (!string.IsNullOrEmpty(entry.Source)) meta.Add(entry.Source);
            meta.Add(Ago(entry.LastAt));
            if (lines.Length > 1) meta.Add(lines.Length + " linhas");
            if (entry.Count > 1) meta.Add(entry.Count + "x");

            int right = e.Index < 9 ? 34 : 12;
            Rectangle titleRect = new Rectangle(e.Bounds.Left + 14, e.Bounds.Top + 7, e.Bounds.Width - 14 - right, 22);
            Rectangle metaRect = new Rectangle(e.Bounds.Left + 14, e.Bounds.Top + 29, e.Bounds.Width - 14 - right, 18);
            TextFormatFlags flags = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix;
            TextRenderer.DrawText(e.Graphics, first, titleFont, titleRect, Ink, flags);
            TextRenderer.DrawText(e.Graphics, string.Join("  ·  ", meta), metaFont, metaRect, Muted, flags);
            if (e.Index < 9)
            {
                Rectangle keyRect = new Rectangle(e.Bounds.Right - 30, e.Bounds.Top + 16, 20, 20);
                TextRenderer.DrawText(e.Graphics, (e.Index + 1).ToString(), metaFont, keyRect, Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            }
            using (Pen pen = new Pen(Line))
            {
                e.Graphics.DrawLine(pen, e.Bounds.Left + 14, e.Bounds.Bottom - 1, e.Bounds.Right - 14, e.Bounds.Bottom - 1);
            }
        }

        private ClipEntry Current
        {
            get { return list.SelectedIndex >= 0 && list.SelectedIndex < shown.Count ? shown[list.SelectedIndex] : null; }
        }

        private void HandleKey(object sender, KeyEventArgs e)
        {
            ClipEntry current = Current;
            if (e.KeyCode == Keys.Escape)
            {
                Close();
            }
            else if (e.KeyCode == Keys.Down || e.KeyCode == Keys.Up)
            {
                if (shown.Count > 0)
                {
                    int next = list.SelectedIndex + (e.KeyCode == Keys.Down ? 1 : -1);
                    list.SelectedIndex = Math.Max(0, Math.Min(shown.Count - 1, next));
                }
            }
            else if (e.KeyCode == Keys.Enter)
            {
                PasteSelected(e.Shift);
            }
            else if (e.Control && e.KeyCode >= Keys.D1 && e.KeyCode <= Keys.D9)
            {
                int index = e.KeyCode - Keys.D1;
                if (index < shown.Count)
                {
                    list.SelectedIndex = index;
                    PasteSelected(e.Shift);
                }
            }
            else if (e.Control && e.KeyCode == Keys.P && current != null)
            {
                store.TogglePin(current.Id);
            }
            else if (e.KeyCode == Keys.Delete && current != null && (e.Control || search.Text.Length == 0 || search.SelectionStart == search.Text.Length))
            {
                store.Remove(current.Id);
            }
            else if (e.Control && e.KeyCode == Keys.S && current != null)
            {
                SaveAsNote(current);
            }
            else
            {
                return;
            }
            e.Handled = true;
            e.SuppressKeyPress = true;
        }

        private void SaveAsNote(ClipEntry entry)
        {
            string text = entry.Text;
            string firstLine = text.Replace("\r\n", "\n").Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? "Copia";
            string title = firstLine.Length > 60 ? firstLine.Substring(0, 60) + "..." : firstLine;
            footer.Text = "Enviando para o pore....";
            ThreadPool.QueueUserWorkItem(_ =>
            {
                bool ok = Program.SendQuickCapture(title, text);
                try
                {
                    BeginInvoke((Action)(() =>
                    {
                        footer.Text = ok
                            ? "Virou nota: aparece no pore. na proxima abertura"
                            : "O pore. nao respondeu: abra o app e tente de novo";
                    }));
                }
                catch
                {
                    // the picker closed meanwhile
                }
            });
        }

        private void PasteSelected(bool plain)
        {
            ClipEntry entry = Current;
            if (entry == null) return;
            pasting = true;
            try
            {
                DataObject data = new DataObject();
                data.SetText(entry.Text, TextDataFormat.UnicodeText);
                if (!plain && !string.IsNullOrEmpty(entry.Html)) data.SetText(entry.Html, TextDataFormat.Html);
                if (!plain && !string.IsNullOrEmpty(entry.Rtf)) data.SetText(entry.Rtf, TextDataFormat.Rtf);
                Clipboard.SetDataObject(data, true, 5, 60);
            }
            catch
            {
                footer.Text = "A area de transferencia esta ocupada: tente de novo";
                pasting = false;
                return;
            }
            Hide();
            IntPtr target = returnTo;
            Close();
            if (target == IntPtr.Zero) return;
            SetForegroundWindow(target);
            // Wait for Shift/Alt from the picker's shortcut to come up, or the app gets
            // Ctrl+Shift+V or Ctrl+Alt+V instead of a plain paste.
            DateTime until = DateTime.UtcNow.AddMilliseconds(400);
            while (DateTime.UtcNow < until && (IsKeyDown(VK_SHIFT) || IsKeyDown(VK_MENU)))
            {
                Thread.Sleep(15);
            }
            Thread.Sleep(40);
            bool ctrlHeld = IsKeyDown(VK_CONTROL);
            if (!ctrlHeld) keybd_event(VK_CONTROL, 0, 0, UIntPtr.Zero);
            keybd_event(VK_V, 0, 0, UIntPtr.Zero);
            keybd_event(VK_V, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            if (!ctrlHeld) keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        }

        private static bool IsKeyDown(int vk)
        {
            return (GetAsyncKeyState(vk) & 0x8000) != 0;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                titleFont.Dispose();
                metaFont.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
