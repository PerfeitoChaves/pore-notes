package app.pore.notes;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.ContentValues;
import android.content.Context;
import android.provider.MediaStore.MediaColumns;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.stream.Collectors;

/** The automatic copies go to Documentos/Pore, where they outlive the app. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36, application = Application.class)
public class PoreCopiesTest {
    private static final String NAME = "pore-copia-2027-01-05-070409.zip";
    private final Context ctx = RuntimeEnvironment.getApplication();
    private PretendDocuments phone;

    @Before
    public void turnOn() throws IOException {
        phone = PretendDocuments.turnOn(ctx);
    }

    private File written(String text) throws IOException {
        File file = File.createTempFile("copia", ".part");
        Files.write(file.toPath(), text.getBytes(StandardCharsets.UTF_8));
        return file;
    }

    private List<String> names() {
        return PoreCopies.list(ctx).stream().map((copy) -> copy.name).collect(Collectors.toList());
    }

    @Test
    public void aCopyIsKeptInTheDocumentsAndReadBackInPieces() throws IOException {
        PoreCopies.keep(ctx, written("um backup inteiro"), NAME);
        assertEquals(List.of(NAME), names());
        assertEquals(17, PoreCopies.list(ctx).get(0).size);
        ContentValues row = phone.rows.values().iterator().next();
        assertEquals("Documents/Pore/", row.getAsString(MediaColumns.RELATIVE_PATH));
        assertEquals("application/zip", row.getAsString(MediaColumns.MIME_TYPE));
        assertArrayEquals("um back".getBytes(), PoreCopies.read(ctx, NAME, 0, 7));
        assertArrayEquals("up inteiro".getBytes(), PoreCopies.read(ctx, NAME, 7, 100));
        assertEquals(0, PoreCopies.read(ctx, NAME, 17, 100).length);
    }

    @Test
    public void aCopyThatDidNotFitLeavesNothingBehind() throws IOException {
        phone.full = true;
        File source = written("um backup inteiro");
        assertThrows(IOException.class, () -> PoreCopies.keep(ctx, source, NAME));
        assertTrue(phone.rows.isEmpty());
    }

    @Test
    public void onlyTheAppsOwnCopiesAreListedReadOrRemoved() throws IOException {
        PoreCopies.keep(ctx, written("x"), NAME);
        ContentValues other = new ContentValues();
        other.put(MediaColumns.DISPLAY_NAME, "tcc.zip");
        other.put(MediaColumns.RELATIVE_PATH, "Documents/Pore/");
        phone.insert(android.net.Uri.parse("content://media/external_primary/file"), other);
        assertEquals(List.of(NAME), names());
        assertThrows(IOException.class, () -> PoreCopies.read(ctx, "tcc.zip", 0, 1));
        PoreCopies.remove(ctx, List.of("tcc.zip", "pore-copia-2027-01-06-070409.zip"));
        assertEquals(2, phone.rows.size());
        PoreCopies.remove(ctx, List.of(NAME));
        assertEquals("tcc.zip", phone.rows.values().iterator().next().getAsString(MediaColumns.DISPLAY_NAME));
        assertEquals(List.of(), names());
    }

    @Test
    public void aNameThatIsNotOfACopyIsRefused() throws IOException {
        File source = written("x");
        assertThrows(IOException.class, () -> PoreCopies.keep(ctx, source, "../" + NAME));
        assertTrue(phone.rows.isEmpty());
    }

    @Test
    @Config(sdk = 24)
    public void beforeAndroid10ThereIsNoSuchPlaceAndTheAppIsTold() {
        assertFalse(PoreCopies.available());
        assertEquals(List.of(), names());
    }
}
