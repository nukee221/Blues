package com.golfformatclub.app.dev;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * The phone's own tab bar (trial). The page asks for it with setTabs; this answers { shown: true } only once the bar
 * is on screen, and the page keeps its own web tabs until then (reviewer: never leave a player with no navigation).
 * The current tab is bold and underlined, not marked by colour alone.
 */
@CapacitorPlugin(name = "TabBar")
public class TabBarPlugin extends Plugin {
    private LinearLayout bar;
    private String current;

    @PluginMethod
    public void setTabs(PluginCall call) {
        JSArray tabs = call.getArray("tabs", new JSArray());
        getActivity().runOnUiThread(() -> {
            try {
                WebView web = getBridge().getWebView();
                ViewGroup parent = (ViewGroup) web.getParent();
                if (bar != null) { parent.removeView(bar); bar = null; }
                if (tabs.length() == 0) {
                    setWebBottom(web, 0);
                    resolveShown(call, false);
                    return;
                }
                bar = new LinearLayout(getContext());
                bar.setOrientation(LinearLayout.HORIZONTAL);
                bar.setBackgroundColor(Color.WHITE);
                int height = dp(64);
                for (int i = 0; i < tabs.length(); i++) {
                    JSONObject t = tabs.getJSONObject(i);
                    String href = t.optString("href");
                    Button b = new Button(getContext());
                    b.setAllCaps(false);
                    b.setText(t.optString("label"));
                    b.setTag(href);
                    b.setBackgroundColor(Color.WHITE);
                    b.setTextColor(Color.BLACK);
                    b.setOnClickListener(v -> {
                        JSObject e = new JSObject();
                        e.put("href", href);
                        notifyListeners("tabTap", e);
                    });
                    bar.addView(b, new LinearLayout.LayoutParams(0, height, 1f));
                }
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, height, Gravity.BOTTOM);
                parent.addView(bar, lp);
                setWebBottom(web, height);
                markCurrent();
                bar.post(() -> resolveShown(call, bar != null && bar.isShown()));
            } catch (Exception e) {
                call.reject("tab bar failed");
            }
        });
    }

    @PluginMethod
    public void setCurrent(PluginCall call) {
        current = call.getString("href");
        getActivity().runOnUiThread(this::markCurrent);
        call.resolve();
    }

    @PluginMethod
    public void setBadge(PluginCall call) {
        String href = call.getString("href");
        int count = call.getInt("count", 0);
        getActivity().runOnUiThread(() -> {
            if (bar == null) return;
            for (int i = 0; i < bar.getChildCount(); i++) {
                Button b = (Button) bar.getChildAt(i);
                if (!String.valueOf(b.getTag()).equals(href)) continue;
                String label = b.getText().toString().replaceAll(" \\(\\d+\\)$", "");
                b.setText(count > 0 ? label + " (" + count + ")" : label);
            }
        });
        call.resolve();
    }

    private void markCurrent() {
        if (bar == null) return;
        for (int i = 0; i < bar.getChildCount(); i++) {
            Button b = (Button) bar.getChildAt(i);
            boolean on = current != null && current.equals(b.getTag());
            b.setTypeface(null, on ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL);
            b.setPaintFlags(on ? b.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG
                               : b.getPaintFlags() & ~android.graphics.Paint.UNDERLINE_TEXT_FLAG);
        }
    }

    private void setWebBottom(View web, int px) {
        ViewGroup.MarginLayoutParams m = (ViewGroup.MarginLayoutParams) web.getLayoutParams();
        m.bottomMargin = px;
        web.setLayoutParams(m);
    }

    private void resolveShown(PluginCall call, boolean shown) {
        JSObject r = new JSObject();
        r.put("shown", shown);
        call.resolve(r);
    }

    private int dp(int v) {
        return Math.round(v * getContext().getResources().getDisplayMetrics().density);
    }
}
