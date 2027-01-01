package app.pore.notes;

import android.Manifest;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.appcompat.app.AppCompatActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ConcurrentHashMap;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(
    name = "PoreNative",
    permissions = {
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO, Manifest.permission.MODIFY_AUDIO_SETTINGS },
            alias = "microphone"
        ),
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        )
    }
)
public class PoreNativePlugin extends Plugin {
    private static final String ACTION_SHORTCUT = "app.pore.notes.SHORTCUT";
    private static final String EXTRA_SHORTCUT_TARGET = "pore_shortcut_target";
    private static final String EXTRA_CONSUMED_FLAG = "pore_intent_consumed";

    private static final String BIO_PREFS = "pore_biometric_vault_v1";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    // v2 key requires strong biometric auth per use; v1 (no auth) is only deleted.
    private static final String MASTER_KEY_ALIAS = "pore_biometric_master_v2";
    private static final String LEGACY_MASTER_KEY_ALIAS = "pore_biometric_master_v1";
    private static final int VAULT_FORMAT = 2;
    private static final int MAX_SHARED_IMAGES = 6;
    private static final int MAX_IMAGE_BYTES = 12 * 1024 * 1024;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final List<JSObject> pendingInbound = new ArrayList<>();
    private boolean jsReadyForInbound = false;
    /** The window of the quick expense can open over the app, that stays in sight and would not look for it again. */
    private SharedPreferences.OnSharedPreferenceChangeListener homeScreen;
    /** The colour at the top of the page, once the page has told it. */
    private volatile Integer frameColor;
    private volatile boolean frameDark;

    @Override
    public void load() {
        super.load();
        PoreReminderReceiver.ensureChannel(getContext());
        homeScreen = PoreWidgetStore.listen(getContext(), () -> notifyListeners("homeScreenEntry", new JSObject()));
        AppCompatActivity activity = getActivity();
        if (activity != null && activity.getIntent() != null) {
            consumeInboundIntent(activity.getIntent());
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        PoreWidgetStore.leave(getContext(), homeScreen);
        ioExecutor.shutdownNow();
        for (File part : pendingSaves.values()) part.delete();
        pendingSaves.clear();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null) {
            consumeInboundIntent(intent);
        }
    }

    private synchronized void enqueueOrEmit(JSObject payload) {
        if (jsReadyForInbound && hasListeners("inboundAction")) {
            notifyListeners("inboundAction", payload);
        } else {
            pendingInbound.add(payload);
        }
    }

    @SuppressWarnings("deprecation")
    private void consumeInboundIntent(Intent intent) {
        if (intent == null) return;
        if (intent.getBooleanExtra(EXTRA_CONSUMED_FLAG, false)) return;

        String action = intent.getAction();
        String shortcutTarget = intent.getStringExtra(EXTRA_SHORTCUT_TARGET);

        if (ACTION_SHORTCUT.equals(action) || (shortcutTarget != null && !shortcutTarget.isEmpty())) {
            intent.putExtra(EXTRA_CONSUMED_FLAG, true);
            JSObject obj = new JSObject();
            obj.put("kind", "shortcut");
            obj.put("target", shortcutTarget != null ? shortcutTarget : "new_note");
            enqueueOrEmit(obj);
            return;
        }

        if (PoreReminderReceiver.ACTION_OPEN_REMINDER.equals(action)) {
            intent.putExtra(EXTRA_CONSUMED_FLAG, true);
            String noteId = intent.getStringExtra(PoreReminderReceiver.EXTRA_NOTE_ID);
            String itemId = intent.getStringExtra(PoreReminderReceiver.EXTRA_ITEM_ID);
            String date = intent.getStringExtra(PoreReminderReceiver.EXTRA_DATE);
            if (noteId != null && !noteId.isEmpty()) {
                JSObject obj = new JSObject();
                obj.put("kind", "reminder_open");
                obj.put("noteId", noteId);
                obj.put("itemId", itemId != null ? itemId : "");
                obj.put("date", date != null ? date : "");
                enqueueOrEmit(obj);
            }
            return;
        }

        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            intent.putExtra(EXTRA_CONSUMED_FLAG, true);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);

