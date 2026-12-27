package co.za.freshamade.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePushCapabilitiesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
