// The clipboard history window (Ctrl+Alt+V) and its full-size viewer.
//
// Native WinForms on purpose: it opens instantly from the tray, needs no web page, and adds
// nothing to what the WebView can ask of the app. Everything is drawn here, in the colours of
// pore.'s dark theme, scaled to the screen's DPI.
using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace PoreDesktop
{
    internal static class ClipUi
    {
        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
        private static extern int SetWindowTheme(IntPtr hwnd, string appName, string idList);

        // Zinc greys, as in pore.'s dark theme, with one blue accent.
        public static readonly Color Bg = Color.FromArgb(17, 17, 19);
        public static readonly Color Surface = Color.FromArgb(22, 22, 25);
        public static readonly Color Field = Color.FromArgb(30, 30, 34);
        public static readonly Color Raised = Color.FromArgb(39, 39, 44);
        public static readonly Color Hover = Color.FromArgb(26, 26, 30);
        public static readonly Color Selected = Color.FromArgb(34, 34, 39);
        public static readonly Color Line = Color.FromArgb(39, 39, 44);
        public static readonly Color Ink = Color.FromArgb(250, 250, 250);
        public static readonly Color Muted = Color.FromArgb(161, 161, 170);
        public static readonly Color Dim = Color.FromArgb(113, 113, 122);
        public static readonly Color Accent = Color.FromArgb(96, 165, 250);
        public static readonly Color Danger = Color.FromArgb(248, 113, 113);

        public static readonly Font UiFont = new Font("Segoe UI", 9.75f);
        public static readonly Font SmallFont = new Font("Segoe UI", 8.25f);
        public static readonly Font StrongFont = new Font("Segoe UI Semibold", 9.75f);
        public static readonly Font SectionFont = new Font("Segoe UI Semibold", 10.5f);
        public static readonly Font TitleFont = new Font("Segoe UI Semibold", 13f);
        public static readonly Font BrandFont = new Font("Segoe UI Semibold", 11.25f);
        public static readonly Font SearchFont = new Font("Segoe UI", 11.25f);
        public static readonly Font TextFont = new Font("Segoe UI", 10.5f);
        public static readonly Font TileFont = new Font("Segoe UI Semibold", 7.5f);
        public static readonly Font LabelFont = new Font("Segoe UI Semibold", 7.5f);
        public static readonly CultureInfo PtBr = new CultureInfo("pt-BR");

        private static float scale;

        public static float Scale
        {
            get
            {
                if (scale <= 0)
                {
                    try
                    {
                        using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                        {
                            scale = g.DpiX / 96f;
                        }
                    }
                    catch
                    {
                        scale = 1f;
                    }
                    if (scale < 1f) scale = 1f;
                }
                return scale;
            }
        }

        public static int S(int px)
        {
            return (int)Math.Round(px * Scale);
        }

        public static GraphicsPath Rounded(RectangleF r, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
            if (d <= 0.5f)
            {
                path.AddRectangle(r);
                return path;
            }
            path.AddArc(r.Left, r.Top, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Top, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static void FillRounded(Graphics g, Color color, Rectangle r, int radius)
        {
            SmoothingMode old = g.SmoothingMode;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath path = Rounded(r, radius))
            using (SolidBrush brush = new SolidBrush(color))
            {
                g.FillPath(brush, path);
            }
            g.SmoothingMode = old;
        }

        public static void StrokeRounded(Graphics g, Color color, Rectangle r, int radius)
        {
            SmoothingMode old = g.SmoothingMode;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath path = Rounded(new RectangleF(r.X + 0.5f, r.Y + 0.5f, r.Width - 1, r.Height - 1), radius))
            using (Pen pen = new Pen(color))
            {
                g.DrawPath(pen, path);
            }
            g.SmoothingMode = old;
        }

        private static void Poly(Graphics g, Pen pen, params float[] xy)
        {
            PointF[] pts = new PointF[xy.Length / 2];
            for (int i = 0; i < pts.Length; i++) pts[i] = new PointF(xy[i * 2], xy[i * 2 + 1]);
            g.DrawLines(pen, pts);
        }

        private static PointF[] Points(params float[] xy)
        {
            PointF[] pts = new PointF[xy.Length / 2];
            for (int i = 0; i < pts.Length; i++) pts[i] = new PointF(xy[i * 2], xy[i * 2 + 1]);
            return pts;
        }

        /// <summary>
        /// Line icons drawn on a 16-unit grid, so they look the same on every Windows version
        /// and at every scale. bg is what fills shapes that overlap (the copy icon's front page).
        /// </summary>
        public static void DrawIcon(Graphics g, string name, Rectangle box, Color color, Color bg)
        {
            DrawIcon(g, name, new RectangleF(box.X, box.Y, box.Width, box.Height), color, bg);
        }

        /// <summary>An icon centred exactly on a point, whatever the parity of the sizes around it.</summary>
        public static void DrawIconCentred(Graphics g, string name, RectangleF around, float size, Color color, Color bg)
        {
            DrawIcon(g, name, new RectangleF(around.X + (around.Width - size) / 2f, around.Y + (around.Height - size) / 2f, size, size), color, bg);
        }

        public static void DrawIcon(Graphics g, string name, RectangleF box, Color color, Color bg)
        {
            if (string.IsNullOrEmpty(name)) return;
            GraphicsState state = g.Save();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TranslateTransform(box.X, box.Y);
            g.ScaleTransform(box.Width / 16f, box.Height / 16f);
            using (Pen pen = new Pen(color, 1.5f))
            using (SolidBrush brush = new SolidBrush(color))
            using (SolidBrush back = new SolidBrush(bg))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                pen.LineJoin = LineJoin.Round;
                switch (name)
                {
                    case "search":
                        g.DrawEllipse(pen, 2.5f, 2.5f, 8f, 8f);
                        g.DrawLine(pen, 9.7f, 9.7f, 13.5f, 13.5f);
                        break;
                    case "close":
                        g.DrawLine(pen, 4f, 4f, 12f, 12f);
                        g.DrawLine(pen, 12f, 4f, 4f, 12f);
                        break;
                    case "pin":
                    case "pinned":
                        {
                            g.TranslateTransform(8f, 8f);
                            g.RotateTransform(40f);
                            g.TranslateTransform(-8f, -8f);
                            PointF[] head = Points(5.6f, 1.6f, 10.4f, 1.6f, 9.9f, 6.6f, 12.4f, 9.4f, 3.6f, 9.4f, 6.1f, 6.6f);
                            if (name == "pinned") g.FillPolygon(brush, head);
                            g.DrawPolygon(pen, head);
                            g.DrawLine(pen, 8f, 9.6f, 8f, 14.6f);
                        }
                        break;
                    case "edit":
                        g.DrawPolygon(pen, Points(2.8f, 13.2f, 3.5f, 10.3f, 10.9f, 2.9f, 13.1f, 5.1f, 5.7f, 12.5f));
                        g.DrawLine(pen, 9.5f, 4.3f, 11.7f, 6.5f);
                        break;
                    case "expand":
                        Poly(g, pen, 2.5f, 6.5f, 2.5f, 2.5f, 6.5f, 2.5f);
                        Poly(g, pen, 9.5f, 2.5f, 13.5f, 2.5f, 13.5f, 6.5f);
                        Poly(g, pen, 13.5f, 9.5f, 13.5f, 13.5f, 9.5f, 13.5f);
                        Poly(g, pen, 6.5f, 13.5f, 2.5f, 13.5f, 2.5f, 9.5f);
                        break;
                    case "copy":
                        using (GraphicsPath backPage = Rounded(new RectangleF(2.25f, 2.25f, 8.25f, 8.25f), 1.8f))
                        using (GraphicsPath front = Rounded(new RectangleF(5.5f, 5.5f, 8.25f, 8.25f), 1.8f))
                        {
                            g.DrawPath(pen, backPage);
                            g.FillPath(back, front);
                            g.DrawPath(pen, front);
                        }
                        break;
                    case "paste":
                        using (GraphicsPath board = Rounded(new RectangleF(3f, 3f, 10f, 11.25f), 1.8f))
                        using (GraphicsPath clip = Rounded(new RectangleF(5.6f, 1.4f, 4.8f, 3.2f), 1f))
                        {
                            g.DrawPath(pen, board);
                            g.FillPath(back, clip);
                            g.DrawPath(pen, clip);
                        }
                        g.DrawLine(pen, 5.75f, 8.25f, 10.25f, 8.25f);
                        g.DrawLine(pen, 5.75f, 11f, 8.75f, 11f);
                        break;
                    case "trash":
                        g.DrawLine(pen, 2.5f, 4.25f, 13.5f, 4.25f);
                        Poly(g, pen, 6f, 4.25f, 6.4f, 2.25f, 9.6f, 2.25f, 10f, 4.25f);
                        Poly(g, pen, 3.9f, 4.25f, 4.7f, 13.75f, 11.3f, 13.75f, 12.1f, 4.25f);
                        g.DrawLine(pen, 6.6f, 7f, 6.6f, 11f);
                        g.DrawLine(pen, 9.4f, 7f, 9.4f, 11f);
                        break;
                    case "gear":
                        using (Pen tooth = new Pen(color, 2.1f))
                        {
                            for (int i = 0; i < 8; i++)
                            {
                                double a = i * Math.PI / 4;
                                g.DrawLine(tooth,
                                    8f + (float)Math.Cos(a) * 4.4f, 8f + (float)Math.Sin(a) * 4.4f,
                                    8f + (float)Math.Cos(a) * 6.6f, 8f + (float)Math.Sin(a) * 6.6f);
                            }
                        }
                        g.DrawEllipse(pen, 3.6f, 3.6f, 8.8f, 8.8f);
                        g.DrawEllipse(pen, 6.1f, 6.1f, 3.8f, 3.8f);
                        break;
                    case "note":
                        using (GraphicsPath page = Rounded(new RectangleF(3f, 1.75f, 10f, 12.5f), 1.6f))
                        {
                            g.DrawPath(pen, page);
                        }
                        g.DrawLine(pen, 5.5f, 5.5f, 10.5f, 5.5f);
                        g.DrawLine(pen, 5.5f, 8.25f, 10.5f, 8.25f);
                        g.DrawLine(pen, 5.5f, 11f, 8.5f, 11f);
                        break;
                    case "folder":
                        g.DrawPolygon(pen, Points(1.75f, 3.25f, 6f, 3.25f, 7.5f, 4.9f, 14.25f, 4.9f, 14.25f, 12.75f, 1.75f, 12.75f));
                        break;
                    case "more":
                        g.FillEllipse(brush, 1.9f, 6.75f, 2.5f, 2.5f);
                        g.FillEllipse(brush, 6.75f, 6.75f, 2.5f, 2.5f);
                        g.FillEllipse(brush, 11.6f, 6.75f, 2.5f, 2.5f);
                        break;
                    case "check":
                        Poly(g, pen, 3f, 8.5f, 6.5f, 12f, 13f, 4.5f);
                        break;
                    case "box":
                        using (GraphicsPath sq = Rounded(new RectangleF(2.25f, 2.25f, 11.5f, 11.5f), 2.6f))
                        {
                            g.DrawPath(pen, sq);
                        }
                        break;
                    case "boxcheck":
                        using (GraphicsPath sq = Rounded(new RectangleF(1.5f, 1.5f, 13f, 13f), 3f))
                        using (Pen mark = new Pen(bg, 1.7f))
                        {
                            mark.StartCap = LineCap.Round;
                            mark.EndCap = LineCap.Round;
                            mark.LineJoin = LineJoin.Round;
                            g.FillPath(brush, sq);
                            Poly(g, mark, 4.6f, 8.2f, 7f, 10.6f, 11.4f, 5.6f);
                        }
                        break;
                    case "back":
                        g.DrawLine(pen, 13f, 8f, 3.5f, 8f);
                        Poly(g, pen, 7.5f, 4f, 3.5f, 8f, 7.5f, 12f);
                        break;
                    case "plain":
                        g.DrawLine(pen, 3.5f, 3f, 12.5f, 3f);
                        g.DrawLine(pen, 8f, 3f, 8f, 13f);
                        using (Pen thin = new Pen(color, 1.2f))
                        {
                            thin.StartCap = LineCap.Round;
                            thin.EndCap = LineCap.Round;
                            g.DrawLine(thin, 2.5f, 13.5f, 13.5f, 2.5f);
                        }
                        break;
                    case "image":
                        using (GraphicsPath frame = Rounded(new RectangleF(1.75f, 2.75f, 12.5f, 10.5f), 1.8f))
                        {
                            g.DrawPath(pen, frame);
                        }
                        g.DrawEllipse(pen, 4.4f, 5.2f, 2.2f, 2.2f);
                        Poly(g, pen, 2.2f, 12.2f, 6.5f, 8.2f, 9.4f, 10.9f, 11.3f, 9.2f, 13.8f, 11.6f);
                        break;
                    case "download":
                        g.DrawLine(pen, 8f, 2.5f, 8f, 10f);
                        Poly(g, pen, 4.5f, 6.75f, 8f, 10.25f, 11.5f, 6.75f);
                        g.DrawLine(pen, 3f, 13.25f, 13f, 13.25f);
                        break;
                    case "pause":
                        using (Pen bar = new Pen(color, 2f))
                        {
                            g.DrawLine(bar, 5.5f, 3.5f, 5.5f, 12.5f);
                            g.DrawLine(bar, 10.5f, 3.5f, 10.5f, 12.5f);
                        }
                        break;
                    case "wrap":
                        g.DrawLine(pen, 2.5f, 3.75f, 13.5f, 3.75f);
                        g.DrawLine(pen, 2.5f, 12.25f, 5f, 12.25f);
                        g.DrawLine(pen, 2.5f, 8f, 11f, 8f);
                        g.DrawArc(pen, 9f, 8f, 4.25f, 4.25f, 270, 180);
                        g.DrawLine(pen, 11.1f, 12.25f, 8f, 12.25f);
                        Poly(g, pen, 9.6f, 10.7f, 8f, 12.25f, 9.6f, 13.8f);
                        break;
                    case "link":
                        g.TranslateTransform(8f, 8f);
                        g.RotateTransform(-45f);
                        g.TranslateTransform(-8f, -8f);
                        using (GraphicsPath a = Rounded(new RectangleF(1.5f, 5.5f, 7.5f, 5f), 2.5f))
                        using (GraphicsPath b = Rounded(new RectangleF(7f, 5.5f, 7.5f, 5f), 2.5f))
                        {
                            g.DrawPath(pen, a);
                            g.DrawPath(pen, b);
                        }
                        break;
                    case "file":
                        g.DrawPolygon(pen, Points(3.5f, 1.75f, 9.5f, 1.75f, 12.5f, 4.75f, 12.5f, 14.25f, 3.5f, 14.25f));
                        Poly(g, pen, 9.5f, 1.75f, 9.5f, 4.75f, 12.5f, 4.75f);
                        break;
                    case "window":
                        using (GraphicsPath frame = Rounded(new RectangleF(1.75f, 2.5f, 12.5f, 11f), 1.8f))
                        {
                            g.DrawPath(pen, frame);
                        }
                        g.DrawLine(pen, 1.75f, 5.6f, 14.25f, 5.6f);
                        break;
                    case "grid":
                        foreach (PointF at in Points(2f, 2f, 8.75f, 2f, 2f, 8.75f, 8.75f, 8.75f))
                        {
                            using (GraphicsPath cell = Rounded(new RectangleF(at.X, at.Y, 5.25f, 5.25f), 1.3f))
                            {
                                g.DrawPath(pen, cell);
                            }
                        }
                        break;
                    case "monitor":
                        using (GraphicsPath screen = Rounded(new RectangleF(1.75f, 2.25f, 12.5f, 8.5f), 1.5f))
                        {
                            g.DrawPath(pen, screen);
                        }
                        g.DrawLine(pen, 8f, 10.75f, 8f, 13.25f);
                        g.DrawLine(pen, 5f, 13.5f, 11f, 13.5f);
                        break;
                    case "power":
                        g.DrawArc(pen, 2.5f, 3f, 11f, 11f, 300f, 300f);
                        g.DrawLine(pen, 8f, 1.75f, 8f, 7.5f);
                        break;
                    case "exit":
                        Poly(g, pen, 8.5f, 2.5f, 2.5f, 2.5f, 2.5f, 13.5f, 8.5f, 13.5f);
                        g.DrawLine(pen, 6.5f, 8f, 13.5f, 8f);
                        Poly(g, pen, 10.75f, 5.25f, 13.5f, 8f, 10.75f, 10.75f);
                        break;
                    case "text":
                        g.DrawLine(pen, 3f, 4f, 13f, 4f);
                        g.DrawLine(pen, 3f, 8f, 13f, 8f);
                        g.DrawLine(pen, 3f, 12f, 9f, 12f);
                        break;
                    case "undo":
                        Poly(g, pen, 5.5f, 2.75f, 2.5f, 5.75f, 5.5f, 8.75f);
                        g.DrawLine(pen, 2.75f, 5.75f, 9.5f, 5.75f);
                        g.DrawArc(pen, 6.25f, 5.75f, 7f, 7f, 270, 180);
                        g.DrawLine(pen, 9.75f, 12.75f, 6f, 12.75f);
                        break;
                }
            }
            g.Restore(state);
        }

        public static Bitmap IconBitmap(string name, int size, Color color, Color bg)
        {
            Bitmap bmp = new Bitmap(size, size);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Transparent);
                DrawIcon(g, name, new Rectangle(0, 0, size, size), color, bg);
            }
            return bmp;
        }

        /// <summary>Rounded corners and a dark caption where Windows supports them.</summary>
        public static void DarkWindow(IntPtr handle, bool round)
        {
            DarkWindow(handle, round, Color.Empty);
        }

        /// <summary>Rounded corners, dark caption, and optional border color where Windows supports them.</summary>
        public static void DarkWindow(IntPtr handle, bool round, Color borderColor)
        {
            try
            {
                int dark = 1;
                if (DwmSetWindowAttribute(handle, 20, ref dark, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(handle, 19, ref dark, sizeof(int));
                }
                if (round)
                {
                    int corners = 2; // DWMWCP_ROUND
                    DwmSetWindowAttribute(handle, 33, ref corners, sizeof(int));
                }
                if (!borderColor.IsEmpty)
                {
                    int colorRef = borderColor.R | (borderColor.G << 8) | (borderColor.B << 16); // DWMWA_BORDER_COLOR
                    DwmSetWindowAttribute(handle, 34, ref colorRef, sizeof(int));
                }
            }
            catch
            {
                // older Windows, or not Windows
            }
        }

        /// <summary>Dark scrollbars on text boxes and scrolling panels (Windows 10 1809 and later).</summary>
        public static void DarkScrollbars(Control control)
        {
            EventHandler apply = (s, e) =>
            {
                try
                {
                    SetWindowTheme(control.Handle, "DarkMode_Explorer", null);
                }
                catch
                {
                    // light scrollbars
                }
            };
            if (control.IsHandleCreated) apply(control, EventArgs.Empty);
            control.HandleCreated += apply;
        }

        /// <summary>Lets a borderless window be moved by dragging this control.</summary>
        public static void DragsWindow(Control handle, Form form)
        {
            handle.MouseDown += (s, e) =>
            {
                if (e.Button != MouseButtons.Left) return;
                try
                {
                    ReleaseCapture();
                    SendMessage(form.Handle, 0xA1, (IntPtr)2, IntPtr.Zero); // WM_NCLBUTTONDOWN, HTCAPTION
                }
                catch
                {
                    // not Windows
                }
            };
        }

        public static int TextWidth(string text, Font font)
        {
            if (string.IsNullOrEmpty(text)) return 0;
            return TextRenderer.MeasureText(text, font, new Size(int.MaxValue, int.MaxValue),
                TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine).Width;
        }

        // Key labels are placed by fixed font metrics, never by looking at drawn pixels:
        // the width is the typographic advance (no padding, no trailing space) and the
        // baseline comes from the font's design ascent and its capital height, so every
        // key, on any screen scale, puts its capitals in the exact middle.
        public const int KeyHeight = 20;
        public const int KeyPadding = 7;
        public const int KeyRadius = 5;
        private const float CapHeightRatio = 0.70f; // Segoe UI: capitals are 1434 of 2048 units

        private static readonly StringFormat KeyFormat = MakeKeyFormat();

        private static StringFormat MakeKeyFormat()
        {
            StringFormat format = (StringFormat)StringFormat.GenericTypographic.Clone();
            format.FormatFlags |= StringFormatFlags.NoWrap | StringFormatFlags.MeasureTrailingSpaces;
            format.Trimming = StringTrimming.None;
            return format;
        }

        /// <summary>Width of a label's letters, by the font's own advance widths.</summary>
        public static float KeyTextWidth(Graphics g, string text, Font font)
        {
            if (string.IsNullOrEmpty(text)) return 0;
            return g.MeasureString(text, font, PointF.Empty, KeyFormat).Width;
        }

        /// <summary>Width of a keycap around a label: the label plus a fixed margin on each side.</summary>
        public static int KeyWidth(Graphics g, string text, Font font)
        {
            int width = (int)Math.Ceiling(KeyTextWidth(g, text, font)) + 2 * S(KeyPadding);
            return Math.Max(S(KeyHeight), width);
        }

        /// <summary>The y where a label must be drawn for its capitals to sit centred in the box.</summary>
        private static float KeyTextTop(Graphics g, Font font, Rectangle box)
        {
            FontFamily family = font.FontFamily;
            float em = font.SizeInPoints * g.DpiY / 72f;
            float ascent = em * family.GetCellAscent(font.Style) / family.GetEmHeight(font.Style);
            float capHeight = em * CapHeightRatio;
            // Baseline on a whole pixel, so the letters stay sharp.
            float baseline = (float)Math.Round(box.Y + (box.Height + capHeight) / 2f);
            return baseline - ascent;
        }

        private static void DrawKeyText(Graphics g, string text, Font font, float x, float y, Color ink)
        {
            TextRenderingHint old = g.TextRenderingHint;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            using (SolidBrush brush = new SolidBrush(ink))
            {
                g.DrawString(text, font, brush, new PointF(x, y), KeyFormat);
            }
            g.TextRenderingHint = old;
        }

        /// <summary>A keycap with its label in the middle.</summary>
        public static void DrawKeycap(Graphics g, string text, Font font, Rectangle cap, Color fill, Color edge, Color ink)
        {
            if (fill.A > 0) FillRounded(g, fill, cap, S(KeyRadius));
            StrokeRounded(g, edge, cap, S(KeyRadius));
            DrawCentered(g, text, font, cap, ink);
        }

        /// <summary>A label centred in a box by the fixed metrics above.</summary>
        public static void DrawCentered(Graphics g, string text, Font font, Rectangle box, Color ink)
        {
            if (string.IsNullOrEmpty(text)) return;
            float x = (float)Math.Round(box.X + (box.Width - KeyTextWidth(g, text, font)) / 2f);
            DrawKeyText(g, text, font, x, KeyTextTop(g, font, box), ink);
        }

        /// <summary>A label from x, on the same baseline as a key drawn in the box.</summary>
        public static void DrawOnMiddleLine(Graphics g, string text, Font font, int x, Rectangle box, Color ink)
        {
            if (string.IsNullOrEmpty(text)) return;
            DrawKeyText(g, text, font, x, KeyTextTop(g, font, box), ink);
        }

        /// <summary>A label wrapped to a width, as tall as its lines.</summary>
        public static void FitLabel(Label label, int width)
        {
            label.AutoSize = false;
            int lines = 1;
            string line = string.Empty;
            foreach (string word in label.Text.Split(' '))
            {
                string next = line.Length == 0 ? word : line + " " + word;
                if (line.Length > 0 && TextWidth(next, label.Font) > width)
                {
                    lines++;
                    line = word;
                }
                else
                {
                    line = next;
                }
            }
            label.Size = new Size(width, lines * label.Font.Height + S(2));
        }

        public static Label MakeLabel(string text, Font font, Color color)
        {
            Label label = new Label();
            label.Text = text;
            label.Font = font;
            label.ForeColor = color;
            label.AutoSize = true;
            label.BackColor = Color.Transparent;
            label.UseMnemonic = false;
            return label;
        }
    }

    internal enum ButtonLook
    {
        Normal,
        Primary,
        Ghost,
        Chip,
        Danger
    }

    /// <summary>A flat, rounded button with a line icon, a label and an optional count.</summary>
    internal sealed class FlatButton : Control
    {
        private bool hover;
        private bool down;
        private string icon;
        private string badge;
        private ButtonLook look;
        private bool isChecked;
        private bool compact;

        public FlatButton(string text, string icon, ButtonLook look)
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Cursor = Cursors.Hand;
            Text = text;
            this.icon = icon;
            this.look = look;
            Font = ClipUi.UiFont;
            Height = ClipUi.S(32);
            FitWidth();
        }

        public string IconName
        {
            get { return icon; }
            set
            {
                icon = value;
                Invalidate();
            }
        }

        public string Badge
        {
            get { return badge; }
            set
            {
                badge = value;
                Invalidate();
            }
        }

        public ButtonLook Look
        {
            get { return look; }
            set
            {
                look = value;
                Invalidate();
            }
        }

        public bool Checked
        {
            get { return isChecked; }
            set
            {
                isChecked = value;
                Invalidate();
            }
        }

        /// <summary>Icon only, for narrow windows; the label stays as the tooltip.</summary>
        public bool Compact
        {
            get { return compact; }
            set
            {
                compact = value;
                Invalidate();
            }
        }

        private bool ShowsLabel
        {
            get { return !compact && !string.IsNullOrEmpty(Text); }
        }

        public int PreferredWidth(bool asCompact)
        {
            int pad = ClipUi.S(look == ButtonLook.Chip ? 13 : 11);
            int width = 0;
            bool label = !asCompact && !string.IsNullOrEmpty(Text);
            if (!string.IsNullOrEmpty(icon)) width += ClipUi.S(16);
            if (label)
            {
                if (width > 0) width += ClipUi.S(7);
                width += ClipUi.TextWidth(Text, Font);
            }
            if (!string.IsNullOrEmpty(badge))
            {
                if (width > 0) width += ClipUi.S(6);
                width += ClipUi.TextWidth(badge, ClipUi.SmallFont);
            }
            if (!label && string.IsNullOrEmpty(badge)) return Height;
            return width + pad * 2;
        }

        public void FitWidth()
        {
            Width = PreferredWidth(compact);
        }

        protected override void OnTextChanged(EventArgs e)
        {
            base.OnTextChanged(e);
            Invalidate();
        }

        protected override void OnEnabledChanged(EventArgs e)
        {
            base.OnEnabledChanged(e);
            Cursor = Enabled ? Cursors.Hand : Cursors.Default;
            Invalidate();
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            hover = true;
            Invalidate();
            base.OnMouseEnter(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            hover = false;
            down = false;
            Invalidate();
            base.OnMouseLeave(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left)
            {
                down = true;
                Invalidate();
            }
            base.OnMouseDown(e);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            down = false;
            Invalidate();
            base.OnMouseUp(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color parentBg = Parent != null ? Parent.BackColor : ClipUi.Bg;
            g.Clear(parentBg);
            Color fill = Color.Empty;
            Color border = Color.Empty;
            Color ink = ClipUi.Ink;
            Color badgeInk = ClipUi.Dim;
            bool live = Enabled;
            switch (look)
            {
                case ButtonLook.Primary:
                    fill = !live ? Color.FromArgb(52, 52, 58) : down ? Color.FromArgb(206, 206, 210) : hover ? Color.FromArgb(225, 225, 228) : Color.FromArgb(246, 246, 247);
                    ink = live ? Color.FromArgb(12, 12, 14) : ClipUi.Dim;
                    break;
                case ButtonLook.Normal:
                    fill = down ? Color.FromArgb(52, 52, 58) : hover ? ClipUi.Raised : ClipUi.Field;
                    border = Color.FromArgb(44, 44, 50);
                    if (!live) ink = ClipUi.Dim;
                    break;
                case ButtonLook.Ghost:
                    fill = !live ? Color.Empty : down ? Color.FromArgb(46, 46, 52) : hover ? ClipUi.Raised : Color.Empty;
                    ink = !live ? Color.FromArgb(80, 80, 88) : hover || isChecked ? ClipUi.Ink : ClipUi.Muted;
                    break;
                case ButtonLook.Chip:
                    if (isChecked)
                    {
                        fill = Color.FromArgb(236, 236, 238);
                        ink = Color.FromArgb(14, 14, 16);
                        badgeInk = Color.FromArgb(100, 100, 108);
                    }
                    else
                    {
                        fill = hover ? ClipUi.Raised : ClipUi.Field;
                        ink = hover ? ClipUi.Ink : Color.FromArgb(200, 200, 207);
                    }
                    break;
                case ButtonLook.Danger:
                    fill = down ? Color.FromArgb(112, 34, 36) : hover ? Color.FromArgb(92, 30, 32) : Color.FromArgb(60, 24, 26);
                    ink = Color.FromArgb(252, 170, 170);
                    break;
            }

            Rectangle r = new Rectangle(0, 0, Width, Height);
            int radius = look == ButtonLook.Chip ? Height / 2 : ClipUi.S(9);
            if (!fill.IsEmpty) ClipUi.FillRounded(g, fill, r, radius);
            if (!border.IsEmpty) ClipUi.StrokeRounded(g, border, r, radius);

            int iconSize = ClipUi.S(16);
            bool hasIcon = !string.IsNullOrEmpty(icon);
            bool label = ShowsLabel;
            int labelW = label ? ClipUi.TextWidth(Text, Font) : 0;
            int badgeW = string.IsNullOrEmpty(badge) ? 0 : ClipUi.TextWidth(badge, ClipUi.SmallFont);
            int total = (hasIcon ? iconSize : 0) + (label ? (hasIcon ? ClipUi.S(7) : 0) + labelW : 0) +
                        (badgeW > 0 ? ((hasIcon || label) ? ClipUi.S(6) : 0) + badgeW : 0);
            int x = (Width - total) / 2;
            if (hasIcon)
            {
                ClipUi.DrawIcon(g, icon, new RectangleF(x, (Height - iconSize) / 2f, iconSize, iconSize), ink, fill.IsEmpty ? parentBg : fill);
                x += iconSize + ClipUi.S(7);
            }
            TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
            if (label)
            {
                TextRenderer.DrawText(g, Text, Font, new Rectangle(x, 0, labelW + 2, Height), ink, flags);
                x += labelW + ClipUi.S(6);
            }
            if (badgeW > 0)
            {
                if (!hasIcon && !label) x = (Width - badgeW) / 2;
                TextRenderer.DrawText(g, badge, ClipUi.SmallFont, new Rectangle(x, 0, badgeW + 2, Height), badgeInk, flags);
            }
        }
    }

    /// <summary>A panel with rounded corners (the search field, cards).</summary>
    internal sealed class RoundPanel : Panel
    {
        public Color Fill = ClipUi.Field;
        public Color Border = ClipUi.Line;
        public int Radius = ClipUi.S(12);

        public RoundPanel()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = ClipUi.Field;
        }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            e.Graphics.Clear(Parent != null ? Parent.BackColor : ClipUi.Bg);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Rectangle r = new Rectangle(0, 0, Width, Height);
            ClipUi.FillRounded(e.Graphics, Fill, r, Radius);
            if (!Border.IsEmpty) ClipUi.StrokeRounded(e.Graphics, Border, r, Radius);
            base.OnPaint(e);
        }
    }

    /// <summary>A thin bar showing how much of a budget is used.</summary>
    internal sealed class UsageBar : Control
    {
        private double value;

        public UsageBar()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Height = ClipUi.S(6);
        }

        public double Value
        {
            get { return value; }
            set
            {
                this.value = Math.Max(0, Math.Min(1, value));
                Invalidate();
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.Clear(Parent != null ? Parent.BackColor : ClipUi.Bg);
            Rectangle r = new Rectangle(0, 0, Width, Height);
            ClipUi.FillRounded(e.Graphics, ClipUi.Raised, r, Height / 2);
            int w = (int)(Width * value);
            if (w > 0)
            {
                Color c = value > 0.9 ? Color.FromArgb(251, 146, 60) : ClipUi.Accent;
                ClipUi.FillRounded(e.Graphics, c, new Rectangle(0, 0, Math.Max(w, Height), Height), Height / 2);
            }
        }
    }

    internal delegate void RowPainter(Graphics g, int index, Rectangle bounds, bool selected, bool hover);

    /// <summary>
    /// The list of copies: only the rows on screen are drawn, so thousands of items scroll
    /// smoothly, with a thin scrollbar drawn to match.
    /// </summary>
    internal sealed class ClipListView : Control
    {
        private int count;
        private int selected = -1;
        private int hover = -1;
        private int scroll;
        private int rowHeight = 60;
        private bool dragging;
        private int dragStart;
        private int dragScroll;
        private int downIndex = -1;
        private bool thumbHover;
        private bool frozen;
        private Point mouse = new Point(-1, -1);

        public RowPainter PaintRow;
        public event EventHandler SelectionChanged;
        public event EventHandler HoverChanged;
        public event MouseEventHandler RowClick;
        public string EmptyTitle = string.Empty;
        public string EmptyText = string.Empty;

        public ClipListView()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            BackColor = ClipUi.Bg;
        }

        public int RowHeight
        {
            get { return rowHeight; }
            set
            {
                rowHeight = Math.Max(10, value);
                Invalidate();
            }
        }

        public int Count
        {
            get { return count; }
            set
            {
                count = Math.Max(0, value);
                if (selected >= count) selected = count - 1;
                if (hover >= count) hover = -1;
                ClampScroll();
                Invalidate();
            }
        }

        public int SelectedIndex
        {
            get { return selected; }
            set
            {
                int v = Math.Max(-1, Math.Min(count - 1, value));
                if (v == selected) return;
                selected = v;
                EnsureVisible(v);
                Invalidate();
                EventHandler handler = SelectionChanged;
                if (handler != null) handler(this, EventArgs.Empty);
            }
        }

        public int HoverIndex
        {
            get { return frozen ? -1 : hover; }
        }

        public Point MousePoint
        {
            get { return mouse; }
        }

        /// <summary>While an item is edited the list keeps still: no hover, no clicks.</summary>
        public bool Frozen
        {
            get { return frozen; }
            set
            {
                frozen = value;
                Invalidate();
            }
        }

        public int VisibleRows
        {
            get { return Math.Max(1, ClientSize.Height / rowHeight); }
        }

        private int ContentHeight
        {
            get { return count * rowHeight; }
        }

        private int MaxScroll
        {
            get { return Math.Max(0, ContentHeight - ClientSize.Height); }
        }

        private int Gutter
        {
            get { return ClipUi.S(8); }
        }

        private void ClampScroll()
        {
            scroll = Math.Max(0, Math.Min(MaxScroll, scroll));
        }

        public void EnsureVisible(int i)
        {
            if (i < 0) return;
            int top = i * rowHeight;
            if (top < scroll) scroll = top;
            else if (top + rowHeight > scroll + ClientSize.Height) scroll = top + rowHeight - ClientSize.Height;
            ClampScroll();
            Invalidate();
        }

        public void ScrollToTop()
        {
            scroll = 0;
            Invalidate();
        }

        public Rectangle RowBounds(int i)
        {
            return new Rectangle(0, i * rowHeight - scroll, ClientSize.Width - Gutter, rowHeight);
        }

        public int IndexAt(Point p)
        {
            if (p.Y < 0 || p.X < 0 || p.X >= ClientSize.Width - Gutter || p.Y >= ClientSize.Height) return -1;
            int i = (p.Y + scroll) / rowHeight;
            return i >= 0 && i < count ? i : -1;
        }

        private Rectangle TrackRect()
        {
            return new Rectangle(ClientSize.Width - ClipUi.S(14), 0, ClipUi.S(14), ClientSize.Height);
        }

        private Rectangle ThumbRect()
        {
            if (MaxScroll <= 0) return Rectangle.Empty;
            int h = ClientSize.Height;
            int th = Math.Max(ClipUi.S(36), (int)((long)h * h / Math.Max(1, ContentHeight)));
            int ty = (int)((long)(h - th) * scroll / MaxScroll);
            int w = thumbHover || dragging ? ClipUi.S(7) : ClipUi.S(4);
            return new Rectangle(ClientSize.Width - w - ClipUi.S(3), ty + ClipUi.S(2), w, th - ClipUi.S(4));
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(BackColor);
            if (count == 0)
            {
                int iconSize = ClipUi.S(28);
                int top = ClientSize.Height / 2 - ClipUi.S(54);
                ClipUi.DrawIcon(g, "paste", new RectangleF((ClientSize.Width - iconSize) / 2f, top, iconSize, iconSize), ClipUi.Dim, BackColor);
                Rectangle t = new Rectangle(ClipUi.S(24), top + iconSize + ClipUi.S(14), ClientSize.Width - ClipUi.S(48), ClipUi.S(24));
                TextRenderer.DrawText(g, EmptyTitle, ClipUi.SectionFont, t, ClipUi.Ink,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis);
                Rectangle d = new Rectangle(ClipUi.S(32), t.Bottom + ClipUi.S(4), ClientSize.Width - ClipUi.S(64), ClipUi.S(60));
                TextRenderer.DrawText(g, EmptyText, ClipUi.UiFont, d, ClipUi.Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
                return;
            }
            if (PaintRow != null)
            {
                int first = scroll / rowHeight;
                for (int i = first; i < count && i * rowHeight - scroll < ClientSize.Height; i++)
                {
                    PaintRow(g, i, RowBounds(i), i == selected, !frozen && i == hover);
                }
            }
            Rectangle thumb = ThumbRect();
            if (!thumb.IsEmpty)
            {
                Color c = dragging ? Color.FromArgb(120, 120, 128) : thumbHover ? Color.FromArgb(92, 92, 100) : Color.FromArgb(58, 58, 64);
                ClipUi.FillRounded(g, c, thumb, thumb.Width / 2);
            }
        }

        private void UpdateHover()
        {
            int i = frozen || thumbHover || dragging ? -1 : IndexAt(mouse);
            if (i != hover)
            {
                hover = i;
                EventHandler handler = HoverChanged;
                if (handler != null) handler(this, EventArgs.Empty);
            }
            Invalidate();
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            base.OnMouseWheel(e);
            scroll -= e.Delta * rowHeight / 120;
            ClampScroll();
            UpdateHover();
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            mouse = e.Location;
            if (dragging)
            {
                Rectangle thumb = ThumbRect();
                int room = Math.Max(1, ClientSize.Height - thumb.Height - ClipUi.S(4));
                scroll = dragScroll + (int)((long)(e.Y - dragStart) * MaxScroll / room);
                ClampScroll();
                Invalidate();
                return;
            }
            thumbHover = MaxScroll > 0 && TrackRect().Contains(e.Location);
            UpdateHover();
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            mouse = new Point(-1, -1);
            thumbHover = false;
            UpdateHover();
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left && MaxScroll > 0 && TrackRect().Contains(e.Location))
            {
                Rectangle thumb = ThumbRect();
                if (e.Y < thumb.Top || e.Y > thumb.Bottom)
                {
                    // A click on the track jumps there.
                    int room = Math.Max(1, ClientSize.Height - thumb.Height);
                    scroll = (int)((long)(e.Y - thumb.Height / 2) * MaxScroll / room);
                    ClampScroll();
                }
                dragging = true;
                dragStart = e.Y;
                dragScroll = scroll;
                Invalidate();
                return;
            }
            downIndex = frozen ? -1 : IndexAt(e.Location);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (dragging)
            {
                dragging = false;
                Invalidate();
                return;
            }
            int i = frozen ? -1 : IndexAt(e.Location);
            if (i >= 0 && i == downIndex && RowClick != null) RowClick(this, e);
            downIndex = -1;
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            ClampScroll();
        }
    }

    /// <summary>The bottom bar: keyboard hints, or a short message with an optional action.</summary>
    internal sealed class HintBar : Control
    {
        private readonly List<string[]> hints = new List<string[]>();
        private readonly System.Windows.Forms.Timer timer;
        private string toast;
        private bool toastError;
        private string actionText;
        private Action action;
        private Rectangle actionRect;
        private string rightText;

        public HintBar()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            BackColor = ClipUi.Bg;
            Height = ClipUi.S(36);
            timer = new System.Windows.Forms.Timer();
            timer.Tick += (s, e) => ClearToast();
        }

        public void SetHints(params string[] pairs)
        {
            hints.Clear();
            for (int i = 0; i + 1 < pairs.Length; i += 2) hints.Add(new[] { pairs[i], pairs[i + 1] });
            Invalidate();
        }

        public string RightText
        {
            get { return rightText; }
            set
            {
                rightText = value;
                Invalidate();
            }
        }

        public void Toast(string text)
        {
            Toast(text, false, null, null, 3500);
        }

        public void Error(string text)
        {
            Toast(text, true, null, null, 5000);
        }

        public void Toast(string text, bool error, string actionLabel, Action callback, int ms)
        {
            toast = text;
            toastError = error;
            actionText = actionLabel;
            action = callback;
            timer.Stop();
            timer.Interval = Math.Max(800, ms);
            timer.Start();
            Invalidate();
        }

        public void ClearToast()
        {
            timer.Stop();
            toast = null;
            action = null;
            actionText = null;
            actionRect = Rectangle.Empty;
            Cursor = Cursors.Default;
            Invalidate();
        }

        public bool HasToast
        {
            get { return toast != null; }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(BackColor);
            using (Pen pen = new Pen(ClipUi.Line))
            {
                g.DrawLine(pen, 0, 0, Width, 0);
            }
            int x = ClipUi.S(18);
            int right = Width - ClipUi.S(18);
            TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
            if (!string.IsNullOrEmpty(rightText) && toast == null)
            {
                int w = ClipUi.TextWidth(rightText, ClipUi.SmallFont);
                TextRenderer.DrawText(g, rightText, ClipUi.SmallFont, new Rectangle(right - w, 0, w + 2, Height), ClipUi.Dim, flags);
                right -= w + ClipUi.S(20);
            }
            if (toast != null)
            {
                int dot = ClipUi.S(7);
                ClipUi.FillRounded(g, toastError ? ClipUi.Danger : ClipUi.Accent, new Rectangle(x, (Height - dot) / 2, dot, dot), dot / 2);
                x += dot + ClipUi.S(10);
                actionRect = Rectangle.Empty;
                if (!string.IsNullOrEmpty(actionText))
                {
                    int aw = ClipUi.TextWidth(actionText, ClipUi.StrongFont) + ClipUi.S(20);
                    actionRect = new Rectangle(right - aw, (Height - ClipUi.S(24)) / 2, aw, ClipUi.S(24));
                    ClipUi.FillRounded(g, ClipUi.Raised, actionRect, ClipUi.S(6));
                    ClipUi.DrawCentered(g, actionText, ClipUi.StrongFont, actionRect, ClipUi.Ink);
                    right = actionRect.Left - ClipUi.S(12);
                }
                TextRenderer.DrawText(g, ClipActions.Ellipsize(toast, ClipUi.UiFont, Math.Max(0, right - x)), ClipUi.UiFont, new Rectangle(x, 0, Math.Max(0, right - x), Height),
                    toastError ? Color.FromArgb(252, 190, 190) : ClipUi.Ink, flags | TextFormatFlags.EndEllipsis);
                return;
            }
            int capH = ClipUi.S(ClipUi.KeyHeight);
            foreach (string[] hint in hints)
            {
                int kw = ClipUi.KeyWidth(g, hint[0], ClipUi.SmallFont);
                int lw = (int)Math.Ceiling(ClipUi.KeyTextWidth(g, hint[1], ClipUi.SmallFont));
                if (x + kw + ClipUi.S(6) + lw > right) break;
                Rectangle cap = new Rectangle(x, (Height - capH) / 2, kw, capH);
                ClipUi.DrawKeycap(g, hint[0], ClipUi.SmallFont, cap, ClipUi.Field, Color.FromArgb(50, 50, 57), ClipUi.Ink);
                x = cap.Right + ClipUi.S(7);
                ClipUi.DrawOnMiddleLine(g, hint[1], ClipUi.SmallFont, x, cap, ClipUi.Muted);
                x += lw + ClipUi.S(16);
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            Cursor = toast != null && actionRect.Contains(e.Location) ? Cursors.Hand : Cursors.Default;
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (toast != null && action != null && actionRect.Contains(e.Location))
            {
                Action run = action;
                ClearToast();
                run();
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }
    }

    internal sealed class DarkMenuColors : ProfessionalColorTable
    {
        public static readonly Color Back = Color.FromArgb(24, 24, 27);
        public static readonly Color Pick = Color.FromArgb(39, 39, 44);
        public static readonly Color Edge = Color.FromArgb(46, 46, 52);

        public override Color ToolStripDropDownBackground { get { return Back; } }
        public override Color ImageMarginGradientBegin { get { return Back; } }
        public override Color ImageMarginGradientMiddle { get { return Back; } }
        public override Color ImageMarginGradientEnd { get { return Back; } }
        public override Color MenuBorder { get { return Edge; } }
        public override Color MenuItemBorder { get { return Pick; } }
        public override Color MenuItemSelected { get { return Pick; } }
        public override Color MenuItemSelectedGradientBegin { get { return Pick; } }
        public override Color MenuItemSelectedGradientEnd { get { return Pick; } }
        public override Color MenuItemPressedGradientBegin { get { return Pick; } }
        public override Color MenuItemPressedGradientEnd { get { return Pick; } }
        public override Color SeparatorDark { get { return Edge; } }
        public override Color SeparatorLight { get { return Back; } }
    }

    /// <summary>
    /// Menus in pore.'s dark theme: rounded highlight, icon tiles, right-aligned shortcut keycaps,
    /// switches for on/off items (Tag "toggle") and red text for destructive ones (Tag "danger").
    /// </summary>
    internal sealed class DarkMenuRenderer : ToolStripProfessionalRenderer
    {
        internal const int PadOuter = 6;
        internal const int PadX = 12;
        internal const int IconTileSize = 24;
        internal const int IconGlyphSize = 14;
        internal const int IconTextGap = 10;
        internal const int TextLeft = PadX + IconTileSize + IconTextGap; // 46
        internal const int LabelRightGap = 18;
        internal const int ToggleWidth = 34;
        internal const int ToggleHeight = 18;
        internal const int KeyGap = 4;
        internal const int RowHeight = 32;
        internal const int HeaderHeight = 54;
        internal const int HeaderLogoSize = 32;
        internal const int SectionHeight = 26;
        internal const int SeparatorHeight = 9;
        internal const int MinMenuInnerWidth = 316;

        public DarkMenuRenderer() : base(new DarkMenuColors())
        {
            RoundedEdges = false;
        }

        internal static int VisibleWidth(ToolStripItem item, ToolStrip owner)
        {
            int w = item != null ? item.Width : 0;
            if (owner != null && item != null)
            {
                int avail = owner.ClientRectangle.Width - item.Bounds.Left - 1;
                if (avail > 0 && avail < w) w = avail;
            }
            return Math.Max(0, w);
        }

        internal static int MeasureShortcutWidth(Graphics g, string keys)
        {
            if (g == null || string.IsNullOrEmpty(keys)) return 0;
            string[] parts = keys.Split('+');
            int total = 0;
            int count = 0;
            int gap = ClipUi.S(KeyGap);
            for (int i = 0; i < parts.Length; i++)
            {
                string key = parts[i].Trim();
                if (key.Length == 0) continue;
                if (count > 0) total += gap;
                total += ClipUi.KeyWidth(g, key, ClipUi.SmallFont);
                count++;
            }
            return total;
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            // Drawn in OnRenderMenuItemBackground so label, icon, keycaps and switch share one layout pass.
        }

        protected override void OnRenderItemImage(ToolStripItemImageRenderEventArgs e)
        {
            // Drawn in OnRenderMenuItemBackground.
        }

        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e)
        {
            // Switches draw their own state in OnRenderMenuItemBackground; other items show no check box.
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            Graphics g = e.Graphics;
            int width = VisibleWidth(e.Item, e.ToolStrip);
            int height = e.Item.Height;
            int padOuter = ClipUi.S(PadOuter);
            int padX = ClipUi.S(PadX);
            bool danger = "danger".Equals(e.Item.Tag);
            bool lit = e.Item.Selected && e.Item.Enabled;

            // 1. Hover highlight pill.
            if (lit)
            {
                Rectangle pill = new Rectangle(padOuter, 1, Math.Max(0, width - padOuter * 2), Math.Max(0, height - 2));
                Color pick = danger ? Color.FromArgb(56, 26, 29) : DarkMenuColors.Pick;
                ClipUi.FillRounded(g, pick, pill, ClipUi.S(7));
            }

            // 2. Icon tile and glyph.
            int tileSize = ClipUi.S(IconTileSize);
            Rectangle tile = new Rectangle(padX, (height - tileSize) / 2, tileSize, tileSize);
            Color tileFill = danger ? (lit ? Color.FromArgb(96, 34, 38) : Color.FromArgb(54, 27, 30))
                : lit ? Color.FromArgb(60, 60, 68) : Color.FromArgb(38, 38, 43);
            ClipUi.FillRounded(g, tileFill, tile, ClipUi.S(6));
            int glyphSize = ClipUi.S(IconGlyphSize);
            if (!string.IsNullOrEmpty(e.Item.Name))
            {
                Color iconInk = !e.Item.Enabled ? Color.FromArgb(96, 96, 104)
                    : danger ? Color.FromArgb(252, 165, 165)
                    : lit ? ClipUi.Ink : Color.FromArgb(196, 196, 204);
                ClipUi.DrawIconCentred(g, e.Item.Name, tile, glyphSize, iconInk, tileFill);
            }
            else if (e.Item.Image != null)
            {
                Rectangle imgRect = new Rectangle(tile.X + (tile.Width - glyphSize) / 2, tile.Y + (tile.Height - glyphSize) / 2, glyphSize, glyphSize);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(e.Item.Image, imgRect);
            }

            // 3. Trailing toggle switch or shortcut keycaps, reserving room so label never overlaps.
            ToolStripMenuItem mi = e.Item as ToolStripMenuItem;
            int textRightLimit = width - padX;
            if (mi != null && "toggle".Equals(mi.Tag))
            {
                int sw = ClipUi.S(ToggleWidth);
                int sh = ClipUi.S(ToggleHeight);
                Rectangle track = new Rectangle(width - padX - sw, (height - sh) / 2, sw, sh);
                bool on = mi.Checked;
                if (on)
                {
                    Color trackColor = mi.Enabled ? ClipUi.Accent : Color.FromArgb(62, 88, 120);
                    ClipUi.FillRounded(g, trackColor, track, sh / 2);
                }
                else
                {
                    ClipUi.FillRounded(g, Color.FromArgb(44, 44, 52), track, sh / 2);
                    ClipUi.StrokeRounded(g, Color.FromArgb(72, 72, 82), track, sh / 2);
                }
                int inset = ClipUi.S(3);
                int knobSize = Math.Max(4, sh - inset * 2);
                int kx = on ? track.Right - inset - knobSize : track.X + inset;
                Color knobColor = !mi.Enabled ? ClipUi.Dim : on ? Color.White : Color.FromArgb(186, 186, 196);
                SmoothingMode oldSmooth = g.SmoothingMode;
                PixelOffsetMode oldPixel = g.PixelOffsetMode;
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                using (SolidBrush knobBrush = new SolidBrush(knobColor))
                {
                    g.FillEllipse(knobBrush, kx, track.Y + inset, knobSize, knobSize);
                }
                g.PixelOffsetMode = oldPixel;
                g.SmoothingMode = oldSmooth;
                textRightLimit = track.Left - ClipUi.S(12);
            }
            else if (mi != null && mi.ShowShortcutKeys && !string.IsNullOrEmpty(mi.ShortcutKeyDisplayString))
            {
                string[] keys = mi.ShortcutKeyDisplayString.Split('+');
                int right = width - padX;
                int kh = ClipUi.S(ClipUi.KeyHeight);
                int kgap = ClipUi.S(KeyGap);
                bool drewKey = false;
                Color keyFill = lit ? Color.FromArgb(48, 48, 56) : Color.FromArgb(34, 34, 39);
                Color keyEdge = lit ? Color.FromArgb(72, 72, 82) : Color.FromArgb(54, 54, 61);
                Color keyInk = !mi.Enabled ? ClipUi.Dim : lit ? ClipUi.Ink : ClipUi.Muted;
                for (int i = keys.Length - 1; i >= 0; i--)
                {
                    string key = keys[i].Trim();
                    if (key.Length == 0) continue;
                    int kw = ClipUi.KeyWidth(g, key, ClipUi.SmallFont);
                    Rectangle cap = new Rectangle(right - kw, (height - kh) / 2, kw, kh);
                    ClipUi.DrawKeycap(g, key, ClipUi.SmallFont, cap, keyFill, keyEdge, keyInk);
                    right = cap.Left - kgap;
                    drewKey = true;
                }
                if (drewKey)
                {
                    textRightLimit = right + kgap - ClipUi.S(12);
                }
            }

            // 4. Item label text.
            int textX = ClipUi.S(TextLeft);
            Rectangle textRect = new Rectangle(textX, 0, Math.Max(0, textRightLimit - textX), height);
            Color textColor = !e.Item.Enabled ? Color.FromArgb(96, 96, 104)
                : danger ? Color.FromArgb(252, 165, 165)
                : ClipUi.Ink;
            Font textFont = e.Item.Font ?? (e.ToolStrip != null ? e.ToolStrip.Font : ClipUi.UiFont);
            TextFormatFlags flags = TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix |
                                    TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis;
            TextRenderer.DrawText(g, e.Item.Text, textFont, textRect, textColor, flags);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            int width = VisibleWidth(e.Item, e.ToolStrip);
            int padX = ClipUi.S(PadX);
            if (width - padX <= padX) return;
            int y = e.Item.Height / 2;
            using (Pen pen = new Pen(DarkMenuColors.Edge))
            {
                e.Graphics.DrawLine(pen, padX, y, width - padX, y);
            }
        }

        protected override void OnRenderImageMargin(ToolStripRenderEventArgs e)
        {
            using (SolidBrush b = new SolidBrush(DarkMenuColors.Back))
            {
                e.Graphics.FillRectangle(b, e.AffectedBounds);
            }
        }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            using (SolidBrush b = new SolidBrush(DarkMenuColors.Back))
            {
                e.Graphics.FillRectangle(b, e.AffectedBounds);
            }
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            using (Pen pen = new Pen(DarkMenuColors.Edge))
            {
                e.Graphics.DrawRectangle(pen, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1);
            }
        }

        protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e)
        {
            e.ArrowColor = ClipUi.Muted;
            base.OnRenderArrow(e);
        }
    }

    /// <summary>The top of the tray menu: the app's icon and name, and a status line.</summary>
    internal sealed class MenuHeader : ToolStripItem
    {
        private Image logo;
        private string status = string.Empty;
        private bool paused;
        private bool hovered;

        public MenuHeader(Icon icon)
        {
            try
            {
                if (icon != null)
                {
                    using (Icon sized = new Icon(icon, ClipUi.S(32), ClipUi.S(32)))
                    {
                        logo = sized.ToBitmap();
                    }
                }
            }
            catch
            {
                logo = null;
            }
        }

        public string Status
        {
            get { return status; }
            set
            {
                status = value ?? string.Empty;
                Invalidate();
            }
        }

        /// <summary>Amber dot while the clipboard history is paused, green while it records.</summary>
        public bool Paused
        {
            get { return paused; }
            set
            {
                paused = value;
                Invalidate();
            }
        }

        public void ResetHover()
        {
            if (hovered)
            {
                hovered = false;
                Invalidate();
            }
        }

        public override bool CanSelect
        {
            get { return false; }
        }

        public int MeasureMinWidth()
        {
            int padX = ClipUi.S(DarkMenuRenderer.PadX);
            int logoSize = ClipUi.S(DarkMenuRenderer.HeaderLogoSize);
            int titleW = ClipUi.TextWidth("pore.", ClipUi.BrandFont);
            int statusW = string.IsNullOrEmpty(status) ? 0 : ClipUi.S(7) + ClipUi.S(6) + ClipUi.TextWidth(status, ClipUi.SmallFont);
            return padX + logoSize + ClipUi.S(10) + Math.Max(titleW, statusW) + padX;
        }

        public override Size GetPreferredSize(Size constrainingSize)
        {
            int w = (Owner != null && Owner.DisplayRectangle.Width > 0)
                ? Owner.DisplayRectangle.Width
                : ClipUi.S(DarkMenuRenderer.MinMenuInnerWidth);
            return new Size(w, ClipUi.S(DarkMenuRenderer.HeaderHeight));
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            if (!hovered)
            {
                hovered = true;
                Invalidate();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (hovered)
            {
                hovered = false;
                Invalidate();
            }
        }

        protected override void OnClick(EventArgs e)
        {
            hovered = false;
            Invalidate();
            ToolStripDropDown dropDown = Owner as ToolStripDropDown;
            if (dropDown != null)
            {
                dropDown.Close(ToolStripDropDownCloseReason.ItemClicked);
            }
            base.OnClick(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            int width = DarkMenuRenderer.VisibleWidth(this, Owner);
            int padOuter = ClipUi.S(DarkMenuRenderer.PadOuter);
            int padX = ClipUi.S(DarkMenuRenderer.PadX);

            if (hovered)
            {
                Rectangle pill = new Rectangle(padOuter, ClipUi.S(2), Math.Max(0, width - padOuter * 2), Math.Max(0, Height - ClipUi.S(6)));
                ClipUi.FillRounded(g, Color.FromArgb(32, 32, 37), pill, ClipUi.S(7));
            }

            int size = ClipUi.S(DarkMenuRenderer.HeaderLogoSize);
            int top = (Height - 1 - size) / 2;
            Rectangle badge = new Rectangle(padX, top, size, size);
            ClipUi.FillRounded(g, Color.FromArgb(38, 38, 43), badge, ClipUi.S(8));
            ClipUi.StrokeRounded(g, Color.FromArgb(52, 52, 60), badge, ClipUi.S(8));
            if (logo != null)
            {
                int inner = ClipUi.S(22);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(logo, new Rectangle(padX + (size - inner) / 2, top + (size - inner) / 2, inner, inner));
            }

            int tx = padX + size + ClipUi.S(10);
            TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
            int titleH = ClipUi.BrandFont.Height;
            int statusH = ClipUi.SmallFont.Height;
            int y = (Height - 1 - titleH - statusH) / 2;
            TextRenderer.DrawText(g, "pore.", ClipUi.BrandFont, new Rectangle(tx, y, Math.Max(0, width - tx - padX), titleH), ClipUi.Ink, flags);

            int dot = ClipUi.S(7);
            Color dotColor = paused ? Color.FromArgb(251, 191, 36) : Color.FromArgb(74, 222, 128);
            SmoothingMode oldSmooth = g.SmoothingMode;
            PixelOffsetMode oldPixel = g.PixelOffsetMode;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            using (SolidBrush dotBrush = new SolidBrush(dotColor))
            {
                g.FillEllipse(dotBrush, tx, y + titleH + (statusH - dot) / 2f, dot, dot);
            }
            g.PixelOffsetMode = oldPixel;
            g.SmoothingMode = oldSmooth;

            int sx = tx + dot + ClipUi.S(6);
            TextRenderer.DrawText(g, status, ClipUi.SmallFont, new Rectangle(sx, y + titleH, Math.Max(0, width - sx - padX), statusH), ClipUi.Muted, flags);

            if (width - padX > padX)
            {
                using (Pen pen = new Pen(DarkMenuColors.Edge))
                {
                    g.DrawLine(pen, padX, Height - 1, width - padX, Height - 1);
                }
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && logo != null)
            {
                logo.Dispose();
                logo = null;
            }
            base.Dispose(disposing);
        }
    }

    /// <summary>A small label over a group of menu items.</summary>
    internal sealed class MenuSection : ToolStripItem
    {
        public MenuSection(string text)
        {
            Text = text;
        }

        public override bool CanSelect
        {
            get { return false; }
        }

        public override Size GetPreferredSize(Size constrainingSize)
        {
            int w = (Owner != null && Owner.DisplayRectangle.Width > 0)
                ? Owner.DisplayRectangle.Width
                : ClipUi.S(DarkMenuRenderer.MinMenuInnerWidth);
            return new Size(w, ClipUi.S(DarkMenuRenderer.SectionHeight));
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            int width = DarkMenuRenderer.VisibleWidth(this, Owner);
            int padX = ClipUi.S(DarkMenuRenderer.PadX);
            TextRenderer.DrawText(e.Graphics, Text.ToUpperInvariant(), ClipUi.LabelFont,
                new Rectangle(padX, 0, Math.Max(0, width - padX * 2), Math.Max(0, Height - ClipUi.S(4))),
                Color.FromArgb(128, 128, 138),
                TextFormatFlags.Bottom | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis);
        }
    }

    /// <summary>Context menu that measures actual keycaps, toggles and header width before opening.</summary>
    internal sealed class PoreContextMenu : ContextMenuStrip
    {
        public PoreContextMenu()
        {
            Renderer = new DarkMenuRenderer();
            Font = ClipUi.UiFont;
            BackColor = DarkMenuColors.Back;
            ForeColor = ClipUi.Ink;
            ShowImageMargin = false;
            ShowCheckMargin = false;
            AutoSize = false;
            DropShadowEnabled = true;
            Padding = new Padding(1, ClipUi.S(6), 1, ClipUi.S(6));
            HandleCreated += (s, e) => ClipUi.DarkWindow(Handle, true, DarkMenuColors.Edge);
        }

        protected override void OnOpening(CancelEventArgs e)
        {
            base.OnOpening(e);
            if (!e.Cancel)
            {
                ApplyLayout();
            }
        }

        public void ApplyLayout()
        {
            int padX = ClipUi.S(DarkMenuRenderer.PadX);
            int textLeft = ClipUi.S(DarkMenuRenderer.TextLeft);
            int labelRightGap = ClipUi.S(DarkMenuRenderer.LabelRightGap);
            int toggleWidth = ClipUi.S(DarkMenuRenderer.ToggleWidth);
            int rowHeight = ClipUi.S(DarkMenuRenderer.RowHeight);
            int headerHeight = ClipUi.S(DarkMenuRenderer.HeaderHeight);
            int sectionHeight = ClipUi.S(DarkMenuRenderer.SectionHeight);
            int sepHeight = ClipUi.S(DarkMenuRenderer.SeparatorHeight);
            int maxNeeded = ClipUi.S(DarkMenuRenderer.MinMenuInnerWidth);

            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
            {
                foreach (ToolStripItem item in Items)
                {
                    if (!item.Available) continue;
                    MenuHeader header = item as MenuHeader;
                    if (header != null)
                    {
                        int hw = header.MeasureMinWidth();
                        if (hw > maxNeeded) maxNeeded = hw;
                        continue;
                    }
                    MenuSection section = item as MenuSection;
                    if (section != null)
                    {
                        int sw = padX + ClipUi.TextWidth(section.Text.ToUpperInvariant(), ClipUi.LabelFont) + padX;
                        if (sw > maxNeeded) maxNeeded = sw;
                        continue;
                    }
                    ToolStripMenuItem mi = item as ToolStripMenuItem;
                    if (mi != null)
                    {
                        Font f = mi.Font ?? Font ?? ClipUi.UiFont;
                        int labelW = ClipUi.TextWidth(mi.Text, f);
                        int trailingW = 0;
                        if ("toggle".Equals(mi.Tag))
                        {
                            trailingW = labelRightGap + toggleWidth;
                        }
                        else if (mi.ShowShortcutKeys && !string.IsNullOrEmpty(mi.ShortcutKeyDisplayString))
                        {
                            int kw = DarkMenuRenderer.MeasureShortcutWidth(g, mi.ShortcutKeyDisplayString);
                            if (kw > 0) trailingW = labelRightGap + kw;
                        }
                        int needed = textLeft + labelW + trailingW + padX;
                        if (needed > maxNeeded) maxNeeded = needed;
                    }
                }
            }

            int innerWidth = maxNeeded;
            int totalHeight = Padding.Vertical;
            SuspendLayout();
            try
            {
                foreach (ToolStripItem item in Items)
                {
                    if (!item.Available) continue;
                    MenuHeader header = item as MenuHeader;
                    int h;
                    if (header != null)
                    {
                        header.ResetHover();
                        h = headerHeight;
                    }
                    else if (item is MenuSection)
                    {
                        h = sectionHeight;
                    }
                    else if (item is ToolStripSeparator)
                    {
                        h = sepHeight;
                    }
                    else if (item is ToolStripMenuItem)
                    {
                        Font f = item.Font ?? Font ?? ClipUi.UiFont;
                        h = Math.Max(rowHeight, f.Height + ClipUi.S(12));
                    }
                    else
                    {
                        h = Math.Max(rowHeight, item.GetPreferredSize(new Size(innerWidth, 0)).Height);
                    }
                    item.AutoSize = false;
                    item.Padding = Padding.Empty;
                    item.Margin = Padding.Empty;
                    item.Size = new Size(innerWidth, h);
                    totalHeight += h;
                }
                Size = new Size(innerWidth + Padding.Horizontal, totalHeight + 2);
            }
            finally
            {
                ResumeLayout(true);
            }
        }
    }

    /// <summary>Builds menus in pore.'s style.</summary>
    internal static class PoreMenu
    {
        public static ContextMenuStrip Create()
        {
            return new PoreContextMenu();
        }

        public static ToolStripMenuItem Item(string text, string icon, string keys)
        {
            ToolStripMenuItem item = new ToolStripMenuItem(text);
            if (!string.IsNullOrEmpty(icon))
            {
                // The renderer draws the vector icon by name.
                item.Name = icon;
            }
            if (keys != null)
            {
                item.ShortcutKeyDisplayString = keys;
                item.ShowShortcutKeys = true;
            }
            item.Padding = Padding.Empty;
            item.Margin = Padding.Empty;
            return item;
        }

        public static ToolStripMenuItem Toggle(string text, string icon)
        {
            ToolStripMenuItem item = Item(text, icon, null);
            item.CheckOnClick = true;
            item.Tag = "toggle";
            return item;
        }

        public static MenuSection Section(string text)
        {
            return new MenuSection(text);
        }

        public static ToolStripSeparator Separator()
        {
            ToolStripSeparator sep = new ToolStripSeparator();
            sep.Margin = Padding.Empty;
            return sep;
        }
    }

    /// <summary>What the picker and the viewer both do with an item.</summary>
    internal static class ClipActions
    {
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const byte VK_CONTROL = 0x11;
        private const byte VK_SHIFT = 0x10;
        private const byte VK_MENU = 0x12;
        private const byte VK_V = 0x56;

        public static IntPtr Foreground()
        {
            try
            {
                return GetForegroundWindow();
            }
            catch
            {
                return IntPtr.Zero;
            }
        }

        public static void Focus(IntPtr window)
        {
            try
            {
                if (window != IntPtr.Zero) SetForegroundWindow(window);
            }
            catch
            {
                // not Windows
            }
        }

        private static bool IsKeyDown(int vk)
        {
            return (GetAsyncKeyState(vk) & 0x8000) != 0;
        }

        /// <summary>Brings back the window the user was in and presses Ctrl+V there.</summary>
        public static void SendPaste(IntPtr target)
        {
            if (target == IntPtr.Zero) return;
            try
            {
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
            catch
            {
                // not Windows
            }
        }

        private static StringCollection DropList(IEnumerable<string> paths)
        {
            StringCollection files = new StringCollection();
            foreach (string p in paths) files.Add(p);
            return files;
        }

        /// <summary>Puts an item on the clipboard. Returns what went wrong, or null.</summary>
        public static string PutOnClipboard(ClipboardStore store, ClipEntry entry, bool plain)
        {
            try
            {
                return Put(store, entry, plain);
            }
            catch
            {
                return "A area de transferencia esta ocupada: tente de novo";
            }
        }

        private static string Put(ClipboardStore store, ClipEntry entry, bool plain)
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

        public static string PutText(string text)
        {
            try
            {
                DataObject data = new DataObject();
                data.SetText(text, TextDataFormat.UnicodeText);
                Clipboard.SetDataObject(data, true, 5, 60);
                return null;
            }
            catch
            {
                return "A area de transferencia esta ocupada: tente de novo";
            }
        }

        public static string Fold(string s)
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

        public static bool IsLink(ClipEntry e)
        {
            if (e == null || !e.IsText) return false;
            string t = e.Text.Trim();
            if (t.Length > 4096 || t.IndexOfAny(new[] { ' ', '\n', '\r', '\t' }) >= 0) return false;
            return t.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                   t.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                   t.StartsWith("www.", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>Opens a copied link in the browser: only web addresses, never other protocols.</summary>
        public static bool OpenLink(ClipEntry e)
        {
            if (!IsLink(e)) return false;
            string url = e.Text.Trim();
            if (url.StartsWith("www.", StringComparison.OrdinalIgnoreCase)) url = "https://" + url;
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return false;
            if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return false;
            try
            {
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
                return true;
            }
            catch
            {
                return false;
            }
        }

        public static string Ago(long at)
        {
            TimeSpan d = TimeSpan.FromMilliseconds(Math.Max(0, ClipboardStore.Now() - at));
            if (d.TotalMinutes < 1) return "agora";
            if (d.TotalHours < 1) return "ha " + (int)d.TotalMinutes + " min";
            if (d.TotalDays < 1) return "ha " + (int)d.TotalHours + " h";
            if (d.TotalDays < 30) return "ha " + (int)d.TotalDays + " d";
            return When(at).ToString("dd/MM/yyyy");
        }

        public static DateTime When(long at)
        {
            return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(at).ToLocalTime();
        }

        public static string FormatBytes(long bytes)
        {
            if (bytes < 1024) return bytes + " B";
            if (bytes < 1024 * 1024) return (bytes / 1024) + " KB";
            if (bytes < 1024L * 1024 * 1024) return (bytes / (1024.0 * 1024)).ToString("0.#", ClipUi.PtBr) + " MB";
            return (bytes / (1024.0 * 1024 * 1024)).ToString("0.#", ClipUi.PtBr) + " GB";
        }

        public static string FileName(string file)
        {
            string name = Path.GetFileName(file.TrimEnd('\\', '/'));
            return string.IsNullOrEmpty(name) ? file : name;
        }

        public static string FirstLine(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            string head = text.Length > 4000 ? text.Substring(0, 4000) : text;
            return head.Replace("\r\n", "\n").Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? string.Empty;
        }

        /// <summary>The start of a text on one line: breaks and runs of spaces become one space.</summary>
        public static string Snippet(string text, int max)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            StringBuilder sb = new StringBuilder(Math.Min(text.Length, max));
            bool space = false;
            for (int i = 0; i < text.Length && sb.Length < max; i++)
            {
                char c = text[i];
                if (char.IsWhiteSpace(c))
                {
                    space = sb.Length > 0;
                    continue;
                }
                if (space) sb.Append(' ');
                space = false;
                sb.Append(c);
            }
            return sb.ToString();
        }

        /// <summary>
        /// Splits a one-line text into at most two lines that fit the width, by words; the second
        /// is cut with an ellipsis when drawn. Measured here so it wraps the same everywhere.
        /// </summary>
        public static string[] TwoLines(string text, Font font, int width)
        {
            if (string.IsNullOrEmpty(text)) return new[] { string.Empty };
            if (ClipUi.TextWidth(text, font) <= width) return new[] { text };
            int cut = 0;
            int lo = 1;
            int hi = text.Length;
            // The longest prefix that fits, then back to the last space in it.
            while (lo <= hi)
            {
                int mid = (lo + hi) / 2;
                if (ClipUi.TextWidth(text.Substring(0, mid), font) <= width)
                {
                    cut = mid;
                    lo = mid + 1;
                }
                else
                {
                    hi = mid - 1;
                }
            }
            if (cut <= 0) return new[] { text };
            int space = text.LastIndexOf(' ', Math.Min(cut, text.Length - 1));
            if (space > cut / 3) cut = space;
            return new[] { text.Substring(0, cut).TrimEnd(), Ellipsize(text.Substring(cut).TrimStart(), font, width) };
        }

        /// <summary>Cuts a line to the width with an ellipsis.</summary>
        public static string Ellipsize(string text, Font font, int width)
        {
            if (ClipUi.TextWidth(text, font) <= width) return text;
            int lo = 0;
            int hi = text.Length;
            while (lo < hi)
            {
                int mid = (lo + hi + 1) / 2;
                if (ClipUi.TextWidth(text.Substring(0, mid).TrimEnd() + "\u2026", font) <= width) lo = mid;
                else hi = mid - 1;
            }
            return text.Substring(0, lo).TrimEnd() + "\u2026";
        }

        public static int LineCount(string text)
        {
            if (string.IsNullOrEmpty(text)) return 0;
            int n = 1;
            foreach (char c in text) if (c == '\n') n++;
            return n;
        }

        public static string TitleOf(ClipEntry entry)
        {
            if (entry.IsImage) return (entry.Format == "gif" ? "GIF " : "Imagem ") + entry.Width + " × " + entry.Height;
            if (entry.IsFiles)
            {
                if (entry.Files.Count == 1) return FileName(entry.Files[0]);
                return entry.Files.Count + " arquivos: " + string.Join(", ", entry.Files.Take(4).Select(FileName));
            }
            return FirstLine(entry.Text);
        }

        /// <summary>Shows a file in Explorer, selected; the first one of the item that still exists.</summary>
        public static bool ShowInFolder(ClipEntry entry)
        {
            if (entry == null || !entry.IsFiles) return false;
            foreach (string file in entry.Files)
            {
                try
                {
                    if (!File.Exists(file) && !Directory.Exists(file)) continue;
                    string target = file.Length > 3 ? file.TrimEnd('\\') : file;
                    Process.Start("explorer.exe", "/select,\"" + target + "\"");
                    return true;
                }
                catch
                {
                    // try the next one
                }
            }
            return false;
        }

        /// <summary>Asks where to save a picture and writes its original bytes there.</summary>
        public static string SaveImageAs(IWin32Window owner, ClipboardStore store, ClipEntry entry)
        {
            byte[] bytes = store.ReadImage(entry);
            if (bytes == null) return "Essa imagem nao pode ser lida";
            bool gif = entry.Format == "gif";
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Title = "Salvar imagem";
                dialog.Filter = gif ? "GIF (*.gif)|*.gif" : "PNG (*.png)|*.png";
                dialog.FileName = (gif ? "gif-" : "imagem-") + When(entry.LastAt).ToString("yyyyMMdd-HHmmss") + (gif ? ".gif" : ".png");
                dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyPictures);
                if (dialog.ShowDialog(owner) != DialogResult.OK) return string.Empty;
                try
                {
                    File.WriteAllBytes(dialog.FileName, bytes);
                    return null;
                }
                catch (Exception ex)
                {
                    return "Nao deu para salvar: " + ex.Message;
                }
            }
        }

        /// <summary>The first picture of a files item: the file itself if it is still there, else its kept copy.</summary>
        public static byte[] FirstPicture(ClipboardStore store, ClipEntry entry)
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

        public static string FileListing(ClipEntry entry, Func<string, bool> exists, int limit)
        {
            StringBuilder sb = new StringBuilder();
            int shownFiles = Math.Min(entry.Files.Count, limit);
            for (int i = 0; i < shownFiles; i++)
            {
                string file = entry.Files[i];
                string status;
                if (exists(file))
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

        /// <summary>Sends a text or a file list to pore. as a new note, off the UI thread.</summary>
        public static void SaveAsNote(Control owner, ClipEntry entry, HintBar bar)
        {
            string text;
            string title;
            if (entry.IsImage)
            {
                bar.Error("Imagens ainda nao viram nota: cole direto na nota com Enter");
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
            bar.Toast("Enviando para o pore....");
            ThreadPool.QueueUserWorkItem(_ =>
            {
                bool ok = Program.SendQuickCapture(title, text);
                try
                {
                    owner.BeginInvoke((Action)(() =>
                    {
                        if (ok) bar.Toast("Virou nota: aparece no pore. na proxima abertura");
                        else bar.Error("O pore. nao respondeu: abra o app e tente de novo");
                    }));
                }
                catch
                {
                    // the window closed meanwhile
                }
            });
        }

        /// <summary>Line breaks as a TextBox wants them, and back as the item had them.</summary>
        public static string ForTextBox(string text)
        {
            return text.Replace("\r\n", "\n").Replace("\n", "\r\n");
        }

        public static string FromTextBox(string edited, string original)
        {
            return original.IndexOf('\r') >= 0 ? edited : edited.Replace("\r\n", "\n");
        }
    }

    /// <summary>The Ctrl+Alt+V window: search the history, preview it, paste into the app you were in.</summary>
    internal sealed class ClipboardPickerForm : Form
    {
        private enum Filter
        {
            All,
            Text,
            Links,
            Images,
            Files,
            Pinned
        }

        private const int MaxPreviewChars = 50000;
        private const string WidthValue = "ClipboardPickerWidth";
        private const string HeightValue = "ClipboardPickerHeight";

        private static ClipboardPickerForm open;

        private readonly ClipboardStore store;
        private readonly IntPtr returnTo;
        private readonly Panel header;
        private readonly Panel searchRow;
        private readonly RoundPanel searchField;
        private readonly TextBox search;
        private readonly FlatButton clearSearchBtn;
        private readonly Panel chipsRow;
        private readonly List<FlatButton> chips = new List<FlatButton>();
        private readonly FlatButton pausedBtn;
        private readonly Panel body;
        private readonly ClipListView list;
        private readonly Panel previewPane;
        private readonly Panel toolbar;
        private readonly FlatButton pasteBtn;
        private readonly FlatButton copyBtn;
        private readonly FlatButton pinBtn;
        private readonly FlatButton editBtn;
        private readonly FlatButton viewBtn;
        private readonly FlatButton moreBtn;
        private readonly FlatButton deleteBtn;
        private readonly FlatButton saveEditBtn;
        private readonly FlatButton cancelEditBtn;
        private readonly Label editHint;
        private readonly Panel contentHost;
        private readonly PictureBox picture;
        private readonly TextBox previewText;
        private readonly Panel previewGap;
        private readonly Label previewInfo;
        private readonly Panel settingsPanel;
        private readonly HintBar footer;
        private readonly FlatButton gearBtn;
        private readonly FlatButton closeBtn;
        private readonly ToolTip tips = new ToolTip();
        private readonly System.Windows.Forms.Timer previewTimer;
        private readonly System.Windows.Forms.Timer hoverTimer;
        // Row pictures, decrypted once each while the picker is open (null: none to show).
        private readonly Dictionary<string, Image> thumbs = new Dictionary<string, Image>();
        private readonly Dictionary<string, bool> exists = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<ClipEntry, string> hay = new Dictionary<ClipEntry, string>();
        private MemoryStream previewStream;
        private string previewKey;
        private List<ClipEntry> shown = new List<ClipEntry>();
        private Filter filter = Filter.All;
        private bool pasting;
        private int holdOpen;
        private bool editing;
        private string editingId;
        private bool escArmed;
        private string deleteArmedId;
        private ClipEntry undoEntry;
        private int undoIndex;
        private ContextMenuStrip menu;
        private string summary = string.Empty;
        private readonly HashSet<Control> hidden = new HashSet<Control>();
        private readonly Label searchHint;

        // Settings, chosen but not yet applied.
        private FlatButton[] itemChips;
        private FlatButton[] spaceChips;
        private FlatButton[] dayChips;
        private FlatButton imagesToggle;
        private FlatButton filesToggle;
        private FlatButton pauseToggle;
        private FlatButton applyBtn;
        private FlatButton clearBtn;
        private Label applyStatus;
        private Label usageLabel;
        private UsageBar usageBar;
        private Label countLabel;
        private int pickItems = -1;
        private int pickSpace = -1;
        private int pickDays = -1;
        private bool applyArmed;
        private bool clearArmed;
        private Action layoutSettings;

        private static int S(int px)
        {
            return ClipUi.S(px);
        }

        public static void ShowPicker(ClipboardStore store)
        {
            if (open != null && !open.IsDisposed)
            {
                open.Activate();
                return;
            }
            store.Prune();
            open = new ClipboardPickerForm(store, ClipActions.Foreground());
            open.FormClosed += (s, e) => open = null;
            open.Show();
            open.Activate();
            ClipActions.Focus(open.Handle);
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
            DoubleBuffered = true;
            BackColor = ClipUi.Bg;
            ForeColor = ClipUi.Ink;
            Font = ClipUi.UiFont;
            Padding = new Padding(S(5));
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(S(720), S(470));
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            int w = ClipboardStore.ReadSetting(WidthValue, S(1040));
            int h = ClipboardStore.ReadSetting(HeightValue, S(660));
            w = Math.Max(MinimumSize.Width, Math.Min(area.Width - S(24), w));
            h = Math.Max(MinimumSize.Height, Math.Min(area.Height - S(24), h));
            Size = new Size(w, h);
            Location = new Point(area.Left + (area.Width - Width) / 2, area.Top + Math.Max(S(12), (area.Height - Height) / 3));
            tips.InitialDelay = 350;

            // Header: name, totals, settings and close. Dragging it moves the window.
            header = new Panel();
            header.Dock = DockStyle.Top;
            header.Height = S(52);
            header.BackColor = ClipUi.Bg;
            header.Paint += PaintHeader;
            ClipUi.DragsWindow(header, this);
            gearBtn = IconButton("gear", "Memoria e ajustes (Ctrl+,)");
            gearBtn.Click += (s, e) => OpenSettings();
            closeBtn = IconButton("close", "Fechar (Esc)");
            closeBtn.Click += (s, e) => Close();
            header.Controls.Add(gearBtn);
            header.Controls.Add(closeBtn);
            header.Resize += (s, e) =>
            {
                closeBtn.Location = new Point(header.Width - closeBtn.Width - S(10), (header.Height - closeBtn.Height) / 2 + S(2));
                gearBtn.Location = new Point(closeBtn.Left - gearBtn.Width - S(4), closeBtn.Top);
                header.Invalidate();
            };

            // Search.
            searchRow = new Panel();
            searchRow.Dock = DockStyle.Top;
            searchRow.Height = S(50);
            searchRow.BackColor = ClipUi.Bg;
            searchRow.Padding = new Padding(S(16), S(3), S(16), S(5));
            searchField = new RoundPanel();
            searchField.Dock = DockStyle.Fill;
            searchField.Cursor = Cursors.IBeam;
            search = new TextBox();
            search.BorderStyle = BorderStyle.None;
            search.BackColor = ClipUi.Field;
            search.ForeColor = ClipUi.Ink;
            search.Font = ClipUi.SearchFont;
            clearSearchBtn = IconButton("close", "Limpar a busca (Esc)");
            clearSearchBtn.Size = new Size(S(28), S(28));
            clearSearchBtn.Visible = false;
            clearSearchBtn.Click += (s, e) =>
            {
                search.Text = string.Empty;
                search.Focus();
            };
            searchField.Controls.Add(search);
            searchField.Controls.Add(clearSearchBtn);
            searchField.Paint += (s, e) =>
            {
                int size = S(16);
                ClipUi.DrawIcon(e.Graphics, "search", new RectangleF(S(14), (searchField.Height - size) / 2f, size, size),
                    search.Focused ? ClipUi.Ink : ClipUi.Muted, ClipUi.Field);
            };
            // The placeholder lies over the empty field; a click on it goes to the field.
            searchHint = ClipUi.MakeLabel("Buscar no que voce copiou: texto, links, imagens, GIFs, arquivos...", ClipUi.SearchFont, ClipUi.Dim);
            searchHint.AutoSize = false;
            searchHint.AutoEllipsis = true;
            searchHint.BackColor = ClipUi.Field;
            searchHint.Cursor = Cursors.IBeam;
            searchHint.TextAlign = ContentAlignment.MiddleLeft;
            searchHint.MouseDown += (s, e) => search.Focus();
            searchField.Controls.Add(searchHint);
            searchHint.BringToFront();
            searchField.MouseDown += (s, e) => search.Focus();
            searchField.Resize += (s, e) => LayoutSearch();
            search.GotFocus += (s, e) =>
            {
                searchField.Border = Color.FromArgb(70, 70, 80);
                searchField.Invalidate();
            };
            search.LostFocus += (s, e) =>
            {
                searchField.Border = ClipUi.Line;
                searchField.Invalidate();
            };
            searchRow.Controls.Add(searchField);

            // Filters.
            chipsRow = new Panel();
            chipsRow.Dock = DockStyle.Top;
            chipsRow.Height = S(46);
            chipsRow.BackColor = ClipUi.Bg;
            chipsRow.Paint += (s, e) =>
            {
                using (Pen pen = new Pen(ClipUi.Line))
                {
                    e.Graphics.DrawLine(pen, 0, chipsRow.Height - 1, chipsRow.Width, chipsRow.Height - 1);
                }
            };
            string[] names = { "Tudo", "Texto", "Links", "Imagens", "Arquivos", "Fixados" };
            for (int i = 0; i < names.Length; i++)
            {
                FlatButton chip = new FlatButton(names[i], null, ButtonLook.Chip);
                chip.Height = S(30);
                Filter value = (Filter)i;
                chip.Click += (s, e) => SetFilter(value);
                chips.Add(chip);
                chipsRow.Controls.Add(chip);
            }
            pausedBtn = new FlatButton("Pausado: retomar", "pause", ButtonLook.Danger);
            pausedBtn.Height = S(30);
            pausedBtn.FitWidth();
            pausedBtn.Click += (s, e) =>
            {
                store.Paused = false;
                Refill();
                footer.Toast("Historico retomado: as proximas copias voltam a ser guardadas");
            };
            tips.SetToolTip(pausedBtn, "Nada novo esta sendo guardado. Clique para voltar a guardar.");
            chipsRow.Controls.Add(pausedBtn);
            chipsRow.Resize += (s, e) => LayoutChips();

            // Body: the list on the left, the preview on the right.
            body = new Panel();
            body.Dock = DockStyle.Fill;
            body.BackColor = ClipUi.Bg;

            list = new ClipListView();
            list.Dock = DockStyle.Left;
            list.RowHeight = S(72);
            list.PaintRow = DrawRow;
            list.SelectionChanged += (s, e) =>
            {
                previewTimer.Stop();
                previewTimer.Start();
            };
            list.HoverChanged += (s, e) =>
            {
                hoverTimer.Stop();
                if (list.HoverIndex >= 0) hoverTimer.Start();
            };
            list.RowClick += ListClicked;

            Panel divider = new Panel();
            divider.Dock = DockStyle.Left;
            divider.Width = 1;
            divider.BackColor = ClipUi.Line;

            previewPane = new Panel();
            previewPane.Dock = DockStyle.Fill;
            previewPane.BackColor = ClipUi.Surface;

            toolbar = new Panel();
            toolbar.Dock = DockStyle.Top;
            toolbar.Height = S(58);
            toolbar.BackColor = ClipUi.Surface;
            pasteBtn = ToolButton("Colar", "paste", ButtonLook.Primary, "Cola no app em que voce estava (Enter)");
            pasteBtn.Click += (s, e) => PasteCurrent(false);
            copyBtn = ToolButton("Copiar", "copy", ButtonLook.Normal, "So copia, sem colar (Ctrl+C)");
            copyBtn.Click += (s, e) => CopyCurrent();
            pinBtn = ToolButton("Fixar", "pin", ButtonLook.Normal, "Fixados ficam no topo e nunca saem sozinhos (Ctrl+P)");
            pinBtn.Click += (s, e) => TogglePin(Current);
            editBtn = ToolButton("Editar", "edit", ButtonLook.Normal, "Editar o texto (Ctrl+E)");
            editBtn.Click += (s, e) => BeginEdit();
            viewBtn = ToolButton("Ver tudo", "expand", ButtonLook.Normal, "Abrir em uma janela grande (Ctrl+O)");
            viewBtn.Click += (s, e) => OpenViewer(Current, false);
            moreBtn = IconButton("more", "Mais acoes (clique direito no item)");
            moreBtn.Click += (s, e) => ShowMenu(Current, moreBtn, new Point(0, moreBtn.Height + S(4)));
            deleteBtn = IconButton("trash", "Apagar do historico (Del)");
            deleteBtn.Click += (s, e) => DeleteItem(Current);
            saveEditBtn = ToolButton("Salvar", "check", ButtonLook.Primary, "Salvar a edicao (Ctrl+S)");
            saveEditBtn.Click += (s, e) => SaveEdit(true);
            cancelEditBtn = ToolButton("Cancelar", null, ButtonLook.Normal, "Descartar a edicao (Esc)");
            cancelEditBtn.Click += (s, e) => CancelEdit(true);
            editHint = ClipUi.MakeLabel("Ctrl+S salva  ·  Esc cancela", ClipUi.SmallFont, ClipUi.Dim);
            foreach (Control c in new Control[] { pasteBtn, copyBtn, pinBtn, editBtn, viewBtn, moreBtn, deleteBtn, saveEditBtn, cancelEditBtn, editHint })
            {
                toolbar.Controls.Add(c);
            }
            SetShown(saveEditBtn, false);
            SetShown(cancelEditBtn, false);
            SetShown(editHint, false);
            toolbar.Resize += (s, e) => LayoutToolbar();

            contentHost = new Panel();
            contentHost.Dock = DockStyle.Fill;
            contentHost.BackColor = ClipUi.Surface;
            contentHost.Padding = new Padding(S(20), S(2), S(10), S(6));

            picture = new PictureBox();
            picture.SizeMode = PictureBoxSizeMode.Zoom;
            picture.BackColor = ClipUi.Surface;
            picture.Dock = DockStyle.Fill;
            picture.Visible = false;
            picture.Cursor = Cursors.Hand;
            picture.Click += (s, e) => OpenViewer(Current, false);
            tips.SetToolTip(picture, "Clique para ver em tamanho grande");

            previewText = new TextBox();
            previewText.Multiline = true;
            previewText.ReadOnly = true;
            previewText.TabStop = false;
            previewText.BorderStyle = BorderStyle.None;
            previewText.BackColor = ClipUi.Surface;
            previewText.ForeColor = ClipUi.Ink;
            previewText.ScrollBars = ScrollBars.Vertical;
            previewText.WordWrap = true;
            previewText.MaxLength = ClipboardStore.MaxTextChars;
            previewText.Font = ClipUi.TextFont;
            previewText.Dock = DockStyle.Fill;
            previewText.TextChanged += (s, e) => escArmed = false;
            ClipUi.DarkScrollbars(previewText);

            previewGap = new Panel();
            previewGap.Dock = DockStyle.Top;
            previewGap.Height = S(12);
            previewGap.Visible = false;
            previewGap.BackColor = ClipUi.Surface;

            contentHost.Controls.Add(previewText);
            contentHost.Controls.Add(previewGap);
            contentHost.Controls.Add(picture);

            previewInfo = new Label();
            previewInfo.Dock = DockStyle.Bottom;
            previewInfo.Height = S(36);
            previewInfo.ForeColor = ClipUi.Dim;
            previewInfo.BackColor = ClipUi.Surface;
            previewInfo.Font = ClipUi.SmallFont;
            previewInfo.Padding = new Padding(S(20), 0, S(16), 0);
            previewInfo.TextAlign = ContentAlignment.MiddleLeft;
            previewInfo.AutoEllipsis = true;
            previewInfo.UseMnemonic = false;

            previewPane.Controls.Add(contentHost);
            previewPane.Controls.Add(previewInfo);
            previewPane.Controls.Add(toolbar);

            body.Controls.Add(previewPane);
            body.Controls.Add(divider);
            body.Controls.Add(list);
            body.Resize += (s, e) =>
            {
                int lw = body.Width * 44 / 100;
                lw = Math.Max(S(330), Math.Min(body.Width - S(330), lw));
                list.Width = lw;
            };

            settingsPanel = BuildSettings();
            settingsPanel.Visible = false;

            footer = new HintBar();
            footer.Dock = DockStyle.Bottom;
            ListHints();

            // Docked from the last added to the first: header, search and filters on top,
            // hints at the bottom, and the list and preview (or the settings) in between.
            Controls.Add(body);
            Controls.Add(settingsPanel);
            Controls.Add(footer);
            Controls.Add(chipsRow);
            Controls.Add(searchRow);
            Controls.Add(header);

            previewTimer = new System.Windows.Forms.Timer();
            previewTimer.Interval = 50;
            previewTimer.Tick += (s, e) => ShowPreview();
            // Pointing at a row previews it once the pointer rests there, so crossing other rows
            // on the way to the buttons on the right does not change what is shown.
            hoverTimer = new System.Windows.Forms.Timer();
            hoverTimer.Interval = 110;
            hoverTimer.Tick += (s, e) =>
            {
                hoverTimer.Stop();
                if (!editing && list.HoverIndex >= 0) list.SelectedIndex = list.HoverIndex;
            };

            search.TextChanged += (s, e) =>
            {
                clearSearchBtn.Visible = search.TextLength > 0;
                searchHint.Visible = search.TextLength == 0;
                searchField.Invalidate();
                Refill();
                list.ScrollToTop();
                if (shown.Count > 0) list.SelectedIndex = 0;
            };
            KeyDown += HandleKey;
            Deactivate += (s, e) =>
            {
                if (pasting || holdOpen > 0) return;
                CloseQuietly();
            };
            store.Changed += StoreChanged;
            FormClosing += (s, e) =>
            {
                if (editing) SaveEdit(false);
                if (WindowState == FormWindowState.Normal)
                {
                    ClipboardStore.WriteSetting(WidthValue, Width);
                    ClipboardStore.WriteSetting(HeightValue, Height);
                }
            };
            FormClosed += (s, e) =>
            {
                store.Changed -= StoreChanged;
                store.Discard(undoEntry);
                undoEntry = null;
            };
            Refill();
            ShowPreview();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ClassStyle |= 0x20000; // CS_DROPSHADOW
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ClipUi.DarkWindow(Handle, true);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            LayoutChips();
            LayoutSearch();
            LayoutToolbar();
        }

        // The window has no frame: its outer few pixels resize it.
        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg != 0x84 || (int)m.Result != 1) return; // WM_NCHITTEST, HTCLIENT
            int lp = unchecked((int)(long)m.LParam);
            Point p = PointToClient(new Point((short)(lp & 0xFFFF), (short)((lp >> 16) & 0xFFFF)));
            int g = S(6);
            bool l = p.X < g;
            bool r = p.X >= ClientSize.Width - g;
            bool t = p.Y < g;
            bool b = p.Y >= ClientSize.Height - g;
            int hit = t && l ? 13 : t && r ? 14 : b && l ? 16 : b && r ? 17 : l ? 10 : r ? 11 : t ? 12 : b ? 15 : 0;
            if (hit != 0) m.Result = (IntPtr)hit;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen pen = new Pen(Color.FromArgb(48, 48, 55)))
            {
                e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
            }
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            Invalidate();
        }

        private FlatButton IconButton(string icon, string tip)
        {
            FlatButton b = new FlatButton(string.Empty, icon, ButtonLook.Ghost);
            b.Size = new Size(S(34), S(34));
            tips.SetToolTip(b, tip);
            return b;
        }

        private FlatButton ToolButton(string text, string icon, ButtonLook look, string tip)
        {
            FlatButton b = new FlatButton(text, icon, look);
            b.Height = S(34);
            b.FitWidth();
            tips.SetToolTip(b, tip);
            return b;
        }

        private void PaintHeader(object sender, PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
            int x = S(20);
            int top = S(2);
            int bw = ClipUi.TextWidth("pore.", ClipUi.BrandFont);
            TextRenderer.DrawText(g, "pore.", ClipUi.BrandFont, new Rectangle(x, top, bw + 2, header.Height), ClipUi.Ink, flags);
            x += bw + S(10);
            using (Pen pen = new Pen(ClipUi.Line))
            {
                g.DrawLine(pen, x, header.Height / 2 - S(7) + top, x, header.Height / 2 + S(7) + top);
            }
            x += S(10);
            int tw = ClipUi.TextWidth("Historico de copias", ClipUi.UiFont);
            TextRenderer.DrawText(g, "Historico de copias", ClipUi.UiFont, new Rectangle(x, top, tw + 2, header.Height), ClipUi.Muted, flags);
            x += tw + S(16);
            int right = gearBtn.Left - S(12);
            if (summary.Length > 0 && right > x)
            {
                TextRenderer.DrawText(g, summary, ClipUi.SmallFont, new Rectangle(x, top, right - x, header.Height), ClipUi.Dim,
                    flags | TextFormatFlags.Right | TextFormatFlags.EndEllipsis);
            }
        }

        private void LayoutSearch()
        {
            int left = S(40);
            int h = search.PreferredHeight;
            clearSearchBtn.Location = new Point(searchField.Width - clearSearchBtn.Width - S(6), (searchField.Height - clearSearchBtn.Height) / 2);
            search.Location = new Point(left, (searchField.Height - h) / 2 + 1);
            search.Width = Math.Max(S(40), clearSearchBtn.Left - left - S(6));
            searchHint.Bounds = new Rectangle(search.Left - S(3), search.Top, search.Width, h);
            searchField.Invalidate();
        }

        private void LayoutChips()
        {
            int x = S(16);
            int y = (chipsRow.Height - S(30)) / 2 - S(2);
            foreach (FlatButton chip in chips)
            {
                chip.FitWidth();
                chip.Location = new Point(x, y);
                x += chip.Width + S(6);
            }
            pausedBtn.Location = new Point(chipsRow.Width - pausedBtn.Width - S(16), y);
        }

        private void SetShown(Control c, bool show)
        {
            if (show) hidden.Remove(c);
            else hidden.Add(c);
            c.Visible = show;
        }

        private bool IsShown(Control c)
        {
            return !hidden.Contains(c);
        }

        private void LayoutToolbar()
        {
            int y = (toolbar.Height - S(34)) / 2;
            int gap = S(6);
            int x = S(20);
            if (editing)
            {
                saveEditBtn.Location = new Point(x, y);
                cancelEditBtn.Location = new Point(saveEditBtn.Right + gap, y);
                editHint.Location = new Point(cancelEditBtn.Right + S(14), (toolbar.Height - editHint.Height) / 2);
                return;
            }
            int right = toolbar.Width - S(14);
            deleteBtn.Location = new Point(right - deleteBtn.Width, y);
            moreBtn.Location = new Point(deleteBtn.Left - moreBtn.Width - S(2), y);
            FlatButton[] main = { copyBtn, pinBtn, editBtn, viewBtn };
            int room = moreBtn.Left - S(10) - x - pasteBtn.Width - gap;
            foreach (FlatButton b in main)
            {
                b.Compact = false;
                b.Width = b.PreferredWidth(false);
            }
            // Narrow: labels go one by one, the least needed first.
            FlatButton[] dropOrder = { viewBtn, copyBtn, editBtn, pinBtn };
            foreach (FlatButton b in dropOrder)
            {
                int used = main.Where(IsShown).Sum(m => m.Width + gap);
                if (used <= room) break;
                b.Compact = true;
                b.Width = b.PreferredWidth(true);
            }
            pasteBtn.Location = new Point(x, y);
            x = pasteBtn.Right + gap;
            foreach (FlatButton b in main)
            {
                if (!IsShown(b)) continue;
                b.Location = new Point(x, y);
                x = b.Right + gap;
            }
        }

        private void StoreChanged(object sender, EventArgs e)
        {
            if (IsDisposed) return;
            hay.Clear();
            Refill();
            if (settingsPanel.Visible) RefreshSettings(false);
        }

        // ---- the list -------------------------------------------------------------------

        private string Haystack(ClipEntry e)
        {
            string found;
            if (hay.TryGetValue(e, out found)) return found;
            if (e.IsImage)
            {
                found = "imagem image print foto " + (e.Format == "gif" ? "gif " : "png ") + e.Width + "x" + e.Height + " " + ClipActions.Fold(e.Source);
            }
            else if (e.IsFiles)
            {
                string kinds = e.Files.Any(f => f.EndsWith(".gif", StringComparison.OrdinalIgnoreCase)) ? "gif " : string.Empty;
                if (e.Files.Any(ClipboardStore.IsPicturePath)) kinds += "imagem ";
                found = "arquivo arquivos pasta " + kinds + ClipActions.Fold(string.Join(" ", e.Files)) + " " + ClipActions.Fold(e.Source);
            }
            else
            {
                string text = e.Text.Length > 200000 ? e.Text.Substring(0, 200000) : e.Text;
                found = ClipActions.Fold(text) + " " + ClipActions.Fold(e.Source);
            }
            hay[e] = found;
            return found;
        }

        private bool Matches(ClipEntry e, Filter f)
        {
            switch (f)
            {
                case Filter.Text: return e.IsText && !ClipActions.IsLink(e);
                case Filter.Links: return ClipActions.IsLink(e);
                case Filter.Images: return e.IsImage || (e.IsFiles && e.Files.Any(ClipboardStore.IsPicturePath));
                case Filter.Files: return e.IsFiles;
                case Filter.Pinned: return e.Pinned;
                default: return true;
            }
        }

        private void SetFilter(Filter f)
        {
            filter = f;
            Refill();
            list.ScrollToTop();
            if (shown.Count > 0) list.SelectedIndex = 0;
        }

        private void Refill()
        {
            string keep = Current != null ? Current.Id : null;
            string[] words = ClipActions.Fold(search.Text).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            List<ClipEntry> found = store.Items.Where(e =>
            {
                if (words.Length == 0) return true;
                string h = Haystack(e);
                return words.All(w => h.Contains(w));
            }).ToList();

            Filter[] all = { Filter.All, Filter.Text, Filter.Links, Filter.Images, Filter.Files, Filter.Pinned };
            for (int i = 0; i < chips.Count; i++)
            {
                int n = found.Count(e => Matches(e, all[i]));
                chips[i].Badge = n.ToString("N0", ClipUi.PtBr);
                chips[i].Checked = filter == all[i];
            }
            LayoutChips();

            IEnumerable<ClipEntry> query = found.Where(e => Matches(e, filter));
            // Pinned first while browsing; plain recency once searching.
            shown = words.Length == 0
                ? query.OrderByDescending(e => e.Pinned).ThenByDescending(e => e.LastAt).ToList()
                : query.OrderByDescending(e => e.LastAt).ToList();

            if (store.Items.Count == 0)
            {
                list.EmptyTitle = "Nada copiado ainda";
                list.EmptyText = store.Paused
                    ? "O historico esta pausado. Retome no botao acima ou no menu do pore. na bandeja."
                    : "Tudo que voce copiar com Ctrl+C aparece aqui: textos, links, imagens, GIFs e arquivos.";
            }
            else if (words.Length > 0)
            {
                list.EmptyTitle = "Nada encontrado";
                list.EmptyText = filter == Filter.All ? "Tente outras palavras." : "Tente outras palavras ou o filtro Tudo.";
            }
            else
            {
                list.EmptyTitle = filter == Filter.Pinned ? "Nada fixado" : "Nada aqui";
                list.EmptyText = filter == Filter.Pinned
                    ? "Fixe o que voce cola sempre (Ctrl+P): fica no topo e nunca sai sozinho."
                    : "Nenhuma copia desse tipo no historico.";
            }

            int index = keep == null ? -1 : shown.FindIndex(e => e.Id == keep);
            if (index < 0 && shown.Count > 0) index = Math.Max(0, Math.Min(list.SelectedIndex, shown.Count - 1));
            list.Count = shown.Count;
            if (index >= 0) list.SelectedIndex = index;
            else list.SelectedIndex = -1;
            list.Invalidate();

            int pinned = store.Items.Count(e => e.Pinned);
            long used = store.UsedBlobBytes;
            summary = store.Items.Count.ToString("N0", ClipUi.PtBr) + (store.Items.Count == 1 ? " item" : " itens") +
                (pinned > 0 ? "  ·  " + pinned + (pinned == 1 ? " fixado" : " fixados") : string.Empty) +
                (used > 0 ? "  ·  " + ClipActions.FormatBytes(used) : string.Empty);
            header.Invalidate();
            pausedBtn.Visible = store.Paused;
            previewTimer.Stop();
            previewTimer.Start();
        }

        private ClipEntry Current
        {
            get { return list.SelectedIndex >= 0 && list.SelectedIndex < shown.Count ? shown[list.SelectedIndex] : null; }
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

        private List<string> MetaOf(ClipEntry entry)
        {
            List<string> meta = new List<string>();
            if (!string.IsNullOrEmpty(entry.Source)) meta.Add(entry.Source);
            meta.Add(ClipActions.Ago(entry.LastAt));
            if (entry.IsImage)
            {
                meta.Add(ClipActions.FormatBytes(entry.BlobBytes));
            }
            else if (entry.IsFiles)
            {
                if (entry.FilesBytes > 0) meta.Add(ClipActions.FormatBytes(entry.FilesBytes));
                if (entry.Folders > 0) meta.Add(entry.Folders == 1 ? "1 pasta" : entry.Folders + " pastas");
                int missing = MissingCount(entry);
                if (missing == entry.Files.Count) meta.Add("nao existe mais");
                else if (missing > 0) meta.Add(missing + " sumiram");
            }
            else if (ClipActions.IsLink(entry))
            {
                meta.Add("link");
            }
            else
            {
                int lines = ClipActions.LineCount(entry.Text);
                if (lines > 1) meta.Add(lines + " linhas");
                else if (entry.Text.Length > 120) meta.Add(entry.Text.Length.ToString("N0", ClipUi.PtBr) + " caracteres");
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

        // Left of each picture or file row: its preview, or a small card with the file type.
        private void DrawVisual(Graphics g, ClipEntry entry, Rectangle box)
        {
            SmoothingMode oldMode = g.SmoothingMode;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath shape = ClipUi.Rounded(box, S(11)))
            {
                using (SolidBrush fill = new SolidBrush(ClipUi.Field))
                {
                    g.FillPath(fill, shape);
                }
                Image thumb = ThumbOf(entry);
                if (thumb != null)
                {
                    // Fills the card, cropped at the edges, like a photo thumbnail.
                    double scale = Math.Max((double)box.Width / thumb.Width, (double)box.Height / thumb.Height);
                    int w = Math.Max(1, (int)(thumb.Width * scale));
                    int h = Math.Max(1, (int)(thumb.Height * scale));
                    Rectangle target = new Rectangle(box.Left + (box.Width - w) / 2, box.Top + (box.Height - h) / 2, w, h);
                    Region old = g.Clip;
                    g.SetClip(shape, CombineMode.Intersect);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(thumb, target);
                    g.Clip = old;
                    if (entry.Format == "gif" || (entry.IsFiles && entry.Files[0].EndsWith(".gif", StringComparison.OrdinalIgnoreCase)))
                    {
                        Rectangle tag = new Rectangle(box.Right - S(26), box.Bottom - S(16), S(23), S(13));
                        ClipUi.FillRounded(g, Color.FromArgb(200, 0, 0, 0), tag, S(4));
                        ClipUi.DrawCentered(g, "GIF", ClipUi.TileFont, tag, Color.White);
                    }
                }
                else
                {
                    string label = "ARQ";
                    string iconName = "file";
                    if (entry.IsFiles)
                    {
                        string first = entry.Files[0];
                        if (entry.Folders == entry.Files.Count)
                        {
                            label = "PASTA";
                            iconName = "folder";
                        }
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
                        iconName = "image";
                    }
                    int size = S(16);
                    ClipUi.DrawIcon(g, iconName, new RectangleF(box.Left + (box.Width - size) / 2f, box.Top + S(7), size, size), ClipUi.Muted, ClipUi.Field);
                    TextRenderer.DrawText(g, label, ClipUi.TileFont, new Rectangle(box.Left, box.Top + S(25), box.Width, S(16)), ClipUi.Muted,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis);
                }
                using (Pen pen = new Pen(Color.FromArgb(46, 46, 52)))
                {
                    g.DrawPath(pen, shape);
                }
            }
            g.SmoothingMode = oldMode;
        }

        private static Rectangle CardOf(Rectangle row)
        {
            return new Rectangle(row.X + ClipUi.S(8), row.Y + ClipUi.S(2), row.Width - ClipUi.S(8), row.Height - ClipUi.S(4));
        }

        // The buttons a row shows under the pointer: pin, open large, delete.
        private static Rectangle[] RowActions(Rectangle card)
        {
            int size = ClipUi.S(30);
            int gap = ClipUi.S(2);
            int y = card.Y + (card.Height - size) / 2;
            int right = card.Right - ClipUi.S(8);
            Rectangle delete = new Rectangle(right - size, y, size, size);
            Rectangle view = new Rectangle(delete.Left - gap - size, y, size, size);
            Rectangle pin = new Rectangle(view.Left - gap - size, y, size, size);
            return new[] { pin, view, delete };
        }

        private void DrawRow(Graphics g, int index, Rectangle row, bool selected, bool hover)
        {
            if (index >= shown.Count) return;
            ClipEntry entry = shown[index];
            Rectangle card = CardOf(row);
            if (selected || hover)
            {
                ClipUi.FillRounded(g, selected ? ClipUi.Selected : ClipUi.Hover, card, S(12));
            }
            if (selected)
            {
                ClipUi.StrokeRounded(g, Color.FromArgb(52, 52, 59), card, S(12));
            }
            Color rowBg = selected ? ClipUi.Selected : hover ? ClipUi.Hover : ClipUi.Bg;
            if (editing && entry.Id == editingId)
            {
                ClipUi.StrokeRounded(g, Color.FromArgb(96, 165, 250), card, S(12));
            }

            int x = card.X + S(12);
            int right = card.Right - S(10);
            if (hover)
            {
                Rectangle[] actions = RowActions(card);
                string[] icons = { entry.Pinned ? "pinned" : "pin", "expand", "trash" };
                Point m = list.MousePoint;
                for (int i = 0; i < actions.Length; i++)
                {
                    bool over = actions[i].Contains(m);
                    if (over) ClipUi.FillRounded(g, i == 2 ? Color.FromArgb(70, 28, 30) : ClipUi.Raised, actions[i], S(7));
                    int size = S(16);
                    Color ink = i == 2 && over ? Color.FromArgb(252, 165, 165) : i == 0 && entry.Pinned ? ClipUi.Accent : over ? ClipUi.Ink : ClipUi.Muted;
                    ClipUi.DrawIcon(g, icons[i], new RectangleF(actions[i].X + (actions[i].Width - size) / 2f, actions[i].Y + (actions[i].Height - size) / 2f, size, size),
                        ink, over ? ClipUi.Raised : rowBg);
                }
                right = actions[0].Left - S(8);
            }
            else
            {
                if (index < 9)
                {
                    int keyH = S(ClipUi.KeyHeight);
                    Rectangle cap = new Rectangle(right - keyH, card.Y + (card.Height - keyH) / 2, keyH, keyH);
                    ClipUi.DrawKeycap(g, (index + 1).ToString(), ClipUi.SmallFont, cap, Color.Transparent, Color.FromArgb(54, 54, 61), ClipUi.Dim);
                    right = cap.Left - S(10);
                }
                if (entry.Pinned)
                {
                    int size = S(15);
                    ClipUi.DrawIcon(g, "pinned", new RectangleF(right - size, card.Y + (card.Height - size) / 2f, size, size), ClipUi.Accent, rowBg);
                    right -= size + S(10);
                }
            }

            // Every row starts with a square tile: a picture, a file type, or what kind of text.
            Rectangle tile = new Rectangle(x, card.Y + (card.Height - S(44)) / 2, S(44), S(44));
            if (entry.IsText)
            {
                bool isLink = ClipActions.IsLink(entry);
                ClipUi.FillRounded(g, isLink ? Color.FromArgb(27, 37, 54) : ClipUi.Field, tile, S(11));
                int size = S(18);
                ClipUi.DrawIcon(g, isLink ? "link" : "text", new RectangleF(tile.X + (tile.Width - size) / 2f, tile.Y + (tile.Height - size) / 2f, size, size),
                    isLink ? ClipUi.Accent : ClipUi.Muted, ClipUi.Field);
            }
            else
            {
                DrawVisual(g, entry, tile);
            }
            x = tile.Right + S(14);
            int width = Math.Max(S(20), right - x);
            string meta = string.Join("  ·  ", MetaOf(entry));
            int metaH = ClipUi.SmallFont.Height;
            TextFormatFlags one = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;
            if (entry.IsText)
            {
                bool link = ClipActions.IsLink(entry);
                string text = ClipActions.Snippet(entry.Text, 400);
                int lineH = ClipUi.UiFont.Height;
                int textX = x;
                string[] lines = link ? new[] { text } : ClipActions.TwoLines(text, ClipUi.UiFont, width);
                int textH = lines.Length * lineH;
                int top = card.Y + (card.Height - (textH + S(5) + metaH)) / 2;
                if (link)
                {
                    TextRenderer.DrawText(g, text, ClipUi.UiFont, new Rectangle(textX, top, right - textX, lineH), Color.FromArgb(147, 197, 253), one);
                }
                else
                {
                    for (int i = 0; i < lines.Length; i++)
                    {
                        TextRenderer.DrawText(g, lines[i], ClipUi.UiFont, new Rectangle(x, top + i * lineH, width, lineH), ClipUi.Ink, one);
                    }
                }
                TextRenderer.DrawText(g, meta, ClipUi.SmallFont, new Rectangle(x, top + textH + S(5), width, metaH), ClipUi.Dim, one);
            }
            else
            {
                int lineH = ClipUi.UiFont.Height;
                int top = card.Y + (card.Height - (lineH + S(5) + metaH)) / 2;
                TextRenderer.DrawText(g, ClipActions.TitleOf(entry), ClipUi.UiFont, new Rectangle(x, top, width, lineH), ClipUi.Ink, one);
                TextRenderer.DrawText(g, meta, ClipUi.SmallFont, new Rectangle(x, top + lineH + S(5), width, metaH), ClipUi.Dim, one);
            }
        }

        private void ListClicked(object sender, MouseEventArgs e)
        {
            int index = list.IndexAt(e.Location);
            if (index < 0 || index >= shown.Count) return;
            ClipEntry entry = shown[index];
            if (e.Button == MouseButtons.Right)
            {
                list.SelectedIndex = index;
                ShowMenu(entry, list, e.Location);
                return;
            }
            if (e.Button != MouseButtons.Left) return;
            Rectangle[] actions = RowActions(CardOf(list.RowBounds(index)));
            if (actions[0].Contains(e.Location))
            {
                TogglePin(entry);
                return;
            }
            if (actions[1].Contains(e.Location))
            {
                OpenViewer(entry, false);
                return;
            }
            if (actions[2].Contains(e.Location))
            {
                list.SelectedIndex = index;
                DeleteItem(entry);
                return;
            }
            // One click pastes, as in Win+V.
            list.SelectedIndex = index;
            PasteCurrent(false);
        }

        // ---- the preview ----------------------------------------------------------------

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

        private void UpdateToolbar(ClipEntry entry)
        {
            bool any = entry != null;
            foreach (FlatButton b in new[] { pasteBtn, copyBtn, pinBtn, viewBtn, moreBtn, deleteBtn }) b.Enabled = any;
            SetShown(editBtn, any && entry.IsText);
            if (any)
            {
                pinBtn.Text = entry.Pinned ? "Desafixar" : "Fixar";
                pinBtn.IconName = entry.Pinned ? "pinned" : "pin";
                pinBtn.Checked = entry.Pinned;
            }
            LayoutToolbar();
        }

        private void ShowPreview()
        {
            previewTimer.Stop();
            if (IsDisposed || editing) return;
            ClipEntry entry = Current;
            UpdateToolbar(entry);
            string key = entry == null ? null : entry.Id + ":" + entry.LastAt + ":" + (entry.IsText ? entry.Text.Length : 0);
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
                    "  ·  " + ClipActions.FormatBytes(entry.BlobBytes) + Origin(entry);
            }
            else if (entry.IsFiles)
            {
                bool ok = SetPicture(ClipActions.FirstPicture(store, entry));
                picture.Dock = DockStyle.Top;
                picture.Height = Math.Max(S(120), contentHost.ClientSize.Height * 3 / 5);
                picture.Visible = ok;
                previewGap.Visible = ok;
                previewText.Visible = true;
                previewText.Text = ClipActions.FileListing(entry, PathExists, 200);
                List<string> info = new List<string>();
                int plainFiles = entry.Files.Count - entry.Folders;
                if (plainFiles > 0) info.Add(plainFiles == 1 ? "1 arquivo" : plainFiles + " arquivos");
                if (entry.Folders > 0) info.Add(entry.Folders == 1 ? "1 pasta" : entry.Folders + " pastas");
                if (entry.FilesBytes > 0) info.Add(ClipActions.FormatBytes(entry.FilesBytes));
                previewInfo.Text = string.Join("  ·  ", info) + Origin(entry) + "  ·  Shift+Enter cola os caminhos como texto";
            }
            else
            {
                picture.Visible = false;
                previewText.Visible = true;
                string text = entry.Text.Length > MaxPreviewChars ? entry.Text.Substring(0, MaxPreviewChars) + "\r\n\r\n... (Ctrl+O mostra tudo)" : entry.Text;
                previewText.Text = ClipActions.ForTextBox(text);
                int lines = ClipActions.LineCount(entry.Text);
                List<string> info = new List<string>();
                info.Add(entry.Text.Length.ToString("N0", ClipUi.PtBr) + " caracteres");
                if (lines > 1) info.Add(lines.ToString("N0", ClipUi.PtBr) + " linhas");
                if (!string.IsNullOrEmpty(entry.Html) || !string.IsNullOrEmpty(entry.Rtf)) info.Add("com formatacao");
                previewInfo.Text = string.Join("  ·  ", info) + Origin(entry);
            }
            previewText.SelectionStart = 0;
            previewText.SelectionLength = 0;
        }

        private static string Origin(ClipEntry entry)
        {
            string s = string.IsNullOrEmpty(entry.Source) ? string.Empty : "  ·  de " + entry.Source;
            s += "  ·  " + ClipActions.When(entry.LastAt).ToString("dd/MM HH:mm");
            if (entry.Count > 1) s += "  ·  copiado " + entry.Count + " vezes";
            return s;
        }

        // ---- actions --------------------------------------------------------------------

        private void PasteCurrent(bool plain)
        {
            ClipEntry entry = Current;
            if (entry == null || editing) return;
            pasting = true;
            string problem = ClipActions.PutOnClipboard(store, entry, plain);
            if (problem != null)
            {
                footer.Error(problem);
                pasting = false;
                return;
            }
            store.Bump(entry.Id);
            Hide();
            IntPtr target = returnTo;
            Close();
            ClipActions.SendPaste(target);
        }

        private void CopyCurrent()
        {
            ClipEntry entry = Current;
            if (entry == null) return;
            string problem = ClipActions.PutOnClipboard(store, entry, false);
            if (problem != null)
            {
                footer.Error(problem);
                return;
            }
            store.Bump(entry.Id);
            footer.Toast("Copiado: e so colar com Ctrl+V onde quiser");
        }

        private void TogglePin(ClipEntry entry)
        {
            if (entry == null) return;
            store.TogglePin(entry.Id);
            footer.Toast(entry.Pinned ? "Fixado: fica no topo e nunca sai sozinho" : "Desafixado: volta a seguir os limites do historico");
        }

        private void DeleteItem(ClipEntry entry)
        {
            if (entry == null) return;
            if (entry.Pinned && deleteArmedId != entry.Id)
            {
                deleteArmedId = entry.Id;
                footer.Toast("Esse item esta fixado. Apague de novo para confirmar.", true, null, null, 4000);
                return;
            }
            deleteArmedId = null;
            int position = list.SelectedIndex;
            store.Discard(undoEntry);
            int index;
            undoEntry = store.Detach(entry.Id, out index);
            undoIndex = index;
            if (undoEntry == null) return;
            if (shown.Count > 0) list.SelectedIndex = Math.Max(0, Math.Min(position, shown.Count - 1));
            string title = ClipActions.Snippet(ClipActions.TitleOf(entry), 60);
            footer.Toast("Apagado: " + title, false, "Desfazer (Ctrl+Z)", Undo, 7000);
        }

        private void Undo()
        {
            if (undoEntry == null) return;
            ClipEntry back = undoEntry;
            undoEntry = null;
            store.Restore(back, undoIndex);
            int i = shown.IndexOf(back);
            if (i >= 0) list.SelectedIndex = i;
            footer.Toast("Voltou para o historico");
        }

        private void OpenViewer(ClipEntry entry, bool edit)
        {
            if (entry == null) return;
            if (editing) SaveEdit(false);
            pasting = true;
            ClipViewerForm.Open(store, entry, returnTo, edit);
            Close();
        }

        private void HoldOpen(Action action)
        {
            holdOpen++;
            try
            {
                action();
            }
            finally
            {
                holdOpen--;
            }
            if (!IsDisposed && !ContainsFocus && Form.ActiveForm != this) Activate();
        }

        private void ShowMenu(ClipEntry entry, Control anchor, Point at)
        {
            if (entry == null || editing) return;
            if (menu != null) menu.Dispose();
            menu = PoreMenu.Create();
            AddItem("Colar", "paste", "Enter", () => PasteCurrent(false), true);
            if (!entry.IsImage) AddItem(entry.IsFiles ? "Colar os caminhos como texto" : "Colar sem formatação", "plain", "Shift+Enter", () => PasteCurrent(true), true);
            AddItem("Copiar", "copy", "Ctrl+C", CopyCurrent, true);
            menu.Items.Add(PoreMenu.Separator());
            AddItem(entry.Pinned ? "Desafixar" : "Fixar no topo", entry.Pinned ? "pinned" : "pin", "Ctrl+P", () => TogglePin(entry), true);
            if (entry.IsText) AddItem("Editar texto", "edit", "Ctrl+E", BeginEdit, true);
            AddItem("Ver em tela grande", "expand", "Ctrl+O", () => OpenViewer(entry, false), true);
            if (ClipActions.IsLink(entry))
            {
                AddItem("Abrir link no navegador", "link", null, () =>
                {
                    if (!ClipActions.OpenLink(entry)) footer.Error("Esse link não abre");
                }, true);
            }
            if (!entry.IsImage) AddItem("Salvar como nota no pore.", "note", "Ctrl+S", () => ClipActions.SaveAsNote(this, entry, footer), true);
            if (entry.IsImage)
            {
                AddItem("Salvar imagem como...", "download", null, () => HoldOpen(() =>
                {
                    string problem = ClipActions.SaveImageAs(this, store, entry);
                    if (problem == null) footer.Toast("Imagem salva");
                    else if (problem.Length > 0) footer.Error(problem);
                }), true);
            }
            if (entry.IsFiles)
            {
                AddItem("Mostrar na pasta", "folder", null, () =>
                {
                    if (!ClipActions.ShowInFolder(entry)) footer.Error("Esse arquivo não existe mais");
                }, MissingCount(entry) < entry.Files.Count);
            }
            menu.Items.Add(PoreMenu.Separator());
            ToolStripMenuItem del = AddItem("Apagar do histórico", "trash", "Del", () => DeleteItem(entry), true);
            del.Tag = "danger";
            holdOpen++;
            menu.Closed += (s, e) =>
            {
                holdOpen--;
                BeginInvoke((Action)(() =>
                {
                    if (!IsDisposed && !pasting && holdOpen == 0 && Form.ActiveForm != this) CloseQuietly();
                }));
            };
            menu.Show(anchor, at);
        }

        private ToolStripMenuItem AddItem(string text, string icon, string keys, Action run, bool enabled)
        {
            ToolStripMenuItem item = PoreMenu.Item(text, icon, keys);
            item.Enabled = enabled;
            item.Click += (s, e) => BeginInvoke(run);
            menu.Items.Add(item);
            return item;
        }

        // ---- editing --------------------------------------------------------------------

        private void BeginEdit()
        {
            ClipEntry entry = Current;
            if (entry == null || !entry.IsText || editing) return;
            if (entry.Text.Length > MaxPreviewChars)
            {
                OpenViewer(entry, true);
                return;
            }
            editing = true;
            editingId = entry.Id;
            escArmed = false;
            list.Frozen = true;
            previewText.ReadOnly = false;
            previewText.TabStop = true;
            previewText.BackColor = ClipUi.Field;
            contentHost.BackColor = ClipUi.Field;
            previewText.Text = ClipActions.ForTextBox(entry.Text);
            foreach (Control c in new Control[] { pasteBtn, copyBtn, pinBtn, editBtn, viewBtn, moreBtn, deleteBtn }) SetShown(c, false);
            SetShown(saveEditBtn, true);
            SetShown(cancelEditBtn, true);
            SetShown(editHint, true);
            LayoutToolbar();
            previewInfo.Text = "Editando: ao salvar, o texto fica sem a formatacao original (negrito, links...)";
            footer.SetHints("Ctrl+S", "salvar", "Esc", "cancelar", "Enter", "nova linha");
            previewText.Focus();
            previewText.SelectionStart = previewText.TextLength;
            previewText.SelectionLength = 0;
            previewText.ScrollToCaret();
        }

        private bool EditDirty()
        {
            ClipEntry entry = store.Items.FirstOrDefault(e => e.Id == editingId);
            return entry != null && ClipActions.FromTextBox(previewText.Text, entry.Text) != entry.Text;
        }

        private void SaveEdit(bool tell)
        {
            if (!editing) return;
            ClipEntry entry = store.Items.FirstOrDefault(e => e.Id == editingId);
            if (entry != null && EditDirty())
            {
                string text = ClipActions.FromTextBox(previewText.Text, entry.Text);
                if (!store.UpdateText(entry.Id, text))
                {
                    if (tell) footer.Error("Um texto vazio nao pode ser salvo: apague o item se nao quiser mais");
                    if (tell) return;
                }
                else if (tell)
                {
                    footer.Toast("Edicao salva");
                }
            }
            EndEdit();
        }

        private void CancelEdit(bool force)
        {
            if (!editing) return;
            if (!force && EditDirty() && !escArmed)
            {
                escArmed = true;
                footer.Toast("Esc de novo descarta o que voce mudou  ·  Ctrl+S salva", true, null, null, 4000);
                return;
            }
            EndEdit();
            footer.Toast("Edicao descartada");
        }

        private void EndEdit()
        {
            editing = false;
            editingId = null;
            escArmed = false;
            list.Frozen = false;
            previewText.ReadOnly = true;
            previewText.TabStop = false;
            previewText.BackColor = ClipUi.Surface;
            contentHost.BackColor = ClipUi.Surface;
            foreach (Control c in new Control[] { pasteBtn, copyBtn, pinBtn, viewBtn, moreBtn, deleteBtn }) SetShown(c, true);
            SetShown(saveEditBtn, false);
            SetShown(cancelEditBtn, false);
            SetShown(editHint, false);
            previewKey = null;
            ListHints();
            ShowPreview();
            if (!IsDisposed) search.Focus();
        }

        // ---- settings -------------------------------------------------------------------

        private Panel BuildSettings()
        {
            Panel panel = new Panel();
            panel.Dock = DockStyle.Fill;
            panel.BackColor = ClipUi.Bg;
            panel.AutoScroll = true;
            ClipUi.DarkScrollbars(panel);

            FlatButton back = new FlatButton("Voltar", "back", ButtonLook.Ghost);
            back.Height = S(34);
            back.FitWidth();
            back.Click += (s, e) => CloseSettings();
            panel.Controls.Add(back);
            Label title = ClipUi.MakeLabel("Memoria do historico", ClipUi.TitleFont, ClipUi.Ink);
            panel.Controls.Add(title);
            countLabel = ClipUi.MakeLabel(string.Empty, ClipUi.UiFont, ClipUi.Muted);
            panel.Controls.Add(countLabel);

            Label itemsTitle = ClipUi.MakeLabel("Quantos itens guardar", ClipUi.SectionFont, ClipUi.Ink);
            Label itemsText = ClipUi.MakeLabel("Passando disso, os mais antigos saem. Os fixados nao contam e nunca saem sozinhos.", ClipUi.UiFont, ClipUi.Muted);
            itemChips = ChipRow(panel, ClipboardStore.ItemChoices.Select(n => n.ToString("N0", ClipUi.PtBr)).ToArray(), i =>
            {
                pickItems = i;
                RefreshSettings(true);
            });

            Label spaceTitle = ClipUi.MakeLabel("Espaco para imagens e arquivos", ClipUi.SectionFont, ClipUi.Ink);
            usageLabel = ClipUi.MakeLabel(string.Empty, ClipUi.UiFont, ClipUi.Muted);
            usageBar = new UsageBar();
            usageBar.Width = S(420);
            panel.Controls.Add(usageBar);
            spaceChips = ChipRow(panel, ClipboardStore.MegabyteChoices.Select(mb => mb >= 1024 ? (mb / 1024) + " GB" : mb + " MB").ToArray(), i =>
            {
                pickSpace = i;
                RefreshSettings(true);
            });

            Label daysTitle = ClipUi.MakeLabel("Apagar sozinho o que nao for usado ha", ClipUi.SectionFont, ClipUi.Ink);
            Label daysText = ClipUi.MakeLabel("Conta da ultima vez que o item foi copiado ou colado. Os fixados ficam.", ClipUi.UiFont, ClipUi.Muted);
            dayChips = ChipRow(panel, new[] { "Nunca", "1 dia", "1 semana", "1 mes", "3 meses", "1 ano" }, i =>
            {
                pickDays = i;
                RefreshSettings(true);
            });

            Label keepTitle = ClipUi.MakeLabel("O que guardar", ClipUi.SectionFont, ClipUi.Ink);
            Label keepText = ClipUi.MakeLabel("Texto e sempre guardado. Senhas de gerenciadores (Bitwarden, 1Password...) nunca entram.", ClipUi.UiFont, ClipUi.Muted);
            imagesToggle = Toggle(panel, "Imagens e GIFs", () =>
            {
                store.KeepImages = !store.KeepImages;
                RefreshSettings(false);
            });
            filesToggle = Toggle(panel, "Arquivos copiados", () =>
            {
                store.KeepFiles = !store.KeepFiles;
                RefreshSettings(false);
            });
            pauseToggle = Toggle(panel, "Pausar o historico", () =>
            {
                store.Paused = !store.Paused;
                Refill();
                RefreshSettings(false);
            });

            applyBtn = new FlatButton("Aplicar limites", "check", ButtonLook.Primary);
            applyBtn.Height = S(36);
            applyBtn.Click += (s, e) => ApplySettings();
            panel.Controls.Add(applyBtn);
            applyStatus = ClipUi.MakeLabel(string.Empty, ClipUi.UiFont, ClipUi.Muted);
            panel.Controls.Add(applyStatus);
            clearBtn = new FlatButton("Limpar nao fixados", "trash", ButtonLook.Danger);
            clearBtn.Height = S(36);
            clearBtn.Click += (s, e) => ClearUnpinned();
            panel.Controls.Add(clearBtn);
            Label privacy = ClipUi.MakeLabel("Tudo fica so neste PC, criptografado com a sua conta do Windows. Nunca vai para a nuvem.", ClipUi.SmallFont, ClipUi.Dim);
            Label clearTitle = ClipUi.MakeLabel("Limpar o historico", ClipUi.SectionFont, ClipUi.Ink);
            Label clearText = ClipUi.MakeLabel("Apaga tudo que nao esta fixado. Nao da para desfazer.", ClipUi.UiFont, ClipUi.Muted);
            Panel bottomPad = new Panel();
            bottomPad.Size = new Size(1, 1);
            bottomPad.BackColor = ClipUi.Bg;
            panel.Controls.Add(bottomPad);

            foreach (Label l in new[] { itemsTitle, itemsText, spaceTitle, usageLabel, daysTitle, daysText, keepTitle, keepText, clearTitle, clearText, privacy })
            {
                panel.Controls.Add(l);
            }

            layoutSettings = () =>
            {
                int width = panel.ClientSize.Width;
                bool twoColumns = width >= S(940);
                int left = S(32);
                int y = S(14) + panel.AutoScrollPosition.Y;
                back.Location = new Point(S(18), y);
                title.Location = new Point(back.Right + S(14), y + (back.Height - title.Height) / 2);
                countLabel.Location = new Point(title.Right + S(14), y + (back.Height - countLabel.Height) / 2 + S(1));
                y += S(54);
                int top = y;
                int leftWidth = twoColumns ? S(520) : width - left * 2;
                foreach (Label l in new[] { itemsText, usageLabel, daysText }) ClipUi.FitLabel(l, leftWidth);

                // Limits, then the button that applies them.
                y = Section(itemsTitle, itemsText, left, y);
                y = PlaceChips(itemChips, left, y) + S(24);
                y = Section(spaceTitle, usageLabel, left, y);
                usageBar.Location = new Point(left, y - S(4));
                usageBar.Width = Math.Min(S(480), Math.Max(S(200), leftWidth));
                y += S(12);
                y = PlaceChips(spaceChips, left, y) + S(24);
                y = Section(daysTitle, daysText, left, y);
                y = PlaceChips(dayChips, left, y) + S(26);
                applyBtn.Location = new Point(left, y);
                ClipUi.FitLabel(applyStatus, Math.Max(S(120), left + leftWidth - applyBtn.Right - S(14)));
                applyStatus.Location = new Point(applyBtn.Right + S(14), y + (applyBtn.Height - applyStatus.Height) / 2);
                y += applyBtn.Height;

                // What is kept, clearing and privacy: beside the limits when there is room.
                int col = twoColumns ? left + leftWidth + S(48) : left;
                int colWidth = twoColumns ? width - col - S(32) : width - left * 2;
                y = twoColumns ? top : y + S(30);
                foreach (Label l in new[] { keepText, clearText, privacy }) ClipUi.FitLabel(l, colWidth);
                y = Section(keepTitle, keepText, col, y);
                if (twoColumns)
                {
                    foreach (FlatButton b in new[] { imagesToggle, filesToggle, pauseToggle })
                    {
                        b.FitWidth();
                        b.Location = new Point(col, y);
                        y = b.Bottom + S(8);
                    }
                    y += S(16);
                }
                else
                {
                    y = PlaceChips(new[] { imagesToggle, filesToggle, pauseToggle }, col, y) + S(24);
                }
                y = Section(clearTitle, clearText, col, y);
                clearBtn.Location = new Point(col, y);
                y = clearBtn.Bottom + S(24);
                privacy.Location = new Point(col, y);
                // Room below the last line when it scrolls.
                bottomPad.Location = new Point(0, Math.Max(privacy.Bottom, applyBtn.Bottom) + S(16));
            };
            panel.Resize += (s, e) => layoutSettings();
            return panel;
        }

        private static int Section(Label title, Label text, int left, int y)
        {
            title.Location = new Point(left, y);
            text.Location = new Point(left, y + title.Height + S(3));
            return text.Bottom + S(12);
        }

        private static int PlaceChips(FlatButton[] row, int left, int y)
        {
            int x = left;
            foreach (FlatButton b in row)
            {
                b.FitWidth();
                b.Location = new Point(x, y);
                x = b.Right + S(8);
            }
            return y + (row.Length > 0 ? row[0].Height : 0);
        }

        private FlatButton[] ChipRow(Panel panel, string[] labels, Action<int> pick)
        {
            FlatButton[] row = new FlatButton[labels.Length];
            for (int i = 0; i < labels.Length; i++)
            {
                FlatButton chip = new FlatButton(labels[i], null, ButtonLook.Chip);
                chip.Height = S(32);
                int index = i;
                chip.Click += (s, e) => pick(index);
                row[i] = chip;
                panel.Controls.Add(chip);
            }
            return row;
        }

        private FlatButton Toggle(Panel panel, string text, Action flip)
        {
            FlatButton b = new FlatButton(text, "box", ButtonLook.Chip);
            b.Height = S(32);
            b.Click += (s, e) => flip();
            panel.Controls.Add(b);
            return b;
        }

        private static void SetToggle(FlatButton b, bool on)
        {
            b.Checked = on;
            b.IconName = on ? "boxcheck" : "box";
        }

        private void OpenSettings()
        {
            if (editing) SaveEdit(false);
            pickItems = Array.IndexOf(ClipboardStore.ItemChoices, store.MaxItems);
            pickSpace = Array.IndexOf(ClipboardStore.MegabyteChoices, (int)(store.MaxBlobBytes / (1024 * 1024)));
            pickDays = Array.IndexOf(ClipboardStore.DayChoices, store.KeepDays);
            applyArmed = false;
            clearArmed = false;
            searchRow.Visible = false;
            chipsRow.Visible = false;
            body.Visible = false;
            settingsPanel.Visible = true;
            footer.SetHints("Esc", "voltar para a lista");
            RefreshSettings(true);
            settingsPanel.Focus();
        }

        private void ListHints()
        {
            footer.SetHints("Enter", "colar", "Shift+Enter", "sem formatacao", "Ctrl+1-9", "colar o item",
                "Ctrl+P", "fixar", "Ctrl+E", "editar", "Ctrl+O", "ver tudo", "Del", "apagar", "Tab", "filtro",
                "Ctrl+,", "memoria");
        }

        private void CloseSettings()
        {
            settingsPanel.Visible = false;
            searchRow.Visible = true;
            chipsRow.Visible = true;
            body.Visible = true;
            ListHints();
            Refill();
            search.Focus();
        }

        private int PickedItems()
        {
            return pickItems >= 0 ? ClipboardStore.ItemChoices[pickItems] : store.MaxItems;
        }

        private long PickedBytes()
        {
            return pickSpace >= 0 ? ClipboardStore.MegabyteChoices[pickSpace] * 1024L * 1024 : store.MaxBlobBytes;
        }

        private int PickedDays()
        {
            return pickDays >= 0 ? ClipboardStore.DayChoices[pickDays] : store.KeepDays;
        }

        private void RefreshSettings(bool picksChanged)
        {
            if (picksChanged) applyArmed = false;
            for (int i = 0; i < itemChips.Length; i++) itemChips[i].Checked = i == pickItems;
            for (int i = 0; i < spaceChips.Length; i++) spaceChips[i].Checked = i == pickSpace;
            for (int i = 0; i < dayChips.Length; i++) dayChips[i].Checked = i == pickDays;
            SetToggle(imagesToggle, store.KeepImages);
            SetToggle(filesToggle, store.KeepFiles);
            SetToggle(pauseToggle, store.Paused);

            int pinned = store.Items.Count(e => e.Pinned);
            countLabel.Text = store.Items.Count.ToString("N0", ClipUi.PtBr) + " itens agora" +
                (pinned > 0 ? ", " + pinned + (pinned == 1 ? " fixado" : " fixados") : string.Empty);
            long used = store.Items.Where(e => !e.Pinned).Sum(e => e.BlobBytes);
            long budget = PickedBytes();
            usageLabel.Text = "Em uso: " + ClipActions.FormatBytes(used) + " de " + ClipActions.FormatBytes(budget) +
                ". Texto quase nao ocupa espaco; imagens e arquivos sim.";
            usageBar.Value = budget > 0 ? (double)used / budget : 0;

            bool changed = PickedItems() != store.MaxItems || PickedBytes() != store.MaxBlobBytes || PickedDays() != store.KeepDays;
            int gone = changed ? store.CountOverflow(PickedItems(), PickedBytes(), PickedDays()) : 0;
            applyBtn.Enabled = changed;
            if (applyArmed && gone > 0)
            {
                applyBtn.Text = "Confirmar: apagar " + gone.ToString("N0", ClipUi.PtBr);
                applyBtn.Look = ButtonLook.Danger;
                applyBtn.IconName = "trash";
            }
            else
            {
                applyArmed = false;
                applyBtn.Text = "Aplicar limites";
                applyBtn.Look = ButtonLook.Primary;
                applyBtn.IconName = "check";
            }
            applyBtn.FitWidth();
            if (!changed) applyStatus.Text = "Esses sao os limites atuais.";
            else if (gone == 0) applyStatus.Text = "Nada sera apagado agora.";
            else applyStatus.Text = gone.ToString("N0", ClipUi.PtBr) + (gone == 1 ? " item antigo vai sair" : " itens antigos vao sair") + " (fixados ficam).";
            applyStatus.ForeColor = gone > 0 ? Color.FromArgb(253, 186, 116) : ClipUi.Muted;

            int unpinned = store.Items.Count(e => !e.Pinned);
            clearBtn.Enabled = unpinned > 0;
            clearBtn.Text = clearArmed ? "Confirmar: apagar " + unpinned.ToString("N0", ClipUi.PtBr) : "Limpar nao fixados";
            clearBtn.FitWidth();
            // Widths changed with the texts: place everything again.
            layoutSettings();
        }

        private void ApplySettings()
        {
            int gone = store.CountOverflow(PickedItems(), PickedBytes(), PickedDays());
            if (gone > 0 && !applyArmed)
            {
                applyArmed = true;
                RefreshSettings(false);
                return;
            }
            applyArmed = false;
            int removed = store.ApplyLimits(PickedItems(), PickedBytes(), PickedDays());
            RefreshSettings(false);
            footer.Toast(removed > 0
                ? "Limites salvos: " + removed.ToString("N0", ClipUi.PtBr) + (removed == 1 ? " item antigo saiu" : " itens antigos sairam")
                : "Limites salvos");
        }

        private void ClearUnpinned()
        {
            if (!clearArmed)
            {
                clearArmed = true;
                RefreshSettings(false);
                return;
            }
            clearArmed = false;
            store.Discard(undoEntry);
            undoEntry = null;
            int removed = store.ClearUnpinned();
            store.SaveNow();
            RefreshSettings(false);
            footer.Toast(removed.ToString("N0", ClipUi.PtBr) + " itens apagados. Os fixados ficaram.");
        }

        // ---- keys -----------------------------------------------------------------------

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (!editing && !settingsPanel.Visible && (keyData == Keys.Tab || keyData == (Keys.Tab | Keys.Shift)))
            {
                int next = ((int)filter + (keyData == Keys.Tab ? 1 : chips.Count - 1)) % chips.Count;
                SetFilter((Filter)next);
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void HandleKey(object sender, KeyEventArgs e)
        {
            if (settingsPanel.Visible)
            {
                if (e.KeyCode == Keys.Escape) CloseSettings();
                else return;
                e.Handled = true;
                e.SuppressKeyPress = true;
                return;
            }
            if (editing)
            {
                if (e.KeyCode == Keys.Escape) CancelEdit(false);
                else if (e.Control && (e.KeyCode == Keys.S || e.KeyCode == Keys.Enter)) SaveEdit(true);
                // A multi-line TextBox has no Ctrl+A of its own.
                else if (e.Control && e.KeyCode == Keys.A) previewText.SelectAll();
                else return;
                e.Handled = true;
                e.SuppressKeyPress = true;
                return;
            }

            ClipEntry current = Current;
            if (e.KeyCode == Keys.Escape)
            {
                if (search.TextLength > 0) search.Text = string.Empty;
                else Close();
            }
            else if (e.KeyCode == Keys.Down || e.KeyCode == Keys.Up)
            {
                if (shown.Count > 0) list.SelectedIndex = Math.Max(0, Math.Min(shown.Count - 1, list.SelectedIndex + (e.KeyCode == Keys.Down ? 1 : -1)));
            }
            else if (e.KeyCode == Keys.PageDown || e.KeyCode == Keys.PageUp)
            {
                int step = Math.Max(1, list.VisibleRows - 1) * (e.KeyCode == Keys.PageDown ? 1 : -1);
                if (shown.Count > 0) list.SelectedIndex = Math.Max(0, Math.Min(shown.Count - 1, list.SelectedIndex + step));
            }
            else if (e.Control && (e.KeyCode == Keys.Home || e.KeyCode == Keys.End))
            {
                if (shown.Count > 0) list.SelectedIndex = e.KeyCode == Keys.Home ? 0 : shown.Count - 1;
            }
            else if (e.KeyCode == Keys.Enter)
            {
                PasteCurrent(e.Shift);
            }
            else if (e.Control && e.KeyCode >= Keys.D1 && e.KeyCode <= Keys.D9)
            {
                int index = e.KeyCode - Keys.D1;
                if (index < shown.Count)
                {
                    list.SelectedIndex = index;
                    PasteCurrent(e.Shift);
                }
            }
            else if (e.Control && e.KeyCode == Keys.P)
            {
                TogglePin(current);
            }
            else if (e.Control && e.KeyCode == Keys.E)
            {
                BeginEdit();
            }
            else if (e.Control && e.KeyCode == Keys.O)
            {
                OpenViewer(current, false);
            }
            else if (e.Control && e.KeyCode == Keys.S && current != null)
            {
                ClipActions.SaveAsNote(this, current, footer);
            }
            else if (e.Control && e.KeyCode == Keys.C && search.SelectionLength == 0)
            {
                CopyCurrent();
            }
            else if (e.Control && e.KeyCode == Keys.Z && undoEntry != null && search.TextLength == 0)
            {
                Undo();
            }
            else if (e.KeyCode == Keys.Delete && current != null && (e.Control || search.TextLength == 0 || search.SelectionStart == search.TextLength))
            {
                DeleteItem(current);
            }
            else if (e.Control && e.KeyCode == Keys.Oemcomma)
            {
                OpenSettings();
            }
            else if (e.Control && e.KeyCode == Keys.F)
            {
                search.Focus();
                search.SelectAll();
            }
            else if (e.Control && e.KeyCode == Keys.Back && search.Focused)
            {
                // A single-line TextBox types a box character for Ctrl+Backspace: delete the word instead.
                int end = search.SelectionStart;
                int start = end;
                while (start > 0 && char.IsWhiteSpace(search.Text[start - 1])) start--;
                while (start > 0 && !char.IsWhiteSpace(search.Text[start - 1])) start--;
                search.Text = search.Text.Remove(start, end - start);
                search.SelectionStart = start;
            }
            else if ((e.KeyCode == Keys.Apps || (e.Shift && e.KeyCode == Keys.F10)) && current != null)
            {
                Rectangle row = list.RowBounds(list.SelectedIndex);
                ShowMenu(current, list, new Point(row.X + S(40), row.Bottom - S(8)));
            }
            else
            {
                return;
            }
            e.Handled = true;
            e.SuppressKeyPress = true;
        }

        private void CloseQuietly()
        {
            if (IsDisposed) return;
            Close();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                previewTimer.Dispose();
                hoverTimer.Dispose();
                tips.Dispose();
                if (menu != null) menu.Dispose();
                ClearPicture();
                foreach (Image thumb in thumbs.Values)
                {
                    if (thumb != null) thumb.Dispose();
                }
                thumbs.Clear();
            }
            base.Dispose(disposing);
        }
    }

    /// <summary>
    /// One item in a large, resizable window: the whole text (wrapped, bigger, monospaced, or
    /// edited), a picture at full size, or every file of a copy.
    /// </summary>
    internal sealed class ClipViewerForm : Form
    {
        private readonly ClipboardStore store;
        private readonly ClipEntry entry;
        private readonly IntPtr returnTo;
        private readonly Panel toolbar;
        private readonly Panel host;
        private readonly HintBar status;
        private readonly TextBox text;
        private readonly Panel imageHost;
        private readonly PictureBox picture;
        private readonly ToolTip tips = new ToolTip();
        private readonly List<FlatButton> left = new List<FlatButton>();
        private readonly List<FlatButton> right = new List<FlatButton>();
        private readonly FlatButton pasteBtn;
        private readonly FlatButton copyBtn;
        private readonly FlatButton pinBtn;
        private readonly FlatButton editBtn;
        private readonly FlatButton saveBtn;
        private readonly FlatButton cancelBtn;
        private readonly FlatButton wrapBtn;
        private readonly FlatButton monoBtn;
        private readonly FlatButton fitBtn;
        private readonly FlatButton deleteBtn;
        private MemoryStream pictureStream;
        private bool editing;
        private bool escArmed;
        private bool deleteArmed;
        private bool removed;
        private bool fit = true;
        private bool mono;
        private float fontSize = 11f;
        private readonly HashSet<Control> hidden = new HashSet<Control>();

        private void SetShown(Control c, bool show)
        {
            if (show) hidden.Remove(c);
            else hidden.Add(c);
            c.Visible = show;
        }

        private static int S(int px)
        {
            return ClipUi.S(px);
        }

        public static void Open(ClipboardStore store, ClipEntry entry, IntPtr returnTo, bool edit)
        {
            ClipViewerForm form = new ClipViewerForm(store, entry, returnTo);
            form.Show();
            form.Activate();
            ClipActions.Focus(form.Handle);
            if (edit) form.BeginEdit();
        }

        private ClipViewerForm(ClipboardStore store, ClipEntry entry, IntPtr returnTo)
        {
            this.store = store;
            this.entry = entry;
            this.returnTo = returnTo;
            string title = ClipActions.Snippet(ClipActions.TitleOf(entry), 70);
            Text = (title.Length > 0 ? title : "Copia") + " — pore.";
            BackColor = ClipUi.Bg;
            ForeColor = ClipUi.Ink;
            Font = ClipUi.UiFont;
            KeyPreview = true;
            ShowInTaskbar = true;
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(S(560), S(380));
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            Size = new Size(Math.Min(area.Width - S(40), S(1040)), Math.Min(area.Height - S(40), S(740)));
            Location = new Point(area.Left + (area.Width - Width) / 2, area.Top + (area.Height - Height) / 2);
            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                // default icon
            }

            toolbar = new Panel();
            toolbar.Dock = DockStyle.Top;
            toolbar.Height = S(58);
            toolbar.BackColor = ClipUi.Bg;
            toolbar.Paint += (s, e) =>
            {
                using (Pen pen = new Pen(ClipUi.Line))
                {
                    e.Graphics.DrawLine(pen, 0, toolbar.Height - 1, toolbar.Width, toolbar.Height - 1);
                }
            };
            toolbar.Resize += (s, e) => LayoutToolbar();

            pasteBtn = Add(left, "Colar", "paste", ButtonLook.Primary, "Cola no app em que voce estava (Ctrl+Enter)", () => Paste(false));
            copyBtn = Add(left, "Copiar", "copy", ButtonLook.Normal, "Copiar tudo (Ctrl+Shift+C)", Copy);
            pinBtn = Add(left, "Fixar", "pin", ButtonLook.Normal, "Fixar no topo do historico (Ctrl+P)", TogglePin);
            editBtn = Add(left, "Editar", "edit", ButtonLook.Normal, "Editar o texto (Ctrl+E)", BeginEdit);
            saveBtn = Add(left, "Salvar", "check", ButtonLook.Primary, "Salvar a edicao (Ctrl+S)", () => SaveEdit(true));
            cancelBtn = Add(left, "Cancelar", null, ButtonLook.Normal, "Descartar a edicao (Esc)", () => CancelEdit(true));
            deleteBtn = Add(right, string.Empty, "trash", ButtonLook.Ghost, "Apagar do historico", Delete);

            if (entry.IsText)
            {
                wrapBtn = Add(right, "Quebrar linhas", "wrap", ButtonLook.Ghost, "Quebrar linhas longas", () => SetWrap(!text.WordWrap));
                monoBtn = Add(right, "Mono", null, ButtonLook.Ghost, "Fonte monoespacada, para codigo", () =>
                {
                    mono = !mono;
                    ApplyFont();
                });
                Add(right, "A-", null, ButtonLook.Ghost, "Letra menor (Ctrl+-)", () => Zoom(-1f));
                Add(right, "A+", null, ButtonLook.Ghost, "Letra maior (Ctrl++)", () => Zoom(1f));
                if (ClipActions.IsLink(entry))
                {
                    Add(right, "Abrir link", "link", ButtonLook.Ghost, "Abrir no navegador", () =>
                    {
                        if (!ClipActions.OpenLink(entry)) status.Error("Esse link nao abre");
                    });
                }
                Add(right, "Nota", "note", ButtonLook.Ghost, "Salvar como nota no pore.", () => ClipActions.SaveAsNote(this, CurrentEntry(), status));
            }
            else if (entry.IsImage)
            {
                fitBtn = Add(right, "Tamanho real", "expand", ButtonLook.Ghost, "Alternar entre caber na janela e tamanho real (clique na imagem)", ToggleFit);
                Add(right, "Salvar como...", "download", ButtonLook.Ghost, "Salvar a imagem em um arquivo", () =>
                {
                    string problem = ClipActions.SaveImageAs(this, store, entry);
                    if (problem == null) status.Toast("Imagem salva");
                    else if (problem.Length > 0) status.Error(problem);
                });
            }
            else
            {
                Add(right, "Mostrar na pasta", "folder", ButtonLook.Ghost, "Abrir o Explorer no arquivo", () =>
                {
                    if (!ClipActions.ShowInFolder(entry)) status.Error("Esse arquivo nao existe mais");
                });
                Add(right, "Nota", "note", ButtonLook.Ghost, "Salvar a lista como nota no pore.", () => ClipActions.SaveAsNote(this, entry, status));
            }
            SetShown(editBtn, entry.IsText);
            SetShown(saveBtn, false);
            SetShown(cancelBtn, false);

            host = new Panel();
            host.Dock = DockStyle.Fill;
            host.BackColor = ClipUi.Surface;

            text = new TextBox();
            text.Multiline = true;
            text.ReadOnly = true;
            text.BorderStyle = BorderStyle.None;
            text.BackColor = ClipUi.Surface;
            text.ForeColor = ClipUi.Ink;
            text.ScrollBars = ScrollBars.Both;
            text.WordWrap = true;
            text.MaxLength = ClipboardStore.MaxTextChars;
            text.HideSelection = false;
            text.TextChanged += (s, e) =>
            {
                escArmed = false;
                if (editing) UpdateInfo();
            };
            ClipUi.DarkScrollbars(text);

            imageHost = new Panel();
            imageHost.Dock = DockStyle.Fill;
            imageHost.AutoScroll = true;
            imageHost.BackColor = Color.FromArgb(10, 10, 12);
            ClipUi.DarkScrollbars(imageHost);
            picture = new PictureBox();
            picture.BackColor = Color.FromArgb(10, 10, 12);
            picture.Cursor = Cursors.Hand;
            picture.Click += (s, e) => ToggleFit();
            imageHost.Controls.Add(picture);
            imageHost.Resize += (s, e) => PlacePicture();

            status = new HintBar();
            status.Dock = DockStyle.Bottom;

            Controls.Add(host);
            Controls.Add(status);
            Controls.Add(toolbar);

            if (entry.IsImage)
            {
                host.Controls.Add(imageHost);
                if (!SetPicture(store.ReadImage(entry))) status.Error("Essa imagem nao pode ser lida");
                PlacePicture();
                status.SetHints("Clique", "tamanho real / caber", "Ctrl+Enter", "colar", "Esc", "fechar");
            }
            else if (entry.IsFiles)
            {
                byte[] first = ClipActions.FirstPicture(store, entry);
                if (first != null && SetPicture(first))
                {
                    imageHost.Dock = DockStyle.Top;
                    imageHost.Height = S(300);
                    host.Controls.Add(imageHost);
                    PlacePicture();
                }
                text.Text = ClipActions.FileListing(entry, f => File.Exists(f) || Directory.Exists(f), 5000);
                host.Controls.Add(text);
                text.BringToFront();
                status.SetHints("Ctrl+Enter", "colar os arquivos", "Esc", "fechar");
            }
            else
            {
                text.Text = ClipActions.ForTextBox(entry.Text);
                host.Controls.Add(text);
                status.SetHints("Ctrl+Enter", "colar", "Ctrl+E", "editar", "Ctrl+S", "salvar", "Ctrl +/-", "letra", "Esc", "fechar");
            }
            host.Resize += (s, e) => PlaceText();
            ApplyFont();
            SetWrap(true);
            UpdatePin();
            UpdateInfo();

            KeyDown += HandleKey;
            store.Changed += StoreChanged;
            FormClosing += (s, e) =>
            {
                // Closing never loses an edit: what was typed is saved.
                if (editing) SaveEdit(false);
            };
            FormClosed += (s, e) => store.Changed -= StoreChanged;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ClipUi.DarkWindow(Handle, false);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            LayoutToolbar();
            text.SelectionStart = 0;
            text.SelectionLength = 0;
            if (entry.IsText) text.Focus();
        }

        private FlatButton Add(List<FlatButton> side, string label, string icon, ButtonLook look, string tip, Action run)
        {
            FlatButton b = new FlatButton(label, icon, look);
            b.Height = S(34);
            b.FitWidth();
            if (string.IsNullOrEmpty(label)) b.Width = S(34);
            tips.SetToolTip(b, tip);
            b.Click += (s, e) => run();
            side.Add(b);
            toolbar.Controls.Add(b);
            return b;
        }

        private void LayoutToolbar()
        {
            int y = (toolbar.Height - S(34)) / 2;
            int x = S(16);
            foreach (FlatButton b in left)
            {
                if (hidden.Contains(b)) continue;
                b.Location = new Point(x, y);
                x = b.Right + S(6);
            }
            int room = toolbar.Width - S(16) - x - S(16);
            int full = right.Where(b => !hidden.Contains(b)).Sum(b => b.PreferredWidth(false) + S(2));
            bool compact = full > room;
            int r = toolbar.Width - S(16);
            // Delete at the far right; the rest keep their order to its left.
            List<FlatButton> order = new List<FlatButton>();
            if (right.Count > 0) order.Add(right[0]);
            for (int i = right.Count - 1; i >= 1; i--) order.Add(right[i]);
            foreach (FlatButton b in order)
            {
                if (hidden.Contains(b)) continue;
                bool iconless = string.IsNullOrEmpty(b.IconName);
                b.Compact = compact && !iconless;
                b.Width = string.IsNullOrEmpty(b.Text) ? S(34) : b.PreferredWidth(b.Compact);
                r -= b.Width;
                b.Location = new Point(r, y);
                r -= S(2);
            }
        }

        private ClipEntry CurrentEntry()
        {
            return entry;
        }

        private bool SetPicture(byte[] bytes)
        {
            if (bytes == null) return false;
            try
            {
                pictureStream = new MemoryStream(bytes);
                picture.Image = Image.FromStream(pictureStream);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private void PlacePicture()
        {
            Image img = picture.Image;
            if (img == null) return;
            Size room = imageHost.ClientSize;
            if (fit)
            {
                imageHost.AutoScrollMinSize = Size.Empty;
                picture.SizeMode = PictureBoxSizeMode.Zoom;
                picture.Bounds = new Rectangle(S(12), S(12), Math.Max(1, room.Width - S(24)), Math.Max(1, room.Height - S(24)));
            }
            else
            {
                picture.SizeMode = PictureBoxSizeMode.Normal;
                Size size = img.Size;
                int x = Math.Max(0, (room.Width - size.Width) / 2);
                int y = Math.Max(0, (room.Height - size.Height) / 2);
                picture.Bounds = new Rectangle(x + imageHost.AutoScrollPosition.X, y + imageHost.AutoScrollPosition.Y, size.Width, size.Height);
                imageHost.AutoScrollMinSize = size;
            }
        }

        private void ToggleFit()
        {
            if (picture.Image == null) return;
            fit = !fit;
            if (fitBtn != null)
            {
                fitBtn.Text = fit ? "Tamanho real" : "Caber na janela";
                LayoutToolbar();
            }
            PlacePicture();
        }

        // A readable column for prose; the full width when lines are not wrapped.
        private void PlaceText()
        {
            if (!host.Controls.Contains(text)) return;
            if (entry.IsFiles)
            {
                text.Dock = DockStyle.Fill;
                host.Padding = new Padding(S(24), S(16), S(8), S(8));
                return;
            }
            text.Dock = DockStyle.None;
            int pad = S(28);
            int max = text.WordWrap && !mono ? S(860) : int.MaxValue;
            int w = Math.Max(S(200), Math.Min(max, host.ClientSize.Width - pad * 2));
            int x = Math.Max(pad, (host.ClientSize.Width - w) / 2);
            text.Bounds = new Rectangle(x, S(20), Math.Min(w, host.ClientSize.Width - x - S(4)), Math.Max(S(40), host.ClientSize.Height - S(28)));
        }

        private void SetWrap(bool wrap)
        {
            if (!entry.IsText) return;
            text.WordWrap = wrap;
            text.ScrollBars = wrap ? ScrollBars.Vertical : ScrollBars.Both;
            if (wrapBtn != null) wrapBtn.Checked = wrap;
            PlaceText();
        }

        private void ApplyFont()
        {
            Font old = text.Font;
            text.Font = mono ? new Font("Consolas", fontSize - 0.5f) : new Font("Segoe UI", fontSize);
            if (old != null && old != ClipUi.UiFont && old != Font) old.Dispose();
            if (monoBtn != null) monoBtn.Checked = mono;
            PlaceText();
        }

        private void Zoom(float step)
        {
            fontSize = Math.Max(8f, Math.Min(24f, fontSize + step));
            ApplyFont();
            status.Toast("Letra: " + fontSize.ToString("0.#", ClipUi.PtBr) + " pt");
        }

        private void UpdatePin()
        {
            pinBtn.Text = entry.Pinned ? "Desafixar" : "Fixar";
            pinBtn.IconName = entry.Pinned ? "pinned" : "pin";
            pinBtn.Checked = entry.Pinned;
            pinBtn.FitWidth();
            LayoutToolbar();
        }

        private void UpdateInfo()
        {
            List<string> info = new List<string>();
            if (entry.IsText)
            {
                string t = editing ? text.Text : entry.Text;
                info.Add(t.Length.ToString("N0", ClipUi.PtBr) + " caracteres");
                int words = t.Split(new[] { ' ', '\n', '\r', '\t' }, StringSplitOptions.RemoveEmptyEntries).Length;
                info.Add(words.ToString("N0", ClipUi.PtBr) + " palavras");
                int lines = ClipActions.LineCount(t.Replace("\r\n", "\n"));
                if (lines > 1) info.Add(lines.ToString("N0", ClipUi.PtBr) + " linhas");
                if (editing) info.Add("editando");
            }
            else if (entry.IsImage)
            {
                info.Add(entry.Width + " × " + entry.Height);
                info.Add(ClipActions.FormatBytes(entry.BlobBytes));
            }
            else
            {
                info.Add(entry.Files.Count == 1 ? "1 item" : entry.Files.Count + " itens");
                if (entry.FilesBytes > 0) info.Add(ClipActions.FormatBytes(entry.FilesBytes));
            }
            if (!string.IsNullOrEmpty(entry.Source)) info.Add("de " + entry.Source);
            info.Add(ClipActions.When(entry.LastAt).ToString("dd/MM/yyyy HH:mm"));
            if (removed) info.Add("fora do historico");
            status.RightText = string.Join("  ·  ", info);
        }

        private void StoreChanged(object sender, EventArgs e)
        {
            if (IsDisposed) return;
            bool gone = !store.Items.Contains(entry);
            if (gone && !removed)
            {
                removed = true;
                pinBtn.Enabled = false;
                deleteBtn.Enabled = false;
                if (!editing) editBtn.Enabled = false;
                status.Toast("Esse item saiu do historico. O que esta aqui fica ate voce fechar.", true, null, null, 6000);
            }
            UpdatePin();
            UpdateInfo();
        }

        private void Paste(bool plain)
        {
            if (editing) SaveEdit(false);
            string problem = removed && entry.IsText
                ? ClipActions.PutText(entry.Text)
                : ClipActions.PutOnClipboard(store, entry, plain);
            if (problem != null)
            {
                status.Error(problem);
                return;
            }
            if (!removed) store.Bump(entry.Id);
            if (returnTo == IntPtr.Zero)
            {
                status.Toast("Copiado: e so colar com Ctrl+V");
                return;
            }
            Hide();
            Close();
            ClipActions.SendPaste(returnTo);
        }

        private void Copy()
        {
            string problem;
            if (entry.IsText && text.SelectionLength > 0) problem = ClipActions.PutText(text.SelectedText);
            else if (editing || (removed && entry.IsText)) problem = ClipActions.PutText(ClipActions.FromTextBox(text.Text, entry.Text));
            else problem = ClipActions.PutOnClipboard(store, entry, false);
            if (problem != null)
            {
                status.Error(problem);
                return;
            }
            status.Toast(entry.IsText && text.SelectionLength > 0 ? "Trecho copiado" : "Copiado");
        }

        private void TogglePin()
        {
            if (removed) return;
            store.TogglePin(entry.Id);
            status.Toast(entry.Pinned ? "Fixado no topo do historico" : "Desafixado");
        }

        private void Delete()
        {
            if (removed) return;
            if (!deleteArmed)
            {
                deleteArmed = true;
                deleteBtn.Look = ButtonLook.Danger;
                status.Toast("Clique de novo na lixeira para apagar do historico", true, null, null, 4000);
                return;
            }
            editing = false;
            store.Remove(entry.Id);
            Close();
        }

        private void BeginEdit()
        {
            if (!entry.IsText || editing || removed) return;
            editing = true;
            escArmed = false;
            text.ReadOnly = false;
            text.BackColor = ClipUi.Field;
            host.BackColor = ClipUi.Field;
            foreach (FlatButton b in new[] { pasteBtn, copyBtn, pinBtn, editBtn }) SetShown(b, false);
            SetShown(saveBtn, true);
            SetShown(cancelBtn, true);
            LayoutToolbar();
            status.SetHints("Ctrl+S", "salvar", "Esc", "cancelar", "Ctrl +/-", "letra");
            status.Toast("Editando: ao salvar, o texto fica sem a formatacao original");
            text.Focus();
            UpdateInfo();
        }

        private bool Dirty()
        {
            return ClipActions.FromTextBox(text.Text, entry.Text) != entry.Text;
        }

        private void SaveEdit(bool tell)
        {
            if (!editing) return;
            if (Dirty())
            {
                if (!store.UpdateText(entry.Id, ClipActions.FromTextBox(text.Text, entry.Text)))
                {
                    if (tell)
                    {
                        status.Error(text.Text.Trim().Length == 0
                            ? "Um texto vazio nao pode ser salvo: apague o item se nao quiser mais"
                            : "Nao deu para salvar: esse item saiu do historico. Copie o texto antes de fechar.");
                        return;
                    }
                }
                else if (tell)
                {
                    status.Toast("Edicao salva");
                }
            }
            EndEdit();
        }

        private void CancelEdit(bool force)
        {
            if (!editing) return;
            if (!force && Dirty() && !escArmed)
            {
                escArmed = true;
                status.Toast("Esc de novo descarta o que voce mudou  ·  Ctrl+S salva", true, null, null, 4000);
                return;
            }
            text.Text = ClipActions.ForTextBox(entry.Text);
            EndEdit();
            status.Toast("Edicao descartada");
        }

        private void EndEdit()
        {
            editing = false;
            escArmed = false;
            text.ReadOnly = true;
            text.BackColor = ClipUi.Surface;
            host.BackColor = ClipUi.Surface;
            foreach (FlatButton b in new[] { pasteBtn, copyBtn, pinBtn, editBtn }) SetShown(b, true);
            SetShown(saveBtn, false);
            SetShown(cancelBtn, false);
            LayoutToolbar();
            status.SetHints("Ctrl+Enter", "colar", "Ctrl+E", "editar", "Ctrl+S", "salvar", "Ctrl +/-", "letra", "Esc", "fechar");
            UpdateInfo();
        }

        private void HandleKey(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Escape)
            {
                if (editing) CancelEdit(false);
                else Close();
            }
            else if (e.Control && e.KeyCode == Keys.S)
            {
                if (editing) SaveEdit(true);
                else if (entry.IsText) ClipActions.SaveAsNote(this, entry, status);
            }
            else if (e.Control && e.KeyCode == Keys.Enter)
            {
                Paste(e.Shift);
            }
            else if (e.Control && e.KeyCode == Keys.E && entry.IsText)
            {
                BeginEdit();
            }
            else if (e.Control && e.KeyCode == Keys.P)
            {
                TogglePin();
            }
            else if (e.Control && e.Shift && e.KeyCode == Keys.C)
            {
                Copy();
            }
            else if (e.Control && e.KeyCode == Keys.W)
            {
                Close();
            }
            else if (e.Control && (e.KeyCode == Keys.Oemplus || e.KeyCode == Keys.Add) && entry.IsText)
            {
                Zoom(1f);
            }
            else if (e.Control && (e.KeyCode == Keys.OemMinus || e.KeyCode == Keys.Subtract) && entry.IsText)
            {
                Zoom(-1f);
            }
            else if (e.Control && e.KeyCode == Keys.A && entry.IsText)
            {
                text.SelectAll();
            }
            else
            {
                return;
            }
            e.Handled = true;
            e.SuppressKeyPress = true;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                tips.Dispose();
                Image img = picture.Image;
                picture.Image = null;
                if (img != null) img.Dispose();
                if (pictureStream != null) pictureStream.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
