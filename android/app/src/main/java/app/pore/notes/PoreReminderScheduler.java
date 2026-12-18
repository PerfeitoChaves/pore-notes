package app.pore.notes;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Schedules calendar reminders with AlarmManager and remembers them, so they can be
 * re-registered after a reboot or an app update (alarms do not survive either).
 */
final class PoreReminderScheduler {
    static final String PREFS = "pore_scheduled_reminders_v1";
    private static final String CODES_KEY = "codes";
    private static final String ITEMS_KEY = "items";
    private static final int MAX_SCHEDULED_ALARMS = 48;

    private PoreReminderScheduler() {}

    static int stableRequestCode(String key, int fallback) {
        if (key != null && !key.isEmpty()) {
            try {
                byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(key.getBytes(StandardCharsets.UTF_8));
                int code = ((digest[0] & 0x7f) << 24)
                    | ((digest[1] & 0xff) << 16)
                    | ((digest[2] & 0xff) << 8)
                    | (digest[3] & 0xff);
                if (code != 0) return code;
            } catch (Exception ignored) {
            }
        }
        return fallback > 0 ? fallback : 5000;
    }

    /**
     * Cancels the previously scheduled alarms, schedules the future ones in {@code items}
     * and returns the ids that were handed to AlarmManager.
     */
    static JSONArray schedule(Context ctx, JSONArray items) {
        JSONArray scheduledIds = new JSONArray();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return scheduledIds;

        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray prevCodes = new JSONArray(sp.getString(CODES_KEY, "[]"));
            for (int i = 0; i < prevCodes.length(); i++) {
                int reqCode = prevCodes.optInt(i, 0);
                if (reqCode == 0) continue;
                Intent cancelIntent = new Intent(ctx, PoreReminderReceiver.class);
                cancelIntent.setAction(PoreReminderReceiver.ACTION_FIRE_REMINDER);
                PendingIntent pi = PendingIntent.getBroadcast(
                    ctx,
                    reqCode,
                    cancelIntent,
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
                );
                if (pi != null) {
                    am.cancel(pi);
                    pi.cancel();
                }
            }
        } catch (Exception ignored) {
        }

        JSONArray nextCodes = new JSONArray();
        JSONArray keptItems = new JSONArray();
        long now = System.currentTimeMillis();

        if (items != null) {
            for (int i = 0; i < items.length() && nextCodes.length() < MAX_SCHEDULED_ALARMS; i++) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                long triggerAt = item.optLong("triggerAtMs", 0L);
                if (triggerAt <= now + 2_000L) continue;

                String id = item.optString("id", "");
                int reqCode = stableRequestCode(id + "|" + triggerAt, nextCodes.length() + 5000);

                Intent alarmIntent = new Intent(ctx, PoreReminderReceiver.class);
                alarmIntent.setAction(PoreReminderReceiver.ACTION_FIRE_REMINDER);
                alarmIntent.putExtra(PoreReminderReceiver.EXTRA_REMINDER_ID, id);
                alarmIntent.putExtra(PoreReminderReceiver.EXTRA_TITLE, item.optString("title", "Lembrete pore."));
                alarmIntent.putExtra(PoreReminderReceiver.EXTRA_BODY, item.optString("body", ""));
                alarmIntent.putExtra(PoreReminderReceiver.EXTRA_NOTE_ID, item.optString("noteId", ""));
                alarmIntent.putExtra(PoreReminderReceiver.EXTRA_ITEM_ID, item.optString("itemId", ""));
                alarmIntent.putExtra(PoreReminderReceiver.EXTRA_DATE, item.optString("date", ""));

                PendingIntent pi = PendingIntent.getBroadcast(
                    ctx,
                    reqCode,
                    alarmIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                try {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } catch (Exception e) {
                    continue;
                }
                nextCodes.put(reqCode);
                keptItems.put(item);
                scheduledIds.put(id);
            }
        }

        sp.edit()
            .putString(CODES_KEY, nextCodes.toString())
            .putString(ITEMS_KEY, keptItems.toString())
            .apply();
        return scheduledIds;
    }

    /** Re-registers the saved reminders (after boot or app update); past ones are dropped. */
    static void rescheduleSaved(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            schedule(ctx, new JSONArray(sp.getString(ITEMS_KEY, "[]")));
        } catch (Exception ignored) {
        }
    }
}
