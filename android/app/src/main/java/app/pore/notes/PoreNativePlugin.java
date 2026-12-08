package app.pore.notes;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(
    name = "PoreNative",
    permissions = {
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO, Manifest.permission.MODIFY_AUDIO_SETTINGS },
            alias = "microphone"
        ),
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        )
    }
)
public class PoreNativePlugin extends Plugin {
    private static final String ACTION_SHORTCUT = "app.pore.notes.SHORTCUT";
    private static final String EXTRA_SHORTCUT_TARGET = "pore_shortcut_target";
    private static final String EXTRA_CONSUMED_FLAG = "pore_intent_consumed";

    private static final String BIO_PREFS = "pore_biometric_vault_v1";
    private static final String SCHED_PREFS = "pore_scheduled_reminders_v1";
    private static final String SCHED_CODES_KEY = "codes";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String MASTER_KEY_ALIAS = "pore_biometric_master_v1";
    private static final int MAX_SHARED_IMAGES = 6;
    private static final int MAX_IMAGE_BYTES = 12 * 1024 * 1024;
    private static final int MAX_SCHEDULED_ALARMS = 48;

    private final List<JSObject> pendingInbound = new ArrayList<>();
    private boolean jsReadyForInbound = false;

    @Override
    public void load() {
        super.load();
        PoreReminderReceiver.ensureChannel(getContext());
        AppCompatActivity activity = getActivity();
        if (activity != null && activity.getIntent() != null) {
            consumeInboundIntent(activity.getIntent());
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null) {
            consumeInboundIntent(intent);
        }
    }

    private synchronized void enqueueOrEmit(JSObject payload) {
        if (jsReadyForInbound && hasListeners("inboundAction")) {
            notifyListeners("inboundAction", payload);
        } else {
            pendingInbound.add(payload);
        }
    }

    @SuppressWarnings("deprecation")
    private void consumeInboundIntent(Intent intent) {
        if (intent == null) return;
        if (intent.getBooleanExtra(EXTRA_CONSUMED_FLAG, false)) return;

        String action = intent.getAction();
        String shortcutTarget = intent.getStringExtra(EXTRA_SHORTCUT_TARGET);

        if (ACTION_SHORTCUT.equals(action) || (shortcutTarget != null && !shortcutTarget.isEmpty())) {
            intent.putExtra(EXTRA_CONSUMED_FLAG, true);
            JSObject obj = new JSObject();
            obj.put("kind", "shortcut");
            obj.put("target", shortcutTarget != null ? shortcutTarget : "new_note");
            enqueueOrEmit(obj);
            return;
        }

        if (PoreReminderReceiver.ACTION_OPEN_REMINDER.equals(action)) {
            intent.putExtra(EXTRA_CONSUMED_FLAG, true);
            String noteId = intent.getStringExtra(PoreReminderReceiver.EXTRA_NOTE_ID);
            String itemId = intent.getStringExtra(PoreReminderReceiver.EXTRA_ITEM_ID);
            String date = intent.getStringExtra(PoreReminderReceiver.EXTRA_DATE);
            if (noteId != null && !noteId.isEmpty()) {
                JSObject obj = new JSObject();
                obj.put("kind", "reminder_open");
                obj.put("noteId", noteId);
                obj.put("itemId", itemId != null ? itemId : "");
                obj.put("date", date != null ? date : "");
                enqueueOrEmit(obj);
            }
            return;
        }

        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            intent.putExtra(EXTRA_CONSUMED_FLAG, true);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);

