package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.os.Parcel;
import android.text.Layout;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.RemoteViews;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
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
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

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
        new Kind("income", new PoreIncomeWidgetProvider(), new int[] { 360, 182 }, new int[] { 250, 50 }, new int[] { 360, 90 }, new int[] { 270, 140 }),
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
                for (String flow : new String[] { "expense", "income" }) {
                    String name = ("income".equals(flow) ? "entrada" : "gasto") + ("night".equals(look) ? "-escuro" : "-claro") + (letters > 1 ? "-grande" : "");
                    View panel = window(ctx, flow, name);
                    // What goes sideways can be dragged into view.
                    for (int id : new int[] { R.id.expense_amount, R.id.expense_name, R.id.expense_save, R.id.expense_cancel }) {
                        look(panel, panel.findViewById(id), name, true, cut);
                    }
                }
            }
        }
        assertEquals(Collections.emptyList(), cut);
    }

    private static View window(Context ctx, String flow, String name) throws Exception {
        PoreQuickExpenseActivity window = Robolectric.buildActivity(PoreQuickExpenseActivity.class, new Intent(ctx, PoreQuickExpenseActivity.class)
            .putExtra("flow", flow).putExtra("category", "income".equals(flow) ? "salario" : "alimentacao")).setup().get();
        ((EditText) window.findViewById(R.id.expense_amount)).append("4590");
        View panel = window.findViewById(R.id.expense_panel);
        save(panel, new File("build/widgets", name + ".png"), Bitmap.CompressFormat.PNG);
        return panel;
    }

    private static final int[] COLOURS = {
        R.color.widget_canvas, R.color.widget_ink, R.color.widget_muted, R.color.widget_line, R.color.widget_box, R.color.widget_accent,
        R.color.widget_on_accent, R.color.widget_soft, R.color.widget_solid, R.color.widget_on_solid, R.color.widget_chip, R.color.widget_track,
    };

    /** The colours that the widgets come with, as the phone is now. */
    private static Set<Integer> own(Context ctx) {
        Set<Integer> own = new HashSet<>();
        for (int colour : COLOURS) own.add(ctx.getColor(colour));
        return own;
    }

    /** Adds to `left` the colours that are still in the picture of a view and should not be. */
    private static void seek(View view, String where, Set<Integer> unwanted, List<String> left) {
        Bitmap picture = picture(view);
        int[] pixels = new int[picture.getWidth() * picture.getHeight()];
        picture.getPixels(pixels, 0, picture.getWidth(), 0, 0, picture.getWidth(), picture.getHeight());
        Set<Integer> found = new TreeSet<>();
        for (int pixel : pixels) if (unwanted.contains(pixel)) found.add(pixel);
        for (int colour : found) left.add(where + " " + String.format("#%06X", colour & 0xFFFFFF));
    }

    /** A day with something in each of its states: late, done, with nothing to tick, and waiting to go in. */
    private static JSONObject busy(JSONObject packet) throws Exception {
        JSONArray rows = packet.getJSONArray("days").getJSONObject(0).getJSONArray("rows");
        rows.put(0, new JSONObject().put("title", "Ligar pro banco").put("hint", "Atrasada").put("late", true).put("tick", "x"));
        rows.put(1, new JSONObject().put("title", "Comprar café").put("hint", "Casa").put("done", true).put("tick", "y"));
        rows.put(2, new JSONObject().put("title", "Revisar 3 flashcards").put("hint", "Estudos"));
        packet.getJSONArray("days").getJSONObject(0).getJSONObject("bills").getJSONArray("rows").getJSONObject(0).put("late", true);
        return packet;
    }

    /** Android 12 is the first in which a widget can say its colours. */
    @Test
    @Config(sdk = { 31, 36 })
    public void allOfAWidgetTakesTheColoursOfTheApp() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        new PretendHome();
        List<String> left = new ArrayList<>();
        for (String look : new String[] { "notnight", "night" }) {
            RuntimeEnvironment.setQualifiers("+" + look);
            String tone = "night".equals(look) ? "-escuro" : "-claro";
            for (boolean icons : new boolean[] { false, true }) {
                PoreWidgetStore.receive(ctx, busy(PretendHome.painted()).toString(), new JSONArray());
                PoreWidgetStore.enter(ctx, PoreMoneyFlow.INCOME, 100, "", "salario", null, PretendHome.TODAY);
                PoreWidgetStore.enter(ctx, PoreMoneyFlow.EXPENSE, 100, "", "lazer", null, PretendHome.TODAY);
                // Without them, each day of the calendar has a mark.
                if (icons) PoreWidgetStore.saveIcons(ctx, PretendHome.icons());
                for (Kind kind : KINDS) {
                    for (int i = 0; i < kind.sizes.length; i++) {
                        String name = kind.name + "-" + i + tone + "-pore" + (icons ? "-icones" : "");
                        seek(draw(ctx, kind, kind.sizes[i], name), name, own(ctx), left);
                    }
                }
            }
            for (String flow : new String[] { "expense", "income" }) seek(window(ctx, flow, flow + tone + "-pore"), flow + tone, own(ctx), left);
            // With nothing to show, there is a line that says why.
            ctx.getSharedPreferences(PoreWidgetStore.PREFS, 0).edit().putString("packet", new JSONObject()
                .put("theme", PretendHome.painted().get("theme")).toString()).commit();
            for (Kind kind : KINDS) seek(draw(ctx, kind, kind.sizes[0], kind.name + "-vazio" + tone), kind.name + " empty" + tone, own(ctx), left);
        }
        assertEquals(Collections.emptyList(), left);
    }

    /** Saying the colours that the layouts already have must not change how anything looks: a tint fills shapes and covers what was see-through. */
    @Test
    @Config(sdk = { 31, 36 })
    public void saidColoursLookLikeTheOnesOfTheLayouts() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        new PretendHome();
        List<String> other = new ArrayList<>();
        for (boolean icons : new boolean[] { false, true }) {
            PoreWidgetStore.receive(ctx, busy(PretendHome.sample()).toString(), new JSONArray());
            if (icons) PoreWidgetStore.saveIcons(ctx, PretendHome.icons());
            for (String look : new String[] { "notnight", "night" }) {
                RuntimeEnvironment.setQualifiers("+" + look);
                for (Kind kind : KINDS) {
                    for (int i = 0; i < kind.sizes.length; i++) {
                        String name = kind.name + "-" + i + "-" + look + (icons ? "-icones" : "");
                        Bitmap plain = picture(draw(ctx, new Plain(ctx), kind, kind.sizes[i], name + "-layout"));
                        if (!plain.sameAs(picture(draw(ctx, kind, kind.sizes[i], name + "-dito")))) other.add(name);
                    }
                }
            }
        }
        assertEquals(Collections.emptyList(), other);
    }

    /** A launcher that keeps the views it has, and only tells them what is new, must still see them change. */
    @Test
    @Config(sdk = { 31, 36 })
    public void aWidgetAlreadyThereChangesColoursToo() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        new PretendHome();
        List<String> kept = new ArrayList<>();
        for (Kind kind : KINDS) {
            int[] size = kind.sizes[0];
            RuntimeEnvironment.setQualifiers("+notnight");
            PoreWidgetStore.receive(ctx, busy(PretendHome.sample()).toString(), new JSONArray());
            FrameLayout there = (FrameLayout) draw(ctx, kind, size, kind.name + "-antes");
            RuntimeEnvironment.setQualifiers("+night");
            if (!again(ctx, kind, there).sameAs(picture(draw(ctx, kind, size, kind.name + "-depois")))) kept.add(kind.name + " in the dark");
            PoreWidgetStore.receive(ctx, busy(PretendHome.painted()).toString(), new JSONArray());
            if (!again(ctx, kind, there).sameAs(picture(draw(ctx, kind, size, kind.name + "-pore")))) kept.add(kind.name + " as the app");
            RuntimeEnvironment.setQualifiers("+notnight");
            if (!again(ctx, kind, there).sameAs(picture(draw(ctx, kind, size, kind.name + "-pore")))) kept.add(kind.name + " as the app in the light");
        }
        assertEquals(Collections.emptyList(), kept);
    }

    /** A widget as its layouts make it, with no colour said. */
    private static final class Plain extends PoreWidgets.Scene {
        Plain(Context ctx) {
            super(ctx);
        }

        @Override
        RemoteViews views(int layout, int... seen) {
            return new RemoteViews(ctx.getPackageName(), layout);
        }
    }

    private static Bitmap again(Context ctx, Kind kind, FrameLayout there) {
        kind.widget.draw(new PoreWidgets.Scene(ctx), kind.sizes[0][0], kind.sizes[0][1]).reapply(ctx, there.getChildAt(0));
        settle(there);
        return picture(there);
    }

    private static Bitmap picture(View view) {
        Bitmap picture = Bitmap.createBitmap(view.getWidth(), view.getHeight(), Bitmap.Config.ARGB_8888);
        view.draw(new Canvas(picture));
        return picture;
    }

    private static int weight(RemoteViews rv) {
        Parcel parcel = Parcel.obtain();
        rv.writeToParcel(parcel, 0);
        int weight = parcel.dataSize();
        parcel.recycle();
        return weight;
    }

    /** What goes to the launcher goes in one piece, of which Android takes less than 1 MB for all that is on its way. */
    @Test
    public void theColoursWeighLittle() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        new PretendHome().with(PretendHome.painted());
        for (boolean icons : new boolean[] { false, true }) {
            if (icons) PoreWidgetStore.saveIcons(ctx, PretendHome.icons());
            for (Kind kind : KINDS) {
                // Pictures travel apart from the rest. It goes twice: for the phone upright and on its side.
                int colours = 2 * (weight(kind.widget.draw(new PoreWidgets.Scene(ctx), 600, 380)) - weight(kind.widget.draw(new Plain(ctx), 600, 380)));
                System.out.println("weight " + kind.name + " " + colours);
                assertTrue(kind.name + ": " + colours, colours < 150_000);
            }
        }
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
        return draw(ctx, new PoreWidgets.Scene(ctx), kind, size, name);
    }

    private static View draw(Context ctx, PoreWidgets.Scene scene, Kind kind, int[] size, String name) throws Exception {
        int width = Math.round(size[0] * DENSITY);
        int height = Math.round(size[1] * DENSITY);
        FrameLayout frame = new FrameLayout(ctx);
        frame.addView(kind.widget.draw(scene, size[0], size[1]).apply(ctx, frame));
        frame.setRight(width);
        frame.setBottom(height);
        settle(frame);
        save(frame, new File("build/widgets", name + ".png"), Bitmap.CompressFormat.PNG);
        return frame;
    }

    private static void settle(View frame) {
        int width = frame.getWidth();
        int height = frame.getHeight();
        frame.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        frame.layout(0, 0, width, height);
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
