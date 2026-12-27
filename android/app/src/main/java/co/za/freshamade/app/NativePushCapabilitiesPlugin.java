package co.za.freshamade.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativePushCapabilities")
public class NativePushCapabilitiesPlugin extends Plugin {

    @PluginMethod
    public void check(PluginCall call) {
        JSObject result = new JSObject();
        int googleAppId = getContext().getResources().getIdentifier(
            "google_app_id",
            "string",
            getContext().getPackageName()
        );
        result.put("firebaseMessagingConfigured", googleAppId != 0 && !getContext().getString(googleAppId).trim().isEmpty());
        call.resolve(result);
    }
}
