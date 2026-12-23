package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.app.Notification;
import android.content.Context;
import android.content.Intent;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Looper;

import com.getcapacitor.JSObject;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAudioManager;
import org.robolectric.shadows.ShadowMediaPlayer;

import java.io.File;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Reading aloud on the oldest Android the app takes and on the newest: the order of the lines,
 * and everything that can come between them. A line takes 50 ms to be made and lasts 1 s.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 24, 36 }, application = Application.class, shadows = { PretendPhone.Engine.class, PretendPhone.Player.class })
public class PoreSpeechServiceTest {
    /** First letter, the one after the last, and when, for each word of "Linha 0": engines tell since Android 8. */
    private static final String WORDS = Build.VERSION.SDK_INT >= 26 ? "[0,5,10,6,7,500]" : "[]";

    private Context context;
    private ServiceController<PoreSpeechService> controller;
    private PoreSpeechService service;

    @Before
    public void turnOn() {
        context = PretendPhone.turnOn();
    }

    @After
    public void turnOff() {
        PoreSpeechService.close();
        pass(100);
        PoreSpeechService.setListener(null);
        PoreVoices.release();
    }

    private static void pass(long ms) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms));
    }

    private static String told() {
        return PretendPhone.told();
    }

    private static void assertEndsWith(String end) {
        assertTrue(told(), told().endsWith(end));
    }

    private void play(int lines, int from, String voice) throws JSONException {
        JSONObject about = new JSONObject().put("title", "Livro").put("author", "Alguém").put("cover", "");
        PoreSpeechService.play(context, 1, PretendPhone.lines(0, lines), from, PretendPhone.cast(voice), about);
        Intent start = shadowOf((Application) context).getNextStartedService();
        assertNotNull(start);
        controller = Robolectric.buildService(PoreSpeechService.class, start).create().startCommand(0, 1);
        service = controller.get();
    }

    private void press(String button) {
        service.onStartCommand(new Intent("app.pore.notes.LISTEN_" + button), 0, 2);
    }

    private boolean stopped() {
        return shadowOf(service).isStoppedBySelf();
    }

    private AudioManager.OnAudioFocusChangeListener focus() throws ReflectiveOperationException {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        ShadowAudioManager.AudioFocusRequest asked = shadowOf(audio).getLastAudioFocusRequest();
        if (asked.listener != null) return asked.listener;
        java.lang.reflect.Method get = AudioFocusRequest.class.getDeclaredMethod("getOnAudioFocusChangeListener");
        get.setAccessible(true);
        return (AudioManager.OnAudioFocusChangeListener) get.invoke(asked.audioFocusRequest);
    }

    @Test
    public void readsInOrderAndLeavesNothingBehind() throws Exception {
        play(6, 0, "g|local-b");
        pass(10);
        assertEquals("playing", told());
        pass(60);
        assertEquals("playing L0", told());
        JSObject line = PretendPhone.events.get(1);
        assertEquals(1000, line.optInt("duration"));
        assertEquals(1, line.optInt("reading"));
        assertEquals(WORDS, line.get("words").toString());
        assertEquals(
            Arrays.asList("Linha 0@g/local-b", "Linha 1@g/local-b", "Linha 2@g/local-b", "Linha 3@g/local-b"),
            PretendPhone.Engine.asked
        );
        pass(1200);
        assertEquals("the pause between lines", "playing L0", told());
        pass(150);
        assertEquals("playing L0 L1", told());
        pass(20_000);
        assertEquals("playing L0 L1 L2 L3 L4 L5 Q:finished", told());
        assertTrue(stopped());
        assertEquals("only the characters have another tone", Arrays.asList(1.09f, 1.09f, 1.09f), PretendPhone.Player.pitches);
        assertEquals(0, new File(context.getCacheDir(), "listen").listFiles().length);
        controller.destroy();
        assertEndsWith("L5 Q:finished");
    }

    @Test
    public void knowsTheWordsOnceAndroidTellsThemAsPromised() throws Exception {
        PretendPhone.Engine.asPromised = true;
        play(1, 0, "g|local-b");
        pass(100);
        assertEquals(WORDS, PretendPhone.events.get(1).get("words").toString());
    }

    @Test
    public void knowsWhenEachWordOfAnOnlineVoiceIsSaid() throws Exception {
        play(1, 0, "g|rede");
        pass(100);
        assertEquals("playing L0", told());
        assertEquals(WORDS, PretendPhone.events.get(1).get("words").toString());
    }

    @Test
    public void takesTheFramesOfOtherEnginesAsTheyAre() throws Exception {
        play(1, 0, "s|");
        pass(100);
        assertEquals("playing L0", told());
        assertEquals(WORDS.replace("500", "750"), PretendPhone.events.get(1).get("words").toString());
    }

    @Test
    public void takesMoreLinesOnTheWay() throws Exception {
        play(2, 0, "g|local-b");
        pass(100);
        PoreSpeechService.append(PretendPhone.lines(2, 2));
        pass(20_000);
        assertEquals("playing L0 L1 L2 L3 Q:finished", told());
    }

    @Test
    public void aPausedLineIsReadAgainFromItsStart() throws Exception {
        play(4, 1, "g|local-b");
        pass(500);
        PoreSpeechService.pause();
        pass(5000);
        assertEquals("playing L1 Q:paused", told());
        PoreSpeechService.resume();
        pass(1370);
        assertEquals("playing L1 Q:paused playing L1 L2", told());
        // In the silence between two lines, it is the next one's turn.
        pass(1100);
        PoreSpeechService.pause();
        pass(2000);
        PoreSpeechService.resume();
        pass(100);
        assertEndsWith("Q:paused playing L3");
    }

    @Test
    public void jumpsFromThePageAndFromTheLockScreen() throws Exception {
        play(6, 0, "g|local-b");
        pass(100);
        PoreSpeechService.seek(4);
        assertEquals("playing L0 L4", told());
        pass(100);
        // It was not made yet: told once more when it is heard, with how long it takes.
        assertEquals("playing L0 L4 L4", told());
        assertEquals(1000, PretendPhone.events.get(3).optInt("duration"));
        press("PREVIOUS");
        pass(100);
        assertEquals("a paragraph back", "playing L0 L4 L4 L2 L2", told());
        press("NEXT");
        pass(100);
        assertEquals("and on, to one that was already made", "playing L0 L4 L4 L2 L2 L4", told());
        press("TOGGLE");
        assertEndsWith("Q:paused");
        Notification shown = shadowOf(service).getLastForegroundNotification();
        assertEquals("Dois", shown.extras.getString(Notification.EXTRA_TITLE));
        assertEquals(4, shown.actions.length);
        assertEquals("Continuar", shown.actions[1].title);
        PoreSpeechService.seek(0);
        assertEndsWith("Q:paused L0");
        press("CLOSE");
        assertEndsWith("Q:closed");
        assertTrue(stopped());
    }

    @Test
    public void inTheSilenceAfterALineTheNextParagraphIsNotSkipped() throws Exception {
        play(6, 1, "g|local-b");
        pass(1200);
        assertEquals("the pause after a paragraph", "playing L1", told());
        press("NEXT");
        pass(100);
        assertEquals("playing L1 L2", told());
    }

    @Test
    public void thePageGoesAlongWithAJumpToALineThatIsNotReady() throws Exception {
        PretendPhone.Engine.delay = 3000;
        play(6, 0, "s|");
        pass(700);
        press("NEXT");
        assertEquals("playing waiting L2", told());
        PoreSpeechService.seek(4);
        assertEquals("playing waiting L2 L4", told());
        pass(10_000);
        assertTrue(told(), told().startsWith("playing waiting L2 L4 waiting L4"));
    }

    @Test
    public void aCallHoldsItAndGivesItBack() throws Exception {
        play(4, 0, "g|local-b");
        pass(300);
        focus().onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT);
        pass(10);
        assertEndsWith("Q:interrupted");
        focus().onAudioFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        pass(20);
        assertEndsWith("Q:interrupted playing L0");
        // Another app took the sound for good: it does not come back by itself.
        focus().onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS);
        pass(10);
        focus().onAudioFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        pass(500);
        assertEndsWith("Q:interrupted");
    }

    @Test
    public void headphonesComingOffHoldIt() throws Exception {
        play(4, 0, "g|local-b");
        pass(300);
        context.sendBroadcast(new Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        pass(20);
        assertEndsWith("Q:interrupted");
        PoreSpeechService.resume();
        pass(20);
        assertEndsWith("playing L0");
    }

    @Test
    public void stopsForSleepSlowlyOrAtTheChaptersEnd() throws Exception {
        play(6, 0, "g|local-b");
        pass(100);
        PoreSpeechService.sleep(2000, false);
        pass(2100);
        assertFalse("still fading", told().contains("Q:"));
        pass(5200);
        assertEndsWith("Q:sleep");
        PoreSpeechService.seek(2);
        PoreSpeechService.sleep(0, true);
        PoreSpeechService.resume();
        pass(8000);
        assertEndsWith("L2 L3 Q:sleep");
        PoreSpeechService.resume();
        pass(100);
        assertEndsWith("playing L4");
    }

    @Test
    public void withoutTheInternetThePhonesOwnVoiceTakesOver() throws Exception {
        PretendPhone.Engine.failing.add("rede");
        play(3, 0, "g|rede");
        pass(300);
        assertEquals("playing fallback L0", told());
        assertEquals("network", PretendPhone.events.get(1).optString("message"));
        assertTrue(PretendPhone.Engine.asked.toString(), PretendPhone.Engine.asked.contains("Linha 0@/local-b"));
        assertEquals("not those of the voice that failed too", WORDS, PretendPhone.events.get(2).get("words").toString());
        pass(20_000);
        assertEndsWith("L2 Q:finished");
    }

    @Test
    public void whenNoVoiceWorksItSaysSoAndCanBeTriedAgain() throws Exception {
        PretendPhone.Engine.failing.addAll(Arrays.asList("rede", "local-a", "local-b"));
        play(3, 0, "g|rede");
        pass(400);
        assertEquals("playing fallback Q:error(network)", told());
        assertFalse(stopped());
        PretendPhone.Engine.failing.clear();
        PoreSpeechService.resume();
        pass(200);
        assertEndsWith("playing L0");
    }

    @Test
    public void aSlowEngineIsWaitedFor() throws Exception {
        PretendPhone.Engine.delay = 3000;
        play(3, 0, "s|");
        pass(700);
        assertEquals("playing waiting", told());
        pass(2500);
        assertEquals("playing waiting L0", told());
    }

    @Test
    public void anotherVoiceSaysTheLineAgain() throws Exception {
        play(4, 0, "g|local-b");
        pass(1500);
        PoreSpeechService.recast(PretendPhone.cast("g|local-a"));
        pass(100);
        assertEquals("playing L0 L1 L1", told());
        assertTrue(PretendPhone.Engine.asked.contains("Linha 1@g/local-a"));
    }

    @Test
    public void tryingAVoiceOutDoesNotLoseThePlace() throws Exception {
        play(4, 0, "g|local-b");
        pass(1500);
        PoreSpeechService.sample(context, "Oi", PretendPhone.cast("g|local-a"));
        pass(50);
        assertTrue(PretendPhone.Engine.asked.contains("speak:Oi"));
        PoreSpeechService.resume();
        pass(1600);
        assertEndsWith("Q:paused playing L1 L2");
    }

    @Test
    public void aLongPauseGivesThePhoneItsMemoryBack() throws Exception {
        play(4, 0, "g|local-b");
        pass(300);
        PoreSpeechService.pause();
        pass(16 * 60_000);
        assertEndsWith("Q:paused released");
        assertTrue(stopped());
        PretendPhone.events.clear();
        PoreSpeechService.resume();
        assertEquals("the page hands the lines over again", "released", told());
    }

    @Test
    public void closingTheAppStopsIt() throws Exception {
        play(4, 0, "g|local-b");
        pass(200);
        service.onTaskRemoved(null);
        assertEndsWith("Q:closed");
        assertTrue(stopped());
    }

    @Test
    public void linesWithoutSoundDoNotRaceThroughTheBook() throws Exception {
        ShadowMediaPlayer.setMediaInfoProvider((source) -> null);
        play(6, 0, "g|local-b");
        pass(5000);
        assertEndsWith("Q:error");
    }

    @Test
    public void aPlayerThatCannotBeTunedStillReads() throws Exception {
        PretendPhone.Player.canTune = false;
        play(3, 0, "g|local-b");
        pass(20_000);
        assertEquals("playing L0 L1 L2 Q:finished", told());
    }

    @Test
    public void listsTheVoicesOfEveryEngine() {
        List<String> found = new ArrayList<>();
        PoreVoices.list(context, (options) -> {
            for (PoreVoices.Option o : options) found.add(o.id + " " + o.lang + " " + o.engine + " " + o.quality + (o.online ? " online" : ""));
        });
        pass(100);
        assertEquals(Arrays.asList(
            "g|local-a pt-BR Google 60", "g|local-b pt-BR Google 80", "g|rede pt-BR Google 100 online", "s| pt-BR Simples 60"
        ), found);
    }
}
