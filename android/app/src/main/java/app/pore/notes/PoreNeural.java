package app.pore.notes;

import android.app.ActivityManager;
import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.GenerationConfig;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;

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
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Voices that live inside the app and speak without the internet or another app.
 *
 * `voice/packs.json` says which there are and where each is downloaded from; Android's
 * download manager fetches them, so they go on arriving with the app closed. A voice is
 * named "pore|pack/voice", like those of any other engine.
 *
 * Called from the main thread and answers on it. The model is only touched by `VOICE`: it
 * takes a second to load and hundreds of megabytes, so there is never more than one.
 */
final class PoreNeural {
    static final String ENGINE = "pore";
    private static final String PREFS = "pore_voice_packs_v1";
    private static final String ASSETS = "public/voice";
    /** Nobody spoke for this long: the model's memory goes back to the phone. */
    private static final long IDLE_LIMIT_MS = 3 * 60_000;
    /** Timed when a voice arrives, to tell how it does on this phone. */
    private static final String TRIAL =
        "De noite a gente senta na varanda, e o tio conta de novo o que aconteceu no dia da tempestade.";

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final ExecutorService VOICE = Executors.newSingleThreadExecutor();
    /** Checks and unpacks what was downloaded, without holding up the voice. */
    private static final ExecutorService FILES = Executors.newSingleThreadExecutor();

    private static JSONArray catalog;
    /** Packs being checked or timed right now. */
    private static final Set<String> SETTLING = new HashSet<>();

    // Of the VOICE thread alone.
    private static OfflineTts model;
    private static String loaded = "";

    interface Spoken {
        void done(boolean ok);
    }

    /** Whether a line is still wanted when its turn comes. */
    interface Wanted {
        boolean still();
    }

    private PoreNeural() {}

    static boolean owns(String voice) {
        return ENGINE.equals(PoreVoices.engineOf(voice));
    }

    // ───────────── What there is ─────────────

    private static JSONArray packs(Context context) {
        if (catalog != null) return catalog;
        try (InputStream in = context.getAssets().open(ASSETS + "/packs.json")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            pour(in, out);
            catalog = new JSONObject(out.toString("UTF-8")).getJSONArray("packs");
        } catch (IOException | JSONException e) {
            catalog = new JSONArray();
        }
        return catalog;
    }

    @Nullable
    private static JSONObject pack(Context context, String id) {
        JSONArray all = packs(context);
        for (int i = 0; i < all.length(); i++) {
            JSONObject pack = all.optJSONObject(i);
            if (pack != null && pack.optString("id").equals(id)) return pack;
        }
        return null;
    }

    /** Hundreds of megabytes that can be downloaded again have no place in the phone's backup. */
    private static File home(Context context) {
        return new File(context.getNoBackupFilesDir(), "voices");
    }

    private static File folder(Context context, String id) {
        return new File(home(context), id);
    }

