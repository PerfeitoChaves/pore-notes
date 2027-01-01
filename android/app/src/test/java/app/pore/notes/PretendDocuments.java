package app.pore.notes;

import android.content.ContentProvider;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore.MediaColumns;

import org.robolectric.shadows.ShadowContentResolver;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.TreeMap;
import java.util.Map;

/** The phone's own keeper of files (MediaStore), with the little of it the copies use. */
final class PretendDocuments extends ContentProvider {
    /** What is on the phone: the row's number, and what it says of its file. */
    final Map<Long, ContentValues> rows = new TreeMap<>();
    boolean full;
    private File home;
    private long last;

    static PretendDocuments turnOn(Context context) throws IOException {
        PretendDocuments made = new PretendDocuments();
        made.home = File.createTempFile("documentos", "");
        made.home.delete();
        made.home.mkdirs();
        ProviderInfo media = new ProviderInfo();
        media.authority = "media";
        made.attachInfo(context, media);
        ShadowContentResolver.registerProviderInternal("media", made);
        return made;
    }

    private File file(long id) {
        return new File(home, String.valueOf(id));
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        rows.put(++last, new ContentValues(values));
        return ContentUris.withAppendedId(uri, last);
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (full) throw new FileNotFoundException("No space left on device");
        return ParcelFileDescriptor.open(file(ContentUris.parseId(uri)), ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public int update(Uri uri, ContentValues values, String where, String[] args) {
        rows.get(ContentUris.parseId(uri)).putAll(values);
        return 1;
    }

    @Override
    public int delete(Uri uri, String where, String[] args) {
        long id = ContentUris.parseId(uri);
        file(id).delete();
        return rows.remove(id) == null ? 0 : 1;
    }

    /** As Android does: what is still being written is told only to who asks for it. */
    @Override
    public Cursor query(Uri uri, String[] projection, String where, String[] args, String order) {
        MatrixCursor found = new MatrixCursor(projection);
        rows.forEach((id, row) -> {
            if (!args[0].equals(row.getAsString(MediaColumns.RELATIVE_PATH))) return;
            if (Integer.valueOf(1).equals(row.getAsInteger(MediaColumns.IS_PENDING))) return;
            MatrixCursor.RowBuilder line = found.newRow();
            for (String column : projection) {
                if (column.equals(MediaColumns._ID)) line.add(id);
                else if (column.equals(MediaColumns.SIZE)) line.add(file(id).length());
                else line.add(row.getAsString(column));
            }
        });
        return found;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }
}
