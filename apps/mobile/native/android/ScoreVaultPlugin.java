package com.golfformatclub.app.dev;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * ScoreVault: unsent scores and open rounds, in files private to the app. The phone does not clear these when it
 * clears a web page's storage. Each key is one file; writes go to a temporary file first, then replace the old one,
 * so a crash mid-write never leaves half a file.
 */
@CapacitorPlugin(name = "ScoreVault")
public class ScoreVaultPlugin extends Plugin {
    private static final int MAX_BYTES = 512 * 1024;

    private File dir() {
        File d = new File(getContext().getFilesDir(), "scorevault");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** Only simple key names, so a key can never reach outside the vault folder. */
    static boolean validKey(String key) {
        return key != null && key.matches("[A-Za-z0-9_\\-]{1,120}");
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (!validKey(key) || value == null) { call.reject("bad key or value"); return; }
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) { call.reject("too large"); return; }
        File target = new File(dir(), key + ".json");
        File tmp = new File(dir(), key + ".json.tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(bytes);
            out.getFD().sync();
        } catch (Exception e) { call.reject("could not save"); return; }
        if (!tmp.renameTo(target)) { call.reject("could not save"); return; }
        call.resolve();
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) { call.reject("bad key"); return; }
        JSObject r = new JSObject();
        File f = new File(dir(), key + ".json");
        try {
            r.put("value", f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : JSObject.NULL);
        } catch (Exception e) { call.reject("could not read"); return; }
        call.resolve(r);
    }

    @PluginMethod
    public void list(PluginCall call) {
        String prefix = call.getString("prefix", "");
        JSArray items = new JSArray();
        File[] files = dir().listFiles();
        if (files != null) for (File f : files) {
            String name = f.getName();
            if (!name.endsWith(".json")) continue;
            String key = name.substring(0, name.length() - 5);
            if (!key.startsWith(prefix)) continue;
            try {
                JSObject it = new JSObject();
                it.put("key", key);
                it.put("value", new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
                items.put(it);
            } catch (Exception ignored) { }
        }
        JSObject r = new JSObject();
        r.put("items", items);
        call.resolve(r);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) { call.reject("bad key"); return; }
        new File(dir(), key + ".json").delete();
        call.resolve();
    }
}
