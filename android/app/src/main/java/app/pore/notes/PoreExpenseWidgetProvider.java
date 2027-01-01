package app.pore.notes;

import android.app.PendingIntent;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** An expense in a few touches: the categories most used, and what was spent today. */
public class PoreExpenseWidgetProvider extends PoreWidgetProvider {
    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        boolean bar = height < 150 * scene.fontScale;
        RemoteViews rv = scene.views(bar ? R.layout.widget_pore_expense_bar : R.layout.widget_pore_expense);
        PendingIntent write = PoreQuickExpenseActivity.open(scene.ctx, "");
        rv.removeAllViews(R.id.widget_list);
        // It takes expenses down even when the days have run out; only the categories have to be known.
        scene.note(rv, scene.packet == null ? scene.ctx.getString(R.string.widget_first_time) : null, R.id.widget_list);
        rv.setOnClickPendingIntent(android.R.id.background, scene.packet == null ? PoreWidgets.open(scene.ctx, "finances") : write);
        JSONObject expense = scene.packet == null ? null : scene.packet.optJSONObject("expense");

        if (!bar) {
            rv.setOnClickPendingIntent(R.id.widget_new, write);
            rv.setViewVisibility(R.id.widget_new, expense == null ? View.GONE : View.VISIBLE);
            rv.setViewVisibility(R.id.widget_eye, expense == null ? View.GONE : View.VISIBLE);
            scene.eye(rv);
            long spent = scene.waitingToday + (scene.day == null ? 0 : scene.day.optLong("spentCents"));
            scene.text(rv, R.id.widget_total, expense == null ? "" : "Hoje: " + scene.money(PoreWidgets.money(spent, expense.optString("currency"))));
            rv.setOnClickPendingIntent(R.id.widget_total, PoreWidgets.open(scene.ctx, "finances"));
            scene.text(rv, R.id.widget_more, scene.waiting == 0 || height < 170 * scene.fontScale ? "" : scene.ctx.getResources().getQuantityString(
                "locked".equals(scene.finances()) ? R.plurals.widget_expense_waiting_locked : R.plurals.widget_expense_waiting, scene.waiting, scene.waiting));
        }
        if (expense == null) return rv;

        JSONObject[] categories = PoreWidgets.objects(expense, "categories");
        boolean named = height >= 92 * scene.fontScale;
        int places = Math.max(4, Math.min(5, (width - 32) / 66));
        int fits = Math.min(categories.length, bar ? places - 1 : places);
        for (int i = 0; i < fits; i++) {
            String id = categories[i].optString("id");
            String label = categories[i].optString("label");
            RemoteViews tile = scene.views(R.layout.widget_expense_tile);
            tile.setImageViewResource(R.id.tile_icon, icon(id));
            scene.text(tile, R.id.tile_label, named ? label : "");
            tile.setContentDescription(R.id.tile, "Gasto em " + label);
            tile.setOnClickPendingIntent(R.id.tile, PoreQuickExpenseActivity.open(scene.ctx, id));
            rv.addView(R.id.widget_list, tile);
        }
        if (bar) {
            RemoteViews other = scene.views(R.layout.widget_expense_tile_new);
            other.setViewVisibility(R.id.tile_label, named ? View.VISIBLE : View.GONE);
            other.setOnClickPendingIntent(R.id.tile, write);
            rv.addView(R.id.widget_list, other);
        }
        return rv;
    }

    static int icon(String category) {
        switch (category) {
            case "alimentacao": return R.drawable.ic_widget_alimentacao;
            case "transporte": return R.drawable.ic_widget_transporte;
            case "moradia": return R.drawable.ic_widget_moradia;
            case "saude": return R.drawable.ic_widget_saude;
            case "educacao": return R.drawable.ic_widget_educacao;
            case "lazer": return R.drawable.ic_widget_lazer;
            case "streaming": return R.drawable.ic_widget_streaming;
            case "software": return R.drawable.ic_widget_software;
            default: return R.drawable.ic_widget_outros;
        }
    }
}
