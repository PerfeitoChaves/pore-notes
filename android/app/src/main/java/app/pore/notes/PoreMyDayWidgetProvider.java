package app.pore.notes;

import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StrikethroughSpan;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** The day, to be ticked without opening the app. */
public class PoreMyDayWidgetProvider extends PoreWidgetProvider {
    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        RemoteViews rv = scene.views(R.layout.widget_pore_myday);
        rv.setOnClickPendingIntent(android.R.id.background, PoreWidgets.open(scene.ctx, "my_day"));
        rv.setOnClickPendingIntent(R.id.widget_new, PoreWidgets.open(scene.ctx, "new_note"));
        scene.text(rv, R.id.widget_date, scene.day == null ? "" : scene.day.optString("label"));
        rv.removeAllViews(R.id.widget_list);

        JSONObject[] rows = scene.day == null ? new JSONObject[0] : PoreWidgets.objects(scene.day, "rows");
        String missing = scene.missing();
        scene.note(rv, missing == null && rows.length == 0 ? scene.ctx.getString(R.string.widget_myday_empty) : missing, R.id.widget_list);
        // With the height of one line of icons, the day itself is worth more than its name.
        boolean low = height < 130 * scene.fontScale && rows.length > 0;
        rv.setViewVisibility(R.id.widget_header, low ? View.GONE : View.VISIBLE);
        int left = 0;
        int toTick = 0;
        for (JSONObject row : rows) {
            if (!row.has("tick")) continue;
            toTick += 1;
            if (!done(scene, row)) left += 1;
        }
        scene.text(rv, R.id.widget_left, toTick == 0 ? "" : left == 0 ? "tudo feito" : left + " por fazer");

        int room = height - 28 - 10 - (low ? 0 : (int) Math.max(40, 37 * scene.fontScale));
        // The name of the day already says how many there are; without it, the last line does.
        int fits = low ? PoreWidgets.fit(room, 37, (int) (22 * scene.fontScale), rows.length) : Math.min(rows.length, room / 37);
        for (int i = 0; i < fits; i++) rv.addView(R.id.widget_list, row(scene, rows[i], low && i == 0));
        scene.text(rv, R.id.widget_more, low && fits < rows.length ? "mais " + (rows.length - fits) : "");
        return rv;
    }

    /** As it was left here, or else as the app knows it. */
    private static boolean done(PoreWidgets.Scene scene, JSONObject row) {
        Boolean changed = scene.ticks.get(row.optString("tick"));
        return changed != null ? changed : row.optBoolean("done");
    }

    private static RemoteViews row(PoreWidgets.Scene scene, JSONObject row, boolean atTheTop) {
        RemoteViews rv = scene.views(R.layout.widget_row_task);
        rv.setViewVisibility(R.id.row_line, atTheTop ? View.INVISIBLE : View.VISIBLE);
        String title = row.optString("title");
        String tick = row.optString("tick");
        boolean done = done(scene, row);
        boolean late = row.optBoolean("late") && !done;

        rv.setViewVisibility(R.id.row_box, !tick.isEmpty() && !done ? View.VISIBLE : View.GONE);
        rv.setViewVisibility(R.id.row_box_done, done ? View.VISIBLE : View.GONE);
        rv.setViewVisibility(R.id.row_dot, tick.isEmpty() && !done ? View.VISIBLE : View.GONE);
        if (!tick.isEmpty()) {
            rv.setOnClickPendingIntent(R.id.row_tick, PoreWidgets.touch(scene.ctx, done ? PoreWidgetReceiver.NOT_DONE : PoreWidgetReceiver.DONE, tick));
            rv.setContentDescription(R.id.row_tick, (done ? "Desmarcar: " : "Marcar: ") + title);
        }

        SpannableString crossed = new SpannableString(title);
        crossed.setSpan(new StrikethroughSpan(), 0, title.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        rv.setTextViewText(R.id.row_title, title);
        rv.setTextViewText(R.id.row_title_done, crossed);
        rv.setViewVisibility(R.id.row_title, done ? View.GONE : View.VISIBLE);
        rv.setViewVisibility(R.id.row_title_done, done ? View.VISIBLE : View.GONE);
        scene.text(rv, R.id.row_hint, late ? "" : row.optString("hint"));
        scene.text(rv, R.id.row_hint_late, late ? row.optString("hint") : "");
        return rv;
    }
}
