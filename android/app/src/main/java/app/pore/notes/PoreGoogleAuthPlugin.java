package app.pore.notes;

import android.accounts.Account;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "PoreGoogleAuth")
public class PoreGoogleAuthPlugin extends Plugin {
    private static final String PREFS_NAME = "pore_google_auth";
    private static final String KEY_CONNECTED = "connected";
    private static final String KEY_LAST_TOKEN = "last_token";
    private static final String KEY_EMAIL = "email";
    private static final String SCOPE_DRIVE_APPDATA = "https://www.googleapis.com/auth/drive.appdata";
    private static final String SCOPE_CALENDAR = "https://www.googleapis.com/auth/calendar.readonly";
    /** Who wrote, the subject and the date. With it, Google never hands over what a message says. */
    private static final String SCOPE_MAIL = "https://www.googleapis.com/auth/gmail.metadata";
    private static final long TOKEN_TTL_MS = 50L * 60L * 1000L;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<IntentSenderRequest> intentSenderLauncher;
    private String pendingConnectCallId;
    /** The last key of each permission. */
    private final Map<String, String> cachedAccessTokens = new ConcurrentHashMap<>();

    @Override
    public void load() {
        super.load();
        prefs().edit().remove(KEY_LAST_TOKEN).apply();
        intentSenderLauncher = bridge.getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                String callId = pendingConnectCallId;
                pendingConnectCallId = null;
                PluginCall savedCall = bridge.getSavedCall(callId);
                if (savedCall == null) {
                    return;
                }
                bridge.releaseCall(savedCall);

                try {
                    completeConnect(savedCall, tokenFrom(getContext(), result.getData()));
                } catch (Refusal no) {
                    savedCall.reject(no.getMessage(), no.code);
                }
            }
        );
    }

    /** Google said no. The code tells the page what to do about it. */
    static final class Refusal extends Exception {
        final String code;

        Refusal(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    /**
     * The token in what Google's window handed back. It closes the same way for someone who went
     * back and for a refusal of its own, so the reason is always read from what it left.
     */
    static String tokenFrom(Context context, Intent data) throws Refusal {
        if (data == null) throw new Refusal("cancelled", "Você saiu da janela do Google antes de entrar.");
        try {
            String token = Identity.getAuthorizationClient(context).getAuthorizationResultFromIntent(data).getAccessToken();
            if (token != null && !token.isEmpty()) return token;
        } catch (ApiException e) {
            throw refusal(e, true);
        }
        throw new Refusal(null, "O Google não devolveu a chave de acesso.");
    }

    static Refusal refusal(Exception e, boolean windowOpened) {
        int code = codeOf(e);
        // "13: some words.", or "13: " alone.
        String said = String.valueOf(e.getMessage()).replaceAll("[:.\\s]+$", "");
        // It also comes as "cancelled", before there was any window to cancel.
        if (isUnregistered(e) || (code == CommonStatusCodes.CANCELED && !windowOpened)) {
            return new Refusal("unregistered", "O Google não reconheceu este app (" + said + ").");
        }
        // Google closes its window under this number for reasons of its own too, and then tells them.
        if (code == CommonStatusCodes.CANCELED && said.matches("16|(?i).*cancel.*")) {
            return new Refusal("cancelled", "Você saiu da janela do Google antes de entrar.");
        }
        if (code == CommonStatusCodes.NETWORK_ERROR || code == CommonStatusCodes.TIMEOUT) {
            return new Refusal("offline", "Sem internet para falar com o Google.");
        }
        if (code == CommonStatusCodes.API_NOT_CONNECTED) {
            return new Refusal(null, "Quem faz o login é o Google Play Services, e o deste aparelho falta ou está desatualizado.");
        }
        return new Refusal(null, "O Google respondeu com o erro " + said + ".");
    }

    private static int codeOf(Exception e) {
        return e instanceof ApiException ? ((ApiException) e).getStatusCode() : CommonStatusCodes.ERROR;
    }

    /** An app that Google does not know: it has no number of its own, and comes under several. */
    private static boolean isUnregistered(Exception e) {
        String said = String.valueOf(e.getMessage());
        return codeOf(e) == CommonStatusCodes.DEVELOPER_ERROR
            || said.contains("UNREGISTERED_ON_API_CONSOLE")
            || said.contains("Developer console");
    }

    /** What the page wants opened: the calendar, the list of e-mails, or else the Drive folder. One at a time. */
    static String scopeOf(String service) {
        if ("calendar".equals(service)) return SCOPE_CALENDAR;
        return "mail".equals(service) ? SCOPE_MAIL : SCOPE_DRIVE_APPDATA;
    }

    private static String scopeOf(PluginCall call) {
        return scopeOf(call.getString("service"));
    }

    /** Where what is kept of a permission is. The Drive has the names it had before there was another. */
    private static String keyOf(String scope, String name) {
        if (SCOPE_CALENDAR.equals(scope)) return "calendar_" + name;
        return SCOPE_MAIL.equals(scope) ? "mail_" + name : name;
    }

    static boolean isConnected(SharedPreferences kept, String scope) {
        return kept.getBoolean(keyOf(scope, KEY_CONNECTED), false);
    }

    /** The account of this permission or, before there is one, the one that is in already. */
    static String emailFor(SharedPreferences kept, String scope) {
        String email = kept.getString(keyOf(scope, KEY_EMAIL), null);
        return email != null || isConnected(kept, scope) ? email : kept.getString(KEY_EMAIL, null);
    }

    static void keep(SharedPreferences kept, String scope, String email) {
        kept.edit().putBoolean(keyOf(scope, KEY_CONNECTED), true).putString(keyOf(scope, KEY_EMAIL), email).apply();
    }

    /** Without the Drive there is nobody in, and nothing of them stays. */
    static void forget(SharedPreferences kept, String scope) {
        if (SCOPE_DRIVE_APPDATA.equals(scope)) kept.edit().clear().apply();
        else kept.edit().remove(keyOf(scope, KEY_CONNECTED)).remove(keyOf(scope, KEY_EMAIL)).apply();
    }

    /**
     * One permission alone: with the e-mail too, Google shows one more screen, with a box to tick.
     * {@code email}: the account in use, when it is known. {@code choose}: show every account instead.
     */
    static AuthorizationRequest request(String scope, String email, boolean choose) {
        AuthorizationRequest.Builder request = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(scope)));
        if (choose) request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
        else if (email != null) request.setAccount(new Account(email, "com.google"));
        return request.build();
    }

    /** With the account in use; without naming it, if the phone does not know it by that name. */
    static Task<AuthorizationResult> authorize(AuthorizationClient google, String scope, String email) {
        Task<AuthorizationResult> named = google.authorize(request(scope, email, false));
        if (email == null) return named;
        return named.continueWithTask(task ->
            task.isSuccessful() || isTransientError(task.getException()) ? task : google.authorize(request(scope, null, false)));
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        ioExecutor.shutdownNow();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences sp = prefs();
        String scope = scopeOf(call);
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("packageName", ctx.getPackageName());
        ret.put("sha1", computeSigningSha1(ctx));
        ret.put("connected", isConnected(sp, scope));
        String email = sp.getString(keyOf(scope, KEY_EMAIL), null);
        if (email != null && !email.isEmpty()) {
            ret.put("accountEmail", email);
        } else {
            ret.put("accountEmail", JSObject.NULL);
        }
        call.resolve(ret);
    }

    /** To show every account of the phone, instead of going back to the last one. */
    private static boolean choosesAccount(PluginCall call) {
        return Boolean.TRUE.equals(call.getBoolean("chooseAccount", false));
    }

    /** Who the person is, proved to {@code serverClientId} alone, and with this number in the proof. */
    static GetCredentialRequest whoRequest(String serverClientId, String nonce) {
        return new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(serverClientId).setNonce(nonce).build())
            .build();
    }

    static Refusal refusal(GetCredentialException e) {
        String said = String.valueOf(e.getMessage());
        if (said.contains("Developer console") || said.contains("28444")) {
            return new Refusal("unregistered", "O Google não reconheceu este app (" + said + ").");
        }
        // Google closes its window under this name for reasons of its own too, and then tells them.
        if (e instanceof GetCredentialCancellationException && (e.getMessage() == null || said.matches("(?is).*cancel.*"))) {
            return new Refusal("cancelled", "Você saiu da janela do Google antes de entrar.");
        }
        if (e instanceof NoCredentialException) {
            return new Refusal(null, "Não há conta do Google neste aparelho. Adicione uma nas configurações do Android.");
        }
        if (e instanceof GetCredentialProviderConfigurationException) {
            return new Refusal(null, "Quem faz o login é o Google Play Services, e o deste aparelho falta ou está desatualizado.");
        }
        return new Refusal(null, "O Google respondeu com o erro: " + said);
    }

    /** The phone's list of accounts. {@code connect} then goes on with the one chosen here. */
    @PluginMethod
    public void signIn(PluginCall call) {
        Activity activity = getActivity();
        String serverClientId = call.getString("serverClientId", "");
        String nonce = call.getString("nonce", "");
        if (activity == null || serverClientId.isEmpty() || nonce.isEmpty()) {
            call.reject("Não foi possível abrir a janela do Google.");
            return;
        }
        CredentialManager.create(activity).getCredentialAsync(
            activity, whoRequest(serverClientId, nonce), null, ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    GoogleIdTokenCredential google;
                    try {
                        google = GoogleIdTokenCredential.createFrom(credential.getData());
                    } catch (RuntimeException e) {
                        call.reject("O Google não disse qual é a conta.");
                        return;
                    }
                    // What is kept opens the Drive of whoever was in before.
                    cachedAccessTokens.remove(SCOPE_DRIVE_APPDATA);
                    prefs().edit().putBoolean(KEY_CONNECTED, false).putString(KEY_EMAIL, google.getId()).apply();
                    JSObject ret = new JSObject();
                    ret.put("idToken", google.getIdToken());
                    ret.put("accountEmail", google.getId());
                    call.resolve(ret);
                }

                @Override
                public void onError(GetCredentialException e) {
                    Refusal no = refusal(e);
                    call.reject(no.getMessage(), no.code);
                }
            });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Atividade Android indisponível.");
            return;
        }
        if (pendingConnectCallId != null) {
            PluginCall stale = bridge.getSavedCall(pendingConnectCallId);
            pendingConnectCallId = null;
            if (stale != null) {
                bridge.releaseCall(stale);
                stale.reject("Nova autenticação iniciada.", "cancelled");
            }
        }

        AuthorizationClient google = Identity.getAuthorizationClient(activity);
        String scope = scopeOf(call);
        (choosesAccount(call) ? google.authorize(request(scope, null, true)) : authorize(google, scope, emailFor(prefs(), scope)))
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    PendingIntent pendingIntent = authResult.getPendingIntent();
                    if (pendingIntent == null) {
                        call.reject("Não foi possível abrir a tela de permissão do Google.");
                        return;
                    }
                    pendingConnectCallId = call.getCallbackId();
                    bridge.saveCall(call);
                    try {
                        IntentSenderRequest req = new IntentSenderRequest.Builder(pendingIntent.getIntentSender()).build();
                        intentSenderLauncher.launch(req);
                    } catch (Exception e) {
                        pendingConnectCallId = null;
                        bridge.releaseCall(call);
                        call.reject("Falha ao abrir janela do Google: " + e.getMessage());
                    }
                } else {
                    String token = authResult.getAccessToken();
                    if (token == null || token.isEmpty()) {
                        call.reject("O Google não devolveu a chave de acesso.");
                        return;
                    }
                    completeConnect(call, token);
                }
            })
            .addOnFailureListener(e -> {
                Refusal no = refusal(e, false);
                call.reject(no.getMessage(), no.code);
            });
    }

    private void completeConnect(PluginCall call, String accessToken) {
        SharedPreferences sp = prefs();
        String scope = scopeOf(call);
        // Whoever chose an account may be someone else now.
        String existingEmail = choosesAccount(call) ? null : emailFor(sp, scope);
        cachedAccessTokens.put(scope, accessToken);
        keep(sp, scope, existingEmail);

        long expiresAt = System.currentTimeMillis() + TOKEN_TTL_MS;

        ioExecutor.execute(() -> {
            String email = fetchUserEmail(scope, accessToken);
            if (email == null) email = existingEmail;
            keep(sp, scope, email);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("accessToken", accessToken);
            ret.put("expiresAt", expiresAt);
            if (email != null && !email.isEmpty()) {
                ret.put("accountEmail", email);
            } else {
                ret.put("accountEmail", JSObject.NULL);
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getToken(PluginCall call) {
        String scope = scopeOf(call);
        if (!isConnected(prefs(), scope)) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("needsAuth", true);
            ret.put("error", "Conecte sua conta do Google.");
            call.resolve(ret);
            return;
        }

        boolean forceRefresh = Boolean.TRUE.equals(call.getBoolean("forceRefresh", false));
        String lastToken = cachedAccessTokens.get(scope);

        if (forceRefresh && lastToken != null && !lastToken.isEmpty()) {
            cachedAccessTokens.remove(scope);
            ClearTokenRequest clearReq = ClearTokenRequest.builder()
                .setToken(lastToken)
                .build();
            Identity.getAuthorizationClient(getContext())
                .clearToken(clearReq)
                .addOnCompleteListener(task -> runSilentAuthorize(call));
        } else {
            runSilentAuthorize(call);
        }
    }

    private void runSilentAuthorize(PluginCall call) {
        SharedPreferences sp = prefs();
        String scope = scopeOf(call);
        authorize(Identity.getAuthorizationClient(getContext()), scope, emailFor(sp, scope))
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    cachedAccessTokens.remove(scope);
                    sp.edit().putBoolean(keyOf(scope, KEY_CONNECTED), false).apply();
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("needsAuth", true);
                    ret.put("error", "O Google pede para você entrar de novo.");
                    call.resolve(ret);
                    return;
                }

                String token = authResult.getAccessToken();
                if (token == null || token.isEmpty()) {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("needsAuth", false);
                    ret.put("error", "Google Play Services não retornou token; tentará novamente.");
                    call.resolve(ret);
                    return;
                }

                cachedAccessTokens.put(scope, token);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("accessToken", token);
                ret.put("expiresAt", System.currentTimeMillis() + TOKEN_TTL_MS);
                String email = emailFor(sp, scope);
                if (email != null && !email.isEmpty()) {
                    ret.put("accountEmail", email);
                } else {
                    ret.put("accountEmail", JSObject.NULL);
                }
                call.resolve(ret);
            })
            .addOnFailureListener(e -> {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                boolean transientNet = isTransientError(e);
                ret.put("needsAuth", !transientNet);
                ret.put("error", transientNet
                    ? "Sem conexão para renovar sessão do Google; tentará novamente."
                    : "O Google pede para você entrar de novo (" + e.getMessage() + ").");
                call.resolve(ret);
            });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        String scope = scopeOf(call);
        String lastToken = cachedAccessTokens.get(scope);
        if (SCOPE_DRIVE_APPDATA.equals(scope)) cachedAccessTokens.clear();
        else cachedAccessTokens.remove(scope);
        forget(prefs(), scope);

        if (lastToken != null && !lastToken.isEmpty()) {
            ClearTokenRequest clearReq = ClearTokenRequest.builder()
                .setToken(lastToken)
                .build();
            Identity.getAuthorizationClient(getContext())
                .clearToken(clearReq)
                .addOnCompleteListener(task -> {
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    call.resolve(ret);
                });
        } else {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        }
    }

    static boolean isTransientError(Exception e) {
        if (isUnregistered(e)) return false;
        switch (codeOf(e)) {
            case CommonStatusCodes.NETWORK_ERROR:
            case CommonStatusCodes.TIMEOUT:
            case CommonStatusCodes.INTERNAL_ERROR:
            case CommonStatusCodes.API_NOT_CONNECTED:
            case CommonStatusCodes.INTERRUPTED:
                return true;
            default:
                return false;
        }
    }

    /** Whose it is, in what the service answered. The main calendar of an account goes by its e-mail. */
    static String emailIn(String scope, String answer) throws JSONException {
        JSONObject said = new JSONObject(answer);
        String email;
        if (SCOPE_CALENDAR.equals(scope)) email = said.optString("id", "");
        else if (SCOPE_MAIL.equals(scope)) email = said.optString("emailAddress", "");
        else email = said.getJSONObject("user").optString("emailAddress", "");
        return email.contains("@") ? email : null;
    }

    /** Where each service says whose it is. */
    static String accountUrl(String scope) {
        if (SCOPE_CALENDAR.equals(scope)) return "https://www.googleapis.com/calendar/v3/calendars/primary?fields=id";
        if (SCOPE_MAIL.equals(scope)) return "https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress";
        return "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
    }

    private String fetchUserEmail(String scope, String accessToken) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(accountUrl(scope)).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(4000);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            if (conn.getResponseCode() != 200) {
                return null;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            return emailIn(scope, sb.toString());
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    @SuppressWarnings("deprecation")
    private String computeSigningSha1(Context ctx) {
        try {
            PackageManager pm = ctx.getPackageManager();
            String pkg = ctx.getPackageName();
            Signature[] signatures;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                SigningInfo signingInfo = info.signingInfo;
                if (signingInfo == null) return "";
                signatures = signingInfo.hasMultipleSigners()
                    ? signingInfo.getApkContentsSigners()
                    : signingInfo.getSigningCertificateHistory();
            } else {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                signatures = info.signatures;
            }
            if (signatures == null || signatures.length == 0) return "";
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(signatures[0].toByteArray());
            StringBuilder sb = new StringBuilder(digest.length * 3);
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.US, "%02X", digest[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