            Set<Uri> uris = new LinkedHashSet<>();
            ClipData clip = intent.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount() && uris.size() < MAX_SHARED_IMAGES; i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) uris.add(u);
                }
            }
            if (Intent.ACTION_SEND.equals(action)) {
                Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (single != null && uris.size() < MAX_SHARED_IMAGES) {
                    uris.add(single);
                }
            } else {
                ArrayList<Uri> multiple = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (multiple != null) {
                    for (Uri u : multiple) {
                        if (u != null && uris.size() < MAX_SHARED_IMAGES) {
                            uris.add(u);
                        }
                    }
                }
            }

            JSArray imagesArray = new JSArray();
            ContentResolver resolver = getContext().getContentResolver();
            for (Uri uri : uris) {
                JSObject img = readSharedImage(resolver, uri);
                if (img != null) {
                    imagesArray.put(img);
                }
            }

            boolean hasText = (sharedText != null && !sharedText.trim().isEmpty())
                || (subject != null && !subject.trim().isEmpty());
            if (!hasText && imagesArray.length() == 0) return;

            JSObject shareObj = new JSObject();
            shareObj.put("kind", "share");
            if (subject != null) shareObj.put("title", subject);
            if (sharedText != null) shareObj.put("text", sharedText);
            shareObj.put("images", imagesArray);
            enqueueOrEmit(shareObj);
        }
    }

    private JSObject readSharedImage(ContentResolver resolver, Uri uri) {
        try {
            String mime = resolver.getType(uri);
            if (mime == null || !mime.startsWith("image/")) {
                mime = "image/jpeg";
            }
            String displayName = "imagem-compartilhada.jpg";
            try (Cursor cursor = resolver.query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        String candidate = cursor.getString(idx);
                        if (candidate != null && !candidate.trim().isEmpty()) {
                            displayName = candidate.trim();
                        }
                    }
                }
            } catch (Exception ignored) {
            }

            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return null;
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[16 * 1024];
                int total = 0;
                int read;
                while ((read = is.read(buf)) != -1) {
                    total += read;
                    if (total > MAX_IMAGE_BYTES) {
                        return null;
                    }
                    bos.write(buf, 0, read);
                }
                byte[] bytes = bos.toByteArray();
                if (bytes.length == 0) return null;
                JSObject out = new JSObject();
                out.put("name", displayName);
                out.put("mimeType", mime);
                out.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                return out;
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    @PluginMethod
    public synchronized void drainInboundActions(PluginCall call) {
        jsReadyForInbound = true;
        JSArray arr = new JSArray();
        for (JSObject obj : pendingInbound) {
            arr.put(obj);
        }
        pendingInbound.clear();
        JSObject ret = new JSObject();
        ret.put("items", arr);
        call.resolve(ret);
    }

    /* ─────────────────────────── Audio & Notification Permissions ─────────────────────────── */

    @PluginMethod
    public void ensureAudioPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void showReminderNotification(PluginCall call) {
        String id = call.getString("id", "pore_rem");
        String title = call.getString("title", "Lembrete pore.");
        String body = call.getString("body", "");
        String noteId = call.getString("noteId", "");
        String itemId = call.getString("itemId", "");
        String date = call.getString("date", "");

        boolean ok = PoreReminderReceiver.postReminderNotification(
            getContext(),
            id,
            title,
            body,
            noteId,
            itemId,
            date
        );
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncScheduledReminders(PluginCall call) {
        Context ctx = getContext();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            JSObject ret = new JSObject();
            ret.put("scheduled", 0);
            call.resolve(ret);
            return;
        }

        SharedPreferences sp = ctx.getSharedPreferences(SCHED_PREFS, Context.MODE_PRIVATE);
        String prevCodesRaw = sp.getString(SCHED_CODES_KEY, "[]");
        try {
            JSONArray prevCodes = new JSONArray(prevCodesRaw);
            for (int i = 0; i < prevCodes.length(); i++) {
                int reqCode = prevCodes.optInt(i, 0);
                if (reqCode == 0) continue;
                Intent cancelIntent = new Intent(ctx, PoreReminderReceiver.class);
                cancelIntent.setAction(PoreReminderReceiver.ACTION_FIRE_REMINDER);
                PendingIntent pi = PendingIntent.getBroadcast(
                    ctx,
                    reqCode,
                    cancelIntent,
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
                );
                if (pi != null) {
                    am.cancel(pi);
                    pi.cancel();
                }
            }
        } catch (Exception ignored) {
        }

        JSArray reminders = call.getArray("reminders");
        JSONArray nextCodes = new JSONArray();
        int scheduledCount = 0;
        long now = System.currentTimeMillis();

        if (reminders != null) {
            try {
                List<JSONObject> list = reminders.toList();
                for (JSONObject item : list) {
                    if (scheduledCount >= MAX_SCHEDULED_ALARMS) break;
                    if (item == null) continue;
                    long triggerAt = item.optLong("triggerAtMs", 0L);
                    if (triggerAt <= now + 2_000L) continue;

                    String id = item.optString("id", "");
                    String title = item.optString("title", "Lembrete pore.");
                    String body = item.optString("body", "");
                    String noteId = item.optString("noteId", "");
                    String itemId = item.optString("itemId", "");
                    String date = item.optString("date", "");

                    int reqCode = ((id + "|" + triggerAt).hashCode() & 0x7fffffff);
                    if (reqCode == 0) reqCode = scheduledCount + 5000;

                    Intent alarmIntent = new Intent(ctx, PoreReminderReceiver.class);
                    alarmIntent.setAction(PoreReminderReceiver.ACTION_FIRE_REMINDER);
                    alarmIntent.putExtra(PoreReminderReceiver.EXTRA_REMINDER_ID, id);
                    alarmIntent.putExtra(PoreReminderReceiver.EXTRA_TITLE, title);
                    alarmIntent.putExtra(PoreReminderReceiver.EXTRA_BODY, body);
                    alarmIntent.putExtra(PoreReminderReceiver.EXTRA_NOTE_ID, noteId);
                    alarmIntent.putExtra(PoreReminderReceiver.EXTRA_ITEM_ID, itemId);
                    alarmIntent.putExtra(PoreReminderReceiver.EXTRA_DATE, date);

                    PendingIntent pi = PendingIntent.getBroadcast(
                        ctx,
                        reqCode,
                        alarmIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    );
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                    nextCodes.put(reqCode);
                    scheduledCount++;
                }
            } catch (Exception ignored) {
            }
        }

        sp.edit().putString(SCHED_CODES_KEY, nextCodes.toString()).apply();
        JSObject ret = new JSObject();
        ret.put("scheduled", scheduledCount);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateHomeWidgets(PluginCall call) {
        Context ctx = getContext();
        String dateLabel = call.getString("dateLabel", "Hoje");
        String badgeText = call.getString("badgeText", "Dia pronto");
        JSArray items = call.getArray("items");
        JSONArray cleanItems = new JSONArray();
        if (items != null) {
            try {
                List<Object> raw = items.toList();
                for (Object entry : raw) {
                    if (entry != null) {
                        String line = String.valueOf(entry).trim();
                        if (!line.isEmpty() && cleanItems.length() < 3) {
                            cleanItems.put(line);
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }

        SharedPreferences sp = ctx.getSharedPreferences(
            PoreMyDayWidgetProvider.WIDGET_PREFS,
            Context.MODE_PRIVATE
        );
        sp.edit()
            .putString(PoreMyDayWidgetProvider.KEY_DATE_LABEL, dateLabel != null ? dateLabel : "Hoje")
            .putString(PoreMyDayWidgetProvider.KEY_BADGE, badgeText != null ? badgeText : "Dia pronto")
            .putString(PoreMyDayWidgetProvider.KEY_ITEMS_JSON, cleanItems.toString())
            .apply();

        PoreMyDayWidgetProvider.refreshAllWidgets(ctx);
        PoreQuickCaptureWidgetProvider.refreshAllWidgets(ctx);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /* ─────────────────────────── Biometric Note Lock Vault ─────────────────────────── */

    private boolean isBiometricHardwareReady() {
        int authenticators =
            BiometricManager.Authenticators.BIOMETRIC_STRONG
                | BiometricManager.Authenticators.BIOMETRIC_WEAK;
        int res = BiometricManager.from(getContext()).canAuthenticate(authenticators);
        return res == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private SecretKey getOrCreateVaultKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        KeyStore.Entry existing = ks.getEntry(MASTER_KEY_ALIAS, null);
        if (existing instanceof KeyStore.SecretKeyEntry) {
            return ((KeyStore.SecretKeyEntry) existing).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            ANDROID_KEYSTORE
        );
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            MASTER_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        kg.init(spec);
        return kg.generateKey();
    }

    private SharedPreferences bioPrefs() {
        return getContext().getSharedPreferences(BIO_PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void getBiometricStatus(PluginCall call) {
        boolean available = isBiometricHardwareReady();
        String noteId = call.getString("noteId", null);
        boolean hasSecret = false;
        if (available && noteId != null && !noteId.isEmpty()) {
            hasSecret = bioPrefs().contains("note:" + noteId);
        }
        JSObject ret = new JSObject();
        ret.put("available", available);
        ret.put("hasSecret", hasSecret);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveBiometricSecret(PluginCall call) {
        String noteId = call.getString("noteId", "");
        String secret = call.getString("secret", "");
        if (noteId == null || noteId.isEmpty() || secret == null || secret.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "Dados inválidos para biometria.");
            call.resolve(ret);
            return;
        }
        if (!isBiometricHardwareReady()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "Biometria não cadastrada neste aparelho.");
            call.resolve(ret);
            return;
        }

        try {
            SecretKey key = getOrCreateVaultKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8));

            JSONObject entry = new JSONObject();
            entry.put("iv", Base64.encodeToString(iv, Base64.NO_WRAP));
            entry.put("ct", Base64.encodeToString(ct, Base64.NO_WRAP));
            bioPrefs().edit().putString("note:" + noteId, entry.toString()).apply();

            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "Não foi possível salvar no cofre biométrico.");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void clearBiometricSecret(PluginCall call) {
        String noteId = call.getString("noteId", "");
        if (noteId != null && !noteId.isEmpty()) {
            bioPrefs().edit().remove("note:" + noteId).apply();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void unlockWithBiometric(PluginCall call) {
        final String noteId = call.getString("noteId", "");
        final String noteTitle = call.getString("title", "Página protegida");
        if (noteId == null || noteId.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }

        final String storedRaw = bioPrefs().getString("note:" + noteId, null);
        if (storedRaw == null || !isBiometricHardwareReady()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }

        final AppCompatActivity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt prompt = new BiometricPrompt(
                    activity,
                    ContextCompat.getMainExecutor(activity),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(
                            @NonNull BiometricPrompt.AuthenticationResult result
                        ) {
                            try {
                                JSONObject parsed = new JSONObject(storedRaw);
                                byte[] iv = Base64.decode(parsed.getString("iv"), Base64.NO_WRAP);
                                byte[] ct = Base64.decode(parsed.getString("ct"), Base64.NO_WRAP);

                                SecretKey key = getOrCreateVaultKey();
                                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
                                byte[] plain = cipher.doFinal(ct);
                                String secret = new String(plain, StandardCharsets.UTF_8);

                                JSObject ret = new JSObject();
                                ret.put("ok", true);
                                ret.put("secret", secret);
                                call.resolve(ret);
                            } catch (Exception e) {
                                bioPrefs().edit().remove("note:" + noteId).apply();
                                JSObject ret = new JSObject();
                                ret.put("ok", false);
                                ret.put("error", "Chave biométrica expirada. Digite seu PIN.");
                                call.resolve(ret);
                            }
                        }

                        @Override
                        public void onAuthenticationError(
                            int errorCode,
                            @NonNull CharSequence errString
                        ) {
                            boolean cancelled =
                                errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                    || errorCode == BiometricPrompt.ERROR_USER_CANCELED
                                    || errorCode == BiometricPrompt.ERROR_CANCELED;
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("cancelled", cancelled);
                            if (!cancelled) {
                                ret.put("error", errString.toString());
                            }
                            call.resolve(ret);
                        }
                    }
                );

                String cleanTitle = (noteTitle != null && !noteTitle.trim().isEmpty())
                    ? noteTitle.trim()
                    : "Página protegida";

                BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle("Desbloquear no pore.")
                    .setSubtitle(cleanTitle)
                    .setNegativeButtonText("Usar PIN")
                    .setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_STRONG
                            | BiometricManager.Authenticators.BIOMETRIC_WEAK
                    )
                    .build();

                prompt.authenticate(info);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", "Biometria indisponível no momento.");
                call.resolve(ret);
            }
        });
    }
}
