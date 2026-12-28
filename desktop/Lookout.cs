using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace Lookout
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                bool startHidden = Array.Exists(Environment.GetCommandLineArgs(), arg => String.Equals(arg, "--background", StringComparison.OrdinalIgnoreCase));
                Application.Run(new LookoutContext(startHidden));
            }
            catch (Exception ex)
            {
                try { File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "lookout-error.log"), ex.ToString() + Environment.NewLine); }
                catch { }
                MessageBox.Show(ex.ToString(), "Lookout error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    // What the window remembers between runs, in a small key=value file beside the WebView2 user-data folder
    // (Lookout.exe.settings.ini next to Lookout.exe.WebView2): where it was, how big, maximised or not, the zoom, and
    // the colours of the theme the page last reported, so the loading screen and the title bar match the app from the
    // first frame (the page's own settings are in its localStorage, which the window cannot read before it loads).
    internal sealed class WindowSettings
    {
        private readonly string _file;
        private readonly Dictionary<string, string> _v = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public WindowSettings(string file)
        {
            _file = file;
            try
            {
                if (!File.Exists(file)) return;
                foreach (string line in File.ReadAllLines(file, Encoding.UTF8))
                {
                    int eq = line.IndexOf('=');
                    if (eq > 0) _v[line.Substring(0, eq).Trim()] = line.Substring(eq + 1).Trim();
                }
            }
            catch { }
        }
        public string Get(string key) { string s; return _v.TryGetValue(key, out s) && s.Length > 0 ? s : null; }
        public int? Int(string key) { int n; return Int32.TryParse(Get(key), NumberStyles.Integer, CultureInfo.InvariantCulture, out n) ? (int?)n : null; }
        public double? Num(string key) { double n; return Double.TryParse(Get(key), NumberStyles.Float, CultureInfo.InvariantCulture, out n) ? (double?)n : null; }
        public void Set(string key, string value) { _v[key] = value ?? ""; }
        public void Set(string key, double value) { _v[key] = value.ToString("0.####", CultureInfo.InvariantCulture); }
        public void Save()
        {
            try
            {
                var sb = new StringBuilder("# Lookout window: position, size, zoom and the app's last colours. Safe to delete.\r\n");
                foreach (var kv in _v) sb.Append(kv.Key).Append('=').Append(kv.Value).Append("\r\n");
                File.WriteAllText(_file, sb.ToString(), new UTF8Encoding(false));
            }
            catch { }
        }
    }

    // lookout-desktop.log: what the scanner says while it runs. Lookout stays open for weeks, so the file is kept open and,
    // at 2 MB, set aside as lookout-desktop.log.1 in place of the one before: the two together stay under about 4 MB.
    internal sealed class RunLog
    {
        private const long Most = 2000000;
        private readonly string _file;
        private readonly object _gate = new object(); // the scanner's two outputs are read on threads of their own
        private StreamWriter _out;
        private long _size;
        public RunLog(string file) { _file = file; }
        public void Write(string text)
        {
            string line = DateTime.Now.ToString("s") + " " + text;
            lock (_gate)
            {
                try
                {
                    if (_out == null) Open();
                    if (_size >= Most) { Shut(); File.Delete(_file + ".1"); File.Move(_file, _file + ".1"); Open(); }
                    _out.WriteLine(line);
                    _size += Encoding.UTF8.GetByteCount(line) + 2;
                }
                catch { Shut(); } // a full disk, or the file held by another program: tried again with the next line
            }
        }
        public void Close() { lock (_gate) Shut(); }
        private void Open()
        {
            var info = new FileInfo(_file); _size = info.Exists ? info.Length : 0;
            // append only, and shared: it can be read, or written by a second Lookout window, while it is open here
            _out = new StreamWriter(new FileStream(_file, FileMode.Append, FileSystemRights.AppendData, FileShare.ReadWrite | FileShare.Delete, 4096, FileOptions.None), new UTF8Encoding(false)) { AutoFlush = true };
        }
        private void Shut() { try { if (_out != null) _out.Dispose(); } catch { } _out = null; }
    }

    // The colours the window paints itself with before (and around) the page: the loading screen, the title bar.
    internal sealed class Palette
    {
        public bool Dark;
        public Color Bg, Text, Text3, Live, Line;
        public static readonly Palette Light = new Palette { Dark = false, Bg = Hex("#f3f1e7"), Text = Hex("#1c211c"), Text3 = Hex("#595f56"), Live = Hex("#245a35"), Line = Hex("#cbc6b2") };
        public static readonly Palette DarkTheme = new Palette { Dark = true, Bg = Hex("#121712"), Text = Hex("#ece8da"), Text3 = Hex("#a9ab9d"), Live = Hex("#9fd3a9"), Line = Hex("#3e473e") };
        public static Color Hex(string s)
        {
            if (s == null || s.Length != 7 || s[0] != '#') return Color.Empty;
            int n;
            if (!Int32.TryParse(s.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out n)) return Color.Empty;
            return Color.FromArgb(255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
        }
        public static string Css(Color c) { return "#" + c.R.ToString("x2") + c.G.ToString("x2") + c.B.ToString("x2"); }
        // Windows' own light / dark choice for apps (Settings → Personalisation → Colours).
        public static bool WindowsIsDark()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    object v = key == null ? null : key.GetValue("AppsUseLightTheme");
                    return v is int && (int)v == 0;
                }
            }
            catch { return false; }
        }
        // The stored colours when the person chose a theme; with System (or nothing stored) Windows' setting decides,
        // and the stored colours are used only if they are of that same side.
        public static Palette From(WindowSettings s)
        {
            bool winDark = WindowsIsDark();
            Palette basis = winDark ? DarkTheme : Light;
            string theme = s.Get("theme");
            bool dark = s.Get("dark") == "true";
            if (s.Get("bg") == null || ((theme == null || theme == "system") && dark != winDark)) return basis;
            Palette own = dark ? DarkTheme : Light;
            Func<string, Color, Color> pick = (k, d) => { Color c = Hex(s.Get(k)); return c.IsEmpty ? d : c; };
            return new Palette { Dark = dark, Bg = pick("bg", own.Bg), Text = pick("text", own.Text), Text3 = pick("text3", own.Text3), Live = pick("live", own.Live), Line = pick("line", own.Line) };
        }
    }

    // The main window. Per-monitor DPI aware (Lookout.manifest: PerMonitorV2), so Windows never stretches a blurry
    // bitmap of it: on a move to a monitor of another scale, or when the scale changes while it is open, Windows sends
    // WM_DPICHANGED with the size the window should now have, and this takes it. WebView2 re-renders at the new scale
    // on its own, and the title bar (drawn by Windows) follows too.
    internal sealed class LookoutForm : Form
    {
        private const int WM_DPICHANGED = 0x02E0;
        [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
        public event EventHandler DpiChangedHere;

        public float DpiScale
        {
            get
            {
                try { if (IsHandleCreated) { uint d = GetDpiForWindow(Handle); if (d > 0) return d / 96f; } } catch { }
                try { using (var g = Graphics.FromHwnd(IntPtr.Zero)) return g.DpiX / 96f; } catch { return 1f; }
            }
        }
        public void FitMinimum() { float k = DpiScale; MinimumSize = new Size((int)(720 * k), (int)(560 * k)); }

        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); FitMinimum(); }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_DPICHANGED)
            {
                var r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                FitMinimum();
                // SWP_NOZORDER | SWP_NOACTIVATE: the suggested rectangle keeps the window the same size to the eye
                SetWindowPos(Handle, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, 0x0004 | 0x0010);
                m.Result = IntPtr.Zero;
                if (DpiChangedHere != null) DpiChangedHere(this, EventArgs.Empty);
                return;
            }
            base.WndProc(ref m);
        }
    }

    internal sealed class LookoutContext : ApplicationContext
    {
        // The exe carries lookout.ico (built with /win32icon); reuse it for the window and the tray.
        private static readonly Icon AppIcon = LoadIcon();
        private static Icon LoadIcon()
        {
            try { return Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application; }
            catch { return SystemIcons.Application; }
        }
        // The scanner's port: 4173, or PORT when it is set (the same variable server.mjs reads; tests use it).
        private static readonly int Port = ReadPort();
        private static int ReadPort() { int p; return Int32.TryParse(Environment.GetEnvironmentVariable("PORT"), out p) && p > 0 && p < 65536 ? p : 4173; }
        private static readonly string AppUrl = "http://127.0.0.1:" + Port + "/";
        private readonly string _appDir;
        private readonly LookoutForm _form;
        private readonly WebView2 _browser;
        private readonly NotifyIcon _tray;
        private readonly WindowSettings _settings;
        private readonly RunLog _log;
        private Palette _palette;
        private Process _server;
        private readonly string _exitKey = NewKey(); // only the scanner this window started knows it (LOOKOUT_EXIT_KEY)
        private readonly Mutex _scannerTurn = new Mutex(false, "Lookout-scanner-" + Port); // held while this window's scanner runs
        private bool _hasTurn;
        private bool _exiting;
        private double _zoom = 1.0;
        private bool _navigating;
        private DateTime _navStarted;
        private static bool SameDocument(string a, string b)
        {
            Uri x, y;
            if (!Uri.TryCreate(a ?? "", UriKind.Absolute, out x) || !Uri.TryCreate(b ?? "", UriKind.Absolute, out y)) return false;
            return x.GetLeftPart(UriPartial.Query) == y.GetLeftPart(UriPartial.Query) && (a.Contains("#") || b.Contains("#"));
        }
        private FormWindowState _lastShownState = FormWindowState.Normal;

        public LookoutContext(bool startHidden)
        {
            _appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            _settings = new WindowSettings(Application.ExecutablePath + ".settings.ini");
            _log = new RunLog(Path.Combine(_appDir, "lookout-desktop.log"));
            _palette = Palette.From(_settings);
            double z = _settings.Num("zoom") ?? 1.0;
            _zoom = z >= 0.25 && z <= 5 ? z : 1.0;

            _form = new LookoutForm
            {
                Text = "Lookout",
                Icon = AppIcon,
                StartPosition = FormStartPosition.Manual,
                BackColor = _palette.Bg, // no white flash before the page paints
                ShowInTaskbar = !startHidden
            };
            PlaceWindow();
            _browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = _palette.Bg };
            _form.Controls.Add(_browser);
            _form.FormClosing += OnFormClosing;
            _form.FormClosed += OnFormClosed;
            _form.HandleCreated += (sender, args) => ApplyTitleBar();
            _form.ResizeEnd += (sender, args) => SavePlacement();
            _form.Resize += (sender, args) => { if (_form.WindowState != FormWindowState.Minimized) { if (_form.WindowState != _lastShownState) { _lastShownState = _form.WindowState; SavePlacement(); } } };
            _form.Shown += async (sender, args) => await InitializeAsync();
            MainForm = _form;

            var menu = new ContextMenuStrip();
            menu.Items.Add("Open Lookout", null, (sender, args) => ShowWindow());
            menu.Items.Add("Scan now", null, (sender, args) => ScanNow());
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Exit Lookout", null, (sender, args) => ExitApp());
            _tray = new NotifyIcon
            {
                Icon = AppIcon,
                Text = "Lookout is scanning in the background",
                ContextMenuStrip = menu,
                Visible = true
            };
            _tray.DoubleClick += (sender, args) => ShowWindow();
            _form.Show();
            if (startHidden) _form.Hide();
        }

        // ── where the window opens: where it was last time, if that is still on a screen; otherwise a good share of
        // the screen the pointer is on, centred. The first run opens maximised, as Lookout always has.
        private void PlaceWindow()
        {
            int? l = _settings.Int("left"), t = _settings.Int("top"), w = _settings.Int("width"), h = _settings.Int("height");
            bool maximised = _settings.Get("maximized") != "false"; // nothing stored: maximised
            Rectangle saved = l.HasValue && t.HasValue && w.HasValue && h.HasValue ? new Rectangle(l.Value, t.Value, w.Value, h.Value) : Rectangle.Empty;
            if (saved.Width < 200 || saved.Height < 150 || !OnSomeScreen(saved))
            {
                Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
                int width = (int)(area.Width * 0.82), height = (int)(area.Height * 0.88);
                saved = new Rectangle(area.Left + (area.Width - width) / 2, area.Top + (area.Height - height) / 2, width, height);
            }
            _form.Bounds = saved;
            _form.WindowState = maximised ? FormWindowState.Maximized : FormWindowState.Normal;
            _lastShownState = _form.WindowState;
        }

        // A window counts as on screen when a good piece of its title bar is inside some monitor's working area
        // (so it can be grabbed and moved): after a monitor is unplugged, a window that was on it is not.
        private static bool OnSomeScreen(Rectangle r)
        {
            var bar = new Rectangle(r.Left + 40, r.Top, Math.Max(1, r.Width - 80), 32);
            foreach (Screen s in Screen.AllScreens)
            {
                Rectangle hit = Rectangle.Intersect(s.WorkingArea, bar);
                if (hit.Width >= Math.Min(160, bar.Width) && hit.Height >= 16) return true;
            }
            return false;
        }

        private void SavePlacement()
        {
            if (_form.WindowState == FormWindowState.Minimized) return;
            Rectangle b = _form.WindowState == FormWindowState.Normal ? _form.Bounds : _form.RestoreBounds;
            if (b.Width > 0 && b.Height > 0)
            {
                _settings.Set("left", b.Left.ToString(CultureInfo.InvariantCulture)); _settings.Set("top", b.Top.ToString(CultureInfo.InvariantCulture));
                _settings.Set("width", b.Width.ToString(CultureInfo.InvariantCulture)); _settings.Set("height", b.Height.ToString(CultureInfo.InvariantCulture));
            }
            _settings.Set("maximized", _form.WindowState == FormWindowState.Maximized ? "true" : "false");
            _settings.Save();
        }

        // ── the title bar in the app's colours. Windows 11 takes any caption, text and border colour; Windows 10 only
        // knows light or dark, so it gets the dark bar on a dark theme. Minimise, maximise, close and dragging stay
        // Windows' own.
        [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
        private static int ColorRef(Color c) { return c.R | (c.G << 8) | (c.B << 16); }
        private void ApplyTitleBar()
        {
            if (!_form.IsHandleCreated) return;
            try
            {
                IntPtr h = _form.Handle;
                int dark = _palette.Dark ? 1 : 0;
                if (DwmSetWindowAttribute(h, 20, ref dark, 4) != 0) DwmSetWindowAttribute(h, 19, ref dark, 4); // DWMWA_USE_IMMERSIVE_DARK_MODE (19 before Windows 10 20H1)
                int caption = ColorRef(_palette.Bg), text = ColorRef(_palette.Text), border = ColorRef(_palette.Line);
                DwmSetWindowAttribute(h, 35, ref caption, 4); // DWMWA_CAPTION_COLOR (Windows 11)
                DwmSetWindowAttribute(h, 36, ref text, 4);    // DWMWA_TEXT_COLOR
                DwmSetWindowAttribute(h, 34, ref border, 4);  // DWMWA_BORDER_COLOR
            }
            catch { }
        }

        private void ApplyPalette()
        {
            _form.BackColor = _palette.Bg;
            try { _browser.DefaultBackgroundColor = _palette.Bg; } catch { }
            ApplyTitleBar();
        }

        // The loading screen, in the theme the person chose (or Windows' light / dark): the mark, the name in the serif
        // the app's titles use, a quiet ring in the accent.
        private const string Mark = "<svg width=\"44\" height=\"44\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><rect width=\"64\" height=\"64\" rx=\"15\" fill=\"#18241b\"/><rect x=\"1\" y=\"1\" width=\"62\" height=\"62\" rx=\"14\" fill=\"none\" stroke=\"#ece8da\" stroke-opacity=\".13\" stroke-width=\"2\"/><circle cx=\"30\" cy=\"34\" r=\"19.5\" fill=\"none\" stroke=\"#a6dcae\" stroke-opacity=\".36\" stroke-width=\"3\"/><circle cx=\"30\" cy=\"34\" r=\"10.5\" fill=\"none\" stroke=\"#a6dcae\" stroke-opacity=\".6\" stroke-width=\"3\"/><path d=\"M30 34V14.5A19.5 19.5 0 0 1 47.95 26.38Z\" fill=\"#a6dcae\" fill-opacity=\".3\"/><path d=\"M30 34L47.95 26.38\" stroke=\"#cdeccd\" stroke-width=\"3.6\" stroke-linecap=\"round\"/><circle cx=\"30\" cy=\"34\" r=\"4.4\" fill=\"#cdeccd\"/><circle cx=\"44.5\" cy=\"19.5\" r=\"8.6\" fill=\"#ff7a45\" fill-opacity=\".3\"/><circle cx=\"44.5\" cy=\"19.5\" r=\"5.2\" fill=\"#ff7a45\"/></svg>";
        private string LoadingHtml()
        {
            var p = _palette;
            return "<!doctype html><html><head><meta charset=\"utf-8\"><style>"
                + "html,body{margin:0;height:100%;background:" + Palette.Css(p.Bg) + ";color:" + Palette.Css(p.Text) + "}"
                + "body{display:grid;place-items:center;font:15px/1.5 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;-webkit-font-smoothing:antialiased}"
                + ".box{display:grid;justify-items:center;gap:18px;animation:in .3s ease both}"
                + ".brand{display:flex;align-items:center;gap:14px}.brand svg{display:block}"
                + ".name{font:600 34px/1 'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif;letter-spacing:-.01em;padding-top:2px}"
                + ".wait{display:flex;align-items:center;gap:10px;color:" + Palette.Css(p.Text3) + "}"
                + ".ring{width:16px;height:16px;border-radius:50%;border:2px solid " + Palette.Css(p.Line) + ";border-top-color:" + Palette.Css(p.Live) + ";animation:s .8s linear infinite}"
                + "@keyframes s{to{transform:rotate(360deg)}}@keyframes in{from{opacity:0;transform:translateY(4px)}}"
                + "@media (prefers-reduced-motion:reduce){.ring{animation-duration:2.4s}.box{animation:none}}"
                + "</style></head><body><div class=\"box\"><div class=\"brand\">" + Mark + "<span class=\"name\">Lookout</span></div>"
                + "<div class=\"wait\"><span class=\"ring\"></span>Starting Lookout&hellip;</div></div></body></html>";
        }

        private async Task InitializeAsync()
        {
            try
            {
                await _browser.EnsureCoreWebView2Async();
                var core = _browser.CoreWebView2;
                core.Settings.IsZoomControlEnabled = true; // Ctrl +, Ctrl -, Ctrl 0 and Ctrl + wheel, as in any browser
                // Links never open a second Lookout window: listings, company pages and email go to the
                // default browser and mail app. Only Lookout's own pages stay in this window.
                core.NewWindowRequested += (sender, e) =>
                {
                    e.Handled = true;
                    OpenOutside(e.Uri);
                };
                core.NavigationStarting += (sender, e) =>
                {
                    if (IsOutsideLink(e.Uri)) { e.Cancel = true; OpenOutside(e.Uri); return; }
                    // a new document only: a jump within the page (#settings) starts no new page and may never "complete"
                    if (!SameDocument(e.Uri, core.Source)) { _navigating = true; _navStarted = DateTime.UtcNow; }
                };
                core.NavigationCompleted += (sender, e) =>
                {
                    _navigating = false;
                    if (Math.Abs(_browser.ZoomFactor - _zoom) > 0.001) _browser.ZoomFactor = _zoom; // the remembered zoom, on every page
                };
                // The zoom: whatever changed it (keys, wheel, the page's Size buttons) is remembered and told to the
                // page, so its Size control shows the same percentage.
                _browser.ZoomFactorChanged += (sender, e) =>
                {
                    if (_navigating && (DateTime.UtcNow - _navStarted).TotalSeconds < 10) return; // a new page starting at its own zoom is not the person's choice
                    _zoom = Math.Round(_browser.ZoomFactor, 4);
                    _settings.Set("zoom", _zoom); _settings.Save();
                    TellZoom();
                };
                core.WebMessageReceived += OnPageMessage;
                _browser.ZoomFactor = _zoom;
                core.NavigateToString(LoadingHtml());
                // Reuse a scanner that is already running (second launch, or started elsewhere).
                if (!await IsServerReadyAsync() && await TakeTurnAsync())
                {
                    StartScanner();
                    // A big database, or rules that changed since last time, can take minutes before the scanner answers.
                    // While its process is alive Lookout keeps waiting on the loading page; only a scanner that stopped is an error.
                    await WaitForServerAsync(TimeSpan.FromMinutes(30));
                }
                core.Navigate(AppUrl);
            }
            catch (Exception ex)
            {
                MessageBox.Show("Lookout could not start the scanner.\r\n\r\n" + ex.Message, "Lookout", MessageBoxButtons.OK, MessageBoxIcon.Error);
                ExitApp();
            }
        }

        private void TellZoom()
        {
            try { _browser.CoreWebView2.PostWebMessageAsString("zoom=" + _zoom.ToString("0.####", CultureInfo.InvariantCulture)); } catch { }
        }

        // Messages from Lookout's own page (app.js, "polish pass"): "lookout:hello", "lookout:zoom;value=1.25" and
        // "lookout:appearance;theme=…;dark=…;bg=#…;text=#…;text3=#…;live=#…;line=#…". Appearance only; nothing else.
        private void OnPageMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!(e.Source ?? "").StartsWith(AppUrl, StringComparison.OrdinalIgnoreCase)) return;
            string msg;
            try { msg = e.TryGetWebMessageAsString(); } catch { return; }
            if (msg == null || !msg.StartsWith("lookout:")) return;
            string[] parts = msg.Substring(8).Split(';');
            var kv = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < parts.Length; i++) { int eq = parts[i].IndexOf('='); if (eq > 0) kv[parts[i].Substring(0, eq)] = parts[i].Substring(eq + 1); }
            string v;
            switch (parts[0])
            {
                case "hello": TellZoom(); break;
                case "zoom":
                    double z;
                    if (kv.TryGetValue("value", out v) && Double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out z) && z >= 0.25 && z <= 5)
                    {
                        _zoom = Math.Round(z, 4);
                        _browser.ZoomFactor = _zoom;
                        _settings.Set("zoom", _zoom); _settings.Save();
                        TellZoom();
                    }
                    break;
                case "appearance":
                    foreach (string k in new[] { "theme", "dark", "bg", "text", "text3", "live", "line" })
                    {
                        if (!kv.TryGetValue(k, out v)) continue;
                        bool colour = k != "theme" && k != "dark";
                        if (colour && Palette.Hex(v).IsEmpty) continue;
                        if (k == "theme" && v.Length > 20) continue;
                        _settings.Set(k, k == "dark" ? (v == "true" ? "true" : "false") : v);
                    }
                    _settings.Save();
                    _palette = Palette.From(_settings);
                    ApplyPalette();
                    break;
            }
        }

        // A web or mail link that is not one of Lookout's own pages.
        private static bool IsOutsideLink(string uri)
        {
            Uri u;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out u)) return false;
            if (u.Scheme == Uri.UriSchemeMailto) return true;
            if (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps) return false; // the loading screen, about:blank
            bool local = u.IsLoopback && u.Port == Port;
            return !local;
        }

        private void OpenOutside(string uri)
        {
            Uri u;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out u)) return;
            if (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps && u.Scheme != Uri.UriSchemeMailto) return;
            if (!IsOutsideLink(uri)) { _browser.CoreWebView2.Navigate(uri); return; } // one of Lookout's own pages: keep it here
            try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } // as the page wrote it, so a mail's subject and body stay intact
            catch (Exception ex) { Log("Could not open " + u.Host + ": " + ex.Message); }
        }

        private static async Task<bool> IsServerReadyAsync()
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(AppUrl + "api/meta");
                request.Timeout = 2000;
                request.Proxy = null;
                using (var response = (HttpWebResponse)await Task.Run(() => request.GetResponse()))
                    return response.StatusCode == HttpStatusCode.OK;
            }
            catch { return false; }
        }

        // The scanner loads its saved jobs before it listens (a few seconds on a big database), so poll until it answers.
        private async Task WaitForServerAsync(TimeSpan timeout)
        {
            var deadline = DateTime.UtcNow + timeout;
            while (DateTime.UtcNow < deadline)
            {
                if (await IsServerReadyAsync()) return;
                if (_server != null && _server.HasExited)
                {
                    if (await IsServerReadyAsync()) { _server = null; return; } // another instance won the port
                    throw new InvalidOperationException("The scanner stopped during startup. See lookout-desktop.log in the Lookout folder for details.");
                }
                await Task.Delay(400);
            }
            throw new TimeoutException("The scanner did not respond within " + (int)timeout.TotalSeconds + " seconds. See lookout-desktop.log for details.");
        }

        // Lookout closed and opened again at once: the scanner of before may still be saving. Two of them never work on the
        // same data, so this one waits for that (a few seconds at most). False: another window has started one meanwhile.
        private async Task<bool> TakeTurnAsync()
        {
            var deadline = DateTime.UtcNow.AddSeconds(20);
            while (!_hasTurn)
            {
                try { _hasTurn = _scannerTurn.WaitOne(0); } catch (AbandonedMutexException) { _hasTurn = true; } // its window ended without letting go
                if (_hasTurn || DateTime.UtcNow > deadline) break;
                await Task.Delay(200);
                if (await IsServerReadyAsync()) return false;
            }
            return true;
        }

        private static string NewKey()
        {
            var bytes = new byte[24];
            using (var random = new RNGCryptoServiceProvider()) random.GetBytes(bytes);
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }

        private void StartScanner()
        {
            string node = FindNode(_appDir);
            var start = new ProcessStartInfo
            {
                FileName = node,
                Arguments = "\"" + Path.Combine(_appDir, "server.mjs") + "\"",
                WorkingDirectory = _appDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            start.EnvironmentVariables["LOOKOUT_EXIT_KEY"] = _exitKey;
            _server = new Process { StartInfo = start, EnableRaisingEvents = true };
            _server.OutputDataReceived += (sender, args) => { if (!String.IsNullOrEmpty(args.Data)) Log(args.Data); };
            _server.ErrorDataReceived += (sender, args) => { if (!String.IsNullOrEmpty(args.Data)) Log(args.Data); };
            if (!_server.Start()) throw new InvalidOperationException("Node.js could not be started.");
            _server.BeginOutputReadLine();
            _server.BeginErrorReadLine();
        }

        // Ask the scanner this window started to stop: it ends a running agent and the tunnel, saves what changed in the last
        // seconds and closes its files. Only one that does not answer, or is not done in time, is ended outright.
        private void StopScanner(int askMs, int waitMs)
        {
            Process server = _server;
            if (server == null) return;
            try
            {
                if (server.HasExited) return;
                try
                {
                    var request = (HttpWebRequest)WebRequest.Create(AppUrl + "api/shutdown");
                    request.Method = "POST"; request.ContentLength = 0; request.Timeout = askMs; request.Proxy = null;
                    request.Headers["X-Lookout-Exit"] = _exitKey;
                    using (request.GetResponse()) { }
                    if (server.WaitForExit(waitMs)) return;
                    Log("The scanner was not done after " + waitMs / 1000 + " seconds and was ended.");
                }
                catch (WebException ex) { Log("The scanner did not answer when Lookout closed (" + ex.Message + ") and was ended."); }
                if (!server.HasExited) server.Kill();
            }
            catch { }
            finally { if (_hasTurn) { _hasTurn = false; try { _scannerTurn.ReleaseMutex(); } catch { } } }
        }

        private static string FindNode(string appDir)
        {
            // The copy of Node.js that ships with Lookout comes first: the app then needs nothing installed, and a
            // future Node.js that changes something cannot break it.
            string bundled = Path.Combine(appDir, "runtime", "node.exe");
            if (File.Exists(bundled)) return bundled;
            string[] candidates = {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe")
            };
            foreach (string candidate in candidates) if (File.Exists(candidate)) return candidate;
            foreach (string folder in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
            {
                try { string candidate = Path.Combine(folder.Trim(), "node.exe"); if (File.Exists(candidate)) return candidate; }
                catch { }
            }
            throw new FileNotFoundException("Node.js was not found. The runtime folder that comes with Lookout is missing; download Lookout again, or install Node.js 22 or newer and reopen it.");
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            SavePlacement();
            if (_exiting || e.CloseReason == CloseReason.WindowsShutDown) return; // Windows is shutting down: never held up
            e.Cancel = true;
            _form.Hide();
            _tray.ShowBalloonTip(2500, "Lookout is still running", "The scanner is in the notification area. Click its icon to reopen the dashboard.", ToolTipIcon.Info);
        }

        // Windows is shutting down, or the person is signing out: there are about five seconds to save in.
        private void OnFormClosed(object sender, FormClosedEventArgs e)
        {
            if (_exiting) return;
            _exiting = true;
            _tray.Visible = false;
            StopScanner(1500, 3000);
            _log.Close();
        }

        // Reopened from the tray: as it was (maximised or not), back on a screen if its monitor has gone.
        private void ShowWindow()
        {
            _form.ShowInTaskbar = true;
            if (_form.WindowState == FormWindowState.Minimized) _form.WindowState = _lastShownState;
            if (_form.WindowState == FormWindowState.Normal && !OnSomeScreen(_form.Bounds))
            {
                Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
                int width = Math.Min(_form.Width, area.Width), height = Math.Min(_form.Height, area.Height);
                _form.Bounds = new Rectangle(area.Left + (area.Width - width) / 2, area.Top + (area.Height - height) / 2, width, height);
            }
            _form.Show();
            _form.Activate();
        }

        private async void ScanNow()
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(AppUrl + "api/scan");
                request.Method = "POST";
                request.Timeout = 120000;
                using (var response = (HttpWebResponse)await Task.Run(() => request.GetResponse())) { }
            }
            catch (Exception ex)
            {
                _tray.ShowBalloonTip(3000, "Scan could not start", ex.Message, ToolTipIcon.Error);
            }
        }

        private void ExitApp()
        {
            if (_exiting) return;
            _exiting = true;
            SavePlacement();
            _tray.Visible = false;
            _tray.Dispose();
            _form.Hide(); // gone at once; the scanner takes a moment more
            StopScanner(5000, 15000);
            _log.Close();
            _form.Close();
            ExitThread();
        }

        private void Log(string text) { _log.Write(text); }
    }
}
