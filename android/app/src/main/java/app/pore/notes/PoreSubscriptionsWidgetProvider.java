package app.pore.notes;

import android.graphics.Bitmap;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** The month, with the days on which each subscription is charged. */
public class PoreSubscriptionsWidgetProvider extends PoreWidgetProvider {
    private static final String[] WEEKDAYS = { "D", "S", "T", "Q", "Q", "S", "S" };

    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        RemoteViews rv = scene.views(R.layout.widget_pore_subscriptions);
        rv.setOnClickPendingIntent(android.R.id.background, PoreWidgets.open(scene.ctx, "subscriptions"));
        scene.eye(rv);
        for (int id : new int[] { R.id.widget_weekdays, R.id.widget_weeks, R.id.widget_list }) rv.removeAllViews(id);

        JSONObject[] months = scene.packet == null ? new JSONObject[0] : PoreWidgets.objects(scene.packet, "months");
        String thisMonth = scene.today.substring(0, 7);
        int first = -1;
        int at = -1;
        for (int i = 0; i < months.length; i++) {
            String key = months[i].optString("key");
            if (key.equals(thisMonth)) first = at = i;
            if (first >= 0 && key.equals(PoreWidgetStore.month(scene.ctx))) at = i;
        }
        String note = scene.packet == null ? scene.ctx.getString(R.string.widget_first_time)
            : first < 0 ? scene.ctx.getString(R.string.widget_days_over)
            : "locked".equals(scene.finances()) ? scene.ctx.getString(R.string.widget_finances_locked) : null;
        scene.note(rv, note, R.id.widget_title, R.id.widget_total, R.id.widget_eye, R.id.widget_weekdays, R.id.widget_weeks, R.id.widget_list);
        rv.setViewVisibility(R.id.widget_previous, note != null ? View.GONE : at > first ? View.VISIBLE : View.INVISIBLE);
        rv.setViewVisibility(R.id.widget_next, note != null ? View.GONE : at < months.length - 1 ? View.VISIBLE : View.INVISIBLE);
        if (note != null) return rv;

        JSONObject month = months[at];
        rv.setTextViewText(R.id.widget_title, month.optString("title"));
        // It keeps its place even when empty: the eye stays at the edge.
        rv.setTextViewText(R.id.widget_total, width < 290 * scene.fontScale ? "" : scene.money(month.optString("total")));
        // The first month has no arrow back: the other one takes its place, beside the name.
        if (at > first) rv.setOnClickPendingIntent(R.id.widget_previous, PoreWidgets.touch(scene.ctx, PoreWidgetReceiver.MONTH, months[at - 1].optString("key")));
        else rv.setViewVisibility(R.id.widget_previous, View.GONE);
        if (at < months.length - 1) rv.setOnClickPendingIntent(R.id.widget_next, PoreWidgets.touch(scene.ctx, PoreWidgetReceiver.MONTH, months[at + 1].optString("key")));

        for (String letter : WEEKDAYS) {
            RemoteViews cell = scene.views(R.layout.widget_cal_letter);
            cell.setTextViewText(R.id.letter, letter);
            rv.addView(R.id.widget_weekdays, cell);
        }

        Map<Integer, List<JSONObject>> charges = new TreeMap<>();
        for (JSONObject charge : PoreWidgets.objects(month, "rows")) {
            int day = charge.optInt("day");
            if (!charges.containsKey(day)) charges.put(day, new ArrayList<>());
            charges.get(day).add(charge);
        }
        int today = at == first ? Integer.parseInt(scene.today.substring(8)) : 0;
        int offset = month.optInt("first");
        int length = month.optInt("length");
        int weeks = (offset + length + 6) / 7;
        // The icons as in the app if they leave room for one line of the list, in which a touched day opens.
        boolean large = height - 28 - 30 - 18 - 4 - 24 >= weeks * 36 && width - 32 >= 7 * 40;
        for (int week = 0; week < weeks; week++) {
            RemoteViews line = scene.views(R.layout.widget_cal_week);
            for (int column = 0; column < 7; column++) {
                int day = week * 7 + column - offset + 1;
                line.addView(R.id.week, day < 1 || day > length ? scene.views(R.layout.widget_cal_day) : cell(scene, day, today, charges.get(day), large));
            }
            rv.addView(R.id.widget_weeks, line);
        }

