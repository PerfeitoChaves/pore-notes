package app.pore.notes;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarms are cleared on reboot and on app update: put the saved reminders back, and the widgets' midnight. */
public class PoreBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        // Not LOCKED_BOOT_COMPLETED: before the first unlock the saved list is unreadable
        // and rescheduling would overwrite it with nothing.
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            PoreReminderScheduler.rescheduleSaved(context);
            // Where the widgets kept their lines up to 1.0.228.
            context.deleteSharedPreferences("pore_home_widgets_v1");
        }
        // After an update a widget can look different, and with another date or place it can be another day.
        PoreWidgets.refreshAll(context);
    }
}
