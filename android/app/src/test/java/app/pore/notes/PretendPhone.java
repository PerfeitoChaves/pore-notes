package app.pore.notes;

import static org.robolectric.Shadows.shadowOf;

import android.app.ActivityManager;
import android.app.Application;
import android.app.DownloadManager;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.media.AudioFormat;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import androidx.annotation.Nullable;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.ShadowMediaPlayer;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * What reading aloud finds on a phone, made up: engines that "speak" by writing a small file
 * a moment later, a player that notes how it was tuned, and downloads that arrive when the
 * test says so. Everything the page would be told is kept in `events`.
 */
public final class PretendPhone {
    static final List<JSObject> events = new ArrayList<>();

    private PretendPhone() {}

    /** A phone of 8 GB, with every line of speech one second long. */
    static Context turnOn() {
        Application app = RuntimeEnvironment.getApplication();
        events.clear();
        Engine.asked.clear();
        Engine.failing.clear();
        Engine.failure = TextToSpeech.ERROR_NETWORK;
        Engine.delay = 50;
        Engine.asPromised = false;
        Player.pitches.clear();
        Player.speeds.clear();
        Player.canTune = true;
        Downloads.all.clear();
        withMemory(app, 7_600_000_000L);
        // Granted by Android when the app is installed.
        shadowOf(app).grantPermissions(app.getPackageName() + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION");
        ShadowMediaPlayer.setMediaInfoProvider((source) -> new ShadowMediaPlayer.MediaInfo(1000, 0));
        PoreSpeechService.setListener(events::add);
        return app;
    }

    static void withMemory(Context context, long bytes) {
        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
        memory.totalMem = bytes;
        shadowOf((ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE)).setMemoryInfo(memory);
    }

    /** What the page was told, in short: "playing L0 L1 Q:paused" is two lines and then a pause. */
    static String told() {
        List<String> words = new ArrayList<>();
        for (JSObject event : events) {
            String type = event.getString("type");
            String message = event.optString("message");
            if ("line".equals(type)) words.add("L" + event.optInt("id"));
            else if ("quiet".equals(type)) words.add("Q:" + event.optString("why") + (message.isEmpty() ? "" : "(" + message + ")"));
            else words.add(type);
        }
        return String.join(" ", words);
    }

    /** The narrator with one voice, and the characters with another a little higher. */
    static JSONObject cast(String narrator, String dialogue) throws JSONException {
        JSONObject teller = new JSONObject().put("voice", narrator).put("pitch", 1);
        return new JSONObject()
            .put("lang", "pt-BR")
            .put("rate", 1)
            .put("narrator", teller)
            .put("dialogue", new JSONObject().put("voice", dialogue).put("pitch", 1.09))
            .put("message", teller);
    }

    static JSONObject cast(String voice) throws JSONException {
        return cast(voice, voice);
    }

    /** Lines that take turns between narrator and characters, two to a paragraph; the first chapter has four. */
    static JSONArray lines(int from, int count) throws JSONException {
        JSONArray lines = new JSONArray();
        for (int i = from; i < from + count; i++) {
            lines.put(new JSONObject()
                .put("id", i)
                .put("text", "Linha " + i)
                .put("part", i % 2 == 1 ? "dialogue" : "narrator")
                .put("pause", 300)
                .put("paragraph", i / 2)
                .put("chapterEnd", i == 3)
                .put("chapter", i <= 3 ? "Um" : "Dois"));
        }
        return lines;
    }

    /**
     * Two engines: "g" has voices, one of which needs the internet, and "s" is of the kind
     * that has none and only knows which languages it speaks, though it speaks them in fine sound.
     */
    @Implements(TextToSpeech.class)
    public static class Engine {
        /** Each line asked for, as "text@engine/voice". */
        static final List<String> asked = new ArrayList<>();
        /** Names of voices that fail, and how. */
        static final Set<String> failing = new HashSet<>();
        static int failure;
        static long delay;
        /** Tells where the words are in the order Android's documentation gives: no version of it does. */
        static boolean asPromised;

        private static final Set<Voice> VOICES = new LinkedHashSet<>(Arrays.asList(
            voice("local-a", Voice.QUALITY_NORMAL, false),
            voice("local-b", Voice.QUALITY_HIGH, false),
            voice("rede", Voice.QUALITY_VERY_HIGH, true)
        ));

        private final Handler later = new Handler(Looper.getMainLooper());
        private UtteranceProgressListener listener;
        private String name;
        private Voice voice;
        private boolean down;

        private static Voice voice(String name, int quality, boolean online) {
            return new Voice(name, new Locale("pt", "BR"), quality, Voice.LATENCY_NORMAL, online, new HashSet<>());
        }

        private static TextToSpeech.EngineInfo info(String name, String label) {
            TextToSpeech.EngineInfo info = new TextToSpeech.EngineInfo();
            info.name = name;
            info.label = label;
            return info;
        }

        /** Without a name, it is the phone's preferred one. */
        @Implementation
        protected void __constructor__(Context context, TextToSpeech.OnInitListener onInit, String engine) {
            name = engine != null ? engine : "";
            onInit.onInit(TextToSpeech.SUCCESS);
        }

        @Implementation
        protected int initTts() {
            return TextToSpeech.SUCCESS;
        }

        @Implementation
        protected String getDefaultEngine() {
            return "g";
        }

        @Implementation
        protected List<TextToSpeech.EngineInfo> getEngines() {
            return Arrays.asList(info("s", "Simples"), info("g", "Google"));
        }

        @Implementation
        protected Set<Voice> getVoices() {
            return "s".equals(name) ? new HashSet<>() : VOICES;
        }

        @Implementation
        protected int setVoice(Voice chosen) {
            voice = chosen;
            return TextToSpeech.SUCCESS;
        }

        @Implementation
        protected int setLanguage(Locale language) {
            voice = null;
            return isLanguageAvailable(language);
        }

        @Implementation
        protected int isLanguageAvailable(Locale language) {
            return "pt".equals(language.getLanguage()) ? TextToSpeech.LANG_COUNTRY_AVAILABLE : TextToSpeech.LANG_NOT_SUPPORTED;
        }

        @Implementation
        protected int setSpeechRate(float rate) {
            return TextToSpeech.SUCCESS;
        }

        @Implementation
        protected int setPitch(float pitch) {
            return TextToSpeech.SUCCESS;
        }

        @Implementation
        protected int setOnUtteranceProgressListener(UtteranceProgressListener l) {
            listener = l;
            return TextToSpeech.SUCCESS;
        }

        @Implementation
        protected int speak(CharSequence text, int queue, Bundle params, String id) {
            asked.add("speak:" + text);
            return TextToSpeech.SUCCESS;
        }

        @Implementation
        protected int synthesizeToFile(CharSequence text, Bundle params, File file, String id) {
            String who = voice != null ? voice.getName() : "";
            UtteranceProgressListener to = listener;
            asked.add(text + "@" + name + "/" + who);
            later.postDelayed(() -> {
                if (down) return;
                to.onStart(id);
                // As Google does: a voice from the internet has twice the frames, but they are counted as if it had not.
                boolean online = voice != null && voice.isNetworkConnectionRequired();
                boolean simple = "s".equals(name);
                to.onBeginSynthesis(id, online || simple ? 48000 : 24000, AudioFormat.ENCODING_PCM_16BIT, 1);
                // Two words, at 10 ms and at half a second, or a little later. One that fails, does so after the first.
                word(to, id, 0, 5, simple ? 480 : 240);
                if (failing.contains(who)) {
                    to.onError(id, failure);
                    return;
                }
                word(to, id, 6, 7, simple ? 36000 : 12000);
                write(file, 60);
                to.onDone(id);
            }, delay);
            return TextToSpeech.SUCCESS;
        }

        /** Engines tell since Android 8, which hands it over with the frame first when the voice goes to a file. */
        private static void word(UtteranceProgressListener to, String id, int from, int end, int frame) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
            if (asPromised) to.onRangeStart(id, from, end, frame);
            else to.onRangeStart(id, frame, from, end);
        }

        @Implementation
        protected void shutdown() {
            down = true;
        }
    }

