package app.pore.notes;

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

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "PoreGoogleAuth")
public class PoreGoogleAuthPlugin extends Plugin {
    private static final String PREFS_NAME = "pore_google_auth";
    private static final String KEY_CONNECTED = "connected";
    private static final String KEY_LAST_TOKEN = "last_token";
    private static final String KEY_EMAIL = "email";
    private static final String SCOPE_DRIVE_APPDATA = "https://www.googleapis.com/auth/drive.appdata";
    private static final String SCOPE_EMAIL = "email";
    private static final long TOKEN_TTL_MS = 50L * 60L * 1000L;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<IntentSenderRequest> intentSenderLauncher;
    private String pendingConnectCallId;
    private volatile String cachedAccessToken;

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

                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                    savedCall.reject("Login com o Google cancelado.");
                    return;
                }

                try {
                    Intent data = result.getData();
                    AuthorizationResult authResult = Identity.getAuthorizationClient(getContext())
                        .getAuthorizationResultFromIntent(data);
                    String accessToken = authResult.getAccessToken();
                    if (accessToken == null || accessToken.isEmpty()) {
                        savedCall.reject("O Google não retornou um token de acesso.");
                        return;
                    }
                    completeConnect(savedCall, accessToken);
                } catch (ApiException e) {
                    savedCall.reject(describeApiError(e));
                } catch (Exception e) {
                    savedCall.reject(e.getMessage() != null ? e.getMessage() : "Falha ao concluir login no Google.");
                }
            }
        );
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        ioExecutor.shutdownNow();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private AuthorizationRequest buildAuthRequest() {
        List<Scope> scopes = Arrays.asList(new Scope(SCOPE_DRIVE_APPDATA), new Scope(SCOPE_EMAIL));
        return AuthorizationRequest.builder()
            .setRequestedScopes(scopes)
            .build();
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences sp = prefs();
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("packageName", ctx.getPackageName());
        ret.put("sha1", computeSigningSha1(ctx));
        ret.put("connected", sp.getBoolean(KEY_CONNECTED, false));
        String email = sp.getString(KEY_EMAIL, null);
        if (email != null && !email.isEmpty()) {
            ret.put("accountEmail", email);
        } else {
            ret.put("accountEmail", JSObject.NULL);
        }
        call.resolve(ret);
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
                stale.reject("Nova autenticação iniciada.");
            }
        }

        Identity.getAuthorizationClient(activity)
            .authorize(buildAuthRequest())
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
                        call.reject("O Google não retornou um token de acesso.");
                        return;
                    }
                    completeConnect(call, token);
                }
            })
            .addOnFailureListener(e -> call.reject(describeError(e)));
    }

    private void completeConnect(PluginCall call, String accessToken) {
        SharedPreferences sp = prefs();
        String existingEmail = sp.getString(KEY_EMAIL, null);
        cachedAccessToken = accessToken;
        sp.edit()
            .putBoolean(KEY_CONNECTED, true)
            .remove(KEY_LAST_TOKEN)
            .apply();

        long expiresAt = System.currentTimeMillis() + TOKEN_TTL_MS;

        ioExecutor.execute(() -> {
            String email = fetchUserEmail(accessToken);
            if (email == null || email.isEmpty()) {
                email = existingEmail;
            } else {
                sp.edit().putString(KEY_EMAIL, email).apply();
            }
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
        SharedPreferences sp = prefs();
        if (!sp.getBoolean(KEY_CONNECTED, false)) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("needsAuth", true);
            ret.put("error", "Conecte sua conta do Google.");
            call.resolve(ret);
            return;
        }

        boolean forceRefresh = Boolean.TRUE.equals(call.getBoolean("forceRefresh", false));
        String lastToken = cachedAccessToken;

        if (forceRefresh && lastToken != null && !lastToken.isEmpty()) {
            cachedAccessToken = null;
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
        Identity.getAuthorizationClient(getContext())
            .authorize(buildAuthRequest())
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    cachedAccessToken = null;
                    sp.edit().putBoolean(KEY_CONNECTED, false).remove(KEY_LAST_TOKEN).apply();
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("needsAuth", true);
                    ret.put("error", "Permissão do Google revogada no Android. Toque em Reconectar.");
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

                cachedAccessToken = token;
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("accessToken", token);
                ret.put("expiresAt", System.currentTimeMillis() + TOKEN_TTL_MS);
                String email = sp.getString(KEY_EMAIL, null);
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
                    : describeError(e));
                call.resolve(ret);
            });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        SharedPreferences sp = prefs();
        String lastToken = cachedAccessToken;
        cachedAccessToken = null;
        sp.edit().clear().apply();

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

    private boolean isTransientError(Exception e) {
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            return code == CommonStatusCodes.NETWORK_ERROR
                || code == CommonStatusCodes.TIMEOUT
                || code == CommonStatusCodes.INTERNAL_ERROR
                || code == CommonStatusCodes.API_NOT_CONNECTED
                || code == CommonStatusCodes.INTERRUPTED;
        }
        return false;
    }

    private String describeError(Exception e) {
        if (e instanceof ApiException) {
            return describeApiError((ApiException) e);
        }
        return e.getMessage() != null ? e.getMessage() : "Falha na autenticação com o Google.";
    }

    private String describeApiError(ApiException e) {
        int code = e.getStatusCode();
        if (code == CommonStatusCodes.DEVELOPER_ERROR) {
            return "Cadastre este APK no mesmo projeto do Google Cloud: em Clientes → Criar cliente → Android, informe o pacote "
                + getContext().getPackageName()
                + " e o SHA-1 exibido acima (aguarde ~5 min após salvar).";
        }
        if (code == CommonStatusCodes.NETWORK_ERROR) {
            return "Sem conexão com a internet para conectar ao Google.";
        }
        if (code == CommonStatusCodes.CANCELED) {
            return "Login com o Google cancelado.";
        }
        if (code == CommonStatusCodes.SIGN_IN_REQUIRED) {
            return "Sessão do Google desconectada. Toque em Reconectar.";
        }
        return "Google Play Services respondeu erro " + code + (e.getMessage() != null ? ": " + e.getMessage() : "");
    }

    private String fetchUserEmail(String accessToken) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://www.googleapis.com/oauth2/v3/userinfo");
            conn = (HttpURLConnection) url.openConnection();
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
            JSONObject obj = new JSONObject(sb.toString());
            String email = obj.optString("email", "");
            return email.contains("@") ? email : null;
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
