package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.text.Layout;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import org.json.JSONArray;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Draws every widget as the phone does, and looks for what does not fit. The pictures stay in
 * app/build/widgets. With WRITE_PREVIEWS=(full path of app/src/main/res) it also makes again the
 * ones that the phone shows in its list of widgets.
 */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 36, application = Application.class, instrumentedPackages = "app.pore.notes", qualifiers = "w411dp-h891dp-xhdpi")
public class PoreWidgetPicturesTest {
    private static final float DENSITY = 2;

    private static final class Kind {
        final String name;
        final PoreWidgetProvider widget;
        final int[][] sizes;

        Kind(String name, PoreWidgetProvider widget, int[]... sizes) {
            this.name = name;
            this.widget = widget;
            this.sizes = sizes;
        }
    }

    /** The first size is what a Xiaomi gives; the others are the smallest and a large one. */
    private static final Kind[] KINDS = {
        new Kind("myday", new PoreMyDayWidgetProvider(), new int[] { 360, 264 }, new int[] { 180, 110 }, new int[] { 250, 160 }),
        new Kind("quick", new PoreQuickCaptureWidgetProvider(), new int[] { 360, 76 }, new int[] { 290, 50 }),
        new Kind("event", new PoreEventWidgetProvider(), new int[] { 172, 182 }, new int[] { 110, 110 }, new int[] { 172, 140 }),
        new Kind("bills", new PoreBillsWidgetProvider(), new int[] { 172, 182 }, new int[] { 110, 110 }, new int[] { 360, 182 }),
        new Kind("balance", new PoreBalanceWidgetProvider(), new int[] { 360, 182 }, new int[] { 270, 110 }),
        new Kind("expense", new PoreExpenseWidgetProvider(), new int[] { 360, 182 }, new int[] { 250, 50 }, new int[] { 360, 90 }, new int[] { 270, 140 }),
        new Kind("subscriptions", new PoreSubscriptionsWidgetProvider(), new int[] { 360, 372 }, new int[] { 250, 230 }, new int[] { 300, 290 }),
    };

    @Test
    public void nothingIsCut() throws Exception {
        new PretendHome().with(PretendHome.sample());
        PoreWidgetStore.saveIcons(RuntimeEnvironment.getApplication(), PretendHome.icons());
        List<String> cut = new ArrayList<>();
        for (String look : new String[] { "notnight", "night" }) {
            for (float letters : new float[] { 1f, 1.3f }) {
                RuntimeEnvironment.setQualifiers("+" + look);
                RuntimeEnvironment.setFontScale(letters);
                for (boolean money : new boolean[] { false, true }) {
                    Context ctx = RuntimeEnvironment.getApplication();
                    PoreWidgetStore.showMoney(ctx, money);
                    for (Kind kind : KINDS) {
                        for (int i = 0; i < kind.sizes.length; i++) {
                            String name = kind.name + "-" + i + ("night".equals(look) ? "-escuro" : "-claro") + (money ? "-valores" : "") + (letters > 1 ? "-grande" : "");
                            View view = draw(ctx, kind, kind.sizes[i], name);
                            // With letters a third larger, a name may end in dots; nothing may be halved.
                            look(view, view, name, letters == 1 && i == 0, cut);
                            String res = System.getenv("WRITE_PREVIEWS");
                            if (res != null && i == 0 && money && letters == 1) {
                                File preview = new File(res, ("night".equals(look) ? "drawable-night-nodpi" : "drawable-nodpi") + "/widget_preview_" + kind.name + ".webp");
                                save(view, preview, Bitmap.CompressFormat.WEBP_LOSSLESS);
                            }
                        }
                    }
                }
            }
        }
        assertEquals(Collections.emptyList(), cut);
    }