    @Implements(MediaPlayer.class)
    public static class Player extends ShadowMediaPlayer {
        static final List<Float> pitches = new ArrayList<>();
        static final List<Float> speeds = new ArrayList<>();
        static boolean canTune;

        @Implementation
        protected void setPlaybackParams(PlaybackParams params) {
            if (!canTune) throw new IllegalArgumentException("Not on this phone");
            pitches.add(params.getPitch());
            speeds.add(params.getSpeed());
        }
    }

    /** Android's download manager, without the internet. */
    @Implements(DownloadManager.class)
    public static class Downloads {
        static final class Download {
            Uri from;
            File to;
            boolean metered;
            int status = DownloadManager.STATUS_PENDING;
            int reason;
            long got;
        }

        static final Map<Long, Download> all = new LinkedHashMap<>();
        private static long last = 0;

        static Download only() {
            if (all.size() != 1) throw new AssertionError(all.size() + " downloads");
            return all.values().iterator().next();
        }

        /** Everything arrives: each file from the folder `from`, or with nothing in it that makes sense. */
        static void arrive(@Nullable File from) throws IOException {
            for (Download d : all.values()) {
                d.to.getParentFile().mkdirs();
                if (from == null) write(d.to, 1000);
                else Files.copy(new File(from, d.to.getName()).toPath(), d.to.toPath());
                d.got = d.to.length();
                d.status = DownloadManager.STATUS_SUCCESSFUL;
            }
        }

        @Implementation
        protected long enqueue(DownloadManager.Request request) {
            Download d = new Download();
            d.from = field(request, "mUri");
            d.to = new File(PretendPhone.<Uri>field(request, "mDestinationUri").getPath());
            d.metered = field(request, "mMeteredAllowed");
            all.put(++last, d);
            return last;
        }

        @Implementation
        protected int remove(long... ids) {
            for (long id : ids) {
                Download d = all.remove(id);
                if (d != null) d.to.delete();
            }
            return ids.length;
        }

        @Implementation
        protected Cursor query(DownloadManager.Query query) {
            MatrixCursor rows = new MatrixCursor(new String[] {
                DownloadManager.COLUMN_STATUS, DownloadManager.COLUMN_REASON, DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR,
            });
            for (long id : PretendPhone.<long[]>field(query, "mIds")) {
                Download d = all.get(id);
                if (d != null) rows.addRow(new Object[] { d.status, d.reason, d.got });
            }
            return rows;
        }
    }

    private static void write(File file, int bytes) {
        try {
            Files.write(file.toPath(), new byte[bytes]);
        } catch (IOException e) {
            throw new AssertionError(e);
        }
    }

    /** What a request holds is only for the download manager to see. */
    @SuppressWarnings("unchecked")
    private static <T> T field(Object of, String name) {
        try {
            java.lang.reflect.Field field = of.getClass().getDeclaredField(name);
            field.setAccessible(true);
            return (T) field.get(of);
        } catch (ReflectiveOperationException e) {
            throw new AssertionError(e);
        }
    }
}
