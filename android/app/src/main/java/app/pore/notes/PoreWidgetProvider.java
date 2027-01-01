package app.pore.notes;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.widget.RemoteViews;

/** A widget of the app. Each one only says how it looks at the size that it was given. */
public abstract class PoreWidgetProvider extends AppWidgetProvider {
    /** `width` and `height` in dp. */
    abstract RemoteViews draw(PoreWidgets.Scene scene, int width, int height);

    void refresh(PoreWidgets.Scene scene, int[] ids) {
        AppWidgetManager manager = AppWidgetManager.getInstance(scene.ctx);
        for (int id : ids) {
            Bundle size = manager.getAppWidgetOptions(id);
            int narrow = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
            int wide = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH);
            int low = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
            int tall = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
            if (narrow <= 0 || tall <= 0) {
                // A launcher that does not tell gets the size asked for in the widget's XML.
                AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
                float density = scene.ctx.getResources().getDisplayMetrics().density;
                narrow = wide = info == null ? 250 : (int) (info.minWidth / density);
                low = tall = info == null ? 110 : (int) (info.minHeight / density);
            }
            // Narrow and tall is the phone upright; wide and low is the phone on its side.
            RemoteViews upright = draw(scene, narrow, tall);
            boolean turns = wide > 0 && low > 0 && (wide != narrow || low != tall);
            manager.updateAppWidget(id, turns ? new RemoteViews(draw(scene, wide, low), upright) : upright);
        }
    }

    int[] ids(Context ctx) {
        return AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, getClass()));
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager manager, int[] ids) {
        refresh(new PoreWidgets.Scene(ctx), ids);
        PoreWidgets.wakeAtMidnight(ctx);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager manager, int id, Bundle options) {
        refresh(new PoreWidgets.Scene(ctx), new int[] { id });
    }
}
