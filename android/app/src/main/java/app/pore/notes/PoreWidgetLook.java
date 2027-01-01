package app.pore.notes;

import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * The colours of the widgets: the two looks that they come with, for a phone in light and in dark
 * mode, or the ones of the app, when it sends them (src/lib/widgetTheme.ts).
 *
 * The layouts have the first ones already. They are said again each time because a launcher may keep
 * the views it has when the phone goes from light to dark, and what it took from a layout stays as
 * it was. A widget can say a colour for each mode since Android 12. Before it, there are only the
 * ones of the layouts.
 */
final class PoreWidgetLook {
    static final boolean PAINTS = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;

    private static final int TEXT = 0;
    private static final int ICON = 1;
    private static final int SHAPE = 2;
    private static final int EDGE = 3;
    private static final int BAR = 4;
    private static final int TRACK = 5;
    private static final String[] SETTERS = {
        "setTextColor", "setImageTintList", "setBackgroundTintList", "setForegroundTintList", "setProgressTintList", "setProgressBackgroundTintList",
    };

    /** Of each layout: what is painted, in which colour, and the views it is in. */
    private static final Map<Integer, int[][]> PARTS = new HashMap<>();

    private static void part(int layout, int[]... parts) {
        PARTS.put(layout, parts);
    }

    static {
        int[] root = { SHAPE, R.color.widget_canvas, android.R.id.background };
        int[] glyphs = { ICON, R.color.widget_muted, R.id.widget_eye, R.id.widget_previous, R.id.widget_next };
        int[] round = { SHAPE, R.color.widget_solid, R.id.widget_new };
        int[] plus = { ICON, R.color.widget_on_solid, R.id.widget_new };
        part(R.layout.widget_pore_myday, root, round, plus,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_title },
            new int[] { TEXT, R.color.widget_muted, R.id.widget_date, R.id.widget_left, R.id.widget_more, R.id.widget_note });
        part(R.layout.widget_pore_money, root, glyphs, round, plus,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_title },
            new int[] { TEXT, R.color.widget_muted, R.id.widget_total, R.id.widget_more, R.id.widget_note });
        part(R.layout.widget_pore_money_bar, root, new int[] { TEXT, R.color.widget_muted, R.id.widget_note });
        part(R.layout.widget_pore_subscriptions, root, glyphs,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_title },
            new int[] { TEXT, R.color.widget_muted, R.id.widget_total, R.id.widget_note });
        part(R.layout.widget_pore_bills, root, glyphs,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_total },
            new int[] { TEXT, R.color.widget_muted, R.id.widget_title, R.id.widget_more, R.id.widget_note });
        part(R.layout.widget_pore_balance, root, glyphs,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_total },
            new int[] { TEXT, R.color.widget_muted, R.id.widget_title, R.id.widget_end, R.id.widget_note },
            new int[] { ICON, R.color.widget_accent, R.id.widget_line });
        part(R.layout.widget_pore_event, root,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_big, R.id.widget_unit },
            new int[] { TEXT, R.color.widget_muted, R.id.widget_title, R.id.widget_ready, R.id.widget_note },
            new int[] { BAR, R.color.widget_accent, R.id.widget_ready_bar },
            new int[] { TRACK, R.color.widget_track, R.id.widget_ready_bar });
        part(R.layout.widget_pore_quick, root,
            new int[] { TEXT, R.color.widget_ink, R.id.widget_quick_brand, R.id.widget_quick_voice_text, R.id.widget_quick_myday_text },
            new int[] { TEXT, R.color.widget_on_solid, R.id.widget_quick_new_text },
            new int[] { ICON, R.color.widget_on_solid, R.id.widget_quick_new_icon },
            new int[] { ICON, R.color.widget_ink, R.id.widget_quick_voice_icon },
            new int[] { SHAPE, R.color.widget_solid, R.id.widget_quick_new },
            new int[] { SHAPE, R.color.widget_chip, R.id.widget_quick_voice, R.id.widget_quick_myday });
        part(R.layout.widget_row_task,
            new int[] { SHAPE, R.color.widget_line, R.id.row_line },
            new int[] { SHAPE, R.color.widget_box, R.id.row_box },
            new int[] { SHAPE, R.color.widget_accent, R.id.row_box_done, R.id.row_dot },
            new int[] { ICON, R.color.widget_on_accent, R.id.row_box_done },
            new int[] { TEXT, R.color.widget_ink, R.id.row_title },
            new int[] { TEXT, R.color.widget_muted, R.id.row_title_done, R.id.row_hint },
            new int[] { TEXT, R.color.widget_accent, R.id.row_hint_late });
        part(R.layout.widget_row_bill,
            new int[] { TEXT, R.color.widget_ink, R.id.row_title, R.id.row_amount },
            new int[] { TEXT, R.color.widget_muted, R.id.row_hint },
            new int[] { TEXT, R.color.widget_accent, R.id.row_hint_late });
        part(R.layout.widget_money_tile,
            new int[] { SHAPE, R.color.widget_chip, R.id.tile_icon },
            new int[] { ICON, R.color.widget_ink, R.id.tile_icon },
            new int[] { TEXT, R.color.widget_muted, R.id.tile_label });
        part(R.layout.widget_money_tile_new,
            new int[] { SHAPE, R.color.widget_solid, R.id.tile_icon },
            new int[] { ICON, R.color.widget_on_solid, R.id.tile_icon },
            new int[] { TEXT, R.color.widget_muted, R.id.tile_label });
        part(R.layout.widget_cal_week);
        part(R.layout.widget_cal_letter, new int[] { TEXT, R.color.widget_muted, R.id.letter });
        part(R.layout.widget_cal_day, new int[] { TEXT, R.color.widget_muted, R.id.day });
        part(R.layout.widget_cal_mark,
            new int[] { SHAPE, R.color.widget_accent, R.id.day_charge },
            new int[] { SHAPE, R.color.widget_soft, R.id.day_charged },
            new int[] { SHAPE, R.color.widget_ink, R.id.day_ring },
            new int[] { TEXT, R.color.widget_ink, R.id.day_number },
            new int[] { TEXT, R.color.widget_on_accent, R.id.day_number_charge });
        int[][] pills = {
            { SHAPE, R.color.widget_accent, R.id.day_count, R.id.day_pill_today },
            { SHAPE, R.color.widget_ink, R.id.day_pill },
            { SHAPE, R.color.widget_canvas, R.id.day_pill_past },
            { EDGE, R.color.widget_canvas, R.id.day_count, R.id.day_pill_today, R.id.day_pill },
            { EDGE, R.color.widget_box, R.id.day_pill_past },
            { TEXT, R.color.widget_on_accent, R.id.day_count, R.id.day_pill_today },
            { TEXT, R.color.widget_canvas, R.id.day_pill },
            { TEXT, R.color.widget_ink, R.id.day_pill_past },
        };
        part(R.layout.widget_cal_icon, pills);
        part(R.layout.widget_cal_icon_small, pills);
    }

    private final Context day;
    private final Context night;
    /** The ones of the app; null when the widgets go by the phone. */
    private final JSONObject light;
    private final JSONObject dark;
    private final Map<Integer, ColorStateList[]> pairs = new HashMap<>();

    PoreWidgetLook(Context ctx, JSONObject packet) {
        day = in(ctx, Configuration.UI_MODE_NIGHT_NO);
        night = in(ctx, Configuration.UI_MODE_NIGHT_YES);
        JSONObject theme = packet == null || !PAINTS ? null : packet.optJSONObject("theme");
        light = theme == null ? null : theme.optJSONObject("light");
        dark = theme == null ? null : theme.optJSONObject("dark");
    }

    private static Context in(Context ctx, int mode) {
        Configuration config = new Configuration(ctx.getResources().getConfiguration());
        config.uiMode = config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK | mode;
        return ctx.createConfigurationContext(config);
    }

    static boolean isDark(Configuration config) {
        return (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    boolean isOfTheApp() {
        return light != null && dark != null;
    }

    /** One of the colours in widget_colors.xml, which the app calls by the same name. */
    int colour(int colour, boolean inTheDark) {
        Context own = inTheDark ? night : day;
        if (isOfTheApp()) {
            String name = own.getResources().getResourceEntryName(colour).substring("widget_".length());
            try {
                return Color.parseColor((inTheDark ? dark : light).optString(name));
            } catch (IllegalArgumentException | StringIndexOutOfBoundsException e) {
                // An app from before this colour: the widget's own.
            }
        }
        return own.getColor(colour);
    }

    /** Paints what is in that layout or, if some views are named, only those: each colour weighs on what goes to the launcher. */
    void paint(RemoteViews rv, int layout, int... only) {
        if (!PAINTS) return;
        for (int[] part : PARTS.get(layout)) {
            ColorStateList[] pair = pairs.get(part[1]);
            if (pair == null) {
                pair = new ColorStateList[] { ColorStateList.valueOf(colour(part[1], false)), ColorStateList.valueOf(colour(part[1], true)) };
                pairs.put(part[1], pair);
            }
            for (int i = 2; i < part.length; i++) {
                if (only.length == 0 || has(only, part[i])) rv.setColorStateList(part[i], SETTERS[part[0]], pair[0], pair[1]);
            }
        }
    }

    private static boolean has(int[] ids, int id) {
        for (int one : ids) if (one == id) return true;
        return false;
    }
}
