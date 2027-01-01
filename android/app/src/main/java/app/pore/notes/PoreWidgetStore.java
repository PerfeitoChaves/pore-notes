package app.pore.notes;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * What the widgets keep on the phone: the days that the app left ready (src/lib/homeWidgets.ts),
 * and what was done on the home screen since. That waits here until the app has it in the pages
 * and on the disk, so nothing is lost if the app is closed halfway.
 */
final class PoreWidgetStore {
    static final String PREFS = "pore_widgets_v1";
    private static final String PACKET = "packet";
    private static final String INBOX = "inbox";
    private static final String SHOW_MONEY = "show_money";
    private static final String MONTH = "month";
    private static final String DAY = "day";
    private static final String ACCOUNT = "account";
    private static final String ACCOUNT_IN = "account_in";

    private PoreWidgetStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /**
     * Tells whoever asks, on the main thread, each time the inbox changes. Android holds on to the
     * listener only as long as somebody else does.
     */
    static SharedPreferences.OnSharedPreferenceChangeListener listen(Context ctx, Runnable changed) {
        SharedPreferences.OnSharedPreferenceChangeListener listener = (prefs, key) -> {
            if (INBOX.equals(key)) changed.run();
        };
        prefs(ctx).registerOnSharedPreferenceChangeListener(listener);
        return listener;
    }

    static void leave(Context ctx, SharedPreferences.OnSharedPreferenceChangeListener listener) {
        prefs(ctx).unregisterOnSharedPreferenceChangeListener(listener);
    }

    /** New days from the app. What they already have in them leaves the inbox in the same move. */
    static synchronized void receive(Context ctx, String packet, JSONArray settled) throws JSONException {
        Set<String> icons = new HashSet<>();
        for (JSONObject month : PoreWidgets.objects(new JSONObject(packet), "months")) {
            for (JSONObject charge : PoreWidgets.objects(month, "rows")) icons.add(iconFile(ctx, charge.optString("icon")).getName());
        }
        Set<String> gone = new HashSet<>();
        for (int i = 0; i < settled.length(); i++) gone.add(settled.optString(i));
        JSONArray inbox = inbox(ctx);
        JSONArray left = new JSONArray();
        for (int i = 0; i < inbox.length(); i++) {
            JSONObject entry = inbox.getJSONObject(i);
            if (!gone.contains(entry.optString("id"))) left.put(entry);
        }
        prefs(ctx).edit().putString(PACKET, packet).putString(INBOX, left.toString()).commit();
        File[] kept = icons(ctx).listFiles();
        // Of a subscription that is no more.
        if (kept != null) for (File icon : kept) if (!icons.contains(icon.getName())) icon.delete();
    }

    /* The icons of the subscriptions, which only the app can draw (src/lib/badgePicture.ts). */

    private static File icons(Context ctx) {
        return new File(ctx.getNoBackupFilesDir(), "widget-icons");
    }

    /** What names an icon can be an emoji or any text: on the disk it goes by a number made from it. */
    private static File iconFile(Context ctx, String icon) {
        return new File(icons(ctx), UUID.nameUUIDFromBytes(icon.getBytes(StandardCharsets.UTF_8)) + ".png");
    }

    static synchronized void saveIcons(Context ctx, JSONObject pictures) throws IOException, JSONException {
        File folder = icons(ctx);
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No room for the icons");
        for (Iterator<String> names = pictures.keys(); names.hasNext();) {
            String name = names.next();
            byte[] png = Base64.decode(pictures.getString(name), Base64.DEFAULT);
            // Under another name until it is whole: a widget may be drawn in the meantime.
            File half = new File(folder, "half");
            try (FileOutputStream out = new FileOutputStream(half)) {
                out.write(png);
            }
            if (!half.renameTo(iconFile(ctx, name))) throw new IOException("Could not keep an icon");
        }
    }

    /** Null while the app has not drawn it. */
    static Bitmap icon(Context ctx, String icon) {
        File file = iconFile(ctx, icon);
        return file.isFile() ? BitmapFactory.decodeFile(file.getPath()) : null;
    }

    /** Null before the app has run once. */
    static synchronized JSONObject packet(Context ctx) {
        try {
            String saved = prefs(ctx).getString(PACKET, null);
            return saved == null ? null : new JSONObject(saved);
        } catch (JSONException e) {
            return null;
        }
    }

    static synchronized JSONArray inbox(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(INBOX, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** On the disk before it returns: Android may end the process as soon as a touch is answered. */
    private static synchronized void add(Context ctx, JSONObject entry) throws JSONException {
        entry.put("id", "wgt_" + UUID.randomUUID().toString().replace("-", ""));
        prefs(ctx).edit().putString(INBOX, inbox(ctx).put(entry).toString()).commit();
    }

    static void tick(Context ctx, String tick, boolean done) {
        try {
            add(ctx, new JSONObject().put("kind", "tick").put("tick", tick).put("done", done));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Money that went out or came in. */
    static void enter(Context ctx, PoreMoneyFlow flow, long cents, String name, String category, String account, String date) {
        try {
            JSONObject entry = new JSONObject()
                .put("kind", flow.key).put("cents", cents).put("name", name).put("category", category).put("date", date);
            if (account != null) entry.put("accountId", account);
            JSONObject packet = packet(ctx);
            String page = packet == null ? "" : packet.getJSONObject("expense").optString("noteId");
            if (!page.isEmpty()) entry.put("noteId", page);
            add(ctx, entry);
            prefs(ctx).edit().putString(accountOf(flow), account).apply();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** What was ticked and the app does not have yet, with how it was left. */
    static Map<String, Boolean> ticks(Context ctx) {
        Map<String, Boolean> ticks = new HashMap<>();
        JSONArray inbox = inbox(ctx);
        for (int i = 0; i < inbox.length(); i++) {
            JSONObject entry = inbox.optJSONObject(i);
            if (entry != null && "tick".equals(entry.optString("kind"))) ticks.put(entry.optString("tick"), entry.optBoolean("done"));
        }
        return ticks;
    }

    /** Sums are hidden until asked for: the home screen is seen by whoever is near. */
    static boolean showsMoney(Context ctx) {
        return prefs(ctx).getBoolean(SHOW_MONEY, false);
    }

    static void showMoney(Context ctx, boolean show) {
        prefs(ctx).edit().putBoolean(SHOW_MONEY, show).commit();
    }

    /** The month open in the calendar of subscriptions, as "2027-01", or empty for the one we are in. */
    static String month(Context ctx) {
        return prefs(ctx).getString(MONTH, "");
    }

    static void openMonth(Context ctx, String month) {
        prefs(ctx).edit().putString(MONTH, month).remove(DAY).commit();
    }

    /** The day touched in that month, or 0. */
    static int day(Context ctx) {
        return prefs(ctx).getInt(DAY, 0);
    }

    static void openDay(Context ctx, int day) {
        prefs(ctx).edit().putInt(DAY, day).commit();
    }

    private static String accountOf(PoreMoneyFlow flow) {
        return flow == PoreMoneyFlow.INCOME ? ACCOUNT_IN : ACCOUNT;
    }

    /** The account of the last one. Most people pay with the same one, and are paid in the same one. */
    static String lastAccount(Context ctx, PoreMoneyFlow flow) {
        return prefs(ctx).getString(accountOf(flow), null);
    }
}
