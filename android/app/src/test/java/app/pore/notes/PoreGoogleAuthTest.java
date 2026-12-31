package app.pore.notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.Context;
import android.content.Intent;

import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialUnknownException;
import androidx.credentials.exceptions.NoCredentialException;

import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.common.api.Status;
import com.google.android.gms.common.internal.safeparcel.SafeParcelableSerializer;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowLooper;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Signing in with Google: what is asked, and what is read from the answer by Google's own library. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 24, 36 }, application = Application.class)
public class PoreGoogleAuthTest {
    private static final String DRIVE = "https://www.googleapis.com/auth/drive.appdata";

    private final Context phone = RuntimeEnvironment.getApplication();

    /** What Google's window leaves for the app when it closes. */
    private static Intent answer(Status status) {
        Intent data = new Intent();
        SafeParcelableSerializer.serializeToIntentExtra(status, data, "status");
        return data;
    }

    private static AuthorizationResult token(String value) {
        return new AuthorizationResult(null, value, null, Collections.singletonList(DRIVE), null, null);
    }

    private PoreGoogleAuthPlugin.Refusal refused(Intent data) {
        return assertThrows(PoreGoogleAuthPlugin.Refusal.class, () -> PoreGoogleAuthPlugin.tokenFrom(phone, data));
    }

    private static PoreGoogleAuthPlugin.Refusal refusedAtOnce(Status status) {
        return PoreGoogleAuthPlugin.refusal(new ApiException(status), false);
    }

    @Test
    public void handsOverTheToken() throws Exception {
        Intent data = answer(Status.RESULT_SUCCESS);
        SafeParcelableSerializer.serializeToIntentExtra(token("entrou"), data, "authorization_result");
        assertEquals("entrou", PoreGoogleAuthPlugin.tokenFrom(phone, data));
    }

    @Test
    public void closingTheWindowIsCancelling() {
        assertEquals("cancelled", refused(null).code);
        assertEquals("cancelled", refused(new Intent()).code);
        assertEquals("cancelled", refused(answer(Status.RESULT_CANCELED)).code);
    }

    /** Google closes its window for reasons of its own too, under the same number. */
    @Test
    public void doesNotBlameThePersonForWhatGoogleRefused() {
        assertEquals("cancelled", refused(answer(new Status(CommonStatusCodes.CANCELED, "Cancelled by user."))).code);
        PoreGoogleAuthPlugin.Refusal no = refused(answer(new Status(CommonStatusCodes.CANCELED, "Account reauth failed.")));
        assertNull(no.code);
        assertEquals("O Google respondeu com o erro 16: Account reauth failed.", no.getMessage());
    }

    /** Google closes the window just as the person would, and leaves the reason inside. */
    @Test
    public void tellsWhenGoogleDoesNotKnowTheApp() {
        for (Status status : new Status[] {
            new Status(CommonStatusCodes.DEVELOPER_ERROR),
            new Status(CommonStatusCodes.INTERNAL_ERROR, "[28444] Developer console is not set up correctly."),
            new Status(CommonStatusCodes.INTERNAL_ERROR, "UNREGISTERED_ON_API_CONSOLE"),
        }) {
            assertEquals("unregistered", refused(answer(status)).code);
            assertEquals("unregistered", refusedAtOnce(status).code);
        }
    }

    /** With no window yet, there was nothing for anyone to cancel. */
    @Test
    public void nobodyCancelsBeforeTheWindowOpens() {
        assertEquals("unregistered", refusedAtOnce(Status.RESULT_CANCELED).code);
    }

    @Test
    public void saysWhatElseWentWrong() {
        assertEquals("offline", refusedAtOnce(new Status(CommonStatusCodes.NETWORK_ERROR)).code);
        PoreGoogleAuthPlugin.Refusal other = refusedAtOnce(new Status(CommonStatusCodes.ERROR, "algo novo"));
        assertNull(other.code);
        assertEquals("O Google respondeu com o erro 13: algo novo.", other.getMessage());
        assertEquals("O Google respondeu com o erro 13.", refusedAtOnce(new Status(CommonStatusCodes.ERROR)).getMessage());
    }

    /** A registration that was deleted is not a lack of internet: waiting does not bring it back. */
    @Test
    public void doesNotWaitForARegistrationThatIsGone() {
        assertTrue(PoreGoogleAuthPlugin.isTransientError(new ApiException(new Status(CommonStatusCodes.INTERNAL_ERROR))));
        assertFalse(PoreGoogleAuthPlugin.isTransientError(
            new ApiException(new Status(CommonStatusCodes.INTERNAL_ERROR, "UNREGISTERED_ON_API_CONSOLE"))));
    }

