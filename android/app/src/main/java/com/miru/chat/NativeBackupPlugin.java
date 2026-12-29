package com.miru.chat;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "NativeBackup")
public class NativeBackupPlugin extends Plugin {

    private final Map<String, OutputStream> backupStreams = new ConcurrentHashMap<>();

    @PluginMethod
    public void chooseBackupLocation(PluginCall call) {
        String filename = call.getString("filename");
        if (filename == null) {
            call.reject("缺少备份文件名");
            return;
        }

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "chooseBackupLocationResult");
    }

    @ActivityCallback
    private void chooseBackupLocationResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject response = new JSObject();
            response.put("uri", (String) null);
            call.resolve(response);
            return;
        }

        Uri uri = result.getData().getData();
        try {
            int grantFlags = result.getData().getFlags()
                & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if (grantFlags != 0) getContext().getContentResolver().takePersistableUriPermission(uri, grantFlags);
        } catch (SecurityException ignored) {
            // The returned temporary grant is sufficient for the immediate write below.
        }

        JSObject response = new JSObject();
        response.put("uri", uri.toString());
        call.resolve(response);
    }

    @PluginMethod
    public void beginBackupWrite(PluginCall call) {
        String id = call.getString("id");
        String uriString = call.getString("uri");
        if (id == null || uriString == null) {
            call.reject("缺少备份文件位置");
            return;
        }

        try {
            // SAF providers may leave stale trailing bytes when "w" is treated as write-only.
            // "wt" explicitly truncates an existing backup before writing the new JSON.
            OutputStream output = getContext().getContentResolver().openOutputStream(Uri.parse(uriString), "wt");
            if (output == null) throw new IllegalStateException("无法打开所选保存位置");
            OutputStream previous = backupStreams.putIfAbsent(id, output);
            if (previous != null) {
                output.close();
                call.reject("备份写入任务重复");
                return;
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("无法创建备份文件", error);
        }
    }

    @PluginMethod
    public void writeBackupChunk(PluginCall call) {
        String id = call.getString("id");
        String chunk = call.getString("chunk");
        OutputStream output = id == null ? null : backupStreams.get(id);
        if (output == null || chunk == null) {
            call.reject("备份写入通道已关闭");
            return;
        }

        try {
            output.write(Base64.decode(chunk, Base64.DEFAULT));
            call.resolve();
        } catch (Exception error) {
            call.reject("写入备份文件失败", error);
        }
    }

    @PluginMethod
    public void finishBackupWrite(PluginCall call) {
        closeBackupStream(call, true);
    }

    @PluginMethod
    public void cancelBackupWrite(PluginCall call) {
        closeBackupStream(call, false);
    }

    private void closeBackupStream(PluginCall call, boolean flush) {
        String id = call.getString("id");
        OutputStream output = id == null ? null : backupStreams.remove(id);
        if (output == null) {
            if (flush) call.reject("备份写入通道已关闭");
            else call.resolve();
            return;
        }

        try {
            if (flush) output.flush();
            output.close();
            call.resolve();
        } catch (Exception error) {
            call.reject("关闭备份文件失败", error);
        }
    }

    @Override
    public void handleOnDestroy() {
        for (OutputStream output : backupStreams.values()) {
            try { output.close(); } catch (Exception ignored) {}
        }
        backupStreams.clear();
    }
}
