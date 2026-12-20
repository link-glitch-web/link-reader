package com.linkreader.app;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import static java.nio.charset.StandardCharsets.UTF_8;

@CapacitorPlugin(name="PrivateFiles")
public class PrivateFiles extends Plugin {
    @PluginMethod public void dictionary(PluginCall call) {
        String url=call.getString("url","");
        if(!url.startsWith("https://www.baidu.com/s?wd=")) {call.reject("无效链接");return;}
        try {
            getActivity().startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse(url)));
            call.resolve();
        } catch(Exception e){call.reject("请安装浏览器");}
    }
    @PluginMethod public void openExternal(PluginCall call) {
        String url=call.getString("url","");
        if(!(url.startsWith("https://") || url.startsWith("http://"))) {call.reject("无效链接");return;}
        try {
            getActivity().startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse(url)));
            call.resolve();
        } catch(Exception e){call.reject("请安装浏览器");}
    }
    @PluginMethod public void systemMode(PluginCall call) {
        int mode = getActivity().getResources().getConfiguration().uiMode;
        JSObject data = new JSObject();
        data.put("dark", (mode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES);
        call.resolve(data);
    }
    @PluginMethod public void shellBars(PluginCall call) {
        boolean light = !call.getBoolean("dark", false);
        getActivity().runOnUiThread(() -> {
            var window = getActivity().getWindow();
            var controller = androidx.core.view.WindowCompat.getInsetsController(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(light);
            controller.setAppearanceLightNavigationBars(light);
            call.resolve();
        });
    }
    @PluginMethod public void immersive(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        getActivity().runOnUiThread(() -> {
            var window = getActivity().getWindow();
            var controller = androidx.core.view.WindowCompat.getInsetsController(window, window.getDecorView());
            controller.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            int bars = androidx.core.view.WindowInsetsCompat.Type.systemBars();
            if (enabled) controller.hide(bars);
            else controller.show(bars);
            call.resolve();
        });
    }

    @PluginMethod public void volume(PluginCall call) {
        ((MainActivity)getActivity()).volumePaging=call.getBoolean("enabled",false);
        call.resolve();
    }
    @PluginMethod public void report(PluginCall call) {
        if ("com.linkreader.app.lab40".equals(getContext().getPackageName()) || "com.linkreader.app.lab".equals(getContext().getPackageName()) || "com.linkreader.app.lab35".equals(getContext().getPackageName())) {
            android.util.Log.i("LinkLab", "LINKLAB " + call.getString("message"));
        }
        call.resolve();
    }

    private File file(PluginCall call) throws IOException {
        String key = call.getString("key", "");
        if (!key.matches("library|before-v5|stats|profile|pair|books/[a-f0-9]{64}/(annotations|state)"))
            throw new IOException("无效记录");
        return new File(getContext().getFilesDir(), key + ".json");
    }

    private Key key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias("link-pair")) return store.getKey("link-pair", null);
        KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder("link-pair",
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return gen.generateKey();
    }

    @PluginMethod public void read(PluginCall call) {
        try {
            File f = file(call);
            JSObject result = new JSObject();
            if (f.exists()) {
                byte[] data = Files.readAllBytes(f.toPath());
                if ("pair".equals(call.getString("key"))) {
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, data, 0, 12));
                    data = cipher.doFinal(data, 12, data.length - 12);
                }
                result.put("value", new String(data, UTF_8));
            }
            call.resolve(result);
        } catch (Exception e) { call.reject("读取私有记录失败", e); }
    }

    private void replace(File f, byte[] bytes) throws Exception {
        Files.createDirectories(f.getParentFile().toPath());
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            // The isolated lab package pauses mid-write for an external adb force-stop.
            if ("com.linkreader.app.lab".equals(getContext().getPackageName()) && f.getName().equals("library.json")) {
                File marker = new File(f.getParentFile(), "pause-write");
                if (marker.exists()) {
                    int percent = Integer.parseInt(new String(Files.readAllBytes(marker.toPath()), UTF_8).trim());
                    int length = bytes.length * percent / 100;
                    out.write(bytes, 0, length);
                    out.getFD().sync();
                    android.util.Log.i("LinkLab", "partial " + percent);
                    Thread.sleep(30000);
                    throw new IOException("Lab timeout");
                }
            }
            out.write(bytes);
            out.getFD().sync();
        }
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        if (!MessageDigest.isEqual(hash.digest(bytes), hash.digest(Files.readAllBytes(tmp.toPath()))))
            throw new IOException("校验失败");
        Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    @PluginMethod public synchronized void write(PluginCall call) {
        try {
            File f = file(call);
            byte[] bytes = call.getString("value").getBytes(UTF_8);
            if ("pair".equals(call.getString("key"))) {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key());
                ByteArrayOutputStream packed = new ByteArrayOutputStream();
                packed.write(cipher.getIV());
                packed.write(cipher.doFinal(bytes));
                bytes = packed.toByteArray();
            }
            if (f.exists()) replace(new File(f.getPath() + ".bak"), Files.readAllBytes(f.toPath()));
            replace(f, bytes);
            call.resolve();
        } catch (Exception e) { call.reject("保存私有记录失败", e); }
    }

    private String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for (byte b : bytes) s.append(String.format("%02x", b & 255));
        return s.toString();
    }

    @PluginMethod public void chunk(PluginCall call) {
        try {
            String name = call.getString("path", "");
            if (!name.matches("books/[a-f0-9-]{36}\\.(txt|pdf|epub|mobi|azw3|fb2|cbz)")) throw new IOException();
            File file = new File(getContext().getFilesDir(), name);
            int offset = call.getInt("offset", -1);
            int length = call.getInt("length", 0);
            if (offset < 0 || length < 1 || length > 1048576) throw new IOException();
            JSObject result = new JSObject();
            String data = call.getString("data");
            if (data == null) {
                byte[] bytes = new byte[length];
                try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
                    in.seek(offset);
                    in.readFully(bytes);
                }
                result.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
            } else {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                if (bytes.length != length || offset > 52428800 - length) throw new IOException();
                file.getParentFile().mkdirs();
                try (RandomAccessFile out = new RandomAccessFile(file, "rw")) {
                    if (offset == 0) out.setLength(0);
                    if (out.length() != offset) throw new IOException();
                    out.seek(offset);
                    out.write(bytes);
                    if (call.getBoolean("last", false)) out.getFD().sync();
                }
            }
            call.resolve(result);
        } catch (Exception e) { call.reject("书籍分块读写失败", e); }
    }

    @PluginMethod public void digest(PluginCall call) {
        try {
            String name = call.getString("path", "");
            if (!name.matches("books/[a-f0-9-]{36}\\.(txt|pdf|epub|mobi|azw3|fb2|cbz)")) throw new IOException();
            File file = new File(getContext().getFilesDir(), name);
            if (file.length() != call.getInt("size", -1)) throw new IOException();
            MessageDigest raw = MessageDigest.getInstance("SHA-256");
            MessageDigest normalized = MessageDigest.getInstance("SHA-256");
            boolean txt = name.endsWith(".txt"), cr = false;
            try (FileInputStream in = new FileInputStream(file)) {
                byte[] bytes = new byte[1048576];
                for (int n; (n = in.read(bytes)) > 0;) {
                    raw.update(bytes, 0, n);
                    if (!txt) continue;
                    int j = 0;
                    for (int i = 0; i < n; i++) {
                        byte b = bytes[i];
                        if (!(cr && b == 10)) bytes[j++] = b == 13 ? (byte)10 : b;
                        cr = b == 13;
                    }
                    normalized.update(bytes, 0, j);
                }
            }
            JSObject result = new JSObject();
            result.put("contentHash", hex(raw.digest()));
            if (txt) result.put("normalizedHash", hex(normalized.digest()));
            call.resolve(result);
        } catch (Exception e) { call.reject("书籍校验失败", e); }
    }
}
