package app.pore.notes;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.os.Build;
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

/** A few lines over the home screen that take down an expense, or an income. The app puts it in Finanças when it opens. */
public class PoreQuickExpenseActivity extends Activity {
    private static final String FLOW = "flow";
    private static final String CATEGORY = "category";
    private static final int MOST_DIGITS = 9;

    private PoreMoneyFlow flow;
    private PoreWidgetLook look;
    private String currency = "BRL";
    private long cents = 0;
    private EditText amount;
    private EditText name;
    private View save;
    private LinearLayout categories;
    private LinearLayout accounts;

    static PendingIntent open(Context ctx, PoreMoneyFlow flow, String category) {
        Intent intent = new Intent(ctx, PoreQuickExpenseActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
            .putExtra(FLOW, flow.key)
            .putExtra(CATEGORY, category);
        // Android tells two of them apart by this number, and not by what they carry.
        return PendingIntent.getActivity(ctx, (flow.key + "/" + category).hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        flow = PoreMoneyFlow.of(getIntent().getStringExtra(FLOW));
        setTitle(flow.title);
        JSONObject packet = PoreWidgetStore.packet(this);
        JSONObject expense = packet == null ? null : packet.optJSONObject("expense");
        JSONObject known = packet == null ? null : packet.optJSONObject(flow.key);
        if (expense == null || known == null) {
            finish();
            return;
        }
        look = new PoreWidgetLook(this, packet);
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
        TextView label = findViewById(R.id.expense_amount_label);
        label.setText(flow.amount);
        name.setHint(flow.name);

        String chosen = saved != null ? saved.getString(CATEGORY) : getIntent().getStringExtra(CATEGORY);
        for (JSONObject c : PoreWidgets.objects(known, "categories")) chip(categories, c.optString("id"), c.optString("label"), chosen);
        String last = saved != null ? saved.getString("account") : PoreWidgetStore.lastAccount(this, flow);
        for (JSONObject a : PoreWidgets.objects(known, "accounts")) chip(accounts, a.optString("id"), a.optString("name"), last);
        findViewById(R.id.expense_accounts_row).setVisibility(accounts.getChildCount() > 0 ? View.VISIBLE : View.GONE);

        amount.addTextChangedListener(new Cents());
        show(saved != null ? saved.getLong("cents") : 0);
        name.setOnEditorActionListener((v, action, event) -> action == EditorInfo.IME_ACTION_DONE && save());
        save.setOnClickListener((v) -> save());
        findViewById(R.id.expense_cancel).setOnClickListener((v) -> finish());
        if (look.isOfTheApp()) paint(label);
        amount.requestFocus();
    }

    /** The layouts have the colours of the widgets. These are the ones of the app. */
    private void paint(TextView label) {
        findViewById(R.id.expense_panel).setBackgroundTintList(ColorStateList.valueOf(colour(R.color.widget_canvas)));
        label.setTextColor(colour(R.color.widget_muted));
        for (EditText field : new EditText[] { amount, name }) {
            field.setTextColor(colour(R.color.widget_ink));
            field.setHintTextColor(colour(R.color.widget_muted));
            field.setHighlightColor(colour(R.color.widget_accent) & 0x00FFFFFF | 0x55000000);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && field.getTextCursorDrawable() != null) {
                field.getTextCursorDrawable().setTint(colour(R.color.widget_accent));
            }
        }
        name.setBackgroundTintList(ColorStateList.valueOf(colour(R.color.widget_chip)));
        TextView cancel = findViewById(R.id.expense_cancel);
        cancel.setTextColor(colour(R.color.widget_ink));
        cancel.setBackgroundTintList(ColorStateList.valueOf(colour(R.color.widget_chip)));
        paint((TextView) save, android.R.attr.state_enabled, R.color.widget_muted);
        for (LinearLayout row : new LinearLayout[] { categories, accounts }) {
            for (int i = 0; i < row.getChildCount(); i++) paint((TextView) row.getChildAt(i), android.R.attr.state_selected, R.color.widget_ink);
        }
    }

    /** What stands out in one of its states, and in the others is a chip with text in that colour. */
    private void paint(TextView button, int state, int text) {
        int[][] states = { { state }, {} };
        button.setTextColor(new ColorStateList(states, new int[] { colour(R.color.widget_on_solid), colour(text) }));
        button.setBackgroundTintList(new ColorStateList(states, new int[] { colour(R.color.widget_solid), colour(R.color.widget_chip) }));
    }

    private int colour(int colour) {
        return look.colour(colour, PoreWidgetLook.isDark(getResources().getConfiguration()));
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
        PoreWidgetStore.enter(this, flow, cents, name.getText().toString().trim(), category == null ? flow.unsaid : category, chosen(accounts), PoreWidgets.today());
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
