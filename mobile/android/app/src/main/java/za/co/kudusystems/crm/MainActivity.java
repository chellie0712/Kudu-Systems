package za.co.kudusystems.crm;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Kudu's own native functions (printing, push check). Must be registered before super.onCreate.
        registerPlugin(KuduNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
