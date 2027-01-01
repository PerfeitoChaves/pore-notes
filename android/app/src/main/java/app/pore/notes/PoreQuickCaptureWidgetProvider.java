package app.pore.notes;

import android.view.View;
import android.widget.RemoteViews;

/** A note, a voice note and the day, one touch away. */
public class PoreQuickCaptureWidgetProvider extends PoreWidgetProvider {
    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        RemoteViews rv = scene.views(R.layout.widget_pore_quick);
        // In little room, what the buttons say is worth more than the name.
        rv.setViewVisibility(R.id.widget_quick_brand, width < 320 * scene.fontScale ? View.GONE : View.VISIBLE);
        rv.setOnClickPendingIntent(R.id.widget_quick_brand, PoreWidgets.open(scene.ctx, "my_day"));
        rv.setOnClickPendingIntent(R.id.widget_quick_new, PoreWidgets.open(scene.ctx, "new_note"));
        rv.setOnClickPendingIntent(R.id.widget_quick_voice, PoreWidgets.open(scene.ctx, "voice_note"));
        rv.setOnClickPendingIntent(R.id.widget_quick_myday, PoreWidgets.open(scene.ctx, "my_day"));
        return rv;
    }
}
