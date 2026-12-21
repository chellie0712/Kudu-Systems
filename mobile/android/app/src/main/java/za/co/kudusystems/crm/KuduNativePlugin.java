package za.co.kudusystems.crm;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Kudu's own native functions for the web app.
 * - printPage: prints the page on screen (quotations, job cards, invoices) with Android's print
 *   dialog, which includes "Save as PDF". window.print() does nothing inside an app's web view.
 * - pushAvailable: whether this build has Firebase set up (google-services.json). Without it,
 *   registering for push would crash the app, so the web app asks first.
 */
@CapacitorPlugin(name = "KuduNative")
public class KuduNativePlugin extends Plugin {

    @PluginMethod
    public void printPage(PluginCall call) {
        String name = call.getString("name", "Kudu Systems");
        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                PrintManager printManager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(name);
                PrintAttributes attributes = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
                printManager.print(name, adapter, attributes);
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not open the print dialog: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void pushAvailable(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject result = new JSObject();
        result.put("available", id != 0);
        call.resolve(result);
    }
}
