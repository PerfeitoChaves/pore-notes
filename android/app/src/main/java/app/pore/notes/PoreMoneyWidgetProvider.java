package app.pore.notes;

import android.app.PendingIntent;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** Takes money down in a few touches: the categories most used, and how much it is so far. */
abstract class PoreMoneyWidgetProvider extends PoreWidgetProvider {
    private final PoreMoneyFlow flow;

    PoreMoneyWidgetProvider(PoreMoneyFlow flow) {
        this.flow = flow;
    }

    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        boolean bar = height < 150 * scene.fontScale;
        RemoteViews rv = scene.views(bar ? R.layout.widget_pore_money_bar : R.layout.widget_pore_money);
        PendingIntent write = PoreQuickExpenseActivity.open(scene.ctx, flow, "");
        rv.removeAllViews(R.id.widget_list);
        // It takes money down even when the days have run out; only the categories have to be known.
        JSONObject known = scene.packet == null ? null : scene.packet.optJSONObject(flow.key);
        scene.note(rv, known == null ? scene.ctx.getString(R.string.widget_first_time) : null, R.id.widget_list);
        rv.setOnClickPendingIntent(android.R.id.background, known == null ? PoreWidgets.open(scene.ctx, "finances") : write);

        if (!bar) {
            rv.setTextViewText(R.id.widget_title, scene.ctx.getString(flow.title));
            rv.setContentDescription(R.id.widget_new, scene.ctx.getString(flow.add));
            rv.setOnClickPendingIntent(R.id.widget_new, write);
            rv.setViewVisibility(R.id.widget_new, known == null ? View.GONE : View.VISIBLE);
            rv.setViewVisibility(R.id.widget_eye, known == null ? View.GONE : View.VISIBLE);
            scene.eye(rv);
            scene.text(rv, R.id.widget_total, known == null ? "" : sum(scene));
            rv.setOnClickPendingIntent(R.id.widget_total, PoreWidgets.open(scene.ctx, "finances"));
            int waiting = scene.waiting(flow).size();
            scene.text(rv, R.id.widget_more, waiting == 0 || height < 170 * scene.fontScale ? "" : scene.ctx.getResources().getQuantityString(
                "locked".equals(scene.finances()) ? flow.waitingLocked : flow.waiting, waiting, waiting));
        }
        if (known == null) return rv;

        JSONObject[] categories = PoreWidgets.objects(known, "categories");
        boolean named = height >= 92 * scene.fontScale;
        int places = Math.max(4, Math.min(5, (width - 32) / 66));
        int fits = Math.min(categories.length, bar ? places - 1 : places);
        for (int i = 0; i < fits; i++) {
            String id = categories[i].optString("id");
            String label = categories[i].optString("label");
            RemoteViews tile = scene.views(R.layout.widget_money_tile);
            tile.setImageViewResource(R.id.tile_icon, icon(id));
            scene.text(tile, R.id.tile_label, named ? categories[i].optString("short", label) : "");
            tile.setContentDescription(R.id.tile, scene.ctx.getString(flow.tile, label));
            tile.setOnClickPendingIntent(R.id.tile, PoreQuickExpenseActivity.open(scene.ctx, flow, id));
            rv.addView(R.id.widget_list, tile);
        }
        if (bar) {
            RemoteViews other = scene.views(R.layout.widget_money_tile_new);
            scene.text(other, R.id.tile_label, named ? scene.ctx.getString(flow.other) : "");
            other.setContentDescription(R.id.tile, scene.ctx.getString(flow.add));
            other.setOnClickPendingIntent(R.id.tile, write);
            rv.addView(R.id.widget_list, other);
        }
        return rv;
    }

    /** With what was written here and the app does not have yet. */
    private String sum(PoreWidgets.Scene scene) {
        // Behind a PIN, or in a month that the app has not told of, what waits here is not all there is.
        if ("locked".equals(scene.finances()) || scene.day == null && flow == PoreMoneyFlow.INCOME) return "";
        long cents = scene.day == null ? 0 : scene.day.optLong(flow == PoreMoneyFlow.INCOME ? "earnedCents" : "spentCents");
        for (JSONObject entry : scene.waiting(flow)) if (flow.counts(entry.optString("date"), scene.today)) cents += entry.optLong("cents");
        return scene.ctx.getString(flow.sum, scene.money(PoreWidgets.money(cents, scene.packet.optJSONObject("expense").optString("currency"))));
    }

    private static int icon(String category) {
        switch (category) {
            case "salario": return R.drawable.ic_widget_salario;
            case "freelance": return R.drawable.ic_widget_freelance;
            case "investimentos": return R.drawable.ic_widget_investimentos;
            case "reembolso": return R.drawable.ic_widget_reembolso;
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
