package app.pore.notes;

import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** What has to be paid in the next seven days. */
public class PoreBillsWidgetProvider extends PoreWidgetProvider {
    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        RemoteViews rv = scene.views(R.layout.widget_pore_bills);
        rv.setOnClickPendingIntent(android.R.id.background, PoreWidgets.open(scene.ctx, "finances"));
        rv.setTextViewText(R.id.widget_title, scene.ctx.getString(width < 165 * scene.fontScale ? R.string.widget_bills_title_short : R.string.widget_bills_title));
        scene.eye(rv);
        rv.removeAllViews(R.id.widget_list);

        JSONObject bills = scene.day == null ? null : scene.day.optJSONObject("bills");
        JSONObject[] rows = bills == null ? new JSONObject[0] : PoreWidgets.objects(bills, "rows");
        String note = scene.missing();
        if (note == null && rows.length == 0) {
            note = scene.ctx.getString("locked".equals(scene.finances()) ? R.string.widget_finances_locked : R.string.widget_bills_empty);
        }
        scene.note(rv, note, R.id.widget_total, R.id.widget_list);
        rv.setViewVisibility(R.id.widget_eye, note == null ? View.VISIBLE : View.INVISIBLE);
        if (bills == null) return rv;

        rv.setTextViewText(R.id.widget_total, scene.money(bills.optString("total")));
        int beyond = bills.optInt("more");
        int room = height - 28 - 28 - (int) (24 * scene.fontScale) - 8;
        int said = (int) (22 * scene.fontScale);
        int fits = PoreWidgets.fit(beyond > 0 ? room - said : room, 24, said, rows.length);
        for (int i = 0; i < fits; i++) {
            RemoteViews row = scene.views(R.layout.widget_row_bill);
            boolean late = rows[i].optBoolean("late");
            row.setTextViewText(R.id.row_title, rows[i].optString("name"));
            // Hidden, each sum would be the same four dots in every line.
            scene.text(row, R.id.row_amount, width >= 250 && scene.showsMoney ? rows[i].optString("amount") : "");
            scene.text(row, R.id.row_hint, late ? "" : rows[i].optString("when"));
            scene.text(row, R.id.row_hint_late, late ? rows[i].optString("when") : "");
            rv.addView(R.id.widget_list, row);
        }
        int more = rows.length - fits + beyond;
        rv.setViewVisibility(R.id.widget_list, fits > 0 ? View.VISIBLE : View.GONE);
        boolean silent = more == 0 || fits == 0 && room + 8 < said + 4;
        scene.text(rv, R.id.widget_more, silent ? "" : fits > 0 ? "mais " + more : more == 1 ? "1 conta" : more + " contas");
        return rv;
    }
}
