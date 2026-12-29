package com.miru.chat;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.MediaPlayer;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.graphics.Color;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "ChatNotifications",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class ChatNotificationsPlugin extends Plugin {
    private static final String CHANNEL_ID = "chat_replies_with_sound";
    private static final String CUSTOM_SOUND_CHANNEL_ID = "chat_replies_custom_audio";
    private static final String CHANNEL_NAME = "微信消息";
    private static final String EXTRA_CONVERSATION_ID = "miruConversationId";
    private static final String EXTRA_CHARACTER_NAME = "miruCharacterName";
    private final Set<MediaPlayer> activePlayers = ConcurrentHashMap.newKeySet();

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || getPermissionState("notifications") == PermissionState.GRANTED) {
            resolvePermission(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        if (call != null) resolvePermission(call);
    }

    private void resolvePermission(PluginCall call) {
        JSObject result = new JSObject();
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || getPermissionState("notifications") == PermissionState.GRANTED;
        result.put("granted", granted && NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void showReply(PluginCall call) {
        String characterName = call.getString("characterName", "微信联系人");
        String message = call.getString("message", "");
        String conversationId = call.getString("conversationId", characterName);
        String soundBase64 = call.getString("soundBase64");
        String soundUrl = call.getString("soundUrl");
        boolean hasCustomSound = (soundBase64 != null && !soundBase64.isEmpty())
            || (soundUrl != null && !soundUrl.isEmpty());
        if (message.trim().isEmpty()) {
            call.reject("通知内容不能为空");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("未获得通知权限");
            return;
        }

        Context context = getContext();
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            // Let the web layer play its configured sound fallback. Resolving
            // here falsely reported that Android had shown the notification.
            call.reject("系统通知已关闭");
            return;
        }

        String channelId = hasCustomSound ? CUSTOM_SOUND_CHANNEL_ID : CHANNEL_ID;
        createNotificationChannel(context, hasCustomSound);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel channel = manager == null ? null : manager.getNotificationChannel(channelId);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                // Let the web layer play the selected in-app sound if the user
                // disabled this channel in Android notification settings.
                call.reject("聊天室通知频道已在系统设置中关闭");
                return;
            }
        }
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launchIntent.putExtra(EXTRA_CONVERSATION_ID, conversationId);
        launchIntent.putExtra(EXTRA_CHARACTER_NAME, characterName);
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            conversationId.hashCode(),
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(characterName)
            .setContentText(message)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(message).setBigContentTitle(characterName))
            .setColor(Color.rgb(7, 193, 96))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_VIBRATE | (hasCustomSound ? 0 : NotificationCompat.DEFAULT_SOUND))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        int notificationId = conversationId.hashCode();
        NotificationManagerCompat.from(context).notify(notificationId, notification.build());
        if (hasCustomSound) playConfiguredSound(context, soundBase64, soundUrl);
        call.resolve();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null) return;
        String conversationId = intent.getStringExtra(EXTRA_CONVERSATION_ID);
        if (conversationId == null || conversationId.trim().isEmpty()) return;
        JSObject data = new JSObject();
        data.put("conversationId", conversationId);
        data.put("characterName", intent.getStringExtra(EXTRA_CHARACTER_NAME));
        notifyListeners("chatNotificationOpened", data, true);
        intent.removeExtra(EXTRA_CONVERSATION_ID);
        intent.removeExtra(EXTRA_CHARACTER_NAME);
    }

    private void createNotificationChannel(Context context, boolean customSound) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        String channelId = customSound ? CUSTOM_SOUND_CHANNEL_ID : CHANNEL_ID;
        if (manager == null || manager.getNotificationChannel(channelId) != null) return;
        String channelName = customSound ? "微信消息（应用提示音）" : CHANNEL_NAME;
        NotificationChannel channel = new NotificationChannel(channelId, channelName, NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("显示聊天室 AI 回复");
        if (customSound) {
            // The app's selected audio is played natively below; silence the channel to avoid a second tone.
            channel.setSound(null, null);
        } else {
            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), audioAttributes);
        }
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 250, 120, 250 });
        manager.createNotificationChannel(channel);
    }

    private void playConfiguredSound(Context context, String soundBase64, String soundUrl) {
        MediaPlayer player = new MediaPlayer();
        File soundFile = null;
        try {
            player.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            if (soundBase64 != null && !soundBase64.isEmpty()) {
                byte[] bytes = Base64.decode(soundBase64, Base64.DEFAULT);
                if (bytes.length == 0 || bytes.length > 5 * 1024 * 1024) {
                    throw new IllegalArgumentException("提示音文件为空或超过 5 MB");
                }
                soundFile = File.createTempFile("mira-notification-", ".audio", context.getCacheDir());
                try (FileOutputStream output = new FileOutputStream(soundFile)) {
                    output.write(bytes);
                }
                player.setDataSource(soundFile.getAbsolutePath());
            } else if (soundUrl != null && (soundUrl.startsWith("https://") || soundUrl.startsWith("http://"))) {
                player.setDataSource(soundUrl);
            } else {
                throw new IllegalArgumentException("提示音地址无效");
            }

            final File fileToDelete = soundFile;
            activePlayers.add(player);
            player.setOnPreparedListener(MediaPlayer::start);
            player.setOnCompletionListener(completed -> releasePlayer(completed, fileToDelete));
            player.setOnErrorListener((failed, what, extra) -> {
                releasePlayer(failed, fileToDelete);
                playDefaultNotificationSound(context);
                return true;
            });
            player.prepareAsync();
        } catch (Exception error) {
            Log.w("ChatNotifications", "Unable to play selected notification audio", error);
            releasePlayer(player, soundFile);
            playDefaultNotificationSound(context);
        }
    }

    private void releasePlayer(MediaPlayer player, File soundFile) {
        activePlayers.remove(player);
        try { player.release(); } catch (Exception ignored) { }
        if (soundFile != null && soundFile.exists()) soundFile.delete();
    }

    private void playDefaultNotificationSound(Context context) {
        try {
            Ringtone ringtone = RingtoneManager.getRingtone(
                context,
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            );
            if (ringtone != null) ringtone.play();
        } catch (Exception error) {
            Log.w("ChatNotifications", "Unable to play fallback notification tone", error);
        }
    }
}