    @Test
    public void theExpenseWindowFits() throws Exception {
        List<String> cut = new ArrayList<>();
        for (String look : new String[] { "notnight", "night" }) {
            for (float letters : new float[] { 1f, 1.3f }) {
                RuntimeEnvironment.setQualifiers("+" + look);
                RuntimeEnvironment.setFontScale(letters);
                Context ctx = RuntimeEnvironment.getApplication();
                PoreWidgetStore.receive(ctx, PretendHome.sample().toString(), new JSONArray());
                PoreQuickExpenseActivity window = Robolectric.buildActivity(PoreQuickExpenseActivity.class,
                    new Intent(ctx, PoreQuickExpenseActivity.class).putExtra("category", "alimentacao")).setup().get();
                ((EditText) window.findViewById(R.id.expense_amount)).append("4590");
                View panel = window.findViewById(R.id.expense_panel);
                String name = "gasto" + ("night".equals(look) ? "-escuro" : "-claro") + (letters > 1 ? "-grande" : "");
                save(panel, new File("build/widgets", name + ".png"), Bitmap.CompressFormat.PNG);
                // What goes sideways can be dragged into view.
                for (int id : new int[] { R.id.expense_amount, R.id.expense_name, R.id.expense_save, R.id.expense_cancel }) {
                    look(panel, window.findViewById(id), name, true, cut);
                }
            }
        }
        assertEquals(Collections.emptyList(), cut);
    }

    private static void save(View view, File file, Bitmap.CompressFormat format) throws Exception {
        Bitmap picture = Bitmap.createBitmap(view.getWidth(), view.getHeight(), Bitmap.Config.ARGB_8888);
        view.draw(new Canvas(picture));
        assertTrue(file + " is blank", picture.getPixel(view.getWidth() / 2, view.getHeight() / 2) != 0);
        file.getParentFile().mkdirs();
        try (FileOutputStream out = new FileOutputStream(file)) {
            picture.compress(format, 100, out);
        }
    }

    private static View draw(Context ctx, Kind kind, int[] size, String name) throws Exception {
        int width = Math.round(size[0] * DENSITY);
        int height = Math.round(size[1] * DENSITY);
        FrameLayout frame = new FrameLayout(ctx);
        frame.addView(kind.widget.draw(new PoreWidgets.Scene(ctx), size[0], size[1]).apply(ctx, frame));
        frame.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        frame.layout(0, 0, width, height);
        save(frame, new File("build/widgets", name + ".png"), Bitmap.CompressFormat.PNG);
        return frame;
    }

    private static void look(View root, View view, String where, boolean whole, List<String> cut) {
        if (view.getVisibility() != View.VISIBLE) return;
        if (view instanceof TextView && ((TextView) view).length() > 0) {
            Layout text = ((TextView) view).getLayout();
            String what = where + ": " + ((TextView) view).getText();
            Rect seen = new Rect();
            view.getDrawingRect(seen);
            int height = seen.height();
            boolean visible = true;
            // Android does not draw what passes the edge of who holds it.
            for (View v = view; v != root && visible; v = (View) v.getParent()) {
                seen.offset(v.getLeft(), v.getTop());
                visible = seen.intersect(0, 0, ((View) v.getParent()).getWidth(), ((View) v.getParent()).getHeight());
            }
            boolean dots = text.getEllipsisCount(text.getLineCount() - 1) > 0;
            if (!visible || seen.height() < height || text.getHeight() > view.getHeight()) cut.add(what + " (cut)");
            // A name that ends in dots is still a name. A number is another number.
            else if (dots && (whole || what.matches(".*: .*\\d.*"))) cut.add(what + " (ends in dots)");
        } else if (view instanceof ImageView && ((View) view.getParent()).getHeight() < view.getHeight()) {
            cut.add(where + ": " + view.getResources().getResourceEntryName(view.getId()) + " (cut)");
        }
        if (!(view instanceof ViewGroup)) return;
        for (int i = 0; i < ((ViewGroup) view).getChildCount(); i++) look(root, ((ViewGroup) view).getChildAt(i), where, whole, cut);
    }
}
