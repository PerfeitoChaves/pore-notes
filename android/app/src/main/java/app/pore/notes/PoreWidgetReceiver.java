package app.pore.notes;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Answers what is touched on a widget, and turns the day at midnight. */
public class PoreWidgetReceiver extends BroadcastReceiver {
    /** What is touched says how it must be left, so touching twice in a hurry changes nothing. */
    static final String DONE = "app.pore.notes.widget.DONE";
    static final String NOT_DONE = "app.pore.notes.widget.NOT_DONE";
    static final String MONEY = "app.pore.notes.widget.MONEY";
    static final String MONTH = "app.pore.notes.widget.MONTH";
    static final String DAY = "app.pore.notes.widget.DAY";
    static final String MIDNIGHT = "app.pore.notes.widget.MIDNIGHT";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        String what = intent.getData() == null ? "" : intent.getData().getSchemeSpecificPart();
        switch (action) {
            case DONE:
            case NOT_DONE:
                PoreWidgetStore.tick(ctx, what, DONE.equals(action));
                break;
            case MONEY:
                PoreWidgetStore.showMoney(ctx, "show".equals(what));
                break;
            case MONTH:
                PoreWidgetStore.openMonth(ctx, what);
                break;
            case DAY:
                PoreWidgetStore.openDay(ctx, Integer.parseInt(what));
                break;
            case MIDNIGHT:
                // A month left open yesterday is not what is wanted today.
                PoreWidgetStore.openMonth(ctx, "");
                break;
            default:
                return;
        }
        PoreWidgets.refreshAll(ctx);
    }
}
