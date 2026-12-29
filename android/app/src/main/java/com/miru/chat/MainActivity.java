package com.miru.chat;

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;
import com.miru.chat.NativeStatusBarPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeStatusBarPlugin.class);
        registerPlugin(NativeBackupPlugin.class);
        registerPlugin(ChatNotificationsPlugin.class);
        registerPlugin(NativeStoryStoragePlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    }
}
