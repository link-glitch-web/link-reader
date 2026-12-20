package com.linkreader.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    volatile boolean volumePaging;
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        int key=event.getKeyCode();
        if(volumePaging && (key==android.view.KeyEvent.KEYCODE_VOLUME_UP || key==android.view.KeyEvent.KEYCODE_VOLUME_DOWN)) {
            if(event.getAction()==android.view.KeyEvent.ACTION_DOWN && event.getRepeatCount()==0)
                getBridge().triggerWindowJSEvent(key==android.view.KeyEvent.KEYCODE_VOLUME_UP?"linkPrevious":"linkNext");
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(Inbox.class);
        registerPlugin(Narrator.class);
        registerPlugin(PrivateFiles.class);
        registerPlugin(LocalBackupPlugin.class);
        registerPlugin(LocalNetworkPlugin.class);
        registerPlugin(PairingQrPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        var settings = getBridge().getWebView().getSettings();
        if (android.os.Build.VERSION.SDK_INT >= 33) settings.setAlgorithmicDarkeningAllowed(false);
        else if (android.os.Build.VERSION.SDK_INT >= 29) settings.setForceDark(android.webkit.WebSettings.FORCE_DARK_OFF);
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        if (getBridge() != null) getBridge().triggerWindowJSEvent("linkSystemMode");
    }
}