    @Test
    public void asksForTheDriveFolderAloneAndForTheAccount() {
        AuthorizationRequest first = PoreGoogleAuthPlugin.request(null, true);
        assertEquals(Collections.singletonList(new Scope(DRIVE)), first.getRequestedScopes());
        assertEquals(AuthorizationRequest.Prompt.SELECT_ACCOUNT, first.getPrompt());

        AuthorizationRequest again = PoreGoogleAuthPlugin.request("ana@exemplo.com", false);
        assertEquals("ana@exemplo.com", again.getAccount().name);
        assertEquals("com.google", again.getAccount().type);
        assertEquals(AuthorizationRequest.Prompt.NOT_SET, again.getPrompt());
    }

    @Test
    public void provesWhoItIsToTheServerAlone() {
        GetSignInWithGoogleOption asked = (GetSignInWithGoogleOption)
            PoreGoogleAuthPlugin.whoRequest("servidor.apps.googleusercontent.com", "um-numero").getCredentialOptions().get(0);
        assertEquals("servidor.apps.googleusercontent.com", asked.getServerClientId());
        assertEquals("um-numero", asked.getNonce());
    }

    @Test
    public void saysWhyThePhoneDidNotLetIn() {
        assertEquals("cancelled", PoreGoogleAuthPlugin.refusal(new GetCredentialCancellationException("activity is cancelled by the user.")).code);
        assertEquals("unregistered", PoreGoogleAuthPlugin.refusal(
            new GetCredentialUnknownException("[28444] Developer console is not set up correctly.")).code);
        PoreGoogleAuthPlugin.Refusal reauth = PoreGoogleAuthPlugin.refusal(new GetCredentialCancellationException("[16] Account reauth failed."));
        assertNull(reauth.code);
        assertTrue(reauth.getMessage().contains("reauth"));
        assertTrue(PoreGoogleAuthPlugin.refusal(new NoCredentialException("none")).getMessage().contains("Não há conta"));
    }

    /** Google's side of the phone: knows one account, and notes whose Drive was asked for. */
    private static AuthorizationClient google(String known, int refusal, List<String> asked) {
        return (AuthorizationClient) Proxy.newProxyInstance(PoreGoogleAuthTest.class.getClassLoader(),
            new Class<?>[] { AuthorizationClient.class }, (self, method, args) -> {
                AuthorizationRequest request = (AuthorizationRequest) args[0];
                String who = request.getAccount() == null ? null : request.getAccount().name;
                asked.add(who);
                boolean fine = who == null || who.equals(known);
                return fine ? Tasks.forResult(token("de " + known)) : Tasks.forException(new ApiException(new Status(refusal)));
            });
    }

    private static Task<AuthorizationResult> renewed(AuthorizationClient google, String email) {
        Task<AuthorizationResult> task = PoreGoogleAuthPlugin.authorize(google, email);
        ShadowLooper.idleMainLooper();
        assertTrue(task.isComplete());
        return task;
    }

    @Test
    public void staysWithTheAccountThatWasChosen() {
        List<String> asked = new ArrayList<>();
        assertEquals("de ana@exemplo.com",
            renewed(google("ana@exemplo.com", CommonStatusCodes.INVALID_ACCOUNT, asked), "ana@exemplo.com").getResult().getAccessToken());
        assertEquals(Collections.singletonList("ana@exemplo.com"), asked);
    }

    @Test
    public void asksWithoutNamingItWhenThePhoneDoesNotKnowTheAccount() {
        List<String> asked = new ArrayList<>();
        assertEquals("de ana@exemplo.com",
            renewed(google("ana@exemplo.com", CommonStatusCodes.INVALID_ACCOUNT, asked), "Ana@exemplo.com").getResult().getAccessToken());
        assertEquals(2, asked.size());
        assertNull(asked.get(1));
    }

    @Test
    public void doesNotInsistWithoutInternet() {
        List<String> asked = new ArrayList<>();
        assertFalse(renewed(google("bia@exemplo.com", CommonStatusCodes.NETWORK_ERROR, asked), "ana@exemplo.com").isSuccessful());
        assertEquals(1, asked.size());
    }
}