        // Below, the charges of the day that was touched, or else the ones still to come.
        int touched = charges.containsKey(PoreWidgetStore.day(scene.ctx)) ? PoreWidgetStore.day(scene.ctx) : 0;
        List<RemoteViews> rows = new ArrayList<>();
        for (Map.Entry<Integer, List<JSONObject>> entry : charges.entrySet()) {
            int day = entry.getKey();
            if (touched > 0 ? day != touched : day < today) continue;
            for (JSONObject charge : entry.getValue()) {
                RemoteViews row = scene.views(R.layout.widget_row_bill);
                Bitmap icon = scene.icon(charge);
                row.setViewVisibility(R.id.row_icon, icon == null ? View.GONE : View.VISIBLE);
                if (icon != null) row.setImageViewBitmap(R.id.row_icon, icon);
                row.setTextViewText(R.id.row_title, charge.optString("name"));
                scene.text(row, R.id.row_amount, scene.showsMoney ? charge.optString("amount") : "");
                row.setTextViewText(R.id.row_hint, day == today ? "hoje" : "dia " + day);
                rows.add(row);
            }
        }
        int room = height - 28 - 30 - 18 - weeks * (large ? 36 : 25) - 4;
        for (int i = 0; i < rows.size() && (i + 1) * 24 <= room; i++) rv.addView(R.id.widget_list, rows.get(i));
        return rv;
    }

    private static RemoteViews cell(PoreWidgets.Scene scene, int day, int today, List<JSONObject> charges, boolean large) {
        if (charges == null && day != today) {
            RemoteViews plain = scene.views(R.layout.widget_cal_day);
            plain.setTextViewText(R.id.day, String.valueOf(day));
            return plain;
        }
        boolean ahead = charges != null && day >= today;
        Bitmap icon = charges == null ? null : scene.icon(charges.get(0));
        RemoteViews rv;
        if (icon != null) {
            int pill = day == today ? R.id.day_pill_today : ahead ? R.id.day_pill : R.id.day_pill_past;
            rv = scene.views(large ? R.layout.widget_cal_icon : R.layout.widget_cal_icon_small, charges.size() > 1 ? new int[] { pill, R.id.day_count } : new int[] { pill });
            rv.setImageViewBitmap(R.id.day_icon, icon);
            scene.text(rv, R.id.day_count, charges.size() > 1 ? "+" + (charges.size() - 1) : "");
            scene.text(rv, pill, String.valueOf(day));
        } else {
            rv = scene.views(R.layout.widget_cal_mark);
            rv.setTextViewText(R.id.day_number, String.valueOf(day));
            rv.setTextViewText(R.id.day_number_charge, String.valueOf(day));
            rv.setViewVisibility(R.id.day_number, ahead ? View.GONE : View.VISIBLE);
            rv.setViewVisibility(R.id.day_number_charge, ahead ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.day_charge, ahead ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.day_charged, charges != null && !ahead ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.day_ring, day == today ? View.VISIBLE : View.GONE);
        }
        if (charges != null) {
            StringBuilder names = new StringBuilder("Dia " + day);
            for (JSONObject charge : charges) names.append(", ").append(charge.optString("name"));
            rv.setContentDescription(R.id.day, names);
            // Touched again, it lets go.
            int next = PoreWidgetStore.day(scene.ctx) == day ? 0 : day;
            rv.setOnClickPendingIntent(R.id.day, PoreWidgets.touch(scene.ctx, PoreWidgetReceiver.DAY, String.valueOf(next)));
        }
        return rv;
    }
}
