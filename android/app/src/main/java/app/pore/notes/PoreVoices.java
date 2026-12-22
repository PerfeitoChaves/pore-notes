package app.pore.notes;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The text-to-speech engines of this phone, each connected once and shared by the voice
 * picker and the reading service. Everything here happens on the main thread.
 */
final class PoreVoices {
    /** A voice is named "engine|voice"; without a voice, the engine picks for the language. */
    static final String SEPARATOR = "|";
    /** An engine that has not answered by then is left out of the list. */
    private static final long CONNECT_LIMIT_MS = 6000;

    interface Connected {
        /** `engine` is null when it could not be reached. */
        void done(@Nullable TextToSpeech engine);
    }

    static final class Option {
        final String id;
        final String name;
        final String lang;
        final String engine;
        final boolean online;
        final int quality;

        Option(String id, String name, String lang, String engine, boolean online, int quality) {
            this.id = id;
            this.name = name;
            this.lang = lang;
            this.engine = engine;
            this.online = online;
            this.quality = quality;
        }
    }

    interface Listed {
        void done(List<Option> options);
    }

    private static final class Entry {
        TextToSpeech engine;
        boolean ready;
        final List<Connected> waiting = new ArrayList<>();
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final Map<String, Entry> ENGINES = new HashMap<>();

    /** Asking an engine for its voices takes a while, and every line needs one. */
    private static final Map<String, Voice> FOUND = new HashMap<>();

    private PoreVoices() {}

    static String engineOf(String voice) {
        int cut = voice.indexOf(SEPARATOR);
        return cut < 0 ? "" : voice.substring(0, cut);
    }

    static String nameOf(String voice) {
        return voice.substring(voice.indexOf(SEPARATOR) + 1);
    }

    /** Connects to an engine by its package, or to the phone's preferred one when it is "". */
    static void connect(Context context, String engineName, Connected connected) {
        Entry known = ENGINES.get(engineName);
        if (known != null) {
            if (known.ready) connected.done(known.engine);
            else known.waiting.add(connected);
            return;
        }
        Entry entry = new Entry();
        entry.waiting.add(connected);
        ENGINES.put(engineName, entry);
        // The answer can come before the constructor returns: always take it in a later turn.
        TextToSpeech.OnInitListener onInit = (status) ->
            MAIN.post(() -> settle(engineName, entry, status == TextToSpeech.SUCCESS));
        entry.engine = engineName.isEmpty()
            ? new TextToSpeech(context.getApplicationContext(), onInit)
            : new TextToSpeech(context.getApplicationContext(), onInit, engineName);
        MAIN.postDelayed(() -> settle(engineName, entry, false), CONNECT_LIMIT_MS);
    }

    private static void settle(String engineName, Entry entry, boolean reached) {
        if (entry.ready || ENGINES.get(engineName) != entry) return;
        if (reached) {
            entry.ready = true;
        } else {
            ENGINES.remove(engineName);
            entry.engine.shutdown();
        }
        List<Connected> waiting = new ArrayList<>(entry.waiting);
        entry.waiting.clear();
        for (Connected c : waiting) c.done(reached ? entry.engine : null);
    }

    /** Every voice of every engine; the preferred engine's come first. */
    static void list(Context context, Listed listed) {
        connect(context, "", (preferred) -> {
            if (preferred == null) {
                listed.done(Collections.emptyList());
                return;
            }
            Map<String, String> names = new LinkedHashMap<>();
            String main = preferred.getDefaultEngine();
            for (TextToSpeech.EngineInfo info : preferred.getEngines()) names.put(info.name, info.label);
            if (names.isEmpty() && main != null) names.put(main, main);
            List<Option> options = new ArrayList<>();
            List<String> left = new ArrayList<>(names.keySet());
            if (main != null && left.remove(main)) left.add(0, main);
            listNext(context, left, names, options, listed);
        });
    }

    private static void listNext(
        Context context, List<String> left, Map<String, String> names, List<Option> options, Listed listed
    ) {
        if (left.isEmpty()) {
            listed.done(options);
            return;
        }
        String engineName = left.remove(0);
        connect(context, engineName, (engine) -> {
            if (engine != null) addVoices(engineName, names.get(engineName), engine, options);
            listNext(context, left, names, options, listed);
        });
    }

    private static void addVoices(String engineName, String label, TextToSpeech engine, List<Option> options) {
        Set<Voice> voices = null;
        try {
            voices = engine.getVoices();
        } catch (RuntimeException ignored) {
            // Some engines were written before voices existed, and fail when asked.
        }
        int before = options.size();
        if (voices != null) {
            for (Voice voice : voices) {
                if (voice == null || voice.getLocale() == null || !isInstalled(voice)) continue;
                options.add(new Option(
                    engineName + SEPARATOR + voice.getName(),
                    voice.getName(),
                    voice.getLocale().toLanguageTag(),
                    label,
                    voice.isNetworkConnectionRequired(),
                    // 100 (very low) to 500 (very high).
                    Math.max(0, Math.min(100, voice.getQuality() / 5))
                ));
            }
        }
        if (options.size() > before) return;
        for (Locale locale : new Locale[] { new Locale("pt", "BR"), Locale.US, new Locale("es", "ES") }) {
            try {
                if (engine.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) {
                    options.add(new Option(
                        engineName + SEPARATOR, label, locale.toLanguageTag(), label, false, 60
                    ));
                }
            } catch (RuntimeException ignored) {
            }
        }
    }

    /** The voice an id stands for, or null when the engine no longer has it. */
    @Nullable
    static Voice find(TextToSpeech engine, String id) {
        Voice known = FOUND.get(id);
        if (known != null) return known;
        Set<Voice> voices = engine.getVoices();
        if (voices == null) return null;
        for (Voice voice : voices) {
            if (voice == null || !nameOf(id).equals(voice.getName())) continue;
            FOUND.put(id, voice);
            return voice;
        }
        return null;
    }

    static boolean isInstalled(@NonNull Voice voice) {
        Set<String> features = voice.getFeatures();
        return features == null || !features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
    }

    /** The best voice of this language that works without the internet. */
    @Nullable
    static Voice offlineVoice(TextToSpeech engine, Locale locale) {
        Voice best = null;
        int bestScore = -1;
        Set<Voice> voices = null;
        try {
            voices = engine.getVoices();
        } catch (RuntimeException ignored) {
        }
        if (voices == null) return null;
        for (Voice voice : voices) {
            if (voice == null || voice.getLocale() == null) continue;
            if (voice.isNetworkConnectionRequired() || !isInstalled(voice)) continue;
            if (!voice.getLocale().getLanguage().equals(locale.getLanguage())) continue;
            int score = voice.getQuality() + (voice.getLocale().getCountry().equals(locale.getCountry()) ? 1000 : 0);
            if (score > bestScore) {
                best = voice;
                bestScore = score;
            }
        }
        return best;
    }

    /** Lets every engine go; the next use connects again. */
    static void release() {
        for (Entry entry : ENGINES.values()) entry.engine.shutdown();
        ENGINES.clear();
        FOUND.clear();
    }
}
