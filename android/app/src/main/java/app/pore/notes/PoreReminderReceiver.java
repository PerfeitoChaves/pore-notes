package app.pore.notes;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

public class PoreReminderReceiver extends BroadcastReceiver {
    public static final String CHANNEL_ID = "pore_reminders";
    public static final String ACTION_FIRE_REMINDER = "app.pore.notes.FIRE_REMINDER";
    public static final String ACTION_OPEN_REMINDER = "app.pore.notes.OPEN_REMINDER";

    public static final String EXTRA_REMINDER_ID = "pore_rem_id";
    public static final String EXTRA_TITLE = "pore_rem_title";
    public static final String EXTRA_BODY = "pore_rem_body";
    public static final String EXTRA_NOTE_ID = "pore_note_id";
    public static final String EXTRA_ITEM_ID = "pore_item_id";
    public static final String EXTRA_DATE = "pore_date";

    public static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing != null) return;
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Lembretes do pore.",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Compromissos, tarefas e lembretes de calendário");
            nm.createNotificationChannel(ch);
        }
    }

    public static boolean postReminderNotification(
        Context ctx,
        String remId,
        String title,
        String body,
        String noteId,
        String itemId,
        String date
    ) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }

        ensureChannel(ctx);

        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Lembrete pore.";
        String safeBody = (body != null) ? body.trim() : "";
        String key = (remId != null && !remId.trim().isEmpty()) ? remId.trim() : safeTitle;
        int notifId = PoreReminderScheduler.stableRequestCode("notif|" + key, 1001);

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setAction(ACTION_OPEN_REMINDER);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(EXTRA_NOTE_ID, noteId != null ? noteId : "");
        openIntent.putExtra(EXTRA_ITEM_ID, itemId != null ? itemId : "");
        openIntent.putExtra(EXTRA_DATE, date != null ? date : "");

        PendingIntent contentPi = PendingIntent.getActivity(
            ctx,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(safeTitle)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(contentPi);

        if (!safeBody.isEmpty()) {
            builder.setContentText(safeBody);
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody));
        }

        try {
            NotificationManagerCompat.from(ctx).notify(notifId, builder.build());
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action != null && !ACTION_FIRE_REMINDER.equals(action)) return;
        String remId = intent.getStringExtra(EXTRA_REMINDER_ID);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        String noteId = intent.getStringExtra(EXTRA_NOTE_ID);
        String itemId = intent.getStringExtra(EXTRA_ITEM_ID);
        String date = intent.getStringExtra(EXTRA_DATE);
        if (title == null && body == null && (noteId == null || noteId.isEmpty())) {
            return;
        }
        postReminderNotification(context, remId, title, body, noteId, itemId, date);
    }
}
