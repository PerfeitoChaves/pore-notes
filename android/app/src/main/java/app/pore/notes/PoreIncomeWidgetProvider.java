package app.pore.notes;

/** An income in a few touches: where it came from, and how much came in this month. */
public class PoreIncomeWidgetProvider extends PoreMoneyWidgetProvider {
    public PoreIncomeWidgetProvider() {
        super(PoreMoneyFlow.INCOME);
    }
}
