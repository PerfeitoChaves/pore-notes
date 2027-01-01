package app.pore.notes;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Currency;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** What the widgets share: what they draw from, when they are drawn again, and where a touch goes. */
final class PoreWidgets {
    static final Locale BRAZIL = new Locale("pt", "BR");

    private PoreWidgets() {}

    private static PoreWidgetProvider[] all() {
        return new PoreWidgetProvider[] {
            new PoreMyDayWidgetProvider(),
            new PoreQuickCaptureWidgetProvider(),
            new PoreEventWidgetProvider(),
            new PoreBillsWidgetProvider(),
            new PoreBalanceWidgetProvider(),
            new PoreExpenseWidgetProvider(),
            new PoreSubscriptionsWidgetProvider(),
        };
    }

    static void refreshAll(Context ctx) {
        Scene scene = null;
        for (PoreWidgetProvider widget : all()) {
            int[] ids = widget.ids(ctx);
            if (ids == null || ids.length == 0) continue;
            if (scene == null) scene = new Scene(ctx);
            widget.refresh(scene, ids);
        }
        if (scene != null) wakeAtMidnight(ctx);
    }

    /** The day turns with the app closed. It does not wake a phone that sleeps: nobody is looking. */
    static void wakeAtMidnight(Context ctx) {
        AlarmManager alarms = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Calendar midnight = now();
        midnight.add(Calendar.DAY_OF_MONTH, 1);
        midnight.set(Calendar.HOUR_OF_DAY, 0);
        midnight.set(Calendar.MINUTE, 0);
        midnight.set(Calendar.SECOND, 5);
        alarms.set(AlarmManager.RTC, midnight.getTimeInMillis(), touch(ctx, PoreWidgetReceiver.MIDNIGHT, null));
    }

    private static Calendar now() {
        Calendar now = Calendar.getInstance();
        now.setTimeInMillis(System.currentTimeMillis());
        return now;
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(System.currentTimeMillis()));
    }

    /** Opens the app in one of its pages. */
    static PendingIntent open(Context ctx, String target) {
        Intent intent = new Intent(ctx, MainActivity.class)
            .setAction("app.pore.notes.SHORTCUT")
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("pore_shortcut_target", target);
        return PendingIntent.getActivity(ctx, target.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Is answered by PoreWidgetReceiver, without opening the app. `what` makes each touch different from the others. */
    static PendingIntent touch(Context ctx, String action, String what) {
        Intent intent = new Intent(ctx, PoreWidgetReceiver.class)
            .setAction(action)
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .setData(what == null ? null : Uri.fromParts("pore", what, null));
        return PendingIntent.getBroadcast(ctx, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static String money(long cents, String currency) {
        NumberFormat format = NumberFormat.getCurrencyInstance(BRAZIL);
        try {
            format.setCurrency(Currency.getInstance(currency));
        } catch (IllegalArgumentException ignored) {
            // A code that this phone does not know: it stays in reais.
        }
        return format.format(cents / 100.0);
    }

    /** "R$ 1.842,00" as "R$ ••••": not even how many digits it has, nor that it is below zero. */
    static String hide(String money) {
        return money.replaceAll("[-−]", "").replaceAll("\\d[\\d.,]*", "••••");
    }

    /** One reading of everything that the widgets draw from. */
    static final class Scene {
        final Context ctx;
        final JSONObject packet;
        /** Today, as the app left it; null if it never ran, or not for so long that the days ran out. */
        final JSONObject day;
        final String today = today();
        final boolean showsMoney;
        final Map<String, Boolean> ticks;
        final float fontScale;
        /** Each is read once, and goes once to the launcher even if it is in many days. */
        private final Map<String, Bitmap> icons = new HashMap<>();
        /** Expenses that the app does not have yet, and how much of them is from today. */
        final int waiting;
        final long waitingToday;

        Scene(Context context) {
            ctx = context.getApplicationContext();
            packet = PoreWidgetStore.packet(ctx);
            day = find(packet == null ? null : packet.optJSONArray("days"), "date", today);
            showsMoney = PoreWidgetStore.showsMoney(ctx);
            ticks = PoreWidgetStore.ticks(ctx);
            fontScale = Math.max(1, ctx.getResources().getConfiguration().fontScale);
            int count = 0;
            long cents = 0;
            JSONArray inbox = PoreWidgetStore.inbox(ctx);
            for (int i = 0; i < inbox.length(); i++) {
                JSONObject entry = inbox.optJSONObject(i);
                if (entry == null || !"expense".equals(entry.optString("kind"))) continue;
                count += 1;
                if (today.equals(entry.optString("date"))) cents += entry.optLong("cents");
            }
            waiting = count;
            waitingToday = cents;
        }

        /** `open`, `locked` (every page of Finanças has a PIN) or `none`. */
        String finances() {
            JSONObject expense = packet == null ? null : packet.optJSONObject("expense");
            return expense == null ? "none" : expense.optString("state", "none");
        }

        RemoteViews views(int layout) {
            return new RemoteViews(ctx.getPackageName(), layout);
        }

        /** A widget that says only one thing, or none (null) and shows its content. */
        void note(RemoteViews rv, String text, int... content) {
            for (int id : content) rv.setViewVisibility(id, text == null ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.widget_note, text == null ? View.GONE : View.VISIBLE);
            if (text != null) rv.setTextViewText(R.id.widget_note, text);
        }

        /** Why there is nothing to draw, if that is so. */
        String missing() {
            if (packet == null) return ctx.getString(R.string.widget_first_time);
            return day == null ? ctx.getString(R.string.widget_days_over) : null;
        }

        void text(RemoteViews rv, int id, String text) {
            rv.setTextViewText(id, text);
            rv.setViewVisibility(id, text == null || text.isEmpty() ? View.GONE : View.VISIBLE);
        }

        /** The icon of a charge, as the app draws it; null if it has not yet. */
        Bitmap icon(JSONObject charge) {
            String name = charge.optString("icon");
            if (!icons.containsKey(name)) icons.put(name, PoreWidgetStore.icon(ctx, name));
            return icons.get(name);
        }

        String money(String money) {
            return showsMoney ? money : hide(money);
        }

        void eye(RemoteViews rv) {
            rv.setImageViewResource(R.id.widget_eye, showsMoney ? R.drawable.ic_widget_eye : R.drawable.ic_widget_eye_off);
            rv.setContentDescription(R.id.widget_eye, ctx.getString(showsMoney ? R.string.widget_hide_money : R.string.widget_show_money));
            rv.setOnClickPendingIntent(R.id.widget_eye, touch(ctx, PoreWidgetReceiver.MONEY, showsMoney ? "hide" : "show"));
        }
    }

    private static JSONObject find(JSONArray list, String key, String value) {
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject item = list.optJSONObject(i);
            if (item != null && value.equals(item.optString(key))) return item;
        }
        return null;
    }

    static JSONObject[] objects(JSONObject from, String key) {
        try {
            JSONArray list = from.getJSONArray(key);
            JSONObject[] objects = new JSONObject[list.length()];
            for (int i = 0; i < objects.length; i++) objects[i] = list.getJSONObject(i);
            return objects;
        } catch (JSONException e) {
            return new JSONObject[0];
        }
    }

    /** How many lines fit, leaving room to say how many did not. */
    static int fit(int room, int line, int more, int count) {
        if (count * line <= room) return count;
        return Math.max(0, Math.min(count, (room - more) / line));
    }
}
