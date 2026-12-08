package app.pore.notes;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.widget.RemoteViews;

public class PoreQuickCaptureWidgetProvider extends AppWidgetProvider {
    public static void refreshAllWidgets(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        if (mgr == null) return;
        ComponentName cn = new ComponentName(ctx, PoreQuickCaptureWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        if (ids != null && ids.length > 0) {
            updateWidgets(ctx, mgr, ids);
        }
    }

    private static void updateWidgets(Context ctx, AppWidgetManager mgr, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_pore_quick);
            rv.setOnClickPendingIntent(
                R.id.widget_quick_brand,
                PoreMyDayWidgetProvider.buildShortcutPendingIntent(ctx, "my_day", 9201)
            );
            rv.setOnClickPendingIntent(
                R.id.widget_quick_new,
                PoreMyDayWidgetProvider.buildShortcutPendingIntent(ctx, "new_note", 9202)
            );
            rv.setOnClickPendingIntent(
                R.id.widget_quick_voice,
                PoreMyDayWidgetProvider.buildShortcutPendingIntent(ctx, "voice_note", 9203)
            );
            rv.setOnClickPendingIntent(
                R.id.widget_quick_myday,
                PoreMyDayWidgetProvider.buildShortcutPendingIntent(ctx, "my_day", 9204)
            );
            mgr.updateAppWidget(widgetId, rv);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateWidgets(context, appWidgetManager, appWidgetIds);
    }
}
