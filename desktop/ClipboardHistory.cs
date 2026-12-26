// Clipboard history for pore. on Windows: every Ctrl+C is kept, searchable, and pasted back
// with Ctrl+Alt+V. Compared with Win+V it survives restarts, keeps as many items as the
// user sets (1000 by default), shows which app each copy came from, previews images, GIFs
// and files, edits text, and pastes with or without formatting. The window is in
// ClipboardPicker.cs.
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
        // Unpinned items kept by default; pinned ones are never dropped. The user picks the
        // limits in the picker's settings; they are kept in the registry.
        public const int DefaultMaxItems = 1000;
        public const int DefaultMaxMegabytes = 1024;
        public static readonly int[] ItemChoices = { 100, 250, 500, 1000, 2500, 5000 };
        public static readonly int[] MegabyteChoices = { 256, 512, 1024, 2048, 5120, 10240 };
        public static readonly int[] DayChoices = { 0, 1, 7, 30, 90, 365 };
        // Larger copies (a whole log, a database dump) are skipped rather than stored.
        public const int MaxTextChars = 1000000;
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
        private const string MaxItemsValue = "ClipboardMaxItems";
        private const string MaxMegabytesValue = "ClipboardMaxMegabytes";
        private const string KeepDaysValue = "ClipboardKeepDays";
        private const string KeepImagesValue = "ClipboardKeepImages";
        private const string KeepFilesValue = "ClipboardKeepFiles";

        private readonly string path;
        private readonly string blobDir;
        private readonly List<ClipEntry> items = new List<ClipEntry>();
        private readonly System.Windows.Forms.Timer saveTimer;
        private bool dirty;

        public event EventHandler Changed;

        private int maxItems = DefaultMaxItems;
        // Disk kept for pictures and file copies of unpinned items; the oldest go first.
        private long maxBlobBytes = DefaultMaxMegabytes * 1024L * 1024;
        // Unpinned items not copied or pasted for this many days go (0: never).
        private int keepDays;
        private bool keepImages = true;
        private bool keepFiles = true;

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
            LoadSettings();
            Load();
            if (Overflow(maxItems, maxBlobBytes, keepDays).Count > 0) Prune();
        }

        public int MaxItems
        {
            get { return maxItems; }
        }

        public long MaxBlobBytes
        {
            get { return maxBlobBytes; }
        }

        public int KeepDays
        {
            get { return keepDays; }
        }

        public bool KeepImages
        {
            get { return keepImages; }
            set
            {
                keepImages = value;
                WriteSetting(KeepImagesValue, value ? 1 : 0);
            }
        }

        public bool KeepFiles
        {
            get { return keepFiles; }
            set
            {
                keepFiles = value;
                WriteSetting(KeepFilesValue, value ? 1 : 0);
            }
        }

        /// <summary>Disk used by pictures and kept file copies, pinned items included.</summary>
        public long UsedBlobBytes
        {
            get { return items.Sum(e => e.BlobBytes); }
        }

        private void LoadSettings()
        {
            maxItems = Math.Max(10, Math.Min(100000, ReadSetting(MaxItemsValue, DefaultMaxItems)));
            maxBlobBytes = Math.Max(16, Math.Min(1024 * 1024, ReadSetting(MaxMegabytesValue, DefaultMaxMegabytes))) * 1024L * 1024;
            keepDays = Math.Max(0, Math.Min(36500, ReadSetting(KeepDaysValue, 0)));
            keepImages = ReadSetting(KeepImagesValue, 1) != 0;
            keepFiles = ReadSetting(KeepFilesValue, 1) != 0;
        }

        public static int ReadSetting(string name, int fallback)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(SettingsKey))
                {
                    object v = key == null ? null : key.GetValue(name);
                    return v is int ? (int)v : fallback;
                }
            }
            catch
            {
                return fallback;
            }
        }

        public static void WriteSetting(string name, int value)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(SettingsKey))
                {
                    key.SetValue(name, value, RegistryValueKind.DWord);
                }
            }
            catch
            {
                // kept for this run only
            }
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
            get { return ReadSetting(PausedValue, 0) == 1; }
            set { WriteSetting(PausedValue, value ? 1 : 0); }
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

        // The unpinned items these limits would drop, oldest first: past the item count, past
        // the disk budget for pictures and files, or unused for longer than the days kept.
        // The newest item always stays: it is what is on the clipboard now.
        private List<ClipEntry> Overflow(int limitItems, long limitBytes, int days)
        {
            List<ClipEntry> gone = new List<ClipEntry>();
            long cutoff = days > 0 ? Now() - days * 86400000L : long.MinValue;
            int unpinned = items.Count(e => !e.Pinned);
            long bytes = items.Where(e => !e.Pinned).Sum(e => e.BlobBytes);
            for (int i = items.Count - 1; i > 0; i--)
            {
                ClipEntry e = items[i];
                if (e.Pinned) continue;
                bool old = e.LastAt < cutoff;
                bool overCount = unpinned > limitItems;
                // Over budget on disk only: text items cost nothing there, so they stay.
                bool overBytes = bytes > limitBytes && e.BlobBytes > 0;
                if (!old && !overCount && !overBytes) continue;
                gone.Add(e);
                unpinned--;
                bytes -= e.BlobBytes;
            }
            return gone;
        }

        private int Trim()
        {
            List<ClipEntry> gone = Overflow(maxItems, maxBlobBytes, keepDays);
            foreach (ClipEntry e in gone)
            {
                items.Remove(e);
                DeleteBlobs(e.Id);
            }
            return gone.Count;
        }

        /// <summary>How many items new limits would take out now (pinned ones never).</summary>
        public int CountOverflow(int limitItems, long limitBytes, int days)
        {
            return Overflow(limitItems, limitBytes, days).Count;
        }

        /// <summary>Saves new limits and drops what is past them. Returns how many items went.</summary>
        public int ApplyLimits(int limitItems, long limitBytes, int days)
        {
            maxItems = Math.Max(10, limitItems);
            maxBlobBytes = Math.Max(16L * 1024 * 1024, limitBytes);
            keepDays = Math.Max(0, days);
            WriteSetting(MaxItemsValue, maxItems);
            WriteSetting(MaxMegabytesValue, (int)(maxBlobBytes / (1024 * 1024)));
            WriteSetting(KeepDaysValue, keepDays);
            int removed = Trim();
            Touch();
            return removed;
        }

        /// <summary>Drops what is past the limits now (items age out while the app runs).</summary>
        public int Prune()
        {
            int removed = Trim();
            if (removed > 0) Touch();
            return removed;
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

        /// <summary>
        /// Takes an item out of the list but keeps its pictures and files on disk, so the
        /// picker can undo the delete. Call Discard once it is not undone.
        /// </summary>
        public ClipEntry Detach(string id, out int index)
        {
            index = items.FindIndex(e => e.Id == id);
            if (index < 0) return null;
            ClipEntry entry = items[index];
            items.RemoveAt(index);
            Touch();
            return entry;
        }

        public void Restore(ClipEntry entry, int index)
        {
            if (entry == null || items.Contains(entry)) return;
            items.Insert(Math.Max(0, Math.Min(index, items.Count)), entry);
            Touch();
        }

        public void Discard(ClipEntry entry)
        {
            if (entry != null && !items.Contains(entry)) DeleteBlobs(entry.Id);
        }

        /// <summary>Replaces an item's text. Its formatting goes, since it no longer matches.</summary>
        public bool UpdateText(string id, string text)
        {
            if (string.IsNullOrEmpty(text) || text.Trim().Length == 0 || text.Length > MaxTextChars) return false;
            ClipEntry entry = items.FirstOrDefault(e => e.Id == id);
            if (entry == null || !entry.IsText) return false;
            if (entry.Text == text) return true;
            ClipEntry twin = items.FirstOrDefault(e => e != entry && e.IsText && e.Text == text);
            if (twin != null)
            {
                items.Remove(twin);
                entry.Count += twin.Count;
                if (twin.Pinned) entry.Pinned = true;
            }
            entry.Text = text;
            entry.Html = null;
            entry.Rtf = null;
            Touch();
            return true;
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

        /// <summary>True while the Cofre is open in Pore.exe: never record clipboard copies to disk.</summary>
        internal static volatile bool SuppressCapture;

        private void ReadClipboard()
        {
            readTimer.Stop();
            if (store.Paused || pendingOwn || SuppressCapture) return;
            string source = pendingSource;
            try
            {
                if (MarkedNotForHistory()) return;

                // Files first: Explorer, chat apps and some browsers put copied files and GIFs here.
                if (Clipboard.ContainsFileDropList())
                {
                    if (!store.KeepFiles) return;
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

                if (!store.KeepImages) return;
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
}
