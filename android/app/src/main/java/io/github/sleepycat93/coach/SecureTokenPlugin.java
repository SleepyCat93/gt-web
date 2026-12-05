package io.github.sleepycat93.coach;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps the session (refresh) token encrypted with an AES-256-GCM key that lives
 * in the Android Keystore and never leaves it. Only the ciphertext is written to
 * the app's private SharedPreferences, which are already left out of backups and
 * device transfers (data_extraction_rules.xml).
 */
@CapacitorPlugin(name = "SecureToken")
public class SecureTokenPlugin extends Plugin {

    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "cattrainer_session_v1";
    private static final String PREFS = "secure_token";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        gen.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return gen.generateKey();
    }

    private static String requireKey(PluginCall call) {
        String k = call.getString("key");
        return (k == null || k.isEmpty()) ? null : k;
    }

    @PluginMethod
    public void get(PluginCall call) {
        String name = requireKey(call);
        if (name == null) { call.reject("key required"); return; }
        JSObject ret = new JSObject();
        String stored = prefs().getString(name, null);
        if (stored == null) { ret.put("value", null); call.resolve(ret); return; }
        try {
            String[] parts = stored.split(":", 2);
            byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
            byte[] data = Base64.decode(parts[1], Base64.NO_WRAP);
            Cipher c = Cipher.getInstance(TRANSFORMATION);
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            ret.put("value", new String(c.doFinal(data), StandardCharsets.UTF_8));
        } catch (Exception e) {
            // Key gone or data damaged (e.g. the phone's lock screen was reset): the
            // token is useless, so forget it and the person signs in again.
            prefs().edit().remove(name).apply();
            ret.put("value", null);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String name = requireKey(call);
        String value = call.getString("value");
        if (name == null || value == null) { call.reject("key and value required"); return; }
        try {
            Cipher c = Cipher.getInstance(TRANSFORMATION);
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] data = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String stored = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(data, Base64.NO_WRAP);
            if (!prefs().edit().putString(name, stored).commit()) { call.reject("write failed"); return; }
            call.resolve();
        } catch (Exception e) {
            call.reject("encrypt failed", e);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = requireKey(call);
        if (name == null) { call.reject("key required"); return; }
        prefs().edit().remove(name).commit();
        call.resolve();
    }
}
