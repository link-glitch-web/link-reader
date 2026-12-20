package com.linkreader.app;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "LocalBackup")
public class LocalBackupPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        String name = call.getString("name", "Link.link");
        intent.setType(name.endsWith(".txt") ? "text/plain" : "application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "writeBackup");
    }

    @ActivityCallback
    private void writeBackup(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("已取消保存");
            return;
        }
        getBridge().execute(() -> {
            try {
                try (FileInputStream input = new FileInputStream(new File(getContext().getCacheDir(), "link-export.tmp"));
                     OutputStream output = getContext().getContentResolver().openOutputStream(data.getData(), "wt")) {
                    BackupWriter.copy(input, output);
                }
                call.resolve();
            } catch (Exception ex) { call.reject("备份文件写入失败", ex); }
        });
    }
}
