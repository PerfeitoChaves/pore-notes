package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.app.DownloadManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowNetworkInfo;

import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;

/**
 * The voices that live in the app: how they arrive, and how books are read with them.
 *
 * Where a voice has to speak, it is the real one, run on this computer. Its files come from
 * the folder named by PORE_TEST_VOICES (see desktop/tests/get-voice.mjs), which has one folder
 * for each pack; what needs a pack that is not there is passed over.
 */
@RunWith(RobolectricTestRunner.class)
@Config(
    sdk = 36, application = Application.class,
    shadows = { PretendPhone.Engine.class, PretendPhone.Player.class, PretendPhone.Downloads.class }
)
public class PoreNeuralTest {
    private static final String FABER = "pore|faber/faber";

    private interface Check {
        boolean holds() throws Exception;
    }

    private Context context;

    @Before
    public void turnOn() {
        context = PretendPhone.turnOn();
    }

    @After
    public void turnOff() {
        PoreSpeechService.close();
        for (String id : new String[] { "kokoro", "faber", "dii" }) PoreNeural.remove(context, id);
        live(300);
        PoreSpeechService.setListener(null);
        PoreVoices.release();
    }

    /** The voices work in a thread of their own: time has to go by for real. */
    private static void live(long ms) {
        long end = System.nanoTime() + ms * 1_000_000;
        do {
            shadowOf(Looper.getMainLooper()).idle();
            try {
                Thread.sleep(5);
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        } while (System.nanoTime() < end);
    }

    private void until(String what, Check check) throws Exception {
        long end = System.nanoTime() + 60_000_000_000L;
        while (!check.holds()) {
            assertTrue(what + ": " + PoreNeural.status(context) + " " + PretendPhone.told(), System.nanoTime() < end);
            live(20);
        }
    }

    private JSONObject pack(String id) throws JSONException {
        JSONArray all = PoreNeural.status(context);
        for (int i = 0; i < all.length(); i++) if (all.getJSONObject(i).getString("id").equals(id)) return all.getJSONObject(i);
        throw new AssertionError("No pack " + id);
    }

    private String state(String id) throws JSONException {
        return pack(id).getString("state");
    }

    /** Has a pack in the app, or passes the test over. */
    private void have(String id) throws Exception {
        String voices = System.getenv("PORE_TEST_VOICES");
        File files = new File(voices != null ? voices : "", id);
        assumeTrue("PORE_TEST_VOICES has no " + id, files.isDirectory());
        PoreNeural.install(context, id, true);
        PretendPhone.Downloads.arrive(files);
        until("install " + id, () -> !state(id).equals("checking"));
        assertEquals("ready", state(id));
    }

    /** The sound file a voice makes of a text, or null when it makes none. */
    private File say(String voice, String text) throws Exception {
        File file = new File(context.getCacheDir(), "said-" + System.nanoTime() + ".wav");
        Boolean[] answer = new Boolean[1];
        PoreNeural.say(context, voice, text, file, () -> true, (ok) -> answer[0] = ok);
        until("say " + text, () -> answer[0] != null);
        return answer[0] ? file : null;
    }

    /** How long a sound file lasts, once it is known to be neither silent nor distorted. */
    private static double seconds(File file, int rate) throws Exception {
        ByteBuffer wav = ByteBuffer.wrap(Files.readAllBytes(file.toPath())).order(ByteOrder.LITTLE_ENDIAN);
        assertEquals(rate, wav.getInt(24));
        assertEquals(16, wav.getShort(34));
        int peak = 0;
        for (int i = 44; i + 1 < wav.capacity(); i += 2) peak = Math.max(peak, Math.abs(wav.getShort(i)));
        assertTrue("silent: " + peak, peak > 3000);
        assertTrue("distorted: " + peak, peak < 32700);
        return (wav.capacity() - 44) / 2.0 / rate;
    }

    private void read(int lines, JSONObject cast) throws JSONException {
        JSONObject about = new JSONObject().put("title", "Livro").put("author", "Alguém").put("cover", "");
        PoreSpeechService.play(context, 1, PretendPhone.lines(0, lines), 0, cast, about);
        Robolectric.buildService(PoreSpeechService.class, shadowOf((Application) context).getNextStartedService())
            .create().startCommand(0, 1);
    }

    /** Lets the reading go on for so long; the player's time is made up, the voice's is real. */
    private static void listen(long ms) {
        for (long at = 0; at < ms; at += 20) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20));
            live(1);
        }
    }

    private static void listenToTheEnd() {
        for (int i = 0; i < 60 && !PretendPhone.told().contains("Q:"); i++) listen(1000);
    }

    private String[] files(String folder) {
        String[] names = new File(context.getCacheDir(), folder).list();
        if (names == null) return new String[0];
        Arrays.sort(names);
        return names;
    }

    // ───────────── Arriving ─────────────

    @Test
    public void showsHowADownloadIsGoing() throws Exception {
        assertEquals("absent", state("faber"));
        assertEquals(63_201_428, pack("faber").getLong("bytes"));
        PoreNeural.install(context, "faber", false);
        PretendPhone.Downloads.Download coming = PretendPhone.Downloads.only();
        assertTrue(coming.from.toString(), coming.from.toString().startsWith("https://huggingface.co/"));
        assertFalse("not on the phone's data plan", coming.metered);
        coming.status = DownloadManager.STATUS_RUNNING;
        coming.got = 1000;
        assertEquals("downloading", state("faber"));
        assertEquals(1000, pack("faber").getLong("done"));
        PoreNeural.cancel(context, "faber");
        assertEquals("absent", state("faber"));
        assertTrue(PretendPhone.Downloads.all.isEmpty());
    }

    @Test
    public void waitsForTheWifiUnlessToldNotTo() throws Exception {
        ConnectivityManager network = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        shadowOf(network).setActiveNetworkInfo(ShadowNetworkInfo.newInstance(
            NetworkInfo.DetailedState.CONNECTED, ConnectivityManager.TYPE_MOBILE, 0, true, NetworkInfo.State.CONNECTED
        ));
        assertTrue(network.isActiveNetworkMetered());
        PoreNeural.install(context, "faber", false);
        assertEquals("wifi", state("faber"));
        PoreNeural.install(context, "faber", true);
        assertTrue(PretendPhone.Downloads.only().metered);
        assertEquals("downloading", state("faber"));
    }

    @Test
    public void refusesWhatIsNotTheVoice() throws Exception {
        PoreNeural.install(context, "faber", true);
        PretendPhone.Downloads.arrive(null);
        until("refuse", () -> state("faber").equals("failed"));
        assertEquals("damaged", pack("faber").getString("error"));
        assertTrue(PoreNeural.voices(context).isEmpty());
        assertTrue(PretendPhone.Downloads.all.isEmpty());
        PoreNeural.install(context, "faber", true);
        assertEquals("a new try", "", pack("faber").getString("error"));
    }

    @Test
    public void saysWhyADownloadStopped() throws Exception {
        PoreNeural.install(context, "faber", true);
        PretendPhone.Downloads.only().status = DownloadManager.STATUS_FAILED;
        PretendPhone.Downloads.only().reason = DownloadManager.ERROR_INSUFFICIENT_SPACE;
        assertEquals("failed", state("faber"));
        assertEquals("space", pack("faber").getString("error"));
        PoreNeural.install(context, "faber", true);
        PretendPhone.Downloads.only().status = DownloadManager.STATUS_FAILED;
        PretendPhone.Downloads.only().reason = DownloadManager.ERROR_HTTP_DATA_ERROR;
        assertEquals("failed", state("faber"));
        assertEquals("network", pack("faber").getString("error"));
        PoreNeural.install(context, "faber", true);
        PretendPhone.Downloads.all.clear();
        assertEquals("taken off the phone's own list", "absent", state("faber"));
    }

    @Test
    public void aSmallPhoneIsTold() throws Exception {
        assertTrue(pack("kokoro").getBoolean("fits"));
        PretendPhone.withMemory(context, 3_700_000_000L);
        assertFalse(pack("kokoro").getBoolean("fits"));
        assertTrue(pack("faber").getBoolean("fits"));
    }

    // ───────────── Speaking ─────────────

    @Test
    public void speaksOnceItArrived() throws Exception {
        have("faber");
        assertTrue("timed on this phone", pack("faber").getDouble("speed") > 0);
        List<PoreVoices.Option> voices = PoreNeural.voices(context);
        assertEquals(1, voices.size());
        assertEquals(FABER, voices.get(0).id);
        assertEquals("pt-BR", voices.get(0).lang);
        double length = seconds(say(FABER, "Clara fechou o livro devagar, como quem guarda um segredo."), 22050);
        assertTrue("lasts " + length, length > 2 && length < 6);
        assertNull(say("pore|faber/outra", "Oi."));
        assertNull(say("pore|sumiu/voz", "Oi."));
        PoreNeural.remove(context, "faber");
        assertEquals("absent", state("faber"));
        assertNull(say(FABER, "Oi."));
    }

    @Test
    public void aVoiceThatCannotKeepUpIsNotChosenByItself() throws Exception {
        have("faber");
        assertTrue(PoreNeural.voices(context).get(0).quality > 80);
        context.getSharedPreferences("pore_voice_packs_v1", Context.MODE_PRIVATE).edit().putFloat("speed.faber", 0.8f).commit();
        assertTrue(PoreNeural.voices(context).get(0).quality < 50);
    }

    @Test
    public void speaksThreeLanguages() throws Exception {
        have("kokoro");
        assertEquals(8, PoreNeural.voices(context).size());
        seconds(say("pore|kokoro/pm_santa", "De noite a gente senta na varanda e o tio conta o que aconteceu."), 24000);
        seconds(say("pore|kokoro/af_heart", "She closed the book slowly, as if keeping a secret."), 24000);
        seconds(say("pore|kokoro/ef_dora", "Cerró el libro despacio, como quien guarda un secreto."), 24000);
        // Whatever a book has in it, the voice goes on.
        for (String odd : new String[] { "—", "...", "Hã?", "😀", "1" }) say("pore|kokoro/pf_dora", odd);
        assertNotNull(say("pore|kokoro/pf_dora", "O dr. Téo leu “Dom Casmurro” (1899) às 15h30, né?!"));
    }

    // ───────────── Reading a book ─────────────

    @Test
    public void readsABookTogetherWithThePhonesVoice() throws Exception {
        have("faber");
        read(6, PretendPhone.cast(FABER, "g|local-b"));
        listenToTheEnd();
        assertEquals("playing L0 L1 L2 L3 L4 L5 Q:finished", PretendPhone.told().replace("waiting ", ""));
        assertEquals("the characters", 3, PretendPhone.Engine.asked.size());
        assertEquals(Arrays.asList(1.09f, 1.09f, 1.09f), PretendPhone.Player.pitches);
    }

    @Test
    public void withoutItsVoiceThePhonesReads() throws Exception {
        read(3, PretendPhone.cast(FABER));
        listenToTheEnd();
        // Told once: the lines that come after have changed voice by the time they are due.
        assertEquals("playing fallback L0 L1 L2 Q:finished", PretendPhone.told().replace("waiting ", ""));
    }

    @Test
    public void anotherSpeedOrToneTakesNoNewWork() throws Exception {
        have("faber");
        read(6, PretendPhone.cast(FABER));
        until("have the lines made", () -> PretendPhone.told().contains("L0"));
        live(2500);
        String[] made = files("listen");
        PretendPhone.events.clear();
        PoreSpeechService.recast(PretendPhone.cast(FABER).put("rate", 2));
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals("at once", "L0", PretendPhone.told());
        assertEquals(500, PretendPhone.events.get(0).optInt("duration"));
        assertEquals(2f, PretendPhone.Player.speeds.get(PretendPhone.Player.speeds.size() - 1), 0);
        assertEquals(Arrays.asList(made), Arrays.asList(files("listen")));
    }

    @Test
    public void jumpingAroundLeavesNothingBehind() throws Exception {
        have("faber");
        read(30, PretendPhone.cast(FABER));
        listen(1500);
        PoreSpeechService.seek(20);
        listen(300);
        PoreSpeechService.recast(PretendPhone.cast("g|local-a"));
        listen(300);
        PoreSpeechService.recast(PretendPhone.cast(FABER));
        listen(1500);
        live(1500);
        assertTrue(Arrays.toString(files("listen")), files("listen").length <= 10);
        PoreSpeechService.close();
        live(1500);
        assertEquals("[]", Arrays.toString(files("listen")));
    }

    @Test
    public void onlyTheLastSampleIsHeard() throws Exception {
        have("faber");
        PoreSpeechService.sample(context, "Esta ninguém chega a ouvir.", PretendPhone.cast(FABER));
        PoreSpeechService.sample(context, "Esta sim.", PretendPhone.cast(FABER));
        until("a sample", () -> samples() == 1);
        live(1000);
        assertEquals(1, samples());
        listen(1500);
        assertEquals("gone once heard", 0, samples());
    }

    private int samples() {
        return context.getCacheDir().list((folder, name) -> name.startsWith("voice-sample")).length;
    }
}
