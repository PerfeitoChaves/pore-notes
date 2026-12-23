package app.pore.notes;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;

import androidx.annotation.Nullable;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Reads a book aloud, with the screen on or off.
 *
 * Each line is first written to a sound file by the text-to-speech engine and then played
 * from here. Were the engine to play it, the sound would belong to the engine's app: the
 * headphones' button and the lock screen would not know who is speaking, and a slow engine
 * would leave a hole after every sentence. This way a few lines are always ready ahead.
 *
 * Everything runs on the main thread; engine callbacks are posted to it.
 */
public class PoreSpeechService extends Service {
    interface Listener {
        void onSpeech(JSObject event);
    }

    private static final String CHANNEL_ID = "pore_listen";
    private static final int NOTIFICATION_ID = 7301;
    private static final String ACTION_TOGGLE = "app.pore.notes.LISTEN_TOGGLE";
    private static final String ACTION_NEXT = "app.pore.notes.LISTEN_NEXT";
    private static final String ACTION_PREVIOUS = "app.pore.notes.LISTEN_PREVIOUS";
    private static final String ACTION_CLOSE = "app.pore.notes.LISTEN_CLOSE";

    /** Lines made ready beyond the one being said. */
    private static final int AHEAD = 3;
    /** The same for the app's own voices: on a phone that barely keeps up, a long sentence eats the lead. */
    private static final int AHEAD_NEURAL = 8;
    /** Slow engines think for a while; past this, it is not coming. */
    private static final long LINE_LIMIT_MS = 60_000;
    /** Longer than this without sound, the page is told that the voice is being prepared. */
    private static final long SILENCE_NOTICE_MS = 500;
    /** Paused for this long, the phone gets its memory back. */
    private static final long IDLE_LIMIT_MS = 15 * 60_000;
    private static final long FADE_MS = 5000;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Listener listener;
    private static PoreSpeechService running;
    /** What to read, from the moment it is asked until the service is up. */
    private static Request request;
    /** The reading the page started last; events name theirs, so stale ones can be told apart. */
    private static int lastReading = 0;

    private static final class Request {
        int reading;
        List<Cue> cues;
        int from;
        JSONObject cast;
        JSONObject about;
    }

    private static final class Cue {
        final int id;
        final String text;
        final String part;
        final int pause;
        final int paragraph;
        final boolean chapterEnd;
        final String chapter;

        Cue(JSONObject json) throws JSONException {
            id = json.getInt("id");
            text = json.getString("text");
            part = json.getString("part");
            pause = json.getInt("pause");
            paragraph = json.getInt("paragraph");
            chapterEnd = json.getBoolean("chapterEnd");
            chapter = json.getString("chapter");
        }
    }

    /** A line on its way from text to sound. */
    private static final class Clip {
        final File file;
        /** What the engine told of each word, just as Android handed it over. */
        final List<int[]> marks = new ArrayList<>();
        int sampleRate;
        boolean ready;
        /** Made at 1×: speed is up to the player. The phone's engines speak at the speed asked for. */
        boolean plain;
        /** The chosen voice failed: the phone's own is speaking instead. */
        boolean fallback;
        boolean failed;
        /** Read by the thread of the app's own voices too. */
        volatile String utterance;

        Clip(File file) {
            this.file = file;
        }

        /**
         * First character, the one after the last, and the moment in ms of each word, in a sound
         * that lasts `ms`. Android promises them in this order, with a frame of the sound for the
         * moment. But when the voice goes to a file, every version so far tells the frame first
         * (its FileSynthesisCallback mixes them up). The last word shows which it is: it begins
         * before it ends, and frames go by the thousands.
         */
        JSONArray words(int ms) {
            JSONArray words = new JSONArray();
            if (marks.isEmpty()) return words;
            int[] last = marks.get(marks.size() - 1);
            boolean mixed = last[0] >= last[1];
            // Google's online voices come at 48 kHz, but it counts their frames as if at 24: they all fit in the first half.
            boolean halved = sampleRate == 48000 && (mixed ? last[0] : last[2]) / 24 < ms;
            for (int[] m : marks) {
                words.put(mixed ? m[1] : m[0]);
                words.put(mixed ? m[2] : m[1]);
                words.put((int) ((mixed ? m[0] : m[2]) * 1000L / (halved ? 24000 : sampleRate)));
            }
            return words;
        }
    }

