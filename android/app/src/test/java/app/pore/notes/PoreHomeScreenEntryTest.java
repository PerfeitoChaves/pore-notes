package app.pore.notes;

import static org.junit.Assert.assertEquals;

import android.app.Application;
import android.content.Context;

import androidx.appcompat.app.AppCompatActivity;

import com.getcapacitor.JSObject;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowLooper;

import java.util.ArrayList;
import java.util.List;

/** The window of the quick expense opens over the app, which never leaves the screen: it has to be told. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 24, 36 }, application = Application.class)
public class PoreHomeScreenEntryTest {
    private final Context ctx = RuntimeEnvironment.getApplication();

    private final class Plugin extends PoreNativePlugin {
        final List<String> told = new ArrayList<>();

        @Override
        public Context getContext() {
            return ctx;
        }

        @Override
        public AppCompatActivity getActivity() {
            return null;
        }

        @Override
        protected void notifyListeners(String event, JSObject data) {
            told.add(event);
        }

        List<String> told() {
            ShadowLooper.idleMainLooper();
            return told;
        }
    }

    @Test
    public void theAppHearsOfWhatIsDoneWhileItIsOpen() {
        Plugin app = new Plugin();
        app.load();
        PoreWidgetStore.enter(ctx, PoreMoneyFlow.EXPENSE, 2590, "", "alimentacao", null, "2027-01-14");
        assertEquals(List.of("homeScreenEntry"), app.told());
        PoreWidgetStore.tick(ctx, "a tick", true);
        assertEquals(2, app.told().size());
        PoreWidgetStore.enter(ctx, PoreMoneyFlow.INCOME, 50000, "", "freelance", null, "2027-01-14");
        assertEquals(3, app.told().size());
    }

    @Test
    public void whatIsNoEntryIsNotTold() {
        Plugin app = new Plugin();
        app.load();
        PoreWidgetStore.showMoney(ctx, true);
        assertEquals(List.of(), app.told());
    }

    @Test
    public void anAppThatEndedHearsNothing() {
        Plugin app = new Plugin();
        app.load();
        app.handleOnDestroy();
        PoreWidgetStore.enter(ctx, PoreMoneyFlow.EXPENSE, 2590, "", "alimentacao", null, "2027-01-14");
        assertEquals(List.of(), app.told());
    }
}
