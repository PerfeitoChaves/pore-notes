package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Application;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** What Android draws around the page takes the page's colour, on old phones and new ones. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 24, 36 }, application = Application.class)
public class PoreFrameTest {
    private static final int NIGHT = Color.parseColor("#19111c");
    private static final int PAPER = Color.parseColor("#f5efe2");

    private final Window window = Robolectric.buildActivity(Activity.class).setup().get().getWindow();

    private WindowInsetsControllerCompat bars() {
        return WindowCompat.getInsetsController(window, window.getDecorView());
    }

    private int around() {
        return ((ColorDrawable) window.getDecorView().getBackground()).getColor();
    }

    @Test
    public void takesTheColourOfThePage() {
        PoreNativePlugin.paintFrame(window, NIGHT, true);
        assertEquals(NIGHT, around());
        PoreNativePlugin.paintFrame(window, PAPER, false);
        assertEquals(PAPER, around());
        // Before Android 15 the clock has a strip of its own; after it, the app is behind the clock.
        if (Build.VERSION.SDK_INT < 35) assertEquals(PAPER, window.getStatusBarColor());
    }

    @Test
    public void theClockShowsOnIt() {
        PoreNativePlugin.paintFrame(window, NIGHT, true);
        assertFalse(bars().isAppearanceLightStatusBars());
        assertFalse(bars().isAppearanceLightNavigationBars());
        PoreNativePlugin.paintFrame(window, PAPER, false);
        assertTrue(bars().isAppearanceLightStatusBars());
        // Android 7 only has white buttons, so they stay on the black it gives them.
        assertEquals(Build.VERSION.SDK_INT >= 26, bars().isAppearanceLightNavigationBars());
        if (Build.VERSION.SDK_INT < 26) assertFalse(PAPER == window.getNavigationBarColor());
    }
}
