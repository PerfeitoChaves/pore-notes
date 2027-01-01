package app.pore.notes;

/** Money that goes out and money that comes in: what the widget and the window of each one say. */
enum PoreMoneyFlow {
    EXPENSE("expense", "outros", R.string.widget_expense_title, R.string.widget_expense_sum, R.string.widget_expense_new, R.string.widget_expense_tile,
        R.string.widget_expense_other, R.plurals.widget_expense_waiting, R.plurals.widget_expense_waiting_locked, R.string.expense_amount, R.string.expense_name),
    INCOME("income", "reembolso", R.string.widget_income_title, R.string.widget_income_sum, R.string.widget_income_new, R.string.widget_income_tile,
        R.string.widget_income_other, R.plurals.widget_income_waiting, R.plurals.widget_income_waiting_locked, R.string.income_amount, R.string.income_name);

    /** What the app calls it (src/lib/homeWidgets.ts). */
    final String key;
    /** The category of one that was given none. */
    final String unsaid;
    final int title;
    final int sum;
    final int add;
    final int tile;
    final int other;
    final int waiting;
    final int waitingLocked;
    final int amount;
    final int name;

    PoreMoneyFlow(String key, String unsaid, int title, int sum, int add, int tile, int other, int waiting, int waitingLocked, int amount, int name) {
        this.key = key;
        this.unsaid = unsaid;
        this.title = title;
        this.sum = sum;
        this.add = add;
        this.tile = tile;
        this.other = other;
        this.waiting = waiting;
        this.waitingLocked = waitingLocked;
        this.amount = amount;
        this.name = name;
    }

    static PoreMoneyFlow of(String key) {
        return INCOME.key.equals(key) ? INCOME : EXPENSE;
    }

    /** An expense counts on its day, and an income in its month. */
    boolean counts(String date, String today) {
        return this == INCOME ? date.startsWith(today.substring(0, 7)) : date.equals(today);
    }
}
