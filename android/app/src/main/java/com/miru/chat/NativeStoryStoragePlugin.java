package com.miru.chat;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "NativeStoryStorage")
public class NativeStoryStoragePlugin extends Plugin {
    private static final String PREFS = "miru_story_storage";
    private static final String DIRECTORY_URI = "directory_uri";
    private static final String DIRECTORY_NAME = "directory_name";
    private static final String[] COLUMNS = {
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME
    };

    @PluginMethod
    public void chooseDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, intent, "chooseDirectoryResult");
    }

    @ActivityCallback
    private void chooseDirectoryResult(PluginCall call, androidx.activity.result.ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("uri", (String) null);
            call.resolve(cancelled);
            return;
        }
        Uri uri = result.getData().getData();
        try {
            int flags = result.getData().getFlags()
                & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getContext().getContentResolver().takePersistableUriPermission(uri, flags);
        } catch (SecurityException error) {
            call.reject("系统没有授予此文件夹的长期访问权限，请重新选择文件夹", error);
            return;
        }
        JSObject response = new JSObject();
        response.put("uri", uri.toString());
        response.put("name", getDisplayName(uri));
        call.resolve(response);
    }

    @PluginMethod
    public void getDirectory(PluginCall call) {
        android.content.SharedPreferences preferences = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject response = new JSObject();
        response.put("uri", preferences.getString(DIRECTORY_URI, null));
        response.put("name", preferences.getString(DIRECTORY_NAME, null));
        call.resolve(response);
    }

    @PluginMethod
    public void setDirectory(PluginCall call) {
        String uri = call.getString("uri");
        String name = call.getString("name");
        if (uri == null || name == null) {
            call.reject("缺少剧情数据文件夹信息");
            return;
        }
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(DIRECTORY_URI, uri).putString(DIRECTORY_NAME, name).apply();
        call.resolve();
    }

    @PluginMethod
    public void listStoryFiles(PluginCall call) {
        String uriString = call.getString("uri");
        if (uriString == null) { call.reject("缺少剧情数据文件夹"); return; }
        try {
            List<String> names = new ArrayList<>();
            Uri tree = Uri.parse(uriString);
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
                tree, DocumentsContract.getTreeDocumentId(tree));
            try (Cursor cursor = getContext().getContentResolver().query(children, COLUMNS, null, null, null)) {
                if (cursor != null) {
                    int nameColumn = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                    while (cursor.moveToNext()) {
                        String name = cursor.getString(nameColumn);
                        if (name != null && name.startsWith("story-") && name.endsWith(".json")) names.add(name);
                    }
                }
            }
            JSObject response = new JSObject();
            response.put("names", new JSArray(names));
            call.resolve(response);
        } catch (Exception error) { call.reject("读取剧情数据文件夹失败，请重新设置保存位置", error); }
    }

    @PluginMethod
    public void readStoryFile(PluginCall call) {
        String uriString = call.getString("uri");
        String name = call.getString("name");
        if (uriString == null || !isSafeName(name)) { call.reject("剧情数据文件位置无效"); return; }
        try {
            Uri file = findChild(Uri.parse(uriString), name);
            if (file == null) { JSObject response = new JSObject(); response.put("content", (String) null); call.resolve(response); return; }
            StringBuilder content = new StringBuilder();
            try (InputStream input = getContext().getContentResolver().openInputStream(file);
                 BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
                char[] buffer = new char[8192];
                int count;
                while ((count = reader.read(buffer)) != -1) content.append(buffer, 0, count);
            }
            JSObject response = new JSObject();
            response.put("content", content.toString());
            call.resolve(response);
        } catch (Exception error) { call.reject("读取剧情记录失败，请检查所选文件夹权限", error); }
    }

    @PluginMethod
    public void writeStoryFile(PluginCall call) {
        String uriString = call.getString("uri");
        String name = call.getString("name");
        String content = call.getString("content");
        if (uriString == null || !isSafeName(name) || content == null) { call.reject("剧情数据内容或保存位置无效"); return; }
        try {
            Uri tree = Uri.parse(uriString);
            Uri file = findChild(tree, name);
            if (file == null) {
                Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                file = DocumentsContract.createDocument(getContext().getContentResolver(), root, "application/json", name);
            }
            if (file == null) throw new IllegalStateException("无法在所选文件夹创建剧情数据文件");
            try (OutputStream output = getContext().getContentResolver().openOutputStream(file, "wt");
                 BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(output, StandardCharsets.UTF_8))) {
                writer.write(content);
                writer.flush();
            }
            call.resolve();
        } catch (Exception error) { call.reject("保存剧情记录失败，请检查文件夹是否可写和剩余空间", error); }
    }

    @PluginMethod
    public void deleteStoryFile(PluginCall call) {
        String uriString = call.getString("uri");
        String name = call.getString("name");
        if (uriString == null || !isSafeName(name)) { call.reject("剧情数据文件位置无效"); return; }
        try {
            Uri file = findChild(Uri.parse(uriString), name);
            if (file != null && !DocumentsContract.deleteDocument(getContext().getContentResolver(), file)) {
                throw new IllegalStateException("无法删除旧的剧情数据文件");
            }
            call.resolve();
        } catch (Exception error) { call.reject("清理旧剧情数据失败，请检查所选文件夹权限", error); }
    }

    private Uri findChild(Uri tree, String expectedName) {
        String parentId = DocumentsContract.getTreeDocumentId(tree);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
        try (Cursor cursor = getContext().getContentResolver().query(children, COLUMNS, null, null, null)) {
            if (cursor == null) return null;
            int idColumn = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
            int nameColumn = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
            while (cursor.moveToNext()) {
                if (expectedName.equals(cursor.getString(nameColumn))) {
                    return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(idColumn));
                }
            }
        }
        return null;
    }

    private String getDisplayName(Uri tree) {
        try {
            Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            try (Cursor cursor = getContext().getContentResolver().query(root, new String[]{DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
            }
        } catch (Exception ignored) { }
        return "所选文件夹";
    }

    private boolean isSafeName(String name) {
        return name != null && name.startsWith("story-") && name.endsWith(".json")
            && !name.contains("/") && !name.contains("\\") && !name.contains("..");
    }
}
