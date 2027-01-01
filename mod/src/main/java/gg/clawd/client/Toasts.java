package gg.clawd.client;

import net.minecraft.client.gui.DrawContext;

/** One message from a friend at a time, sliding in at the top right. */
public final class Toasts {
    private static volatile String title, body, from;
    private static volatile long at;
    private static final float SHOW = 6f;
    private Toasts() {}

    public static void show(String uuid, String name, String text) { if (!Modules.MESSAGES.on()) return; from = uuid; title = name; body = text; at = System.nanoTime(); }
    /** The friend whose message is on screen right now, so Right Shift can open that chat. */
    public static String current() { return title != null && (System.nanoTime() - at) / 1e9f < SHOW ? from : null; }
    public static void clear() { title = null; }

    static void render(DrawContext g) {
        String t = title, b = body; if (t == null) return;
        float s = (System.nanoTime() - at) / 1e9f; if (s > SHOW) { title = null; return; }
        float k = Math.min(1, Math.min(s / 0.35f, (SHOW - s) / 0.3f)); k = 1 - (1 - k) * (1 - k) * (1 - k);
        int w = 168, x = g.getScaledWindowWidth() - Math.round((w + 6) * k), y = 6;
        Gfx.card(g, x, y, w, 34, 5, 0xF0262328, Gfx.ACCENT);
        Gfx.clawd(g, x + 5, y + 5, 24);
        Gfx.text(g, Gfx.fit(t, w - 76), x + 34, y + 7, Gfx.TEXT);
        Gfx.textRight(g, "R-Shift", x + w - 6, y + 7, Gfx.FAINT);
        Gfx.text(g, Gfx.fit(b, w - 42), x + 34, y + 19, Gfx.MUTED);
    }
}
