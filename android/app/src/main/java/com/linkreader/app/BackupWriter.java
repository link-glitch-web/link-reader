package com.linkreader.app;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

final class BackupWriter {
    static void copy(InputStream input, OutputStream output) throws IOException {
        byte[] buffer = new byte[65536];
        int count;
        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
    }
}
