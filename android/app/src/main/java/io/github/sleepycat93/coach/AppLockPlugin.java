package io.github.sleepycat93.coach;

import android.os.Build;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opening the app with the fingerprint, the face or the phone's screen lock
 * (PIN, pattern): Android's own prompt, through AndroidX Biometric. Nothing
 * biometric reaches the app; it only learns whether the person unlocked.
 */
@CapacitorPlugin(name = "AppLock")
public class AppLockPlugin extends Plugin {

    /** API 30+ can mix weak biometrics with the screen lock; before that the screen lock is a separate flag. */
    private static int authenticators() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            ? BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            : BiometricManager.Authenticators.BIOMETRIC_WEAK;
    }

    @PluginMethod
    public void status(PluginCall call) {
        BiometricManager bm = BiometricManager.from(getContext());
        int r = bm.canAuthenticate(authenticators());
        boolean keyguard = false;
        android.app.KeyguardManager km = (android.app.KeyguardManager) getContext().getSystemService(android.content.Context.KEYGUARD_SERVICE);
        if (km != null) keyguard = km.isDeviceSecure();
        JSObject ret = new JSObject();
        // Before API 30 the screen lock alone is enough too (setDeviceCredentialAllowed).
        boolean available = r == BiometricManager.BIOMETRIC_SUCCESS || (Build.VERSION.SDK_INT < Build.VERSION_CODES.R && keyguard);
        ret.put("available", available);
        ret.put("biometric", bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(ret);
    }

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void unlock(PluginCall call) {
        String title = call.getString("title", "Desbloquear CatTrainer");
        String subtitle = call.getString("subtitle", "");
        FragmentActivity activity = getActivity();
        activity.runOnUiThread(() -> {
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder().setTitle(title);
            if (subtitle != null && !subtitle.isEmpty()) info.setSubtitle(subtitle);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                info.setAllowedAuthenticators(authenticators());
            } else {
                info.setDeviceCredentialAllowed(true);
            }
            BiometricPrompt prompt = new BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(getContext()),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        call.resolve();
                    }

                    @Override
                    public void onAuthenticationError(int code, @NonNull CharSequence message) {
                        String kind;
                        switch (code) {
                            case BiometricPrompt.ERROR_USER_CANCELED:
                            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
                            case BiometricPrompt.ERROR_CANCELED:
                                kind = "cancelled";
                                break;
                            case BiometricPrompt.ERROR_LOCKOUT:
                            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                                kind = "lockout";
                                break;
                            case BiometricPrompt.ERROR_NO_BIOMETRICS:
                            case BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL:
                            case BiometricPrompt.ERROR_HW_NOT_PRESENT:
                            case BiometricPrompt.ERROR_HW_UNAVAILABLE:
                                kind = "unavailable";
                                break;
                            default:
                                kind = "error";
                        }
                        call.reject(message.toString(), kind);
                    }
                    // A finger not recognised is not an error: the prompt stays open and says so.
                }
            );
            prompt.authenticate(info.build());
        });
    }
}