    // ───────────── Asked by the page ─────────────

    static void setListener(@Nullable Listener l) {
        listener = l;
    }

    static void play(
        Context context, int reading, JSONArray cues, int from, JSONObject cast, JSONObject about
    ) throws JSONException {
        Request r = new Request();
        r.reading = reading;
        lastReading = reading;
        r.cues = parse(cues);
        r.from = from;
        r.cast = cast;
        r.about = about;
        if (running != null) {
            running.begin(r);
            return;
        }
        request = r;
        ContextCompat.startForegroundService(context, new Intent(context, PoreSpeechService.class));
    }

    static void append(JSONArray cues) throws JSONException {
        List<Cue> more = parse(cues);
        if (running != null) running.add(more);
        else if (request != null) request.cues.addAll(more);
    }

    static void pause() {
        if (running != null) running.quiet("paused", "");
    }

    static void resume() {
        if (running != null) running.goOn();
        else tellReleased();
    }

    static void seek(int id) {
        if (running != null) running.jump(running.indexOf(id));
        else tellReleased();
    }

    static void recast(JSONObject cast) {
        if (running != null) running.changeVoices(cast);
        else if (request != null) request.cast = cast;
    }

    static void sleep(int ms, boolean chapter) {
        if (running != null) running.setSleep(ms, chapter);
    }

    static void close() {
        request = null;
        if (running != null) running.shutDown("closed");
    }

