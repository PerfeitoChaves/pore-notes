package app.pore.notes;

/** An expense in a few touches: the categories most used, and what was spent today. */
public class PoreExpenseWidgetProvider extends PoreMoneyWidgetProvider {
    public PoreExpenseWidgetProvider() {
        super(PoreMoneyFlow.EXPENSE);
    }
}
