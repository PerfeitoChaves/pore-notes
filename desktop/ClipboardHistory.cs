// Clipboard history for pore. on Windows: every Ctrl+C is kept, searchable, and pasted back
// with Ctrl+Alt+V. Compared with Win+V it survives restarts, keeps up to 1000 items, shows
// which app each copy came from, previews images, GIFs and files, and pastes with or
// without formatting.
//
// Privacy: the history stays on this PC only (never synced), encrypted with the Windows
// account (DPAPI), and it skips anything an app marks as not for history, as password
// managers do, using the same clipboard formats Win+V honours.
//
// On disk: clipboard-history.bin holds the list; pictures and kept file copies are in
// clipboard-blobs, one encrypted file each, named after the item's id.
using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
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
        // "text" (or empty, in histories saved before pictures were kept), "image" or "files".
        public string Kind { get; set; }
        public string Text { get; set; }
        public string Html { get; set; }
        public string Rtf { get; set; }
        public string Source { get; set; }
        public long FirstAt { get; set; }
        public long LastAt { get; set; }
        public int Count { get; set; }
        public bool Pinned { get; set; }
        // Pictures and files: what tells two copies apart (a hash of the picture or of the paths).
        public string Hash { get; set; }
        // Pictures: "png" or "gif", and the size in pixels.
        public string Format { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        // Files: the paths as copied, their total size then, how many were folders, and which
        // of them have an encrypted copy kept (pictures up to 25 MB), so they outlive the original.
        public List<string> Files { get; set; }
        public List<int> Kept { get; set; }
        public long FilesBytes { get; set; }
        public int Folders { get; set; }
        // Bytes this item takes in clipboard-blobs, and whether it has a small preview there.
        public long BlobBytes { get; set; }
        public bool HasThumb { get; set; }

        [ScriptIgnore]
        public bool IsText
        {
            get { return string.IsNullOrEmpty(Kind) || Kind == "text"; }
        }

        [ScriptIgnore]
        public bool IsImage
        {
            get { return Kind == "image"; }
        }

        [ScriptIgnore]
        public bool IsFiles
        {
            get { return Kind == "files"; }
        }
    }

    /// <summary>A picture or a set of files read and encoded off the UI thread, ready to store.</summary>
    internal sealed class PreparedCopy
    {
        public string Kind;
        public string Hash;
        public string Format;
        public int Width;
        public int Height;
        public byte[] Image;
        public byte[] Thumb;
        public List<string> Files;
        public long FilesBytes;
        public int Folders;
        public Dictionary<int, byte[]> Kept = new Dictionary<int, byte[]>();
    }

    internal sealed class ClipboardStore
    {
        // Unpinned items kept; pinned ones are never dropped.
        public const int MaxItems = 1000;
        // Larger copies (a whole log, a database dump) are skipped rather than stored.
        private const int MaxTextChars = 1000000;
        private const int MaxRichChars = 2000000;
        public const int MaxImageBytes = 50 * 1024 * 1024;
        private const long MaxPixels = 50000000;
        public const int MaxKeptFileBytes = 25 * 1024 * 1024;
        private const int MaxKeptFiles = 20;
        private const int MaxFiles = 5000;
        private const int ThumbWidth = 192;
        private const int ThumbHeight = 120;
        private static readonly string[] PictureExtensions =
            { ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff", ".ico", ".heic", ".avif" };
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("pore.clipboard.v1");
        private const string SettingsKey = @"Software\PoreNotes";
        private const string PausedValue = "ClipboardHistoryPaused";

        private readonly string path;
        private readonly string blobDir;
        private readonly List<ClipEntry> items = new List<ClipEntry>();
        private readonly System.Windows.Forms.Timer saveTimer;
        private bool dirty;

        public event EventHandler Changed;

        // Disk kept for pictures and file copies of unpinned items; the oldest go first.
        public long MaxBlobBytes = 1024L * 1024 * 1024;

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

        // Where kept files are written back when their original is gone and they are pasted.
        public static string TempRoot
        {
            get { return Path.Combine(Path.GetTempPath(), "pore-clipboard"); }
        }

        public ClipboardStore(string path)
        {
            this.path = path;
            blobDir = Path.Combine(Path.GetDirectoryName(path), "clipboard-blobs");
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

        public string BlobDirectory
        {
            get { return blobDir; }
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
            bool readable = true;
            if (File.Exists(path))
            {
                try
                {
                    byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser);
                    JavaScriptSerializer json = new JavaScriptSerializer();
                    json.MaxJsonLength = int.MaxValue;
                    List<ClipEntry> loaded = json.Deserialize<List<ClipEntry>>(Encoding.UTF8.GetString(plain));
                    if (loaded != null)
                    {
                        items.AddRange(loaded.Where(IsUsable));
                    }
                }
                catch
                {
                    // Unreadable (another Windows account, a damaged file): keep it aside, never delete it.
                    readable = false;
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
            // Pictures no item points to any more (a crash between writing one and saving the
            // list) are cleared, but only when the list was read: otherwise they are its data.
            if (readable) SweepBlobs();
            CleanTemp();
        }

        private bool IsUsable(ClipEntry e)
        {
            if (e == null || string.IsNullOrEmpty(e.Id)) return false;
            if (e.IsText) return !string.IsNullOrEmpty(e.Text);
            if (e.IsImage) return File.Exists(BlobPath(e.Id + ".img"));
            if (e.IsFiles)
            {
                if (e.Files == null || e.Files.Count == 0) return false;
                if (e.Kept == null) e.Kept = new List<int>();
                return true;
            }
            return false;
        }

        private void SweepBlobs()
        {
            try
            {
                if (!Directory.Exists(blobDir)) return;
                HashSet<string> ids = new HashSet<string>(items.Select(e => e.Id));
                foreach (string file in Directory.GetFiles(blobDir))
                {
                    string name = Path.GetFileName(file);
                    string id = name.Length >= 32 ? name.Substring(0, 32) : name;
                    if (name.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase) || !ids.Contains(id)) TryDelete(file);
                }
            }
            catch
            {
                // retried at the next start
            }
        }

        private static void CleanTemp()
        {
            try
            {
                if (!Directory.Exists(TempRoot)) return;
                foreach (string dir in Directory.GetDirectories(TempRoot))
                {
                    if (Directory.GetLastWriteTimeUtc(dir) < DateTime.UtcNow.AddDays(-1))
                    {
                        try
                        {
                            Directory.Delete(dir, true);
                        }
                        catch
                        {
                            // still open somewhere: next time
                        }
                    }
                }
            }
            catch
            {
                // ignore
            }
        }

        private static void TryDelete(string file)
        {
            try
            {
                File.Delete(file);
            }
            catch
            {
                // ignore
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

        private string BlobPath(string name)
        {
            return Path.Combine(blobDir, name);
        }

        private long WriteBlob(string name, byte[] plain)
        {
            Directory.CreateDirectory(blobDir);
            byte[] sealedBytes = ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);
            string target = BlobPath(name);
            string tmp = target + ".tmp";
            File.WriteAllBytes(tmp, sealedBytes);
            if (File.Exists(target)) File.Delete(target);
            File.Move(tmp, target);
            return sealedBytes.Length;
        }

        private byte[] ReadBlob(string name)
        {
            try
            {
                string file = BlobPath(name);
                if (!File.Exists(file)) return null;
                return ProtectedData.Unprotect(File.ReadAllBytes(file), Entropy, DataProtectionScope.CurrentUser);
            }
            catch
            {
                return null;
            }
        }

        private void DeleteBlobs(string id)
        {
            try
            {
                if (!Directory.Exists(blobDir)) return;
                foreach (string file in Directory.GetFiles(blobDir, id + "*")) TryDelete(file);
            }
            catch
            {
                // swept at the next start
            }
        }

        public byte[] ReadImage(ClipEntry e)
        {
            return e != null && e.IsImage ? ReadBlob(e.Id + ".img") : null;
        }

        public byte[] ReadThumb(ClipEntry e)
        {
            return e != null && e.HasThumb ? ReadBlob(e.Id + ".thumb") : null;
        }

        public byte[] ReadKeptFile(ClipEntry e, int index)
        {
            return e != null && e.Kept != null && e.Kept.Contains(index) ? ReadBlob(e.Id + "-" + index + ".file") : null;
        }

        /// <summary>Records a copy. The same text again moves to the top instead of repeating.</summary>
        public void Add(string text, string html, string rtf, string source)
        {
            if (string.IsNullOrEmpty(text) || text.Trim().Length == 0) return;
            if (text.Length > MaxTextChars) return;
            if (html != null && html.Length > MaxRichChars) html = null;
            if (rtf != null && rtf.Length > MaxRichChars) rtf = null;

            long now = Now();
            ClipEntry existing = items.FirstOrDefault(e => e.IsText && e.Text == text);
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
                ClipEntry entry = NewEntry("text", source, now);
                entry.Text = text;
                entry.Html = html;
                entry.Rtf = rtf;
                items.Insert(0, entry);
            }
            Trim();
            Touch();
        }

        public ClipEntry AddImage(byte[] data, string source)
        {
            return AddPrepared(PrepareImage(data), source);
        }

        public ClipEntry AddFiles(IList<string> paths, string source)
        {
            return AddPrepared(PrepareFiles(paths), source);
        }

        /// <summary>Stores a prepared picture or file set. A repeat moves the earlier one to the top.</summary>
        public ClipEntry AddPrepared(PreparedCopy p, string source)
        {
            if (p == null) return null;
            long now = Now();
            ClipEntry existing = items.FirstOrDefault(e => e.Kind == p.Kind && e.Hash == p.Hash);
            if (existing != null)
            {
                items.Remove(existing);
                existing.LastAt = now;
                existing.Count += 1;
                items.Insert(0, existing);
                Touch();
                return existing;
            }

            ClipEntry entry = NewEntry(p.Kind, source, now);
            entry.Hash = p.Hash;
            entry.Kept = new List<int>();
            try
            {
                if (p.Image != null) entry.BlobBytes += WriteBlob(entry.Id + ".img", p.Image);
                if (p.Thumb != null)
                {
                    entry.BlobBytes += WriteBlob(entry.Id + ".thumb", p.Thumb);
                    entry.HasThumb = true;
                }
                foreach (KeyValuePair<int, byte[]> kept in p.Kept)
                {
                    entry.BlobBytes += WriteBlob(entry.Id + "-" + kept.Key + ".file", kept.Value);
                    entry.Kept.Add(kept.Key);
                }
            }
            catch
            {
                // Disk full or denied: a picture is not kept at all; files keep just their paths.
                DeleteBlobs(entry.Id);
                if (p.Kind == "image") return null;
                entry.BlobBytes = 0;
                entry.HasThumb = false;
                entry.Kept = new List<int>();
            }

            entry.Format = p.Format;
            entry.Width = p.Width;
            entry.Height = p.Height;
            entry.Files = p.Files;
            entry.FilesBytes = p.FilesBytes;
            entry.Folders = p.Folders;
            items.Insert(0, entry);
            Trim();
            Touch();
            return entry;
        }

        private static ClipEntry NewEntry(string kind, string source, long now)
        {
            ClipEntry entry = new ClipEntry();
            entry.Id = Guid.NewGuid().ToString("N");
            entry.Kind = kind;
            entry.Source = source;
            entry.FirstAt = now;
            entry.LastAt = now;
            entry.Count = 1;
            return entry;
        }

        // Past 1000 unpinned items, or past the disk budget for pictures, the oldest unpinned go.
        private void Trim()
        {
            int unpinned = items.Count(e => !e.Pinned);
            long bytes = items.Where(e => !e.Pinned).Sum(e => e.BlobBytes);
            for (int i = items.Count - 1; i > 0 && (unpinned > MaxItems || bytes > MaxBlobBytes); i--)
            {
                ClipEntry e = items[i];
                if (e.Pinned) continue;
                // Over budget on disk only: text items cost nothing there, so they stay.
                if (unpinned <= MaxItems && e.BlobBytes == 0) continue;
                items.RemoveAt(i);
                DeleteBlobs(e.Id);
                unpinned--;
                bytes -= e.BlobBytes;
            }
        }

        /// <summary>Moves an item to the top after it is pasted, as Win+V does.</summary>
        public void Bump(string id)
        {
            ClipEntry entry = items.FirstOrDefault(e => e.Id == id);
            if (entry == null) return;
            items.Remove(entry);
            entry.LastAt = Now();
            items.Insert(0, entry);
            Touch();
        }

        public void Remove(string id)
        {
            ClipEntry entry = items.FirstOrDefault(e => e.Id == id);
            if (entry == null) return;
            items.Remove(entry);
            DeleteBlobs(entry.Id);
            Touch();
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
            List<ClipEntry> gone = items.Where(e => !e.Pinned).ToList();
            foreach (ClipEntry e in gone)
            {
                items.Remove(e);
                DeleteBlobs(e.Id);
            }
            if (gone.Count > 0) Touch();
            return gone.Count;
        }

        /// <summary>
        /// The paths to paste for a files item: the originals that still exist, and the kept
        /// copies of those deleted since, written back to a temporary folder.
        /// </summary>
        public List<string> PasteablePaths(ClipEntry e)
        {
            List<string> result = new List<string>();
            if (e == null || e.Files == null) return result;
            for (int i = 0; i < e.Files.Count; i++)
            {
                string original = e.Files[i];
                if (File.Exists(original) || Directory.Exists(original))
                {
                    result.Add(original);
                    continue;
                }
                byte[] kept = ReadKeptFile(e, i);
                if (kept == null) continue;
                string name = Path.GetFileName(original);
                if (string.IsNullOrEmpty(name)) name = "arquivo-" + i;
                string written = WriteTemp(e.Id, name, kept);
                if (written != null && result.Contains(written)) written = WriteTemp(e.Id, i + "-" + name, kept);
                if (written != null) result.Add(written);
            }
            return result;
        }

        public static string WriteTemp(string id, string name, byte[] bytes)
        {
            try
            {
                string dir = Path.Combine(TempRoot, id);
                Directory.CreateDirectory(dir);
                string target = Path.Combine(dir, name);
                File.WriteAllBytes(target, bytes);
                return target;
            }
            catch
            {
                return null;
            }
        }

        public static bool IsPicturePath(string file)
        {
            string ext = Path.GetExtension(file ?? string.Empty).ToLowerInvariant();
            return PictureExtensions.Contains(ext);
        }

        public static string Sha(byte[] data)
        {
            using (SHA256 sha = SHA256.Create())
            {
                return BitConverter.ToString(sha.ComputeHash(data)).Replace("-", string.Empty).ToLowerInvariant();
            }
        }

        public static byte[] EncodePng(Image img)
        {
            using (MemoryStream ms = new MemoryStream())
            {
                img.Save(ms, ImageFormat.Png);
                return ms.ToArray();
            }
        }

        private static bool StartsWith(byte[] data, params byte[] magic)
        {
            if (data.Length < magic.Length) return false;
            for (int i = 0; i < magic.Length; i++)
            {
                if (data[i] != magic[i]) return false;
            }
            return true;
        }

        public static bool IsGif(byte[] data)
        {
            return data != null && StartsWith(data, 0x47, 0x49, 0x46, 0x38);
        }

        private static bool IsPng(byte[] data)
        {
            return data != null && StartsWith(data, 0x89, 0x50, 0x4E, 0x47);
        }

        public static byte[] MakeThumb(Image img)
        {
            double scale = Math.Min(1.0, Math.Min((double)ThumbWidth / img.Width, (double)ThumbHeight / img.Height));
            int w = Math.Max(1, (int)Math.Round(img.Width * scale));
            int h = Math.Max(1, (int)Math.Round(img.Height * scale));
            using (Bitmap b = new Bitmap(w, h, PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(b))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.DrawImage(img, 0, 0, w, h);
                }
                return EncodePng(b);
            }
        }

        private static byte[] TryThumb(byte[] data)
        {
            try
            {
                using (MemoryStream ms = new MemoryStream(data))
                using (Image img = Image.FromStream(ms, false, false))
                {
                    if ((long)img.Width * img.Height > MaxPixels) return null;
                    return MakeThumb(img);
                }
            }
            catch
            {
                // a format Windows cannot draw (webp on older builds, heic): no preview
                return null;
            }
        }

        /// <summary>Reads a copied picture. A GIF keeps its animation; anything else is stored as PNG.</summary>
        public static PreparedCopy PrepareImage(byte[] data)
        {
            if (data == null || data.Length == 0 || data.Length > MaxImageBytes) return null;
            try
            {
                using (MemoryStream ms = new MemoryStream(data))
                using (Image img = Image.FromStream(ms, false, false))
                {
                    if ((long)img.Width * img.Height > MaxPixels) return null;
                    PreparedCopy p = new PreparedCopy();
                    p.Kind = "image";
                    p.Width = img.Width;
                    p.Height = img.Height;
                    p.Format = IsGif(data) ? "gif" : "png";
                    p.Image = IsGif(data) || IsPng(data) ? data : EncodePng(img);
                    p.Hash = Sha(p.Image);
                    p.Thumb = MakeThumb(img);
                    return p;
                }
            }
            catch
            {
                return null;
            }
        }

        /// <summary>Reads copied files: their paths, sizes, a preview, and a kept copy of pictures.</summary>
        public static PreparedCopy PrepareFiles(IList<string> paths)
        {
            if (paths == null) return null;
            List<string> files = paths.Where(f => !string.IsNullOrEmpty(f)).ToList();
            if (files.Count == 0 || files.Count > MaxFiles) return null;
            PreparedCopy p = new PreparedCopy();
            p.Kind = "files";
            p.Files = files;
            p.Hash = Sha(Encoding.UTF8.GetBytes(string.Join("\n", files.Select(f => f.ToLowerInvariant()))));
            for (int i = 0; i < files.Count; i++)
            {
                try
                {
                    if (Directory.Exists(files[i]))
                    {
                        p.Folders++;
                        continue;
                    }
                    FileInfo info = new FileInfo(files[i]);
                    if (!info.Exists) continue;
                    p.FilesBytes += info.Length;
                    if (!IsPicturePath(files[i]) || info.Length > MaxKeptFileBytes || p.Kept.Count >= MaxKeptFiles) continue;
                    byte[] bytes = File.ReadAllBytes(files[i]);
                    p.Kept[i] = bytes;
                    if (p.Thumb == null) p.Thumb = TryThumb(bytes);
                }
                catch
                {
                    // unreadable right now (locked, no permission): kept as a path only
                }
            }
            return p;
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

        // Formats that carry a picture's own bytes. GIF first: it is the only one that animates.
        private static readonly string[] PictureFormats = { "GIF", "image/gif", "PNG", "image/png" };

        private readonly ClipboardStore store;
        private readonly System.Windows.Forms.Timer readTimer;
        // Pictures are encoded off the UI thread; this brings the result back to it.
        private readonly Control invoker;
        private int attempts;
        private string pendingSource;
        private bool pendingOwn;
        private bool disposed;

        public ClipboardWatcher(ClipboardStore store)
        {
            this.store = store;
            readTimer = new System.Windows.Forms.Timer();
            readTimer.Interval = 60;
            readTimer.Tick += (s, e) => ReadClipboard();
            invoker = new Control();
            IntPtr created = invoker.Handle;
            CreateHandle(new CreateParams());
            AddClipboardFormatListener(Handle);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_CLIPBOARDUPDATE)
            {
                // The source is the owner now; by the time the timer fires it may have changed.
                pendingOwn = OwnedByThisProcess();
                pendingSource = pendingOwn ? null : SourceAppName();
                attempts = 0;
                readTimer.Stop();
                readTimer.Start();
            }
            base.WndProc(ref m);
        }

        // A paste from the history sets the clipboard from here; the picker moves that item up itself.
        private static bool OwnedByThisProcess()
        {
            try
            {
                IntPtr owner = GetClipboardOwner();
                if (owner == IntPtr.Zero) return false;
                uint pid;
                GetWindowThreadProcessId(owner, out pid);
                return pid == (uint)Process.GetCurrentProcess().Id;
            }
            catch
            {
                return false;
            }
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

        private static byte[] ReadPictureBytes()
        {
            foreach (string format in PictureFormats)
            {
                if (!Clipboard.ContainsData(format)) continue;
                MemoryStream ms = Clipboard.GetData(format) as MemoryStream;
                if (ms != null && ms.Length > 0 && ms.Length <= ClipboardStore.MaxImageBytes) return ms.ToArray();
            }
            return null;
        }

        private void ReadClipboard()
        {
            readTimer.Stop();
            if (store.Paused || pendingOwn) return;
            string source = pendingSource;
            try
            {
                if (MarkedNotForHistory()) return;

                // Files first: Explorer, chat apps and some browsers put copied files and GIFs here.
                if (Clipboard.ContainsFileDropList())
                {
                    List<string> paths = Clipboard.GetFileDropList().Cast<string>().ToList();
                    if (paths.Count > 0)
                    {
                        InBackground(() => ClipboardStore.PrepareFiles(paths), source);
                        return;
                    }
                }

                // Text next: a spreadsheet or a document also offers a picture of what was
                // copied, and the text is what was meant.
                if (Clipboard.ContainsText(TextDataFormat.UnicodeText))
                {
                    string text = Clipboard.GetText(TextDataFormat.UnicodeText);
                    if (!string.IsNullOrEmpty(text) && text.Trim().Length > 0)
                    {
                        string html = Clipboard.ContainsText(TextDataFormat.Html) ? Clipboard.GetText(TextDataFormat.Html) : null;
                        string rtf = Clipboard.ContainsText(TextDataFormat.Rtf) ? Clipboard.GetText(TextDataFormat.Rtf) : null;
                        store.Add(text, html, rtf, source);
                        return;
                    }
                }

                byte[] picture = ReadPictureBytes();
                if (picture != null)
                {
                    InBackground(() => ClipboardStore.PrepareImage(picture), source);
                    return;
                }
                if (Clipboard.ContainsImage())
                {
                    Image image = Clipboard.GetImage();
                    if (image != null)
                    {
                        InBackground(() =>
                        {
                            using (image)
                            {
                                return ClipboardStore.PrepareImage(ClipboardStore.EncodePng(image));
                            }
                        }, source);
                    }
                }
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

        private void InBackground(Func<PreparedCopy> work, string source)
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                PreparedCopy prepared = null;
                try
                {
                    prepared = work();
                }
                catch
                {
                    // unreadable picture or files: nothing to keep
                }
                if (prepared == null || disposed) return;
                try
                {
                    invoker.BeginInvoke((Action)(() =>
                    {
                        if (!disposed && !store.Paused) store.AddPrepared(prepared, source);
                    }));
                }
                catch
                {
                    // closing
                }
            });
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
            invoker.Dispose();
        }
    }

    /// <summary>The Ctrl+Alt+V window: search the history, preview it, paste into the app you were in.</summary>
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
        private const int MaxPreviewChars = 50000;

        private static readonly Color Bg = Color.FromArgb(12, 12, 13);
        private static readonly Color Field = Color.FromArgb(26, 26, 27);
        private static readonly Color Ink = Color.FromArgb(236, 236, 236);
        private static readonly Color Muted = Color.FromArgb(140, 140, 145);
        private static readonly Color Selected = Color.FromArgb(38, 38, 40);
        private static readonly Color Line = Color.FromArgb(44, 44, 46);
        private static readonly CultureInfo PtBr = new CultureInfo("pt-BR");

        private static ClipboardPickerForm open;

        private readonly ClipboardStore store;
        private readonly IntPtr returnTo;
        private readonly TextBox search;
        private readonly ListBox list;
        private readonly Label footer;
        private readonly Panel preview;
        private readonly PictureBox picture;
        private readonly TextBox previewText;
        private readonly Label previewInfo;
        private readonly Panel previewGap;
        private readonly System.Windows.Forms.Timer previewTimer;
        private readonly Font titleFont;
        private readonly Font metaFont;
        private readonly Font glyphFont;
        // Row pictures, decrypted once each while the picker is open (null: none to show).
        private readonly Dictionary<string, Image> thumbs = new Dictionary<string, Image>();
        private readonly Dictionary<string, bool> exists = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        private MemoryStream previewStream;
        private string previewKey;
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
            glyphFont = new Font("Segoe UI Semibold", 7.5f);
            Size = new Size(900, 540);
            Padding = new Padding(1);
            StartPosition = FormStartPosition.Manual;
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            if (Width > area.Width - 40) Width = area.Width - 40;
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
            list.Dock = DockStyle.Left;
            list.Width = 460;
            list.BorderStyle = BorderStyle.None;
            list.BackColor = Bg;
            list.ForeColor = Ink;
            list.DrawMode = DrawMode.OwnerDrawFixed;
            list.ItemHeight = 56;
            list.IntegralHeight = false;
            list.DrawItem += DrawEntry;
            // One click pastes, as in Win+V; pointing at an item shows its preview.
            list.MouseClick += (s, e) =>
            {
                int index = list.IndexFromPoint(e.Location);
                if (index >= 0) PasteSelected(false);
            };
            list.MouseMove += (s, e) =>
            {
                int index = list.IndexFromPoint(e.Location);
                if (index >= 0 && index != list.SelectedIndex) list.SelectedIndex = index;
            };
            list.SelectedIndexChanged += (s, e) =>
            {
                previewTimer.Stop();
                previewTimer.Start();
            };

            Panel divider = new Panel();
            divider.Dock = DockStyle.Left;
            divider.Width = 1;
            divider.BackColor = Line;

            preview = new Panel();
            preview.Dock = DockStyle.Fill;
            preview.BackColor = Bg;
            preview.Padding = new Padding(16, 14, 16, 10);

            picture = new PictureBox();
            picture.SizeMode = PictureBoxSizeMode.Zoom;
            picture.BackColor = Bg;
            picture.Dock = DockStyle.Fill;
            picture.Visible = false;

            previewText = new TextBox();
            previewText.Multiline = true;
            previewText.ReadOnly = true;
            previewText.TabStop = false;
            previewText.BorderStyle = BorderStyle.None;
            previewText.BackColor = Bg;
            previewText.ForeColor = Ink;
            previewText.ScrollBars = ScrollBars.Vertical;
            previewText.WordWrap = true;
            previewText.Font = new Font("Segoe UI", 9.75f);
            previewText.Dock = DockStyle.Fill;

            previewInfo = new Label();
            previewInfo.Dock = DockStyle.Bottom;
            previewInfo.Height = 26;
            previewInfo.ForeColor = Muted;
            previewInfo.Font = metaFont;
            previewInfo.TextAlign = ContentAlignment.BottomLeft;
            previewInfo.AutoEllipsis = true;

            previewGap = new Panel();
            previewGap.Dock = DockStyle.Top;
            previewGap.Height = 12;
            previewGap.Visible = false;

            preview.Controls.Add(previewText);
            preview.Controls.Add(previewGap);
            preview.Controls.Add(picture);
            preview.Controls.Add(previewInfo);

            footer = new Label();
            footer.Dock = DockStyle.Bottom;
            footer.Height = 30;
            footer.ForeColor = Muted;
            footer.BackColor = Field;
            footer.Font = metaFont;
            footer.TextAlign = ContentAlignment.MiddleCenter;
            footer.Text = FooterHint;

            // Docked from the last added to the first: search on top, footer below, then the
            // list on the left and the preview filling the rest.
            Controls.Add(preview);
            Controls.Add(divider);
            Controls.Add(list);
            Controls.Add(footer);
            Controls.Add(searchBox);

            previewTimer = new System.Windows.Forms.Timer();
            previewTimer.Interval = 60;
            previewTimer.Tick += (s, e) => ShowPreview();

            search.TextChanged += (s, e) => Refill();
            KeyDown += HandleKey;
            Deactivate += (s, e) =>
            {
                if (!pasting) Close();
            };
            store.Changed += StoreChanged;
            FormClosed += (s, e) => store.Changed -= StoreChanged;
            Refill();
            ShowPreview();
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
            try
            {
                SendMessage(search.Handle, EM_SETCUEBANNER, (IntPtr)1, "Buscar no que voce copiou (texto, imagem, gif, nome de arquivo)...");
            }
            catch
            {
                // no placeholder text
            }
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

        private static string Haystack(ClipEntry e)
        {
            if (e.IsImage)
            {
                return "imagem image print foto " + (e.Format == "gif" ? "gif " : "png ") + e.Width + "x" + e.Height + " " + Fold(e.Source);
            }
            if (e.IsFiles)
            {
                string kinds = e.Files.Any(f => f.EndsWith(".gif", StringComparison.OrdinalIgnoreCase)) ? "gif " : string.Empty;
                if (e.Files.Any(ClipboardStore.IsPicturePath)) kinds += "imagem ";
                return "arquivo arquivos pasta " + kinds + Fold(string.Join(" ", e.Files)) + " " + Fold(e.Source);
            }
            return Fold(e.Text) + " " + Fold(e.Source);
        }

        private void Refill()
        {
            string keep = list.SelectedIndex >= 0 && list.SelectedIndex < shown.Count ? shown[list.SelectedIndex].Id : null;
            string[] words = Fold(search.Text).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            IEnumerable<ClipEntry> query = store.Items.Where(e =>
            {
                if (words.Length == 0) return true;
                string hay = Haystack(e);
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
            previewTimer.Stop();
            previewTimer.Start();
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

        private static string FormatBytes(long bytes)
        {
            if (bytes < 1024) return bytes + " B";
            if (bytes < 1024 * 1024) return (bytes / 1024) + " KB";
            if (bytes < 1024L * 1024 * 1024) return (bytes / (1024.0 * 1024)).ToString("0.0", PtBr) + " MB";
            return (bytes / (1024.0 * 1024 * 1024)).ToString("0.0", PtBr) + " GB";
        }

        private bool PathExists(string file)
        {
            bool found;
            if (exists.TryGetValue(file, out found)) return found;
            try
            {
                found = File.Exists(file) || Directory.Exists(file);
            }
            catch
            {
                found = false;
            }
            exists[file] = found;
            return found;
        }

        // Files that can no longer be pasted: gone from disk and with no kept copy.
        private int MissingCount(ClipEntry e)
        {
            int missing = 0;
            for (int i = 0; i < e.Files.Count; i++)
            {
                if (!PathExists(e.Files[i]) && !e.Kept.Contains(i)) missing++;
            }
            return missing;
        }

        private static string FileName(string file)
        {
            string name = Path.GetFileName(file.TrimEnd('\\', '/'));
            return string.IsNullOrEmpty(name) ? file : name;
        }

        private static string FirstLine(string text)
        {
            return text.Replace("\r\n", "\n").Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? string.Empty;
        }

        private string TitleOf(ClipEntry entry)
        {
            if (entry.IsImage) return (entry.Format == "gif" ? "GIF " : "Imagem ") + entry.Width + " × " + entry.Height;
            if (entry.IsFiles)
            {
                if (entry.Files.Count == 1) return FileName(entry.Files[0]);
                return entry.Files.Count + " arquivos: " + string.Join(", ", entry.Files.Take(4).Select(FileName));
            }
            return FirstLine(entry.Text);
        }

        private List<string> MetaOf(ClipEntry entry)
        {
            List<string> meta = new List<string>();
            if (entry.Pinned) meta.Add("Fixado");
            if (!string.IsNullOrEmpty(entry.Source)) meta.Add(entry.Source);
            meta.Add(Ago(entry.LastAt));
            if (entry.IsImage)
            {
                meta.Add(FormatBytes(entry.BlobBytes));
            }
            else if (entry.IsFiles)
            {
                if (entry.FilesBytes > 0) meta.Add(FormatBytes(entry.FilesBytes));
                if (entry.Folders > 0) meta.Add(entry.Folders == 1 ? "1 pasta" : entry.Folders + " pastas");
                int missing = MissingCount(entry);
                if (missing == entry.Files.Count) meta.Add("nao existe mais");
                else if (missing > 0) meta.Add(missing + " sumiram");
            }
            else
            {
                int lines = entry.Text.Replace("\r\n", "\n").Split('\n').Length;
                if (lines > 1) meta.Add(lines + " linhas");
            }
            if (entry.Count > 1) meta.Add(entry.Count + "x");
            return meta;
        }

        private Image ThumbOf(ClipEntry entry)
        {
            Image thumb;
            if (thumbs.TryGetValue(entry.Id, out thumb)) return thumb;
            thumb = null;
            byte[] bytes = store.ReadThumb(entry);
            if (bytes != null)
            {
                try
                {
                    using (MemoryStream ms = new MemoryStream(bytes))
                    using (Image decoded = Image.FromStream(ms))
                    {
                        thumb = new Bitmap(decoded);
                    }
                }
                catch
                {
                    thumb = null;
                }
            }
            thumbs[entry.Id] = thumb;
            return thumb;
        }

        private static GraphicsPath Rounded(Rectangle r, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            int d = radius * 2;
            path.AddArc(r.Left, r.Top, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Top, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        // Left of each picture or file row: its preview, or a small card with the file type.
        private void DrawVisual(Graphics g, ClipEntry entry, Rectangle box)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath shape = Rounded(box, 6))
            {
                using (SolidBrush fill = new SolidBrush(Field))
                {
                    g.FillPath(fill, shape);
                }
                Image thumb = ThumbOf(entry);
                if (thumb != null)
                {
                    double scale = Math.Min((double)box.Width / thumb.Width, (double)box.Height / thumb.Height);
                    int w = Math.Max(1, (int)(thumb.Width * scale));
                    int h = Math.Max(1, (int)(thumb.Height * scale));
                    Rectangle target = new Rectangle(box.Left + (box.Width - w) / 2, box.Top + (box.Height - h) / 2, w, h);
                    Region old = g.Clip;
                    g.SetClip(shape);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(thumb, target);
                    g.Clip = old;
                }
                else
                {
                    string label = "ARQ";
                    if (entry.IsFiles)
                    {
                        string first = entry.Files[0];
                        if (entry.Folders == entry.Files.Count) label = "PASTA";
                        else
                        {
                            string ext = Path.GetExtension(first).TrimStart('.').ToUpperInvariant();
                            if (ext.Length > 0 && ext.Length <= 5) label = ext;
                        }
                        if (entry.Files.Count > 1) label = label + " +" + (entry.Files.Count - 1);
                    }
                    else if (entry.IsImage)
                    {
                        label = entry.Format == "gif" ? "GIF" : "IMG";
                    }
                    TextRenderer.DrawText(g, label, glyphFont, box, Muted,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
                }
                using (Pen pen = new Pen(Line))
                {
                    g.DrawPath(pen, shape);
                }
            }
            g.SmoothingMode = SmoothingMode.Default;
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

            int left = e.Bounds.Left + 14;
            if (!entry.IsText)
            {
                DrawVisual(e.Graphics, entry, new Rectangle(left, e.Bounds.Top + 8, 64, 40));
                left += 64 + 12;
            }

            int right = e.Index < 9 ? 34 : 12;
            int width = e.Bounds.Right - right - left;
            Rectangle titleRect = new Rectangle(left, e.Bounds.Top + 8, width, 22);
            Rectangle metaRect = new Rectangle(left, e.Bounds.Top + 30, width, 18);
            TextFormatFlags flags = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix;
            TextRenderer.DrawText(e.Graphics, TitleOf(entry), titleFont, titleRect, Ink, flags);
            TextRenderer.DrawText(e.Graphics, string.Join("  ·  ", MetaOf(entry)), metaFont, metaRect, Muted, flags);
            if (e.Index < 9)
            {
                Rectangle keyRect = new Rectangle(e.Bounds.Right - 30, e.Bounds.Top + 18, 20, 20);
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

        private void ClearPicture()
        {
            Image old = picture.Image;
            picture.Image = null;
            if (old != null) old.Dispose();
            if (previewStream != null)
            {
                previewStream.Dispose();
                previewStream = null;
            }
        }

        // The stream stays open while shown: a GIF reads its frames from it as it plays.
        private bool SetPicture(byte[] bytes)
        {
            if (bytes == null) return false;
            try
            {
                previewStream = new MemoryStream(bytes);
                picture.Image = Image.FromStream(previewStream);
                return true;
            }
            catch
            {
                ClearPicture();
                return false;
            }
        }

        // The first picture of a files item: the file itself if it is still there, else its kept copy.
        private byte[] FirstPicture(ClipEntry entry)
        {
            for (int i = 0; i < entry.Files.Count; i++)
            {
                string file = entry.Files[i];
                if (!ClipboardStore.IsPicturePath(file)) continue;
                try
                {
                    FileInfo info = new FileInfo(file);
                    if (info.Exists && info.Length <= ClipboardStore.MaxKeptFileBytes) return File.ReadAllBytes(file);
                }
                catch
                {
                    // locked: try the kept copy
                }
                byte[] kept = store.ReadKeptFile(entry, i);
                if (kept != null) return kept;
            }
            return null;
        }

        private string FileListing(ClipEntry entry)
        {
            StringBuilder sb = new StringBuilder();
            int shownFiles = Math.Min(entry.Files.Count, 200);
            for (int i = 0; i < shownFiles; i++)
            {
                string file = entry.Files[i];
                string status;
                if (PathExists(file))
                {
                    status = Directory.Exists(file) ? "pasta" : string.Empty;
                    if (status.Length == 0)
                    {
                        try
                        {
                            status = FormatBytes(new FileInfo(file).Length);
                        }
                        catch
                        {
                            status = string.Empty;
                        }
                    }
                }
                else
                {
                    status = entry.Kept.Contains(i) ? "apagado, mas a copia guardada ainda cola" : "nao existe mais";
                }
                sb.Append(FileName(file));
                if (status.Length > 0) sb.Append("   (").Append(status).Append(")");
                sb.Append("\r\n   ").Append(Path.GetDirectoryName(file) ?? string.Empty).Append("\r\n");
            }
            if (entry.Files.Count > shownFiles) sb.Append("... e mais ").Append(entry.Files.Count - shownFiles);
            return sb.ToString();
        }

        private void ShowPreview()
        {
            previewTimer.Stop();
            if (IsDisposed) return;
            ClipEntry entry = Current;
            string key = entry == null ? null : entry.Id + ":" + entry.LastAt;
            if (key == previewKey) return;
            previewKey = key;
            ClearPicture();
            previewText.Text = string.Empty;
            previewGap.Visible = false;
            if (entry == null)
            {
                picture.Visible = false;
                previewText.Visible = false;
                previewInfo.Text = string.Empty;
                return;
            }

            if (entry.IsImage)
            {
                bool ok = SetPicture(store.ReadImage(entry));
                picture.Dock = DockStyle.Fill;
                picture.Visible = ok;
                previewText.Visible = !ok;
                if (!ok) previewText.Text = "Essa imagem nao pode ser lida.";
                string kind = entry.Format != "gif" ? "Imagem" : ok && ImageAnimator.CanAnimate(picture.Image) ? "GIF animado" : "GIF";
                previewInfo.Text = kind + "  ·  " + entry.Width + " × " + entry.Height +
                    "  ·  " + FormatBytes(entry.BlobBytes) + (string.IsNullOrEmpty(entry.Source) ? string.Empty : "  ·  de " + entry.Source);
            }
            else if (entry.IsFiles)
            {
                bool ok = SetPicture(FirstPicture(entry));
                picture.Dock = DockStyle.Top;
                picture.Height = Math.Max(120, (preview.ClientSize.Height - preview.Padding.Vertical) * 3 / 5);
                picture.Visible = ok;
                previewGap.Visible = ok;
                previewText.Visible = true;
                previewText.Text = FileListing(entry);
                List<string> info = new List<string>();
                int plainFiles = entry.Files.Count - entry.Folders;
                if (plainFiles > 0) info.Add(plainFiles == 1 ? "1 arquivo" : plainFiles + " arquivos");
                if (entry.Folders > 0) info.Add(entry.Folders == 1 ? "1 pasta" : entry.Folders + " pastas");
                if (entry.FilesBytes > 0) info.Add(FormatBytes(entry.FilesBytes));
                if (!string.IsNullOrEmpty(entry.Source)) info.Add("de " + entry.Source);
                info.Add("Shift+Enter cola os caminhos como texto");
                previewInfo.Text = string.Join("  ·  ", info);
            }
            else
            {
                picture.Visible = false;
                previewText.Visible = true;
                string text = entry.Text.Length > MaxPreviewChars ? entry.Text.Substring(0, MaxPreviewChars) + "\r\n..." : entry.Text;
                // A TextBox wants Windows line breaks.
                previewText.Text = text.Replace("\r\n", "\n").Replace("\n", "\r\n");
                int lines = entry.Text.Replace("\r\n", "\n").Split('\n').Length;
                List<string> info = new List<string>();
                info.Add(entry.Text.Length.ToString("N0", PtBr) + " caracteres");
                if (lines > 1) info.Add(lines + " linhas");
                if (!string.IsNullOrEmpty(entry.Html) || !string.IsNullOrEmpty(entry.Rtf)) info.Add("com formatacao");
                if (!string.IsNullOrEmpty(entry.Source)) info.Add("de " + entry.Source);
                previewInfo.Text = string.Join("  ·  ", info);
            }
            previewText.SelectionStart = 0;
            previewText.SelectionLength = 0;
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
            string text;
            string title;
            if (entry.IsImage)
            {
                footer.Text = "Imagens ainda nao viram nota: cole direto na nota com Enter";
                return;
            }
            if (entry.IsFiles)
            {
                text = string.Join("\r\n", entry.Files);
                title = entry.Files.Count == 1 ? FileName(entry.Files[0]) : entry.Files.Count + " arquivos copiados";
            }
            else
            {
                text = entry.Text;
                string firstLine = FirstLine(text);
                if (firstLine.Length == 0) firstLine = "Copia";
                title = firstLine.Length > 60 ? firstLine.Substring(0, 60) + "..." : firstLine;
            }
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

        private static StringCollection DropList(IEnumerable<string> paths)
        {
            StringCollection files = new StringCollection();
            foreach (string p in paths) files.Add(p);
            return files;
        }

        /// <summary>Puts an item on the clipboard. Returns what went wrong, or null.</summary>
        private string PutOnClipboard(ClipEntry entry, bool plain)
        {
            DataObject data = new DataObject();
            if (entry.IsImage)
            {
                byte[] bytes = store.ReadImage(entry);
                if (bytes == null) return "Essa imagem nao pode ser lida";
                using (MemoryStream ms = new MemoryStream(bytes))
                using (Image decoded = Image.FromStream(ms))
                using (Bitmap still = new Bitmap(decoded))
                {
                    // A plain bitmap for every app, plus the original bytes for those that read
                    // PNG (transparency) or GIF (animation).
                    data.SetImage(still);
                    data.SetData(entry.Format == "gif" ? "GIF" : "PNG", false, new MemoryStream(bytes));
                    if (!plain && entry.Format == "gif")
                    {
                        // Chat apps keep the animation only when they get the .gif as a file.
                        string file = ClipboardStore.WriteTemp(entry.Id, "animacao.gif", bytes);
                        if (file != null) data.SetFileDropList(DropList(new[] { file }));
                    }
                    // Rendered now, so the bitmap can go once this returns.
                    Clipboard.SetDataObject(data, true, 5, 60);
                }
                return null;
            }
            if (entry.IsFiles)
            {
                if (plain)
                {
                    data.SetText(string.Join("\r\n", entry.Files), TextDataFormat.UnicodeText);
                }
                else
                {
                    List<string> paths = store.PasteablePaths(entry);
                    if (paths.Count == 0) return "Esses arquivos nao existem mais (Shift+Enter cola os caminhos)";
                    data.SetFileDropList(DropList(paths));
                    // Paste as a copy, never as a move of the originals.
                    data.SetData("Preferred DropEffect", false, new MemoryStream(new byte[] { 1, 0, 0, 0 }));
                }
                Clipboard.SetDataObject(data, true, 5, 60);
                return null;
            }
            data.SetText(entry.Text, TextDataFormat.UnicodeText);
            if (!plain && !string.IsNullOrEmpty(entry.Html)) data.SetText(entry.Html, TextDataFormat.Html);
            if (!plain && !string.IsNullOrEmpty(entry.Rtf)) data.SetText(entry.Rtf, TextDataFormat.Rtf);
            Clipboard.SetDataObject(data, true, 5, 60);
            return null;
        }

        private void PasteSelected(bool plain)
        {
            ClipEntry entry = Current;
            if (entry == null) return;
            pasting = true;
            string problem;
            try
            {
                problem = PutOnClipboard(entry, plain);
            }
            catch
            {
                problem = "A area de transferencia esta ocupada: tente de novo";
            }
            if (problem != null)
            {
                footer.Text = problem;
                pasting = false;
                return;
            }
            store.Bump(entry.Id);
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
                previewTimer.Dispose();
                ClearPicture();
                foreach (Image thumb in thumbs.Values)
                {
                    if (thumb != null) thumb.Dispose();
                }
                thumbs.Clear();
                titleFont.Dispose();
                metaFont.Dispose();
                glyphFont.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
