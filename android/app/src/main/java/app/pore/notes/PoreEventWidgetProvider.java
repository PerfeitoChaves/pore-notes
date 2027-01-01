package app.pore.notes;

import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.RelativeSizeSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** How long until the next event, and how much of it is ready. */
public class PoreEventWidgetProvider extends PoreWidgetProvider {
    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        RemoteViews rv = scene.views(R.layout.widget_pore_event);
        rv.setOnClickPendingIntent(android.R.id.background, PoreWidgets.open(scene.ctx, "events"));
        JSONObject event = scene.day == null ? null : scene.day.optJSONObject("event");
        String missing = scene.missing();
        scene.note(rv, missing == null && event == null ? scene.ctx.getString(R.string.widget_event_empty) : missing, R.id.widget_title, R.id.widget_event);
        if (event == null) return rv;

        String big = event.optString("big");
        String unit = event.optString("unit");
        boolean low = height < 160 * scene.fontScale;
        boolean small = low && width < 150;
        rv.setTextViewText(R.id.widget_title, event.optString("title"));
        rv.setInt(R.id.widget_title, "setMaxLines", low ? 1 : 2);
        // With little height the word goes beside the number; with little of both, they take the place of the bar.
        SpannableString beside = new SpannableString(big + " " + unit);
        beside.setSpan(new RelativeSizeSpan(0.4f), big.length(), beside.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        rv.setTextViewText(R.id.widget_big, low && !small ? beside : big);
        rv.setTextViewTextSize(R.id.widget_big, TypedValue.COMPLEX_UNIT_DIP, small ? 31 : low ? 34 : 40);
        scene.text(rv, R.id.widget_unit, low && !small ? "" : unit);
        rv.setViewVisibility(R.id.widget_ready_bar, small ? View.GONE : View.VISIBLE);
        rv.setProgressBar(R.id.widget_ready_bar, 100, event.optInt("ready"), false);
        scene.text(rv, R.id.widget_ready, small || height < 120 * scene.fontScale ? "" : event.optInt("ready") + "% pronto");
        return rv;
    }
}
