package app.pore.notes;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

/** The page's side of reading aloud: hands the lines to PoreSpeechService and passes on what it tells. */
@CapacitorPlugin(name = "PoreSpeech")
public class PoreSpeechPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        super.load();
        PoreSpeechService.setListener((event) -> notifyListeners("speech", event));
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        PoreSpeechService.setListener(null);
        PoreSpeechService.close();
        PoreVoices.release();
        PoreNeural.release();
    }

    @PluginMethod
    public void voices(PluginCall call) {
        main.post(() -> PoreVoices.list(getContext(), (options) -> {
            JSArray voices = new JSArray();
            for (PoreVoices.Option option : options) {
                JSObject voice = new JSObject();
                voice.put("id", option.id);
                voice.put("name", option.name);
                voice.put("lang", option.lang);
                voice.put("engine", option.engine);
                voice.put("online", option.online);
                voice.put("quality", option.quality);
                voices.put(voice);
            }
            JSObject ret = new JSObject();
            ret.put("voices", voices);
            call.resolve(ret);
        }));
    }

    @PluginMethod
    public void play(PluginCall call) {
        JSArray cues = call.getArray("cues");
        JSObject cast = call.getObject("cast");
        JSObject about = call.getObject("about");
        int from = call.getInt("from", 0);
        int reading = call.getInt("reading", 0);
        if (cues == null || cast == null) {
            call.reject("Nothing to read");
            return;
        }
        main.post(() -> {
            try {
                PoreSpeechService.play(getContext(), reading, cues, from, cast, about != null ? about : new JSObject());
                call.resolve();
            } catch (JSONException | RuntimeException e) {
                // Among them, Android refusing a foreground service to an app that is not on screen.
                call.reject("Could not start reading", e);
            }
        });
    }

    @PluginMethod
    public void append(PluginCall call) {
        JSArray cues = call.getArray("cues");
        main.post(() -> {
            try {
                if (cues != null) PoreSpeechService.append(cues);
                call.resolve();
            } catch (JSONException e) {
                call.reject("Could not queue", e);
            }
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        main.post(() -> {
            PoreSpeechService.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void resume(PluginCall call) {
        main.post(() -> {
            PoreSpeechService.resume();
            call.resolve();
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        int id = call.getInt("id", 0);
        main.post(() -> {
            PoreSpeechService.seek(id);
            call.resolve();
        });
    }

    @PluginMethod
    public void recast(PluginCall call) {
        JSObject cast = call.getObject("cast");
        main.post(() -> {
            if (cast != null) PoreSpeechService.recast(cast);
            call.resolve();
        });
    }

    /** `ms` of 0 or less takes the timer off. */
    @PluginMethod
    public void sleep(PluginCall call) {
        int ms = call.getInt("ms", 0);
        boolean chapter = call.getBoolean("chapter", false);
        main.post(() -> {
            PoreSpeechService.sleep(ms, chapter);
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            PoreSpeechService.close();
            call.resolve();
        });
    }

    @PluginMethod
    public void sample(PluginCall call) {
        String text = call.getString("text", "");
        JSObject cast = call.getObject("cast");
        main.post(() -> {
            if (cast != null) PoreSpeechService.sample(getContext(), text, cast);
            call.resolve();
        });
    }

    /** The voices that can live inside the app, and how each one stands. */
    @PluginMethod
    public void packs(PluginCall call) {
        main.post(() -> {
            JSObject ret = new JSObject();
            ret.put("packs", PoreNeural.status(getContext()));
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void installPack(PluginCall call) {
        String id = call.getString("id", "");
        boolean metered = call.getBoolean("metered", false);
        main.post(() -> {
            PoreNeural.install(getContext(), id, metered);
            call.resolve();
        });
    }

    @PluginMethod
    public void cancelPack(PluginCall call) {
        String id = call.getString("id", "");
        main.post(() -> {
            PoreNeural.cancel(getContext(), id);
            call.resolve();
        });
    }

    @PluginMethod
    public void removePack(PluginCall call) {
        String id = call.getString("id", "");
        main.post(() -> {
            PoreNeural.remove(getContext(), id);
            call.resolve();
        });
    }

    /** Android's own screen for engines and voices; false when this phone has none. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        JSObject ret = new JSObject();
        boolean opened = true;
        try {
            Intent intent = new Intent("com.android.settings.TTS_SETTINGS");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (RuntimeException e) {
            opened = false;
        }
        ret.put("opened", opened);
        call.resolve(ret);
    }
}
