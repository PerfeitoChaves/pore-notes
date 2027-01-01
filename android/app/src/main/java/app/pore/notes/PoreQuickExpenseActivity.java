package app.pore.notes;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import org.json.JSONObject;

/** A few lines over the home screen that take down an expense. The app puts it in Finanças when it opens. */
public class PoreQuickExpenseActivity extends Activity {
    private static final String CATEGORY = "category";
    private static final int MOST_DIGITS = 9;

    private String currency = "BRL";
    private long cents = 0;
    private EditText amount;
    private EditText name;
    private View save;
    private LinearLayout categories;
    private LinearLayout accounts;

    static PendingIntent open(Context ctx, String category) {
        Intent intent = new Intent(ctx, PoreQuickExpenseActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
            .putExtra(CATEGORY, category);
        return PendingIntent.getActivity(ctx, category.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        JSONObject packet = PoreWidgetStore.packet(this);
        JSONObject expense = packet == null ? null : packet.optJSONObject("expense");
        if (expense == null) {
            finish();
            return;
        }
        currency = expense.optString("currency", currency);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_quick_expense);
        View outside = findViewById(R.id.expense_outside);
        outside.setOnClickListener((v) -> finish());
        ViewCompat.setOnApplyWindowInsetsListener(outside, (v, insets) -> {
            // Above the keyboard, and above the buttons of the phone when it closes.
            Insets edges = insets.getInsets(WindowInsetsCompat.Type.ime() | WindowInsetsCompat.Type.systemBars());
            v.setPadding(edges.left, edges.top, edges.right, edges.bottom);
            return insets;
        });
        findViewById(R.id.expense_panel).setOnClickListener((v) -> { });

        amount = findViewById(R.id.expense_amount);
        name = findViewById(R.id.expense_name);
        save = findViewById(R.id.expense_save);
        categories = findViewById(R.id.expense_categories);
        accounts = findViewById(R.id.expense_accounts);

        String chosen = saved != null ? saved.getString(CATEGORY) : getIntent().getStringExtra(CATEGORY);
        for (JSONObject c : PoreWidgets.objects(expense, "categories")) chip(categories, c.optString("id"), c.optString("label"), chosen);
        String last = saved != null ? saved.getString("account") : PoreWidgetStore.lastAccount(this);
        for (JSONObject a : PoreWidgets.objects(expense, "accounts")) chip(accounts, a.optString("id"), a.optString("name"), last);
        findViewById(R.id.expense_accounts_row).setVisibility(accounts.getChildCount() > 0 ? View.VISIBLE : View.GONE);

        amount.addTextChangedListener(new Cents());
        show(saved != null ? saved.getLong("cents") : 0);
        name.setOnEditorActionListener((v, action, event) -> action == EditorInfo.IME_ACTION_DONE && save());
        save.setOnClickListener((v) -> save());
        findViewById(R.id.expense_cancel).setOnClickListener((v) -> finish());
        amount.requestFocus();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (amount == null) return;
        state.putLong("cents", cents);
        state.putString(CATEGORY, chosen(categories));
        state.putString("account", chosen(accounts));
    }

    /** One of a row in which at most one is chosen. Touched again, it lets go. */
    private void chip(LinearLayout row, String id, String label, String chosen) {
        TextView chip = (TextView) getLayoutInflater().inflate(R.layout.quick_expense_chip, row, false);
        chip.setText(label);
        chip.setTag(id);
        chip.setSelected(id.equals(chosen));
        chip.setOnClickListener((v) -> {
            boolean choose = !v.isSelected();
            for (int i = 0; i < row.getChildCount(); i++) row.getChildAt(i).setSelected(false);
            v.setSelected(choose);
        });
        row.addView(chip);
    }

    private static String chosen(ViewGroup row) {
        for (int i = 0; i < row.getChildCount(); i++) {
            if (row.getChildAt(i).isSelected()) return (String) row.getChildAt(i).getTag();
        }
        return null;
    }

    private void show(long value) {
        cents = value;
        String text = PoreWidgets.money(value, currency);
        amount.setText(text);
        amount.setSelection(text.length());
        save.setEnabled(value > 0);
    }

    private boolean save() {
        if (cents <= 0) return false;
        String category = chosen(categories);
        PoreWidgetStore.spend(this, cents, name.getText().toString().trim(), category == null ? "outros" : category, chosen(accounts), PoreWidgets.today());
        PoreWidgets.refreshAll(this);
        Toast.makeText(getApplicationContext(), getString(R.string.expense_saved, PoreWidgets.money(cents, currency)), Toast.LENGTH_LONG).show();
        finish();
        return true;
    }

    /** As on a card machine: digits come in from the right, and the comma stays where it is. */
    private final class Cents implements TextWatcher {
        private boolean writing;

        @Override
        public void beforeTextChanged(CharSequence text, int start, int count, int after) {}

        @Override
        public void onTextChanged(CharSequence text, int start, int before, int count) {}

        @Override
        public void afterTextChanged(Editable text) {
            if (writing) return;
            String digits = text.toString().replaceAll("\\D", "");
            writing = true;
            show(digits.isEmpty() ? 0 : Long.parseLong(digits.length() > MOST_DIGITS ? digits.substring(0, MOST_DIGITS) : digits));
            writing = false;
        }
    }
}
