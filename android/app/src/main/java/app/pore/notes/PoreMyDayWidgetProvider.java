package app.pore.notes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class PoreMyDayWidgetProvider extends AppWidgetProvider {
    public static final String WIDGET_PREFS = "pore_home_widgets_v1";
    public static final String KEY_DATE_LABEL = "date_label";
    public static final String KEY_BADGE = "badge_text";
    public static final String KEY_ITEMS_JSON = "items_json";

    public static PendingIntent buildShortcutPendingIntent(Context ctx, String target, int reqCode) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setAction("app.pore.notes.SHORTCUT");
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        intent.putExtra("pore_shortcut_target", target);
        return PendingIntent.getActivity(
            ctx,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static void refreshAllWidgets(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        if (mgr == null) return;
        ComponentName cn = new ComponentName(ctx, PoreMyDayWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        if (ids != null && ids.length > 0) {
            updateWidgets(ctx, mgr, ids);
        }
    }

    private static void updateWidgets(Context ctx, AppWidgetManager mgr, int[] appWidgetIds) {
        SharedPreferences sp = ctx.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE);
        String defaultDate = new SimpleDateFormat("EEE, d 'de' MMM", new Locale("pt", "BR"))
            .format(new Date());
        String dateLabel = sp.getString(KEY_DATE_LABEL, defaultDate);
        String badgeText = sp.getString(KEY_BADGE, "Dia pronto");
        String rawItems = sp.getString(KEY_ITEMS_JSON, "[]");

        String line1 = "Dia livre · Toque em + Nota para capturar";
        String line2 = "";
        String line3 = "";
        try {
            JSONArray arr = new JSONArray(rawItems);
            if (arr.length() > 0) line1 = arr.optString(0, line1);
            if (arr.length() > 1) line2 = arr.optString(1, "");
            if (arr.length() > 2) line3 = arr.optString(2, "");
        } catch (Exception ignored) {
        }

        for (int widgetId : appWidgetIds) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_pore_myday);
            rv.setTextViewText(R.id.widget_myday_date, dateLabel);
            rv.setTextViewText(R.id.widget_myday_badge, badgeText);
            rv.setTextViewText(R.id.widget_myday_line1, line1);

            if (line2 != null && !line2.isEmpty()) {
                rv.setTextViewText(R.id.widget_myday_line2, line2);
                rv.setViewVisibility(R.id.widget_myday_line2, View.VISIBLE);
            } else {
                rv.setViewVisibility(R.id.widget_myday_line2, View.GONE);
            }

            if (line3 != null && !line3.isEmpty()) {
                rv.setTextViewText(R.id.widget_myday_line3, line3);
                rv.setViewVisibility(R.id.widget_myday_line3, View.VISIBLE);
            } else {
                rv.setViewVisibility(R.id.widget_myday_line3, View.GONE);
            }

            rv.setOnClickPendingIntent(
                R.id.widget_myday_root,
                buildShortcutPendingIntent(ctx, "my_day", 9101)
            );
            rv.setOnClickPendingIntent(
                R.id.widget_btn_new_note,
                buildShortcutPendingIntent(ctx, "new_note", 9102)
            );
            rv.setOnClickPendingIntent(
                R.id.widget_btn_voice,
                buildShortcutPendingIntent(ctx, "voice_note", 9103)
            );
            rv.setOnClickPendingIntent(
                R.id.widget_btn_calendar,
                buildShortcutPendingIntent(ctx, "calendar", 9104)
            );

            mgr.updateAppWidget(widgetId, rv);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateWidgets(context, appWidgetManager, appWidgetIds);
    }
}
