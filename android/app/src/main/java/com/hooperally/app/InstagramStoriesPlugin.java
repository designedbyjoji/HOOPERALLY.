package com.hooperally.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

/**
 * 發限動 straight into Instagram's story editor (Meta's "Sharing to Stories"): the picture is written to the
 * cache folder, handed to Instagram through the FileProvider with the ADD_TO_STORY intent, and Instagram
 * only accepts it with a Meta App ID as source_application.
 * Resolves { opened: false } when Instagram isn't installed, so the page can fall back to the share menu.
 */
@CapacitorPlugin(name = "InstagramStories")
public class InstagramStoriesPlugin extends Plugin {
    private static final String IG = "com.instagram.android";

    @PluginMethod
    public void share(PluginCall call) {
        String appId = call.getString("appId");
        if (appId == null) {
            call.reject("missing appId");
            return;
        }
        try {
            Activity activity = getActivity();
            Intent intent = new Intent("com.instagram.share.ADD_TO_STORY");
            intent.putExtra("source_application", appId);
            intent.setPackage(IG);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Uri background = save(call.getString("backgroundImage"), "ig-story-bg.png");
            Uri sticker = save(call.getString("stickerImage"), "ig-story-sticker.png");
            if (background == null && sticker == null) {
                call.reject("missing image");
                return;
            }
            if (background != null) {
                intent.setDataAndType(background, "image/png");
            } else {
                intent.setType("image/png");
            }
            if (sticker != null) {
                intent.putExtra("interactive_asset_uri", sticker);
                activity.grantUriPermission(IG, sticker, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            String top = call.getString("topColor");
            String bottom = call.getString("bottomColor");
            if (top != null) intent.putExtra("top_background_color", top);
            if (bottom != null) intent.putExtra("bottom_background_color", bottom);

            JSObject ret = new JSObject();
            if (intent.resolveActivity(activity.getPackageManager()) == null) {
                ret.put("opened", false);
            } else {
                activity.startActivity(intent);
                ret.put("opened", true);
            }
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("share failed", e);
        }
    }

    private Uri save(String base64, String name) throws Exception {
        if (base64 == null) return null;
        File dir = new File(getContext().getCacheDir(), "ig-story");
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("no cache folder");
        File file = new File(dir, name);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(Base64.decode(base64, Base64.DEFAULT));
        }
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    }
}
