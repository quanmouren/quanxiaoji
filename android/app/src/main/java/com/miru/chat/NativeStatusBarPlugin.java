package com.miru.chat;

import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeStatusBar")
public class NativeStatusBarPlugin extends Plugin {

    @PluginMethod
    public void setBackground(PluginCall call) {
        String colorValue = call.getString("color");
        if (colorValue == null) {
            call.reject("Missing status bar background color");
            return;
        }

        final int color;
        try {
            color = Color.parseColor(colorValue);
        } catch (IllegalArgumentException exception) {
            call.reject("Invalid status bar background color", exception);
            return;
        }

        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            window.getDecorView().setBackgroundColor(color);

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                window.setStatusBarColor(color);
            } else {
                window.setStatusBarColor(Color.TRANSPARENT);
            }

            call.resolve();
        });
    }
}
