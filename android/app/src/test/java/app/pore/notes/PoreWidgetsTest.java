package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;

import java.io.File;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** The widgets, on the oldest Android that has them and on the newest. */
@RunWith(RobolectricTestRunner.class)
// The app's own code is included in what reads the made-up clock.
@Config(sdk = { 24, 36 }, application = Application.class, instrumentedPackages = "app.pore.notes")
public class PoreWidgetsTest {
    private PretendHome home;

    @Before
    public void turnOn() throws Exception {
        home = new PretendHome();
    }

    private JSONArray inbox() {
        return PoreWidgetStore.inbox(home.ctx);
    }

    @Test
    public void myDayIsTodayAndCanBeTicked() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreMyDayWidgetProvider.class, 340, 300);
        assertEquals(Arrays.asList("Quinta, 14 de janeiro", "Meu Dia", "4 por fazer", "Dentista", "09:00", "Ligar para o buffet", "15:30",
            "Treino", "Rotina", "Pagar o aluguel", "Fazer agora", "Ler dez páginas", "Rotina"), home.read(id));

        home.touch(id, "Marcar: Treino");
        assertTrue(home.described(id).contains("Desmarcar: Treino"));
        assertTrue(home.read(id).contains("3 por fazer"));
        assertTrue("it stays where it was, to be undone", home.read(id).indexOf("Treino") < home.read(id).indexOf("Pagar o aluguel"));
        assertEquals(1, inbox().length());
        JSONObject entry = inbox().getJSONObject(0);
        assertEquals("[\"habit\",\"rotina\",\"h1\",\"2027-01-14\"]", entry.getString("tick"));
        assertTrue(entry.getBoolean("done"));

        home.touch(id, "Desmarcar: Treino");
        assertTrue(home.described(id).contains("Marcar: Treino"));
        assertFalse(inbox().getJSONObject(1).getBoolean("done"));
    }

    @Test
    public void whatTheAppAlreadyHasLeavesAndTheRestWaits() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreMyDayWidgetProvider.class, 340, 300);
        home.touch(id, "Marcar: Treino");
        home.touch(id, "Marcar: Dentista");
        home.with(PretendHome.sample(), inbox().getJSONObject(0).getString("id"));
        assertEquals(1, inbox().length());
        assertTrue(home.described(id).contains("Marcar: Treino"));
        assertTrue(home.described(id).contains("Desmarcar: Dentista"));
    }

    @Test
    public void theDayTurnsWithTheAppClosed() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreMyDayWidgetProvider.class, 340, 300);
        home.midnight();
        assertEquals("Sexta, 15 de janeiro", home.read(id).get(0));
        assertTrue(home.read(id).contains("Entregar o relatório"));
        home.midnight();
        assertEquals("Sábado, 16 de janeiro", home.read(id).get(0));
    }

    @Test
    public void saysWhenItHasNothingToShow() throws Exception {
        int id = home.place(PoreMyDayWidgetProvider.class, 340, 200);
        assertEquals(Arrays.asList("Meu Dia", "Abra o pore. uma vez para ligar este widget."), home.read(id));
        home.with(PretendHome.sample());
        PretendHome.goTo("2027-03-01 09:00");
        PoreWidgets.refreshAll(home.ctx);
        assertEquals(Arrays.asList("Meu Dia", "Abra o pore. para atualizar: faz duas semanas que ele não abre."), home.read(id));
    }

    @Test
    public void withLittleHeightItSaysHowManyAreLeft() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreMyDayWidgetProvider.class, 340, 160);
        List<String> seen = home.read(id);
        assertTrue(seen.contains("4 por fazer"));
        assertTrue(seen.contains("Ligar para o buffet"));
        assertFalse(seen.contains("Treino"));
        home.resize(id, 340, 100);
        assertEquals(Arrays.asList("Dentista", "09:00", "mais 4"), home.read(id));
        home.resize(id, 340, 300);
        assertTrue(home.read(id).contains("Treino"));
        for (String title : new String[] { "Dentista", "Ligar para o buffet", "Treino", "Pagar o aluguel" }) home.touch(id, "Marcar: " + title);
        assertTrue(home.read(id).contains("tudo feito"));
    }

    @Test
    public void sumsAreHiddenUntilAskedFor() throws Exception {
        home.with(PretendHome.sample());
        int[] all = {
            home.place(PoreBillsWidgetProvider.class, 340, 200), home.place(PoreBalanceWidgetProvider.class, 340, 180),
            home.place(PoreExpenseWidgetProvider.class, 340, 190), home.place(PoreSubscriptionsWidgetProvider.class, 340, 380),
        };
        for (int id : all) {
            String seen = home.read(id) + " " + home.described(id);
            assertTrue(seen, seen.contains("R$ ••••"));
            assertFalse(seen, seen.matches("(?s).*\\d,\\d\\d.*"));
        }
        // One eye opens all of them.
        home.touch(all[0], "Mostrar valores");
        assertTrue(home.read(all[0]).contains("R$ 323,70"));
        assertTrue(home.read(all[1]).contains("R$ 1.842,00"));
        assertTrue(home.read(all[2]).contains("Hoje: R$ 32,90"));
        assertTrue(home.read(all[3]).contains("R$ 144,60"));
        home.touch(all[3], "Esconder valores");
        assertTrue(home.read(all[1]).contains("R$ ••••"));
        assertEquals("R$ •••• + US$ ••••", PoreWidgets.hide("-R$ 1.842,00 + US$ 5,00"));
    }

    @Test
    public void countsDownToTheEvent() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreEventWidgetProvider.class, 160, 190);
        assertEquals(Arrays.asList("Casamento", "156", "dias", "14% pronto"), home.read(id));
        home.midnight();
        assertEquals("155", home.read(id).get(1));
        JSONObject alone = PretendHome.sample();
        for (int i = 0; i < alone.getJSONArray("days").length(); i++) alone.getJSONArray("days").getJSONObject(i).remove("event");
        home.with(alone);
        assertEquals(Collections.singletonList("Nenhum evento pela frente."), home.read(id));
    }

    @Test
    public void financesWithAPinSaysWhyItIsNotThere() throws Exception {
        JSONObject locked = PretendHome.sample();
        locked.getJSONObject("expense").put("state", "locked");
        for (int i = 0; i < locked.getJSONArray("days").length(); i++) {
            JSONObject day = locked.getJSONArray("days").getJSONObject(i);
            day.remove("balance");
            day.getJSONObject("bills").put("rows", new JSONArray());
        }
        home.with(locked);
        String why = "A página de Finanças tem PIN. Por isso ela não aparece na tela inicial.";
        assertTrue(home.read(home.place(PoreBillsWidgetProvider.class, 340, 200)).contains(why));
        assertTrue(home.read(home.place(PoreBalanceWidgetProvider.class, 340, 200)).contains(why));
        assertTrue(home.read(home.place(PoreSubscriptionsWidgetProvider.class, 340, 380)).contains(why));
    }

    @Test
    public void leafsThroughTheMonthsOfSubscriptions() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreSubscriptionsWidgetProvider.class, 340, 380);
        List<String> seen = home.read(id);
        assertEquals("Janeiro", seen.get(0));
        assertTrue(seen.containsAll(Arrays.asList("31", "Spotify", "dia 16", "Jogos", "dia 25")));
        assertFalse("charged already", seen.contains("Netflix"));
        assertFalse("there is no month before this one", home.described(id).contains("Mês anterior"));

        home.touch(id, "Dia 7, Netflix");
        assertTrue(home.read(id).contains("dia 7"));
        assertFalse(home.read(id).contains("Jogos"));
        home.touch(id, "Dia 7, Netflix");
        assertTrue(home.read(id).contains("Jogos"));

        home.touch(id, "Próximo mês");
        assertEquals("Fevereiro", home.read(id).get(0));
        assertTrue(home.read(id).contains("Domínio"));
        assertFalse(home.read(id).contains("29"));
        home.touch(id, "Mês anterior");
        assertEquals("Janeiro", home.read(id).get(0));
        for (int i = 0; i < 5; i++) home.touch(id, "Próximo mês");
        assertEquals("Junho", home.read(id).get(0));
        assertFalse(home.described(id).contains("Próximo mês"));
        home.midnight();
        assertEquals("Janeiro", home.read(id).get(0));
    }

    @Test
    public void theCalendarHasTheIconsOfTheApp() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreSubscriptionsWidgetProvider.class, 340, 380);
        assertEquals("until the app draws them, a mark", 0, home.pictures(id, R.id.day_icon));
        PoreWidgetStore.saveIcons(home.ctx, PretendHome.icons());
        PoreWidgets.refreshAll(home.ctx);
        // The days 7, 16 (two of them) and 25; below, the three still to come.
        assertEquals(3, home.pictures(id, R.id.day_icon));
        assertEquals(3, home.pictures(id, R.id.row_icon));
        assertTrue(home.read(id).containsAll(Arrays.asList("7", "16", "+1", "25")));
        home.touch(id, "Dia 16, Spotify, iCloud");
        assertEquals(2, home.pictures(id, R.id.row_icon));
        home.resize(id, 250, 230);
        assertEquals(3, home.pictures(id, R.id.day_icon));
    }

    @Test
    public void theIconOfACancelledSubscriptionLeavesThePhone() throws Exception {
        home.with(PretendHome.sample());
        PoreWidgetStore.saveIcons(home.ctx, PretendHome.icons());
        File folder = new File(home.ctx.getNoBackupFilesDir(), "widget-icons");
        assertEquals(5, folder.list().length);
        JSONObject fewer = PretendHome.sample();
        for (int i = 0; i < fewer.getJSONArray("months").length(); i++) {
            JSONArray rows = fewer.getJSONArray("months").getJSONObject(i).getJSONArray("rows");
            for (int j = rows.length() - 1; j >= 0; j--) if ("Netflix".equals(rows.getJSONObject(j).getString("name"))) rows.remove(j);
        }
        home.with(fewer);
        assertEquals(4, folder.list().length);
    }

    @Test
    public void takesDownAnExpenseWithoutOpeningTheApp() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreExpenseWidgetProvider.class, 340, 190);
        assertTrue(home.read(id).containsAll(Arrays.asList("Gasto rápido", "Alimentação", "Transporte", "Lazer")));
        home.touch(id, "Gasto em Transporte");
        Intent opened = shadowOf((Application) home.ctx).getNextStartedActivity();
        assertEquals(PoreQuickExpenseActivity.class.getName(), opened.getComponent().getClassName());

        ActivityController<PoreQuickExpenseActivity> window = Robolectric.buildActivity(PoreQuickExpenseActivity.class, opened).setup();
        PoreQuickExpenseActivity activity = window.get();
        View save = activity.findViewById(R.id.expense_save);
        assertFalse("nothing to save yet", save.isEnabled());
        EditText amount = activity.findViewById(R.id.expense_amount);
        // As the keyboard does it: a digit at a time, after what is there.
        for (String digit : new String[] { "2", "5", "9", "0" }) amount.append(digit);
        assertEquals("R$ 25,90", amount.getText().toString().replace('\u00a0', ' '));
        ((EditText) activity.findViewById(R.id.expense_name)).setText(" Metrô ");
        chip(activity, R.id.expense_accounts, "Nubank").performClick();
        assertTrue(chip(activity, R.id.expense_categories, "Transporte").isSelected());

        // Turned on its side, the phone draws the window again with what was written.
        window.recreate();
        activity = window.get();
        assertTrue(chip(activity, R.id.expense_accounts, "Nubank").isSelected());
        activity.findViewById(R.id.expense_save).performClick();
        assertTrue(activity.isFinishing());

        JSONObject entry = inbox().getJSONObject(0);
        assertEquals("expense", entry.getString("kind"));
        assertEquals(2590, entry.getInt("cents"));
        assertEquals("Metrô", entry.getString("name"));
        assertEquals("transporte", entry.getString("category"));
        assertEquals("nu", entry.getString("accountId"));
        assertEquals("financas", entry.getString("noteId"));
        assertEquals(PretendHome.TODAY, entry.getString("date"));
        assertTrue(entry.getString("id").matches("wgt_[0-9a-f]{32}"));
        PoreWidgetStore.showMoney(home.ctx, true);
        PoreWidgets.refreshAll(home.ctx);
        assertTrue(home.read(id).toString(), home.read(id).containsAll(Arrays.asList("Hoje: R$ 58,80", "1 gasto entra em Finanças quando o app abrir")));
    }

    @Test
    public void theExpenseWindowKeepsTheSumWithinReason() throws Exception {
        home.with(PretendHome.sample());
        PoreQuickExpenseActivity activity = Robolectric.buildActivity(PoreQuickExpenseActivity.class,
            new Intent(home.ctx, PoreQuickExpenseActivity.class).putExtra("category", "")).setup().get();
        EditText amount = activity.findViewById(R.id.expense_amount);
        amount.setText("99999999999999999999");
        assertEquals("R$ 9.999.999,99", amount.getText().toString().replace('\u00a0', ' '));
        amount.setText("");
        assertEquals("R$ 0,00", amount.getText().toString().replace('\u00a0', ' '));
        activity.findViewById(R.id.expense_save).performClick();
        assertEquals(0, inbox().length());
        activity.findViewById(R.id.expense_outside).performClick();
        assertTrue(activity.isFinishing());
        assertNull(PoreWidgetStore.lastAccount(home.ctx));
    }

    @Test
    public void theTouchesOpenTheAppWhereTheyShould() throws Exception {
        home.with(PretendHome.sample());
        Object[][] places = {
            { PoreMyDayWidgetProvider.class, "my_day" }, { PoreEventWidgetProvider.class, "events" }, { PoreBillsWidgetProvider.class, "finances" },
            { PoreBalanceWidgetProvider.class, "finances" }, { PoreSubscriptionsWidgetProvider.class, "subscriptions" },
        };
        for (Object[] place : places) {
            @SuppressWarnings("unchecked")
            Class<? extends PoreWidgetProvider> kind = (Class<? extends PoreWidgetProvider>) place[0];
            home.look(home.place(kind, 340, 380)).findViewById(android.R.id.background).performClick();
            Intent opened = shadowOf((Application) home.ctx).getNextStartedActivity();
            assertEquals(MainActivity.class.getName(), opened.getComponent().getClassName());
            assertEquals(place[1], opened.getStringExtra("pore_shortcut_target"));
        }
    }

    @Test
    public void aBootOrAnotherTimeZoneDrawsThemAgain() throws Exception {
        home.with(PretendHome.sample());
        int id = home.place(PoreMyDayWidgetProvider.class, 340, 300);
        PretendHome.goTo("2027-01-15 08:00");
        new PoreBootReceiver().onReceive(home.ctx, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
        assertEquals("Sexta, 15 de janeiro", home.read(id).get(0));
    }

    private static View chip(PoreQuickExpenseActivity activity, int row, String label) {
        ViewGroup chips = activity.findViewById(row);
        for (int i = 0; i < chips.getChildCount(); i++) {
            if (label.contentEquals(((TextView) chips.getChildAt(i)).getText())) return chips.getChildAt(i);
        }
        throw new AssertionError("No " + label);
    }
}