            Set<Uri> uris = new LinkedHashSet<>();
            ClipData clip = intent.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount() && uris.size() < MAX_SHARED_IMAGES; i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) uris.add(u);
                }
            }
            if (Intent.ACTION_SEND.equals(action)) {
                Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (single != null && uris.size() < MAX_SHARED_IMAGES) {
                    uris.add(single);
                }
            } else {
                ArrayList<Uri> multiple = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (multiple != null) {
                    for (Uri u : multiple) {
                        if (u != null && uris.size() < MAX_SHARED_IMAGES) {
                            uris.add(u);
                        }
                    }
                }
            }

            boolean hasText = (sharedText != null && !sharedText.trim().isEmpty())
                || (subject != null && !subject.trim().isEmpty());
            if (!hasText && uris.isEmpty()) return;

            if (uris.isEmpty()) {
                JSObject shareObj = new JSObject();
                shareObj.put("kind", "share");
                if (subject != null) shareObj.put("title", subject);
                if (sharedText != null) shareObj.put("text", sharedText);
                shareObj.put("images", new JSArray());
                enqueueOrEmit(shareObj);
                return;
            }

            final ContentResolver resolver = getContext().getApplicationContext().getContentResolver();
            final List<Uri> uriList = new ArrayList<>(uris);
            ioExecutor.execute(() -> {
                JSArray imagesArray = new JSArray();
                for (Uri uri : uriList) {
                    JSObject img = readSharedImage(resolver, uri);
                    if (img != null) {
                        imagesArray.put(img);
                    }
                }
                if (!hasText && imagesArray.length() == 0) return;
                JSObject shareObj = new JSObject();
                shareObj.put("kind", "share");
                if (subject != null) shareObj.put("title", subject);
                if (sharedText != null) shareObj.put("text", sharedText);
                shareObj.put("images", imagesArray);
                enqueueOrEmit(shareObj);
            });
        }
    }

    private static String sniffImageMime(byte[] bytes) {
        if (bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (bytes.length >= 8 && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G') {
            return "image/png";
        }
        if (bytes.length >= 6 && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == '8') {
            return "image/gif";
        }
        if (bytes.length >= 12 && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
            && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "image/webp";
        }
        if (bytes.length >= 2 && bytes[0] == 'B' && bytes[1] == 'M') {
            return "image/bmp";
        }
        if (bytes.length >= 12 && bytes[4] == 'f' && bytes[5] == 't' && bytes[6] == 'y' && bytes[7] == 'p'
            && ((bytes[8] == 'a' && bytes[9] == 'v' && bytes[10] == 'i' && bytes[11] == 'f')
                || (bytes[8] == 'h' && bytes[9] == 'e' && bytes[10] == 'i' && bytes[11] == 'c'))) {
            return "image/avif";
        }
        return null;
    }

    private JSObject readSharedImage(ContentResolver resolver, Uri uri) {
        try {
            if (uri == null || !ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(uri.getScheme())) {
                return null;
            }
            String ownAuthority = getContext().getPackageName() + ".fileprovider";
            if (ownAuthority.equalsIgnoreCase(uri.getAuthority())) {
                return null;
            }
            String mime = resolver.getType(uri);
            if (mime != null && (!mime.startsWith("image/") || "image/svg+xml".equalsIgnoreCase(mime))) {
                return null;
            }
            String displayName = "imagem-compartilhada.jpg";
            try (Cursor cursor = resolver.query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        String candidate = cursor.getString(idx);
                        if (candidate != null && !candidate.trim().isEmpty()) {
                            displayName = sanitizeFilename(candidate);
                        }
                    }
                }
            } catch (Exception ignored) {
            }

            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return null;
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[16 * 1024];
                int total = 0;
                int read;
                while ((read = is.read(buf)) != -1) {
                    total += read;
                    if (total > MAX_IMAGE_BYTES) {
                        return null;
                    }
                    bos.write(buf, 0, read);
                }
                byte[] bytes = bos.toByteArray();
                if (bytes.length == 0) return null;
                if (mime == null) {
                    mime = sniffImageMime(bytes);
                    if (mime == null) return null;
                }
                JSObject out = new JSObject();
                out.put("name", displayName);
                out.put("mimeType", mime);
                out.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                return out;
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    /**
     * The page says whether it has a use for back right now. MainActivity only
     * takes the back gesture while it does, so at the root the system handles
     * back and can play its predictive back-to-home animation.
     */
    @PluginMethod
    public void setBackHandler(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", Boolean.TRUE));
        final AppCompatActivity activity = getActivity();
        if (activity instanceof MainActivity) {
            final MainActivity main = (MainActivity) activity;
            main.runOnUiThread(() -> main.setPageHandlesBack(enabled));
        }
        call.resolve();
    }

    /**
     * While a book is being read: keepAwake holds the screen on, and
     * fullScreen takes the status bar away (a swipe from the top still brings
     * it over the page for a moment). The navigation bar stays, so going back
     * or home takes one swipe, as everywhere else.
     */
    @PluginMethod
    public void setReading(PluginCall call) {
        final boolean keepAwake = Boolean.TRUE.equals(call.getBoolean("keepAwake", Boolean.FALSE));
        final boolean fullScreen = Boolean.TRUE.equals(call.getBoolean("fullScreen", Boolean.FALSE));
        final AppCompatActivity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                final Window window = activity.getWindow();
                if (keepAwake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                final WindowInsetsControllerCompat bars =
                    WindowCompat.getInsetsController(window, window.getDecorView());
                if (fullScreen) {
                    bars.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    bars.hide(WindowInsetsCompat.Type.statusBars());
                } else {
                    bars.show(WindowInsetsCompat.Type.statusBars());
                }
            });
        }
        call.resolve();
    }

    /**
     * Prevents screenshots and Android recents thumbnails while sensitive
     * (PIN-protected) notes are unlocked on screen.
     */
    @PluginMethod
    public void setSecureScreen(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", Boolean.FALSE));
        final AppCompatActivity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                final Window window = activity.getWindow();
                if (enabled) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            });
        }
        call.resolve();
    }

    /** Android's own print window, "Save as PDF" included: window.print() does nothing in a WebView. */
    @PluginMethod
    public void printPage(PluginCall call) {
        final String title = call.getString("title", "pore.");
        final AppCompatActivity activity = getActivity();
        if (activity == null) {
            call.reject("O app não está em primeiro plano.");
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                PrintManager printer = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter page = getBridge().getWebView().createPrintDocumentAdapter(title);
                printer.print(title, page, new PrintAttributes.Builder().build());
                call.resolve();
            } catch (Exception e) {
                call.reject(messageOf(e, "Este aparelho não tem impressão."));
            }
        });
    }

    /**
     * What Android draws around the page takes the page's colour: the strips
     * beside it on WebViews that cannot draw behind the system bars, and a
     * clock and buttons that show on it.
     */
    @PluginMethod
    public void setFrame(PluginCall call) {
        try {
            frameColor = Color.parseColor(call.getString("color", "none"));
        } catch (IllegalArgumentException e) {
            call.reject("Not a colour");
            return;
        }
        frameDark = Boolean.TRUE.equals(call.getBoolean("dark", Boolean.FALSE));
        final AppCompatActivity activity = getActivity();
        if (activity != null) activity.runOnUiThread(this::paintFrame);
        call.resolve();
    }

    private void paintFrame() {
        final AppCompatActivity activity = getActivity();
        final Integer color = frameColor;
        if (activity != null && color != null) paintFrame(activity.getWindow(), color, frameDark);
    }

    @SuppressWarnings("deprecation")
    static void paintFrame(Window window, int color, boolean dark) {
        final View root = window.getDecorView();
        root.setBackgroundColor(color);
        final WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, root);
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
        // From Android 15 on the bars are clear, over the app; before it they have a colour of their own.
        if (Build.VERSION.SDK_INT >= 35) return;
        window.setStatusBarColor(color);
        // Android 7 only has white buttons.
        if (dark || Build.VERSION.SDK_INT >= 26) window.setNavigationBarColor(color);
    }

    /** Capacitor goes back to the phone's own colours at each of these; it does so first. */
    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        final AppCompatActivity activity = getActivity();
        if (activity != null) activity.getWindow().getDecorView().post(this::paintFrame);
    }

    @PluginMethod
    public synchronized void drainInboundActions(PluginCall call) {
        jsReadyForInbound = true;
        JSArray arr = new JSArray();
        for (JSObject obj : pendingInbound) {
            arr.put(obj);
        }
        pendingInbound.clear();
        JSObject ret = new JSObject();
        ret.put("items", arr);
        call.resolve(ret);
    }

    /* ─────────────────────────── Save to Downloads ─────────────────────────── */

    // The web side streams a file in through begin → append × n → finish, so a large backup never
    // sits in memory whole: not as one base64 string, nor as one decoded byte array.
    private final Map<String, File> pendingSaves = new ConcurrentHashMap<>();
    private static final long STALE_EXPORT_MS = 24L * 60 * 60 * 1000;

    @PluginMethod
    public void beginSaveFile(PluginCall call) {
        ioExecutor.execute(() -> {
            try {
                File dir = exportsCacheDir();
                pruneStaleExports(dir);
                String token = UUID.randomUUID().toString();
                File part = new File(dir, "." + token + ".part");
                if (!part.createNewFile()) {
                    throw new IOException("Não foi possível criar o arquivo temporário.");
                }
                pendingSaves.put(token, part);
                JSObject ret = new JSObject();
                ret.put("token", token);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(messageOf(e, "Falha ao preparar o arquivo."));
            }
        });
    }

    @PluginMethod
    public void appendSaveFile(PluginCall call) {
        final String token = call.getString("token", "");
        final String chunk = call.getString("dataBase64", "");
        final File part = token == null ? null : pendingSaves.get(token);
        if (part == null) {
            call.reject("Gravação desconhecida ou já encerrada.");
            return;
        }
        if (chunk == null || chunk.isEmpty()) {
            call.reject("Pedaço do arquivo vazio.");
            return;
        }
        ioExecutor.execute(() -> {
            try (FileOutputStream fos = new FileOutputStream(part, true)) {
                fos.write(Base64.decode(chunk, Base64.DEFAULT));
                call.resolve();
            } catch (Exception e) {
                discardSave(token);
                call.reject(messageOf(e, "Falha ao gravar o arquivo."));
            }
        });
    }

    @PluginMethod
    public void cancelSaveFile(PluginCall call) {
        final String token = call.getString("token", "");
        ioExecutor.execute(() -> {
            discardSave(token);
            call.resolve();
        });
    }

    @PluginMethod
    public void finishSaveFile(PluginCall call) {
        final String token = call.getString("token", "");
        final File part = token == null ? null : pendingSaves.remove(token);
        if (part == null) {
            call.reject("Gravação desconhecida ou já encerrada.");
            return;
        }
        final String safeName = sanitizeFilename(call.getString("filename", "arquivo"));
        final String rawMime = call.getString("mimeType", "application/octet-stream");
        final String safeMime = (rawMime != null && !rawMime.trim().isEmpty())
            ? rawMime.trim()
            : "application/octet-stream";
        final Context appCtx = getContext().getApplicationContext();

        ioExecutor.execute(() -> {
            try {
                if (part.length() == 0) {
                    throw new IOException("Conteúdo do arquivo vazio.");
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Uri itemUri = copyToDownloads(appCtx, part, safeName, safeMime);
                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("filename", safeName);
                    ret.put("uri", itemUri.toString());
                    call.resolve(ret);
                    return;
                }
                // Android 7–9: the shared Downloads folder needs a storage permission, and a file in
                // the app's own folder is hidden from the person and goes away on uninstall. Hand it
                // to the share sheet instead, so they choose where it goes (Files, Drive, e-mail).
                File out = uniqueTargetFile(exportsCacheDir(), safeName);
                if (!part.renameTo(out)) {
                    throw new IOException("Não foi possível preparar o arquivo.");
                }
                Uri shareUri = FileProvider.getUriForFile(
                    appCtx, appCtx.getPackageName() + ".fileprovider", out);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(safeMime);
                send.putExtra(Intent.EXTRA_STREAM, shareUri);
                send.setClipData(ClipData.newRawUri(out.getName(), shareUri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, out.getName());
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                AppCompatActivity activity = getActivity();
                if (activity == null) {
                    throw new IOException("O app não está em primeiro plano.");
                }
                activity.runOnUiThread(() -> {
                    try {
                        activity.startActivity(chooser);
                        JSObject ret = new JSObject();
                        ret.put("saved", true);
                        ret.put("shared", true);
                        ret.put("filename", out.getName());
                        ret.put("uri", shareUri.toString());
                        call.resolve(ret);
                    } catch (Exception e) {
                        call.reject(messageOf(e, "Nenhum app disponível para receber o arquivo."));
                    }
                });
            } catch (Exception e) {
                call.reject(messageOf(e, "Falha ao salvar arquivo."));
            } finally {
                if (part.exists()) part.delete();
            }
        });
    }

    @RequiresApi(api = Build.VERSION_CODES.Q)
    private static Uri copyToDownloads(Context ctx, File source, String name, String mime) throws IOException {
        ContentResolver resolver = ctx.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (itemUri == null) {
            throw new IOException("Não foi possível criar arquivo em Downloads.");
        }
        boolean written = false;
        try (InputStream in = new FileInputStream(source);
             OutputStream os = resolver.openOutputStream(itemUri)) {
            if (os == null) {
                throw new IOException("Não foi possível abrir o arquivo de destino.");
            }
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                os.write(buffer, 0, read);
            }
            os.flush();
            written = true;
        } finally {
            if (written) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(itemUri, done, null, null);
            } else {
                resolver.delete(itemUri, null, null);
            }
        }
        return itemUri;
    }

    private File exportsCacheDir() throws IOException {
        File dir = new File(getContext().getCacheDir(), "exports");
        if (!dir.isDirectory() && !dir.mkdirs()) {
            throw new IOException("Não foi possível preparar a pasta temporária.");
        }
        return dir;
    }

    /** Shared files must outlive the share sheet, so they are cleaned up a day later instead. */
    private void pruneStaleExports(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        long cutoff = System.currentTimeMillis() - STALE_EXPORT_MS;
        for (File f : files) {
            if (f.isFile() && f.lastModified() < cutoff && !pendingSaves.containsValue(f)) {
                f.delete();
            }
        }
    }

    private void discardSave(String token) {
        File part = token == null ? null : pendingSaves.remove(token);
        if (part != null && part.exists()) part.delete();
    }

    private static String messageOf(Exception e, String fallback) {
        return e.getMessage() != null ? e.getMessage() : fallback;
    }

    private static String sanitizeFilename(String raw) {
        if (raw == null) return "arquivo";
        String base = new File(raw).getName().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", "_").trim();
        while (base.startsWith(".")) base = base.substring(1).trim();
        return base.isEmpty() ? "arquivo" : base;
    }

    private static File uniqueTargetFile(File dir, String name) {
        File candidate = new File(dir, name);
        if (!candidate.exists()) return candidate;
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; i < 1000; i++) {
            File alt = new File(dir, stem + "-" + i + ext);
            if (!alt.exists()) return alt;
        }
        return new File(dir, stem + "-" + System.currentTimeMillis() + ext);
    }

    /* ─────────────────────────── Automatic copies ─────────────────────────── */

    @PluginMethod
    public void listCopies(PluginCall call) {
        final Context appCtx = getContext().getApplicationContext();
        ioExecutor.execute(() -> {
            try {
                JSArray copies = new JSArray();
                for (PoreCopies.Copy copy : PoreCopies.list(appCtx)) {
                    JSObject one = new JSObject();
                    one.put("name", copy.name);
                    one.put("size", copy.size);
                    copies.put(one);
                }
                JSObject ret = new JSObject();
                ret.put("available", PoreCopies.available());
                ret.put("copies", copies);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(messageOf(e, "Falha ao listar as cópias."));
            }
        });
    }

    /** The end of a file sent with beginSaveFile and appendSaveFile, when it is an automatic copy. */
    @PluginMethod
    public void keepCopy(PluginCall call) {
        final String token = call.getString("token", "");
        final String filename = call.getString("filename", "");
        final File part = token == null ? null : pendingSaves.remove(token);
        if (part == null) {
            call.reject("Gravação desconhecida ou já encerrada.");
            return;
        }
        final Context appCtx = getContext().getApplicationContext();
        ioExecutor.execute(() -> {
            try {
                if (part.length() == 0) throw new IOException("Conteúdo do arquivo vazio.");
                PoreCopies.keep(appCtx, part, filename);
                call.resolve();
            } catch (Exception e) {
                call.reject(messageOf(e, "Falha ao guardar a cópia."));
            } finally {
                part.delete();
            }
        });
    }

    @PluginMethod
    public void readCopy(PluginCall call) {
        final String filename = call.getString("filename", "");
        final int offset = call.getInt("offset", 0);
        final int length = call.getInt("length", 0);
        final Context appCtx = getContext().getApplicationContext();
        ioExecutor.execute(() -> {
            try {
                JSObject ret = new JSObject();
                ret.put("dataBase64", Base64.encodeToString(PoreCopies.read(appCtx, filename, offset, length), Base64.NO_WRAP));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(messageOf(e, "Falha ao ler a cópia."));
            }
        });
    }

    @PluginMethod
    public void removeCopies(PluginCall call) {
        final JSArray filenames = call.getArray("filenames", new JSArray());
        final Context appCtx = getContext().getApplicationContext();
        ioExecutor.execute(() -> {
            try {
                PoreCopies.remove(appCtx, filenames.toList());
                call.resolve();
            } catch (Exception e) {
                call.reject(messageOf(e, "Falha ao apagar as cópias."));
            }
        });
    }

    /* ─────────────────────────── Audio & Notification Permissions ─────────────────────────── */

    @PluginMethod
    public void ensureAudioPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void showReminderNotification(PluginCall call) {
        String id = call.getString("id", "pore_rem");
        String title = call.getString("title", "Lembrete pore.");
        String body = call.getString("body", "");
        String noteId = call.getString("noteId", "");
        String itemId = call.getString("itemId", "");
        String date = call.getString("date", "");

        boolean ok = PoreReminderReceiver.postReminderNotification(
            getContext(),
            id,
            title,
            body,
            noteId,
            itemId,
            date
        );
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncScheduledReminders(PluginCall call) {
        JSONArray items = call.getArray("reminders");
        JSONArray ids = PoreReminderScheduler.schedule(getContext(), items != null ? items : new JSONArray());
        JSObject ret = new JSObject();
        ret.put("scheduled", ids.length());
        ret.put("ids", ids);
        call.resolve(ret);
    }

    /** What the home screen shows from now on, and which of the things done there are already in it. */
    @PluginMethod
    public void updateHomeWidgets(PluginCall call) {
        JSArray settled = call.getArray("settled");
        try {
            PoreWidgetStore.receive(getContext(), call.getString("packet", ""), settled != null ? settled : new JSONArray());
        } catch (JSONException e) {
            call.reject("Invalid widget data", e);
            return;
        }
        PoreWidgets.refreshAll(getContext());
        call.resolve();
    }

    /** The icons of the subscriptions. They come after the days, which do not wait for them. */
    @PluginMethod
    public void saveWidgetIcons(PluginCall call) {
        try {
            PoreWidgetStore.saveIcons(getContext(), call.getObject("icons", new JSObject()));
        } catch (IOException | JSONException | IllegalArgumentException e) {
            call.reject("Could not keep the icons", e);
            return;
        }
        PoreWidgets.refreshAll(getContext());
        call.resolve();
    }

    /** What was ticked and spent on the home screen, for the app to put in the pages. */
    @PluginMethod
    public void readWidgetInbox(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("entries", PoreWidgetStore.inbox(getContext()));
        call.resolve(ret);
    }

    /* ─────────────────────────── Biometric Note Lock Vault ─────────────────────────── */
    //
    // The vault key lives in the Android Keystore and can only be used right after a
    // strong biometric check: every encrypt/decrypt runs through BiometricPrompt with a
    // CryptoObject, so the stored PIN cannot be decrypted without the user's finger/face.
    // Enrolling a new biometric invalidates the key (and with it every saved PIN).

    private interface CipherUse {
        void apply(Cipher cipher) throws Exception;
    }

    private boolean isBiometricHardwareReady() {
        int res = BiometricManager.from(getContext())
            .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        return res == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private SecretKey getOrCreateVaultKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        KeyStore.Entry existing = ks.getEntry(MASTER_KEY_ALIAS, null);
        if (existing instanceof KeyStore.SecretKeyEntry) {
            return ((KeyStore.SecretKeyEntry) existing).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(
            MASTER_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        }
        kg.init(spec.build());
        return kg.generateKey();
    }

    /** Drops the key and every saved PIN (key invalidated by a new enrollment, or legacy data). */
    private void resetVault() {
        try {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            ks.deleteEntry(MASTER_KEY_ALIAS);
            ks.deleteEntry(LEGACY_MASTER_KEY_ALIAS);
        } catch (Exception ignored) {
        }
        bioPrefs().edit().clear().apply();
    }

    private SharedPreferences bioPrefs() {
        return getContext().getSharedPreferences(BIO_PREFS, Context.MODE_PRIVATE);
    }

    private static void resolveFailure(PluginCall call, String error) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    /** Shows the biometric prompt bound to {@code cipher}; runs {@code use} with the unlocked cipher. */
    private void authenticateWithCipher(
        PluginCall call,
        Cipher cipher,
        String title,
        String subtitle,
        String negativeText,
        CipherUse use
    ) {
        final AppCompatActivity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            resolveFailure(call, null);
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt prompt = new BiometricPrompt(
                    activity,
                    ContextCompat.getMainExecutor(activity),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(
                            @NonNull BiometricPrompt.AuthenticationResult result
                        ) {
                            BiometricPrompt.CryptoObject crypto = result.getCryptoObject();
                            Cipher unlocked = crypto != null ? crypto.getCipher() : null;
                            if (unlocked == null) {
                                resolveFailure(call, "Biometria indisponível no momento.");
                                return;
                            }
                            try {
                                use.apply(unlocked);
                            } catch (Exception e) {
                                resolveFailure(call, "Não foi possível usar o cofre biométrico. Digite seu PIN.");
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            boolean cancelled =
                                errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                    || errorCode == BiometricPrompt.ERROR_USER_CANCELED
                                    || errorCode == BiometricPrompt.ERROR_CANCELED;
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("cancelled", cancelled);
                            if (!cancelled) ret.put("error", errString.toString());
                            call.resolve(ret);
                        }
                    }
                );

                BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText(negativeText)
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build();

                prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
            } catch (Exception e) {
                resolveFailure(call, "Biometria indisponível no momento.");
            }
        });
    }

    private static String cleanSubtitle(String title) {
        return (title != null && !title.trim().isEmpty()) ? title.trim() : "Página protegida";
    }

    @PluginMethod
    public void getBiometricStatus(PluginCall call) {
        boolean available = isBiometricHardwareReady();
        String noteId = call.getString("noteId", null);
        boolean hasSecret = false;
        if (available && noteId != null && !noteId.isEmpty()) {
            String raw = bioPrefs().getString("note:" + noteId, null);
            try {
                hasSecret = raw != null && new JSONObject(raw).optInt("v", 1) == VAULT_FORMAT;
            } catch (Exception ignored) {
                hasSecret = false;
            }
        }
        JSObject ret = new JSObject();
        ret.put("available", available);
        ret.put("hasSecret", hasSecret);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveBiometricSecret(PluginCall call) {
        final String noteId = call.getString("noteId", "");
        final String secret = call.getString("secret", "");
        final String noteTitle = call.getString("title", "");
        if (noteId == null || noteId.isEmpty() || secret == null || secret.isEmpty()) {
            resolveFailure(call, "Dados inválidos para biometria.");
            return;
        }
        if (!isBiometricHardwareReady()) {
            resolveFailure(call, "Biometria não cadastrada neste aparelho.");
            return;
        }

        Cipher cipher;
        try {
            cipher = Cipher.getInstance("AES/GCM/NoPadding");
            try {
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateVaultKey());
            } catch (KeyPermanentlyInvalidatedException invalidated) {
                // A new fingerprint/face was enrolled: start a fresh vault.
                resetVault();
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateVaultKey());
            }
        } catch (Exception e) {
            resolveFailure(call, "Não foi possível preparar o cofre biométrico.");
            return;
        }

        authenticateWithCipher(
            call,
            cipher,
            "Ativar biometria no pore.",
            cleanSubtitle(noteTitle),
            "Agora não",
            (unlocked) -> {
                byte[] ct = unlocked.doFinal(secret.getBytes(StandardCharsets.UTF_8));
                JSONObject entry = new JSONObject();
                entry.put("v", VAULT_FORMAT);
                entry.put("iv", Base64.encodeToString(unlocked.getIV(), Base64.NO_WRAP));
                entry.put("ct", Base64.encodeToString(ct, Base64.NO_WRAP));
                bioPrefs().edit().putString("note:" + noteId, entry.toString()).apply();
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            }
        );
    }

    @PluginMethod
    public void clearBiometricSecret(PluginCall call) {
        String noteId = call.getString("noteId", "");
        if (noteId != null && !noteId.isEmpty()) {
            bioPrefs().edit().remove("note:" + noteId).apply();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void unlockWithBiometric(PluginCall call) {
        final String noteId = call.getString("noteId", "");
        final String noteTitle = call.getString("title", "Página protegida");
        if (noteId == null || noteId.isEmpty()) {
            resolveFailure(call, null);
            return;
        }

        final String storedRaw = bioPrefs().getString("note:" + noteId, null);
        if (storedRaw == null || !isBiometricHardwareReady()) {
            resolveFailure(call, null);
            return;
        }

        final byte[] ct;
        Cipher cipher;
        try {
            JSONObject parsed = new JSONObject(storedRaw);
            if (parsed.optInt("v", 1) != VAULT_FORMAT) {
                // Saved by the old vault, whose key did not require authentication.
                bioPrefs().edit().remove("note:" + noteId).apply();
                resolveFailure(call, "Reative a biometria: digite seu PIN uma vez.");
                return;
            }
            byte[] iv = Base64.decode(parsed.getString("iv"), Base64.NO_WRAP);
            ct = Base64.decode(parsed.getString("ct"), Base64.NO_WRAP);
            cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateVaultKey(), new GCMParameterSpec(128, iv));
        } catch (KeyPermanentlyInvalidatedException invalidated) {
            resetVault();
            resolveFailure(call, "A biometria do aparelho mudou. Digite seu PIN.");
            return;
        } catch (Exception e) {
            bioPrefs().edit().remove("note:" + noteId).apply();
            resolveFailure(call, "Chave biométrica expirada. Digite seu PIN.");
            return;
        }

        authenticateWithCipher(
            call,
            cipher,
            "Desbloquear no pore.",
            cleanSubtitle(noteTitle),
            "Usar PIN",
            (unlocked) -> {
                String secret = new String(unlocked.doFinal(ct), StandardCharsets.UTF_8);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("secret", secret);
                call.resolve(ret);
            }
        );
    }
}
