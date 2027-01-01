package app.pore.notes;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.MediaStore.MediaColumns;

import androidx.annotation.RequiresApi;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.regex.Pattern;

/**
 * The automatic copies, in Documentos/Pore. What is in the app's own folder goes away with the app;
 * this does not. Android lets an app write there without asking, and see only what it wrote itself.
 */
final class PoreCopies {
    private static final String FOLDER = Environment.DIRECTORY_DOCUMENTS + "/Pore/";
    private static final Pattern NAME = Pattern.compile("pore-(?:copia|antes)-\\d{4}-\\d{2}-\\d{2}-\\d{6}\\.zip");
    private static final int MAX_PIECE_BYTES = 4 * 1024 * 1024;

    static final class Copy {
        final long id;
        final String name;
        final long size;

        Copy(long id, String name, long size) {
            this.id = id;
            this.name = name;
            this.size = size;
        }
    }

    private PoreCopies() {}

    /** Before Android 10 the shared folders need a permission over all of the person's files. */
    static boolean available() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private static Uri files() {
        return MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    }

    static List<Copy> list(Context ctx) {
        List<Copy> found = new ArrayList<>();
        if (!available()) return found;
        String[] columns = { MediaColumns._ID, MediaColumns.DISPLAY_NAME, MediaColumns.SIZE };
        try (Cursor rows = ctx.getContentResolver().query(
            files(), columns, MediaColumns.RELATIVE_PATH + " = ?", new String[] { FOLDER }, null)) {
            while (rows != null && rows.moveToNext()) {
                String name = rows.getString(1);
                if (name != null && NAME.matcher(name).matches()) found.add(new Copy(rows.getLong(0), name, rows.getLong(2)));
            }
        }
        return found;
    }

    private static Uri find(Context ctx, String name) throws IOException {
        for (Copy copy : list(ctx)) {
            if (copy.name.equals(name)) return ContentUris.withAppendedId(files(), copy.id);
        }
        throw new IOException("Cópia não encontrada.");
    }

    static void keep(Context ctx, File source, String name) throws IOException {
        if (!available()) throw new IOException("Cópias automáticas precisam do Android 10.");
        if (name == null || !NAME.matcher(name).matches()) throw new IOException("Nome de cópia inválido.");
        ContentResolver resolver = ctx.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaColumns.DISPLAY_NAME, name);
        values.put(MediaColumns.MIME_TYPE, "application/zip");
        values.put(MediaColumns.RELATIVE_PATH, FOLDER);
        values.put(MediaColumns.IS_PENDING, 1);
        Uri item = resolver.insert(files(), values);
        if (item == null) throw new IOException("Não foi possível criar a cópia em Documentos.");
        boolean whole = false;
        try (InputStream in = new FileInputStream(source); OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IOException("Não foi possível abrir a cópia em Documentos.");
            byte[] buffer = new byte[64 * 1024];
            for (int read; (read = in.read(buffer)) != -1; ) out.write(buffer, 0, read);
            out.flush();
            whole = true;
        } finally {
            if (!whole) resolver.delete(item, null, null);
        }
        ContentValues done = new ContentValues();
        done.put(MediaColumns.IS_PENDING, 0);
        resolver.update(item, done, null, null);
    }

    /** At most `length` bytes of a copy from `offset` on; none at its end. */
    static byte[] read(Context ctx, String name, long offset, int length) throws IOException {
        ByteBuffer piece = ByteBuffer.allocate(Math.max(0, Math.min(length, MAX_PIECE_BYTES)));
        try (ParcelFileDescriptor file = ctx.getContentResolver().openFileDescriptor(find(ctx, name), "r")) {
            if (file == null) throw new IOException("Não foi possível abrir a cópia.");
            try (FileInputStream in = new FileInputStream(file.getFileDescriptor())) {
                in.getChannel().position(offset);
                while (piece.hasRemaining() && in.getChannel().read(piece) != -1) { /* until it is full */ }
            }
        }
        return Arrays.copyOf(piece.array(), piece.position());
    }

    static void remove(Context ctx, Collection<String> names) {
        for (Copy copy : list(ctx)) {
            if (names.contains(copy.name)) {
                ctx.getContentResolver().delete(ContentUris.withAppendedId(files(), copy.id), null, null);
            }
        }
    }
}
