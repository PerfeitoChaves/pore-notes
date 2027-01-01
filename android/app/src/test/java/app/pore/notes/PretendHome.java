package app.pore.notes;

import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Application;
import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.BitmapDrawable;
import android.os.Bundle;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.shadows.ShadowAlarmManager;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Scanner;
import java.util.TimeZone;

/** A home screen, made up: widgets are placed on it, looked at and touched, with what the app left for them. */
final class PretendHome {
    /** What the app makes of tests/fixtures/widgetSample.ts, whose today is this one. */
    static final String TODAY = "2027-01-14";

    final Context ctx = RuntimeEnvironment.getApplication();
    final AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
    private int delivered = 0;

    PretendHome() throws Exception {
        TimeZone.setDefault(TimeZone.getTimeZone("America/Sao_Paulo"));
        goTo(TODAY + " 10:00");
    }

    static void goTo(String when) throws Exception {
        long at = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).parse(when).getTime();
        if (!SystemClock.setCurrentTimeMillis(at)) throw new AssertionError("The clock does not go back to " + when);
    }

    static JSONObject sample() throws Exception {
        return read("/widgets.json");
    }

    /** The same, in the colours that the app has in one of its palettes, light and dark. */
    static JSONObject painted() throws Exception {
        return sample().put("theme", read("/widget-theme.json"));
    }

    /** The icons of its subscriptions, as the app draws them (desktop/tests/home-widgets.test.mjs leaves them there). */
    static JSONObject icons() throws Exception {
        return read("/widget-icons.json");
    }

    private static JSONObject read(String resource) throws Exception {
        try (InputStream in = PretendHome.class.getResourceAsStream(resource);
             Scanner all = new Scanner(in, StandardCharsets.UTF_8.name()).useDelimiter("\\A")) {
            return new JSONObject(all.next());
        }
    }

    PretendHome with(JSONObject packet, String... settled) throws Exception {
        JSONArray ids = new JSONArray();
        for (String id : settled) ids.put(id);
        PoreWidgetStore.receive(ctx, packet.toString(), ids);
        PoreWidgets.refreshAll(ctx);
        return this;
    }

    /** Placed at a size in dp; with the phone on its side it would be wider and lower. */
    int place(Class<? extends PoreWidgetProvider> kind, int width, int height) {
        int id = shadowOf(manager).createWidget(kind, R.layout.widget_pore_quick);
        resize(id, width, height);
        return id;
    }

    void resize(int id, int width, int height) {
        Bundle size = new Bundle();
        size.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, width);
        size.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, width);
        size.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, height);
        size.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, height);
        manager.updateAppWidgetOptions(id, size);
    }

    View look(int id) {
        return shadowOf(manager).getViewFor(id);
    }

    /** Every text in sight, from top to bottom. */
    List<String> read(int id) {
        List<String> texts = new ArrayList<>();
        walk(look(id), (view) -> {
            if (!(view instanceof TextView)) return;
            String text = ((TextView) view).getText().toString().replace('\u00a0', ' ').trim();
            if (!text.isEmpty()) texts.add(text);
        });
        return texts;
    }

    /** How many pictures are in sight in the views with this name. */
    int pictures(int id, int name) {
        int[] count = { 0 };
        walk(look(id), (view) -> {
            if (view.getId() == name && ((ImageView) view).getDrawable() instanceof BitmapDrawable) count[0] += 1;
        });
        return count[0];
    }

    /** What a screen reader would say of the things that can be touched. */
    List<String> described(int id) {
        List<String> all = new ArrayList<>();
        walk(look(id), (view) -> {
            if (view.getContentDescription() != null) all.add(view.getContentDescription().toString());
        });
        return all;
    }

    void touch(int id, String description) {
        List<View> found = new ArrayList<>();
        walk(look(id), (view) -> {
            if (description.contentEquals(view.getContentDescription() == null ? "" : view.getContentDescription())) found.add(view);
        });
        if (found.size() != 1) throw new AssertionError(found.size() + " things called " + description + " in " + described(id));
        found.get(0).performClick();
        deliver();
    }

    /** The day turns as Android does it: by the alarm that the widgets left. */
    void midnight() {
        ShadowAlarmManager alarms = shadowOf((AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE));
        ShadowAlarmManager.ScheduledAlarm alarm = alarms.peekNextScheduledAlarm();
        if (alarm == null) throw new AssertionError("Nothing to turn the day");
        SystemClock.setCurrentTimeMillis(alarm.triggerAtTime);
        ctx.sendBroadcast(shadowOf(alarm.operation).getSavedIntent());
        deliver();
    }

    /** Robolectric only hands broadcasts to who has a filter for them; Android, also to who is called by name. */
    private void deliver() {
        shadowOf(Looper.getMainLooper()).idle();
        List<Intent> sent = shadowOf((Application) ctx).getBroadcastIntents();
        for (; delivered < sent.size(); delivered++) {
            Intent intent = sent.get(delivered);
            if (intent.getComponent() == null) continue;
            try {
                ctx.getPackageManager().getReceiverInfo(intent.getComponent(), 0);
                ((BroadcastReceiver) Class.forName(intent.getComponent().getClassName()).newInstance()).onReceive(ctx, intent);
            } catch (ReflectiveOperationException | PackageManager.NameNotFoundException e) {
                throw new AssertionError("Not in the manifest: " + intent, e);
            }
        }
    }

    private interface Visit {
        void to(View view);
    }

    private static void walk(View view, Visit visit) {
        if (view.getVisibility() != View.VISIBLE) return;
        visit.to(view);
        if (!(view instanceof ViewGroup)) return;
        for (int i = 0; i < ((ViewGroup) view).getChildCount(); i++) walk(((ViewGroup) view).getChildAt(i), visit);
    }
}
