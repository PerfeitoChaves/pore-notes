package app.pore.notes;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Shader;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/** The line of the month's balance: what was, and what is expected. */
public class PoreBalanceWidgetProvider extends PoreWidgetProvider {
    @Override
    RemoteViews draw(PoreWidgets.Scene scene, int width, int height) {
        RemoteViews rv = scene.views(R.layout.widget_pore_balance);
        rv.setOnClickPendingIntent(android.R.id.background, PoreWidgets.open(scene.ctx, "finances"));
        scene.eye(rv);
        JSONObject balance = scene.day == null ? null : scene.day.optJSONObject("balance");
        String note = scene.missing();
        if (note == null && balance == null) {
            note = scene.ctx.getString("locked".equals(scene.finances()) ? R.string.widget_finances_locked : R.string.widget_balance_empty);
        }
        scene.note(rv, note, R.id.widget_total, R.id.widget_eye, R.id.widget_line, R.id.widget_end);
        JSONArray points = balance == null ? null : balance.optJSONArray("points");
        if (points == null || points.length() < 2) return rv;

        rv.setTextViewText(R.id.widget_total, scene.money(balance.optString("amount")));
        boolean low = height < 120 * scene.fontScale;
        scene.text(rv, R.id.widget_end, low ? ""
            : "Previsto para o fim de " + balance.optString("month") + ": " + scene.money(balance.optString("end")));
        // No need for more points than this, and a small picture reaches the launcher faster.
        float unit = Math.min(2.5f, scene.ctx.getResources().getDisplayMetrics().density);
        int room = Math.max(36, height - 28 - 28 - (low ? 0 : Math.round(6 + 15.5f * scene.fontScale)));
        rv.setImageViewBitmap(R.id.widget_line, line(points, balance.optInt("today"), Math.round((width - 32) * unit), Math.round(room * unit), unit));
        return rv;
    }

    /** In one shade: the layout gives it the colour, light or dark. */
    static Bitmap line(JSONArray points, int today, int width, int height, float unit) {
        int count = points.length();
        float[] x = new float[count];
        float[] y = new float[count];
        float edge = 6 * unit;
        for (int i = 0; i < count; i++) {
            x[i] = edge + i * (width - 2 * edge) / (count - 1);
            y[i] = edge + (1000 - points.optInt(i)) / 1000f * (height - 3 * edge);
        }
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ALPHA_8);
        Canvas canvas = new Canvas(bitmap);

        Paint area = new Paint(Paint.ANTI_ALIAS_FLAG);
        area.setShader(new LinearGradient(0, edge, 0, height, 0x48000000, 0x00000000, Shader.TileMode.CLAMP));
        Path under = curve(x, y, 0, count - 1);
        under.lineTo(x[count - 1], height);
        under.lineTo(x[0], height);
        under.close();
        canvas.drawPath(under, area);

        Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG);
        pen.setStyle(Paint.Style.STROKE);
        pen.setStrokeCap(Paint.Cap.ROUND);
        pen.setStrokeWidth(unit);
        pen.setAlpha(110);
        pen.setPathEffect(new DashPathEffect(new float[] { 3 * unit, 4 * unit }, 0));
        canvas.drawLine(x[today], 0, x[today], height, pen);

        pen.setAlpha(255);
        pen.setStrokeWidth(2 * unit);
        pen.setPathEffect(null);
        canvas.drawPath(curve(x, y, 0, today), pen);
        pen.setPathEffect(new DashPathEffect(new float[] { 3 * unit, 5 * unit }, 0));
        canvas.drawPath(curve(x, y, today, count - 1), pen);

        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
        canvas.drawCircle(x[today], y[today], 6 * unit, dot);
        dot.setXfermode(null);
        canvas.drawCircle(x[today], y[today], 4 * unit, dot);
        return bitmap;
    }

    /** Goes through every day without ever passing above or below two neighbours, as no such balance existed. */
    private static Path curve(float[] x, float[] y, int from, int to) {
        float[] lean = new float[x.length];
        for (int i = 1; i < x.length - 1; i++) {
            float before = (y[i] - y[i - 1]) / (x[i] - x[i - 1]);
            float after = (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
            lean[i] = before * after <= 0 ? 0 : 2 * before * after / (before + after);
        }
        Path path = new Path();
        path.moveTo(x[from], y[from]);
        for (int i = from; i < to; i++) {
            float third = (x[i + 1] - x[i]) / 3;
            path.cubicTo(x[i] + third, y[i] + lean[i] * third, x[i + 1] - third, y[i + 1] - lean[i + 1] * third, x[i + 1], y[i + 1]);
        }
        return path;
    }
}