    /** Tries a voice out, without the service. */
    static void sample(Context context, String text, JSONObject cast) {
        pause();
        // Trying a voice empties the engine's queue: what was waiting in it is asked for again later.
        if (running != null) running.dropClips();
        String voice = voiceOf(cast, "narrator");
        dropSample();
        if (PoreNeural.owns(voice)) {
            int mine = samples;
            File file = new File(context.getCacheDir(), "voice-sample-" + mine + ".wav");
            PoreNeural.say(context, voice, text, file, () -> mine == samples, (ok) -> {
                if (ok && mine == samples) playSample(file, rate(cast), pitchOf(cast, "narrator"));
                else file.delete();
            });
            return;
        }
        PoreVoices.connect(context, PoreVoices.engineOf(voice), (engine) -> {
            if (engine == null) return;
            dress(engine, cast, "narrator", null);
            engine.setPitch(pitchOf(cast, "narrator"));
            engine.setOnUtteranceProgressListener(null);
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "sample");
        });
    }

    private static MediaPlayer samplePlayer;
    private static File sampleFile;
    /** Counts the samples, so that only the last one asked for is heard. */
    private static volatile int samples = 0;

    private static void playSample(File file, float speed, float pitch) {
        MediaPlayer p = new MediaPlayer();
        samplePlayer = p;
        sampleFile = file;
        try {
            p.setAudioAttributes(attributes());
            p.setDataSource(file.getPath());
            p.prepare();
            p.setOnCompletionListener((done) -> {
                if (done == samplePlayer) dropSample();
            });
            tune(p, speed, pitch);
            p.start();
        } catch (java.io.IOException | RuntimeException e) {
            dropSample();
        }
    }

    private static void dropSample() {
        samples++;
        if (samplePlayer != null) samplePlayer.release();
        if (sampleFile != null) sampleFile.delete();
        samplePlayer = null;
        sampleFile = null;
    }

    private static List<Cue> parse(JSONArray json) throws JSONException {
        List<Cue> cues = new ArrayList<>();
        for (int i = 0; i < json.length(); i++) cues.add(new Cue(json.getJSONObject(i)));
        return cues;
    }

    private static void tell(int reading, JSObject event) {
        event.put("reading", reading);
        if (listener != null) listener.onSpeech(event);
    }

    /** The service was let go while paused; the page has to hand the lines over again. */
    private static void tellReleased() {
        JSObject event = new JSObject();
        event.put("type", "released");
        tell(lastReading, event);
    }

    private void tellQuiet(String why, String message) {
        JSObject event = new JSObject();
        event.put("type", "quiet");
        event.put("why", why);
        event.put("message", message);
        tell(reading, event);
    }

    private void tellPlain(String type) {
        JSObject event = new JSObject();
        event.put("type", type);
        tell(reading, event);
    }

    // ───────────── State ─────────────

    private int reading = 0;
    private final List<Cue> cues = new ArrayList<>();
    private final Map<Integer, Clip> clips = new HashMap<>();
    private JSONObject cast = new JSONObject();
    private int at = 0;
    /** The line on the page: the last one heard, or jumped to. In the silence after one, `at` is already on the next. */
    private int shown = 0;
    /** Somebody wants sound now, whether or not there is any yet. */
    private boolean playing = false;
    /** Set while the line at `at` has a player, sounding or paused, and the clip it plays. */
    private MediaPlayer player;
    private Clip sounding;
    /** The line's turn has come but its sound has not. */
    private boolean waiting = false;
    /** Lines in a row that could not be played. */
    private int broken = 0;
    /** Counts what was asked of the engines, so late answers are told apart. */
    private int asked = 0;
    private boolean sleepAtChapter = false;
    /** A call or another app's sound stopped us, and we go on when it ends. */
    private boolean heldByFocus = false;

    private AudioManager audio;
    private AudioFocusRequest focusRequest;
    private boolean hasFocus = false;
    private PowerManager.WakeLock wakeLock;
    private MediaSession session;
    private boolean noisyRegistered = false;
    private boolean closing = false;
    private String title = "";
    private String author = "";
    private Bitmap cover;

    private final Runnable startNext = this::startLine;
    private final Runnable notice = () -> tellPlain("waiting");
    private final Runnable giveUp = () -> lineFailed(clips.get(at), "");
    private final Runnable idle = () -> shutDown("released");
    private final Runnable sleepNow = this::fadeOut;

    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            // The headphones came off: nobody wants the rest from the loudspeaker.
            quiet("interrupted", "");
        }
    };

    private final AudioManager.OnAudioFocusChangeListener onFocus = (change) -> MAIN.post(() -> {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            hasFocus = true;
            if (heldByFocus) goOn();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
            hasFocus = false;
            quiet("interrupted", "");
        } else if (playing) {
            // Speech under a notification sound is lost words: pause, even when ducking would do.
            quiet("interrupted", "");
            heldByFocus = true;
        }
    });

    // ───────────── Service ─────────────

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pore:listen");
        wakeLock.setReferenceCounted(false);
        clearFiles();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Leitura em voz alta", NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Controles do livro que está sendo lido");
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        session = new MediaSession(this, "PoreListen");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                goOn();
            }

            @Override
            public void onPause() {
                quiet("paused", "");
            }

            @Override
            public void onSkipToNext() {
                step(1);
            }

            @Override
            public void onSkipToPrevious() {
                step(-1);
            }

            @Override
            public void onStop() {
                shutDown("closed");
            }
        }, MAIN);
        session.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) {
            Request r = request;
            request = null;
            if (r != null) {
                begin(r);
            } else {
                // Android wants the notification up at once, also when there is nothing left to do.
                showNotification();
                shutDown("closed");
            }
            return START_NOT_STICKY;
        }
        switch (action) {
            case ACTION_TOGGLE:
                if (playing) quiet("paused", "");
                else goOn();
                break;
            case ACTION_NEXT:
                step(1);
                break;
            case ACTION_PREVIOUS:
                step(-1);
                break;
            case ACTION_CLOSE:
                shutDown("closed");
                break;
            default:
                break;
        }
        return START_NOT_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // The page that knows the book, and keeps the place in it, is gone.
        shutDown("closed");
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        shutDown("closed");
    }

    /** Leaves nothing behind. `why`: "closed", "finished", or "released" when it can be taken up again. */
    private void shutDown(String why) {
        if (closing) return;
        closing = true;
        if (running == this) running = null;
        playing = false;
        cancelTimers();
        MAIN.removeCallbacks(sleepNow);
        dropPlayer();
        dropClips();
        releaseSound();
        session.setActive(false);
        session.release();
        clearFiles();
        PoreVoices.release();
        PoreNeural.release();
        if ("released".equals(why)) tellPlain("released");
        else tellQuiet(why, "");
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    // ───────────── Reading ─────────────

    private void begin(Request r) {
        cancelTimers();
        dropPlayer();
        dropClips();
        reading = r.reading;
        cues.clear();
        cues.addAll(r.cues);
        cast = r.cast;
        at = Math.max(0, indexOf(r.from));
        shown = at;
        title = r.about.optString("title", "");
        author = r.about.optString("author", "");
        cover = picture(r.about.optString("cover", ""));
        playing = false;
        goOn();
    }

    private void add(List<Cue> more) {
        cues.addAll(more);
        if (playing) prepare();
    }

    private int indexOf(int id) {
        for (int i = 0; i < cues.size(); i++) if (cues.get(i).id == id) return i;
        return -1;
    }

    private void goOn() {
        if (playing || closing || at >= cues.size()) return;
        heldByFocus = false;
        if (!takeSound()) {
            quietAnyway("interrupted", "");
            return;
        }
        playing = true;
        dropSample();
        MAIN.removeCallbacks(idle);
        tellPlain("playing");
        startLine();
        showPlayback();
    }

    private void quiet(String why, String message) {
        heldByFocus = false;
        if (playing) quietAnyway(why, message);
    }

    private void quietAnyway(String why, String message) {
        playing = false;
        cancelTimers();
        if (player != null) {
            try {
                player.pause();
            } catch (IllegalStateException ignored) {
                dropPlayer();
            }
        }
        if (!"interrupted".equals(why)) releaseSound();
        else if (wakeLock.isHeld()) wakeLock.release();
        MAIN.postDelayed(idle, IDLE_LIMIT_MS);
        showPlayback();
        tellQuiet(why, message);
    }

    private void jump(int index) {
        if (index < 0 || index >= cues.size()) return;
        cancelTimers();
        dropPlayer();
        at = index;
        keepClips();
        if (playing) startLine();
        else tellLine();
        // It may take a while to be heard: the page goes there all the same.
        if (waiting) tellLine();
    }

    /** A paragraph on, or back: first to where this one starts, as music players do. */
    private void step(int way) {
        if (cues.isEmpty()) return;
        int here = Math.min(shown, cues.size() - 1);
        int to = here;
        if (way > 0) {
            while (to < cues.size() && cues.get(to).paragraph == cues.get(here).paragraph) to++;
            if (to == cues.size()) return;
        } else {
            to = firstOf(here);
            if (to == here && to > 0) to = firstOf(to - 1);
        }
        jump(to);
        showPlayback();
    }

    private int firstOf(int index) {
        while (index > 0 && cues.get(index - 1).paragraph == cues.get(index).paragraph) index--;
        return index;
    }

    private void changeVoices(JSONObject next) {
        cancelTimers();
        dropPlayer();
        // What was made at 1× still serves when only the speed or the tone changed.
        List<Integer> gone = new ArrayList<>();
        for (Map.Entry<Integer, Clip> entry : clips.entrySet()) {
            String part = cues.get(entry.getKey()).part;
            boolean serves = entry.getValue().plain && voiceOf(cast, part).equals(voiceOf(next, part));
            if (!serves) gone.add(entry.getKey());
        }
        for (int index : gone) discard(clips.remove(index));
        cast = next;
        keepClips();
        if (playing) startLine();
    }

    /** Says the line at `at`, as soon as it is ready. */
    private void startLine() {
        cancelTimers();
        if (!playing) return;
        if (at >= cues.size()) {
            shutDown("finished");
            return;
        }
        prepare();
        if (player != null) {
            try {
                // Paused halfway: from the top, for by now nobody remembers how it began.
                player.seekTo(0);
                player.setVolume(1f, 1f);
                player.start();
                tellLine();
                return;
            } catch (IllegalStateException e) {
                dropPlayer();
            }
        }
        Clip clip = clips.get(at);
        if (clip == null || !clip.ready) {
            waiting = true;
            MAIN.postDelayed(notice, SILENCE_NOTICE_MS);
            MAIN.postDelayed(giveUp, LINE_LIMIT_MS);
            return;
        }
        MediaPlayer p = new MediaPlayer();
        player = p;
        sounding = clip;
        try {
            p.setAudioAttributes(attributes());
            p.setDataSource(clip.file.getPath());
            p.prepare();
            p.setOnCompletionListener((done) -> {
                if (done != player) return;
                broken = 0;
                lineSaid();
            });
            p.setOnErrorListener((failed, what, extra) -> {
                if (failed == player) lineBroken();
                return true;
            });
            tune(p, paceOf(clip), pitchOf(cast, cues.get(at).part));
            p.start();
            tellLine();
        } catch (java.io.IOException | RuntimeException e) {
            lineBroken();
        }
    }

    /** The pitch is ours to change: many engines, the neural ones above all, ignore the one they are asked for. */
    private static void tune(MediaPlayer p, float speed, float pitch) {
        if (speed == 1f && pitch == 1f) return;
        try {
            p.setPlaybackParams(new PlaybackParams().setPitch(pitch).setSpeed(speed));
        } catch (RuntimeException ignored) {
            // This phone cannot: the voice's own speed and pitch it is.
        }
    }

    /** One line without sound is passed over; several mean something is wrong, not a silent chapter. */
    private void lineBroken() {
        dropPlayer();
        if (++broken < 3) {
            lineSaid();
            return;
        }
        broken = 0;
        dropClips();
        quiet("error", "");
    }

    private void lineSaid() {
        if (at >= cues.size()) return;
        Cue cue = cues.get(at);
        dropPlayer();
        at++;
        keepClips();
        if (sleepAtChapter && cue.chapterEnd) {
            sleepAtChapter = false;
            quiet("sleep", "");
            return;
        }
        MAIN.postDelayed(startNext, (long) (cue.pause / rate(cast)));
        boolean newChapter = at < cues.size() && !cues.get(at).chapter.equals(cue.chapter);
        if (newChapter) showPlayback();
    }

    private void tellLine() {
        shown = at;
        JSObject event = new JSObject();
        event.put("type", "line");
        event.put("id", cues.get(at).id);
        event.put("duration", player != null ? Math.round(player.getDuration() / paceOf(sounding)) : 0);
        event.put("words", player != null ? sounding.words(player.getDuration()) : new JSONArray());
        tell(reading, event);
    }

    private void cancelTimers() {
        waiting = false;
        MAIN.removeCallbacks(startNext);
        MAIN.removeCallbacks(notice);
        MAIN.removeCallbacks(giveUp);
        MAIN.removeCallbacks(idle);
    }

    private void dropPlayer() {
        MediaPlayer p = player;
        player = null;
        sounding = null;
        if (p != null) p.release();
    }

    // ───────────── From text to sound ─────────────

    /** Asks for the lines from here on that nobody has asked for. */
    private void prepare() {
        for (int i = at; i <= at + ahead() && i < cues.size(); i++) {
            if (clips.containsKey(i)) continue;
            Clip clip = new Clip(new File(folder(), "line-" + (asked++) + ".wav"));
            clips.put(i, clip);
            ask(cues.get(i), clip);
        }
    }

    private float paceOf(Clip clip) {
        return clip.plain ? rate(cast) : 1f;
    }

    private int ahead() {
        return PoreNeural.owns(voiceOf(cast, "narrator")) ? AHEAD_NEURAL : AHEAD;
    }

    private void ask(Cue cue, Clip clip) {
        String utterance = "line-" + (asked++);
        clip.utterance = utterance;
        // Of a voice that failed halfway.
        clip.marks.clear();
        String voice = voiceOf(cast, cue.part);
        clip.plain = !clip.fallback && PoreNeural.owns(voice);
        if (clip.plain) {
            PoreNeural.say(
                this, voice, cue.text, clip.file, () -> utterance.equals(clip.utterance),
                (ok) -> {
                    // Discarded while it was being made: the file came to be after it was deleted.
                    if (!utterance.equals(clip.utterance)) clip.file.delete();
                    else if (ok) clipReady(clip);
                    else lineFailed(clip, "");
                }
            );
            return;
        }
        String engineName = clip.fallback ? "" : PoreVoices.engineOf(voice);
        PoreVoices.connect(this, engineName, (engine) -> {
            if (closing || !utterance.equals(clip.utterance)) return;
            if (engine == null) {
                lineFailed(clip, "no-engine");
                return;
            }
            engine.setOnUtteranceProgressListener(progress);
            Voice offline = clip.fallback ? PoreVoices.offlineVoice(engine, locale(cast)) : null;
            if (!dress(engine, cast, cue.part, clip.fallback ? new FallbackVoice(offline) : null)) {
                lineFailed(clip, "no-language");
                return;
            }
            int asking = engine.synthesizeToFile(cue.text, new Bundle(), clip.file, utterance);
            if (asking != TextToSpeech.SUCCESS) lineFailed(clip, "");
        });
    }

    /** Which voice stands in for the chosen one; none lets the engine choose for the language. */
    private static final class FallbackVoice {
        final Voice voice;

        FallbackVoice(@Nullable Voice voice) {
            this.voice = voice;
        }
    }

    /** Puts a part's voice on an engine; false when it does not speak the language at all. */
    private static boolean dress(TextToSpeech engine, JSONObject cast, String part, @Nullable FallbackVoice instead) {
        engine.setSpeechRate(rate(cast));
        engine.setPitch(1f);
        String wanted = instead != null ? "" : PoreVoices.nameOf(voiceOf(cast, part));
        try {
            if (instead != null && instead.voice != null) return engine.setVoice(instead.voice) == TextToSpeech.SUCCESS;
            Voice voice = wanted.isEmpty() ? null : PoreVoices.find(engine, voiceOf(cast, part));
            if (voice != null) return engine.setVoice(voice) == TextToSpeech.SUCCESS;
        } catch (RuntimeException ignored) {
            // An engine without voices still knows its languages.
        }
        return engine.setLanguage(locale(cast)) >= TextToSpeech.LANG_AVAILABLE;
    }

    private final UtteranceProgressListener progress = new UtteranceProgressListener() {
        @Override
        public void onStart(String utterance) {}

        @Override
        public void onBeginSynthesis(String utterance, int sampleRate, int format, int channels) {
            MAIN.post(() -> {
                Clip clip = clipOf(utterance);
                if (clip != null) clip.sampleRate = sampleRate;
            });
        }

        @Override
        public void onRangeStart(String utterance, int start, int end, int frame) {
            MAIN.post(() -> {
                Clip clip = clipOf(utterance);
                if (clip != null && clip.sampleRate > 0) clip.marks.add(new int[] { start, end, frame });
            });
        }

        @Override
        public void onDone(String utterance) {
            MAIN.post(() -> {
                Clip clip = clipOf(utterance);
                if (clip != null) clipReady(clip);
            });
        }

        @Override
        public void onError(String utterance) {
            onError(utterance, TextToSpeech.ERROR);
        }

        @Override
        public void onError(String utterance, int code) {
            boolean offline = code == TextToSpeech.ERROR_NETWORK || code == TextToSpeech.ERROR_NETWORK_TIMEOUT;
            MAIN.post(() -> {
                Clip clip = clipOf(utterance);
                if (clip != null) lineFailed(clip, offline ? "network" : "");
            });
        }
    };

    private void clipReady(Clip clip) {
        clip.ready = true;
        if (waiting && clip == clips.get(at)) startLine();
    }

    @Nullable
    private Clip clipOf(String utterance) {
        for (Clip clip : clips.values()) if (utterance.equals(clip.utterance)) return clip;
        return null;
    }

    /** First tries the phone's own voice; when that fails too, stops and says why. */
    private void lineFailed(@Nullable Clip clip, String message) {
        if (clip == null || clip.ready || clip.failed) return;
        Integer index = null;
        for (Map.Entry<Integer, Clip> entry : clips.entrySet()) if (entry.getValue() == clip) index = entry.getKey();
        if (index == null || index >= cues.size()) return;
        if (!clip.fallback) {
            clip.fallback = true;
            if (index == at) {
                JSObject event = new JSObject();
                event.put("type", "fallback");
                event.put("message", message);
                tell(reading, event);
                MAIN.removeCallbacks(giveUp);
                MAIN.postDelayed(giveUp, LINE_LIMIT_MS);
            }
            ask(cues.get(index), clip);
            return;
        }
        clip.failed = true;
        discard(clips.remove(index));
        // Of a later line nothing is said: it is asked for again when its turn comes.
        if (index == at) quiet("error", message);
    }

    private void keepClips() {
        List<Integer> gone = new ArrayList<>();
        for (int index : clips.keySet()) if (index < at || index > at + ahead()) gone.add(index);
        for (int index : gone) discard(clips.remove(index));
    }

    private void dropClips() {
        for (Clip clip : clips.values()) discard(clip);
        clips.clear();
    }

    private static void discard(@Nullable Clip clip) {
        if (clip == null) return;
        clip.utterance = "";
        clip.file.delete();
    }

    private File folder() {
        File folder = new File(getCacheDir(), "listen");
        folder.mkdirs();
        return folder;
    }

    private void clearFiles() {
        File[] files = folder().listFiles();
        if (files != null) for (File file : files) file.delete();
    }

    private static String voiceOf(JSONObject cast, String part) {
        JSONObject voicing = cast.optJSONObject(part);
        return voicing != null ? voicing.optString("voice", "") : "";
    }

    private static float pitchOf(JSONObject cast, String part) {
        JSONObject voicing = cast.optJSONObject(part);
        double pitch = voicing != null ? voicing.optDouble("pitch", 1) : 1;
        return (float) Math.max(0.5, Math.min(2, pitch));
    }

    private static float rate(JSONObject cast) {
        return (float) Math.max(0.3, Math.min(4, cast.optDouble("rate", 1)));
    }

    private static Locale locale(JSONObject cast) {
        return Locale.forLanguageTag(cast.optString("lang", "pt-BR"));
    }

    // ───────────── Sleep timer ─────────────

    private void setSleep(int ms, boolean chapter) {
        MAIN.removeCallbacks(sleepNow);
        sleepAtChapter = chapter;
        if (ms > 0) MAIN.postDelayed(sleepNow, ms);
    }

    /** Goes down slowly: a voice that stops dead wakes people up. */
    private void fadeOut() {
        if (!playing) {
            tellQuiet("sleep", "");
            return;
        }
        final long start = android.os.SystemClock.uptimeMillis();
        MAIN.post(new Runnable() {
            @Override
            public void run() {
                if (!playing) return;
                float left = 1f - (android.os.SystemClock.uptimeMillis() - start) / (float) FADE_MS;
                if (left <= 0) {
                    quiet("sleep", "");
                    return;
                }
                if (player != null) {
                    try {
                        player.setVolume(left, left);
                    } catch (IllegalStateException ignored) {
                    }
                }
                MAIN.postDelayed(this, 80);
            }
        });
    }

    // ───────────── Sound ─────────────

    private static AudioAttributes attributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
    }

    @SuppressWarnings("deprecation")
    private boolean takeSound() {
        if (!hasFocus) {
            int answer;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attributes())
                    .setWillPauseWhenDucked(true)
                    .setOnAudioFocusChangeListener(onFocus, MAIN)
                    .build();
                answer = audio.requestAudioFocus(focusRequest);
            } else {
                answer = audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
            }
            hasFocus = answer == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        if (!hasFocus) return false;
        // With the screen off the phone would doze between two sentences.
        wakeLock.acquire(6 * 60 * 60 * 1000L);
        if (!noisyRegistered) {
            ContextCompat.registerReceiver(
                this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
            noisyRegistered = true;
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    private void releaseSound() {
        if (wakeLock.isHeld()) wakeLock.release();
        if (noisyRegistered) {
            unregisterReceiver(noisy);
            noisyRegistered = false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest != null) audio.abandonAudioFocusRequest(focusRequest);
            focusRequest = null;
        } else {
            audio.abandonAudioFocus(onFocus);
        }
        hasFocus = false;
    }

    // ───────────── Lock screen and notification ─────────────

    private void showPlayback() {
        if (closing) return;
        Cue cue = cues.isEmpty() ? null : cues.get(Math.min(at, cues.size() - 1));
        String chapter = cue != null ? cue.chapter : "";
        MediaMetadata.Builder about = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, chapter.isEmpty() ? title : chapter)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, chapter.isEmpty() ? author : title)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, title);
        if (cover != null) about.putBitmap(MediaMetadata.METADATA_KEY_ART, cover);
        session.setMetadata(about.build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_STOP
            )
            .setState(
                playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                playing ? rate(cast) : 0f
            )
            .build());
        showNotification();
    }

    @SuppressWarnings("deprecation")
    private void showNotification() {
        Cue cue = cues.isEmpty() ? null : cues.get(Math.min(at, cues.size() - 1));
        String chapter = cue != null ? cue.chapter : "";
        Intent open = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int fixed = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        builder
            .setSmallIcon(R.drawable.ic_listen)
            .setContentTitle(chapter.isEmpty() ? title : chapter)
            .setContentText(chapter.isEmpty() ? author : title)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, fixed))
            .setDeleteIntent(command(ACTION_CLOSE))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setShowWhen(false)
            .setOngoing(playing)
            .addAction(action(R.drawable.ic_listen_previous, "Parágrafo anterior", ACTION_PREVIOUS))
            .addAction(playing
                ? action(R.drawable.ic_listen_pause, "Pausar", ACTION_TOGGLE)
                : action(R.drawable.ic_listen_play, "Continuar", ACTION_TOGGLE))
            .addAction(action(R.drawable.ic_listen_next, "Próximo parágrafo", ACTION_NEXT))
            .addAction(action(R.drawable.ic_listen_close, "Encerrar", ACTION_CLOSE))
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        if (cover != null) builder.setLargeIcon(cover);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            : 0;
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, builder.build(), type);
        } catch (RuntimeException e) {
            // Android may refuse when the app is not on screen; without it, it would be killed anyway.
            shutDown("released");
        }
    }

    private Notification.Action action(int icon, String label, String action) {
        return new Notification.Action.Builder(
            android.graphics.drawable.Icon.createWithResource(this, icon), label, command(action)
        ).build();
    }

    private PendingIntent command(String action) {
        Intent intent = new Intent(this, PoreSpeechService.class).setAction(action);
        return PendingIntent.getService(
            this, action.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Nullable
    private static Bitmap picture(String dataUrl) {
        int comma = dataUrl.indexOf(',');
        if (!dataUrl.startsWith("data:image/") || comma < 0) return null;
        try {
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
