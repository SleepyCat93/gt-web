package io.github.sleepycat93.coach;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin: the session token in the Android Keystore.
        registerPlugin(SecureTokenPlugin.class);
        // Opening the app with the fingerprint or the screen lock.
        registerPlugin(AppLockPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