    /** The folder only gets its name once everything in it was checked. */
    private static boolean isInstalled(Context context, String id) {
        return folder(context, id).isDirectory();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static long bytes(JSONObject pack) {
        long sum = 0;
        JSONArray files = pack.optJSONArray("files");
        for (int i = 0; files != null && i < files.length(); i++) sum += files.optJSONObject(i).optLong("bytes");
        return sum;
    }

    /** The voices that are here to be used, best first. */
    static List<PoreVoices.Option> voices(Context context) {
        List<PoreVoices.Option> options = new ArrayList<>();
        JSONArray all = packs(context);
        for (int i = 0; i < all.length(); i++) {
            JSONObject pack = all.optJSONObject(i);
            String id = pack.optString("id");
            if (!isInstalled(context, id)) continue;
            // One that cannot keep up is there to be chosen, never by itself.
            float speed = prefs(context).getFloat("speed." + id, 0);
            int quality = speed > 0 && speed < 1.3f ? 45 : pack.optInt("quality");
            JSONArray voices = pack.optJSONArray("voices");
            for (int k = 0; voices != null && k < voices.length(); k++) {
                JSONObject voice = voices.optJSONObject(k);
                options.add(new PoreVoices.Option(
                    ENGINE + PoreVoices.SEPARATOR + id + "/" + voice.optString("id"),
                    voice.optString("name"), voice.optString("lang"), pack.optString("name"), false,
                    // The catalogue's order is that of preference.
                    quality - k
                ));
            }
        }
        return options;
    }

    /** Every pack and how it stands: absent, downloading, wifi, checking, ready or failed. */
    static JSONArray status(Context context) {
        JSONArray out = new JSONArray();
        JSONArray all = packs(context);
        for (int i = 0; i < all.length(); i++) {
            JSONObject pack = all.optJSONObject(i);
            String id = pack.optString("id");
            JSONObject row = new JSONObject();
            try {
                row.put("id", id);
                row.put("name", pack.optString("name"));
                row.put("about", pack.optString("about"));
                row.put("license", pack.optString("license"));
                row.put("voice", firstVoice(id, pack));
                row.put("bytes", bytes(pack));
                row.put("done", 0);
                row.put("fits", fits(context, pack));
                row.put("speed", (double) prefs(context).getFloat("speed." + id, 0));
                row.put("error", prefs(context).getString("error." + id, ""));
                row.put("state", stateOf(context, id, pack, row));
                out.put(row);
            } catch (JSONException ignored) {
                // Only a null name is refused.
            }
        }
        return out;
    }

    private static String firstVoice(String id, JSONObject pack) {
        JSONArray voices = pack.optJSONArray("voices");
        JSONObject first = voices != null ? voices.optJSONObject(0) : null;
        return first == null ? "" : ENGINE + PoreVoices.SEPARATOR + id + "/" + first.optString("id");
    }

    /** `memory` is what the pack asks of the phone, in gigabytes; phones report a little less than they are sold with. */
    private static boolean fits(Context context, JSONObject pack) {
        ActivityManager manager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        manager.getMemoryInfo(info);
        return info.totalMem >= pack.optInt("memory") * 1_000_000_000L;
    }

    // ───────────── Downloading ─────────────

    private static DownloadManager downloads(Context context) {
        return (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
    }

    /** Where the download manager may write, until the files were checked. */
    @Nullable
    private static File arrivals(Context context, String id) {
        File outside = context.getExternalFilesDir(null);
        return outside == null ? null : new File(outside, "voices/" + id);
    }

    /** `metered` lets it use the phone's data plan; without it, it waits for the Wi-Fi. */
    static void install(Context context, String id, boolean metered) {
        JSONObject pack = pack(context, id);
        if (pack == null || isInstalled(context, id) || SETTLING.contains(id)) return;
        cancel(context, id);
        File arrivals = arrivals(context, id);
        // Twice, for a moment: as it arrives, and in its place.
        if (arrivals == null || home(context).getParentFile().getUsableSpace() < bytes(pack) * 2) {
            prefs(context).edit().putString("error." + id, "space").apply();
            return;
        }
        JSONObject job = new JSONObject();
        JSONArray files = pack.optJSONArray("files");
        try {
            for (int i = 0; files != null && i < files.length(); i++) {
                JSONObject file = files.getJSONObject(i);
                String name = file.getString("name");
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(file.getString("url")))
                    .setTitle("Voz " + pack.optString("name"))
                    .setAllowedOverMetered(metered)
                    .setAllowedOverRoaming(false)
                    .setDestinationInExternalFilesDir(context, null, "voices/" + id + "/" + name);
                job.put(name, downloads(context).enqueue(request));
            }
            prefs(context).edit().putString("job." + id, job.toString()).putBoolean("metered." + id, metered).apply();
        } catch (JSONException | RuntimeException e) {
            // Among them, a phone where the download manager was turned off.
            forget(context, job);
            prefs(context).edit().putString("error." + id, "network").apply();
        }
    }

    static void cancel(Context context, String id) {
        JSONObject job = job(context, id);
        if (job != null) forget(context, job);
        prefs(context).edit().remove("job." + id).remove("metered." + id).remove("error." + id).apply();
        wipe(arrivals(context, id));
    }

    static void remove(Context context, String id) {
        cancel(context, id);
        prefs(context).edit().remove("speed." + id).apply();
        File folder = folder(context, id);
        VOICE.execute(() -> {
            if (loaded.equals(id)) unload();
        });
        // Renamed at once, so that nobody finds it half gone.
        File gone = new File(home(context), id + ".gone");
        wipe(gone);
        if (folder.renameTo(gone)) FILES.execute(() -> wipe(gone));
        else wipe(folder);
    }

    @Nullable
    private static JSONObject job(Context context, String id) {
        String saved = prefs(context).getString("job." + id, "");
        if (saved.isEmpty()) return null;
        try {
            return new JSONObject(saved);
        } catch (JSONException e) {
            return null;
        }
    }

    private static void forget(Context context, JSONObject job) {
        for (Iterator<String> names = job.keys(); names.hasNext(); ) {
            downloads(context).remove(job.optLong(names.next(), -1));
        }
    }

    private static String stateOf(Context context, String id, JSONObject pack, JSONObject row) throws JSONException {
        if (SETTLING.contains(id)) {
            row.put("done", bytes(pack));
            return "checking";
        }
        if (isInstalled(context, id)) return "ready";
        JSONObject job = job(context, id);
        if (job == null) return prefs(context).getString("error." + id, "").isEmpty() ? "absent" : "failed";
        long done = 0;
        int arrived = 0;
        boolean running = false;
        for (Iterator<String> names = job.keys(); names.hasNext(); ) {
            DownloadManager.Query query = new DownloadManager.Query().setFilterById(job.optLong(names.next(), -1));
            try (Cursor found = downloads(context).query(query)) {
                if (found == null || !found.moveToFirst()) {
                    // Taken off from the phone's own list of downloads.
                    cancel(context, id);
                    return "absent";
                }
                int status = found.getInt(found.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                int reason = found.getInt(found.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                done += Math.max(0, found.getLong(found.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                if (status == DownloadManager.STATUS_FAILED) {
                    String why = reason == DownloadManager.ERROR_INSUFFICIENT_SPACE ? "space" : "network";
                    cancel(context, id);
                    prefs(context).edit().putString("error." + id, why).apply();
                    row.put("error", why);
                    return "failed";
                }
                if (status == DownloadManager.STATUS_SUCCESSFUL) arrived++;
                if (status == DownloadManager.STATUS_RUNNING) running = true;
            }
        }
        row.put("done", done);
        if (arrived < job.length()) {
            // The download manager just says "pending" while it holds back for the Wi-Fi.
            ConnectivityManager network = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            boolean held = !running && !prefs(context).getBoolean("metered." + id, false) && network.isActiveNetworkMetered();
            return held ? "wifi" : "downloading";
        }
        settle(context.getApplicationContext(), id, pack, job);
        return "checking";
    }

    /** Checks what arrived, puts it in its place, and times the voice on this phone. */
    private static void settle(Context context, String id, JSONObject pack, JSONObject job) {
        SETTLING.add(id);
        FILES.execute(() -> {
            String error = place(context, id, pack);
            MAIN.post(() -> {
                forget(context, job);
                wipe(arrivals(context, id));
                SharedPreferences.Editor edit = prefs(context).edit().remove("job." + id);
                if (error.isEmpty()) edit.remove("error." + id);
                else edit.putString("error." + id, error);
                edit.apply();
                if (!error.isEmpty()) {
                    SETTLING.remove(id);
                    return;
                }
                File trial = new File(context.getCacheDir(), "voice-trial.wav");
                say(context, firstVoice(id, pack), TRIAL, trial, () -> true, (ok) -> {
                    trial.delete();
                    SETTLING.remove(id);
                    if (ok) return;
                    // It arrived whole and does not speak: this phone cannot run it.
                    remove(context, id);
                    prefs(context).edit().putString("error." + id, "voice").apply();
                });
            });
        });
    }

    /** '' when all is well, or what went wrong. */
    private static String place(Context context, String id, JSONObject pack) {
        File from = arrivals(context, id);
        File part = new File(home(context), id + ".part");
        wipe(part);
        try {
            if (from == null || !part.mkdirs()) return "space";
            JSONArray files = pack.getJSONArray("files");
            for (int i = 0; i < files.length(); i++) {
                JSONObject file = files.getJSONObject(i);
                String name = file.getString("name");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = new DigestInputStream(new FileInputStream(new File(from, name)), digest);
                     OutputStream out = new FileOutputStream(new File(part, name))) {
                    pour(in, out);
                }
                if (!hex(digest.digest()).equals(file.getString("sha256"))) {
                    wipe(part);
                    return "damaged";
                }
            }
            return part.renameTo(folder(context, id)) ? "" : "space";
        } catch (IOException e) {
            wipe(part);
            return "space";
        } catch (JSONException | NoSuchAlgorithmException e) {
            wipe(part);
            return "damaged";
        }
    }

    // ───────────── Speaking ─────────────

    /**
     * Writes `text` to a sound file. Lines are said in the order they were asked for, and
     * always at the voice's own pace: asked for 2×, these models only reach about 1.5×, so
     * speed is left to who plays the file.
     */
    static void say(Context context, String voice, String text, File file, Wanted wanted, Spoken spoken) {
        Context app = context.getApplicationContext();
        MAIN.removeCallbacks(IDLE);
        String[] name = PoreVoices.nameOf(voice).split("/", 2);
        JSONObject pack = pack(app, name[0]);
        VOICE.execute(() -> {
            boolean ok = false;
            if (pack != null && name.length == 2 && wanted.still()) {
                try {
                    ok = write(app, pack, name[1], text, file);
                } catch (IOException | RuntimeException | LinkageError e) {
                    android.util.Log.w("PoreNeural", "Could not speak with " + voice, e);
                }
            }
            boolean done = ok;
            MAIN.post(() -> {
                MAIN.removeCallbacks(IDLE);
                MAIN.postDelayed(IDLE, IDLE_LIMIT_MS);
                spoken.done(done);
            });
        });
    }

    private static final Runnable IDLE = PoreNeural::release;

    static void release() {
        MAIN.removeCallbacks(IDLE);
        VOICE.execute(PoreNeural::unload);
    }

    private static void unload() {
        if (model != null) model.release();
        model = null;
        loaded = "";
    }

    private static boolean write(
        Context context, JSONObject pack, String voiceId, String text, File file
    ) throws IOException {
        JSONObject voice = null;
        JSONArray voices = pack.optJSONArray("voices");
        for (int i = 0; voices != null && i < voices.length(); i++) {
            if (voices.optJSONObject(i).optString("id").equals(voiceId)) voice = voices.optJSONObject(i);
        }
        String id = pack.optString("id");
        if (voice == null || !isInstalled(context, id)) return false;
        load(context, id, pack);
        GenerationConfig how = new GenerationConfig();
        how.setSid(voice.optInt("sid"));
        String accent = voice.optString("espeak");
        // Without it, Brazilian voices would read with whatever accent the model starts with.
        if (!accent.isEmpty()) how.setExtra(Collections.singletonMap("lang", accent));
        long start = SystemClock.elapsedRealtime();
        GeneratedAudio audio = model.generateWithConfig(text, how);
        long took = Math.max(1, SystemClock.elapsedRealtime() - start);
        int samples = audio.getSamples().length;
        if (samples == 0) return false;
        float length = samples * 1000f / audio.getSampleRate();
        if (length > 1500) learnSpeed(context, id, length / took);
        return audio.save(file.getPath());
    }

    /** How many seconds of voice this phone makes in one second, as it has been doing lately. */
    private static void learnSpeed(Context context, String id, float speed) {
        float known = prefs(context).getFloat("speed." + id, 0);
        prefs(context).edit().putFloat("speed." + id, known > 0 ? known * 0.8f + speed * 0.2f : speed).apply();
    }

    private static void load(Context context, String id, JSONObject pack) throws IOException {
        if (model != null && loaded.equals(id)) return;
        unload();
        File folder = folder(context, id);
        String tokens = asset(context, pack.optString("tokens"));
        String spelling = asset(context, "espeak-ng-data");
        OfflineTtsModelConfig config = new OfflineTtsModelConfig();
        if ("kokoro".equals(pack.optString("kind"))) {
            OfflineTtsKokoroModelConfig kokoro = new OfflineTtsKokoroModelConfig();
            kokoro.setModel(new File(folder, "model.onnx").getPath());
            kokoro.setVoices(new File(folder, "voices.bin").getPath());
            kokoro.setTokens(tokens);
            kokoro.setDataDir(spelling);
            kokoro.setLang("pt-br");
            config.setKokoro(kokoro);
        } else {
            OfflineTtsVitsModelConfig vits = new OfflineTtsVitsModelConfig();
            vits.setModel(new File(folder, "model.onnx").getPath());
            vits.setTokens(tokens);
            vits.setDataDir(spelling);
            config.setVits(vits);
        }
        // Half of the cores are the small ones, which only hold the others back.
        config.setNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2)));
        config.setProvider("cpu");
        config.setDebug(false);
        OfflineTtsConfig whole = new OfflineTtsConfig();
        whole.setModel(config);
        whole.setMaxNumSentences(1);
        model = new OfflineTts(null, whole);
        loaded = id;
    }

    /**
     * The library reads plain files, so what comes inside the APK is copied out first,
     * once for each version of the app.
     */
    private static String asset(Context context, String name) throws IOException {
        File root = new File(home(context), "shared-" + BuildInfo.code(context));
        File file = new File(root, name);
        if (file.exists()) return file.getPath();
        File[] old = home(context).listFiles((dir, other) -> other.startsWith("shared-") && !other.equals(root.getName()));
        if (old != null) for (File o : old) wipe(o);
        root.mkdirs();
        File part = new File(root, name + ".part");
        wipe(part);
        copyAsset(context.getAssets(), ASSETS + "/" + name, part);
        if (!part.renameTo(file)) throw new IOException("Could not unpack " + name);
        return file.getPath();
    }

    private static void copyAsset(AssetManager assets, String from, File to) throws IOException {
        String[] inside = assets.list(from);
        if (inside != null && inside.length > 0) {
            for (String name : inside) copyAsset(assets, from + "/" + name, new File(to, name));
            return;
        }
        to.getParentFile().mkdirs();
        try (InputStream in = assets.open(from); OutputStream out = new FileOutputStream(to)) {
            pour(in, out);
        }
    }

    // ───────────── Files ─────────────

    private static void pour(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[1 << 16];
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) out.write(buffer, 0, n);
    }

    private static String hex(@NonNull byte[] bytes) {
        StringBuilder text = new StringBuilder();
        for (byte b : bytes) text.append(String.format(Locale.ROOT, "%02x", b));
        return text.toString();
    }

    private static void wipe(@Nullable File file) {
        if (file == null) return;
        File[] inside = file.listFiles();
        if (inside != null) for (File f : inside) wipe(f);
        file.delete();
    }

    private static final class BuildInfo {
        static int code(Context context) {
            try {
                return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionCode;
            } catch (android.content.pm.PackageManager.NameNotFoundException e) {
                return 0;
            }
        }
    }
}
