package gg.clawd.client;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;

/** Small drawing kit: rounded boxes at half-pixel detail, text, and Clawd as pixels. */
public final class Gfx {
    public static final int ACCENT = 0xFFFE8455, INK = 0xFF1E1C1F, TEXT = 0xFFF7F1E8, MUTED = 0xFFA59D96, FAINT = 0xFF756E78;
    public static final int BG = 0xF21E1C1F, PANEL = 0xFF262328, RAISED = 0xFF2F2C32, HOVER = 0xFF38343B, LINE = 0xFF3A363E, OK = 0xFF6FCF97, BAD = 0xFFF2706B;
    private Gfx() {}

    public static TextRenderer font() { return MinecraftClient.getInstance().textRenderer; }
    public static int width(String s) { return font().getWidth(s); }
    public static String fit(String s, int max) { return width(s) <= max ? s : font().trimToWidth(s, Math.max(0, max - width("..."))) + "..."; }
    public static void text(DrawContext g, String s, int x, int y, int c) { g.drawText(font(), s, x, y, c, false); }
    public static void textRight(DrawContext g, String s, int x, int y, int c) { text(g, s, x - width(s), y, c); }
    public static void textMid(DrawContext g, String s, int x, int y, int c) { text(g, s, x - width(s) / 2, y, c); }

    public static void round(DrawContext g, int x, int y, int w, int h, int r, int c) {
        if (w <= 0 || h <= 0) return;
        r = Math.min(r, Math.min(w, h) / 2);
        if (r <= 0) { g.fill(x, y, x + w, y + h, c); return; }
        g.getMatrices().pushMatrix();
        g.getMatrices().scale(0.5f, 0.5f);
        int X = x * 2, Y = y * 2, W = w * 2, H = h * 2, R = r * 2;
        g.fill(X, Y + R, X + W, Y + H - R, c);
        for (int i = 0; i < R; i++) {
            double dy = R - i - 0.5;
            int in = (int) Math.round(R - Math.sqrt(R * R - dy * dy));
            g.fill(X + in, Y + i, X + W - in, Y + i + 1, c);
            g.fill(X + in, Y + H - i - 1, X + W - in, Y + H - i, c);
        }
        g.getMatrices().popMatrix();
    }
    public static void card(DrawContext g, int x, int y, int w, int h, int r, int fill, int line) { round(g, x, y, w, h, r, line); round(g, x + 1, y + 1, w - 2, h - 2, r - 1, fill); }

    public static void toggle(DrawContext g, int x, int y, float t) {
        round(g, x, y, 20, 11, 5, mix(0xFF4A454D, ACCENT, t));
        round(g, x + 2 + Math.round(9 * t), y + 2, 7, 7, 3, mix(0xFFC9C1BA, INK, t));
    }

    public static int mix(int a, int b, float t) {
        t = Math.max(0, Math.min(1, t)); int out = 0;
        for (int s = 0; s < 32; s += 8) { int p = a >>> s & 255, q = b >>> s & 255; out |= Math.round(p + (q - p) * t) << s; }
        return out;
    }
    public static int alpha(int c, float a) { return (Math.round((c >>> 24) * Math.max(0, Math.min(1, a))) << 24) | (c & 0xFFFFFF); }

    /** Clawd, drawn from runs of equal pixels. */
    public static void clawd(DrawContext g, int x, int y, float size) {
        g.getMatrices().pushMatrix();
        g.getMatrices().translate(x, y);
        g.getMatrices().scale(size / Logo.SIZE, size / Logo.SIZE);
        for (int i = 0; i < Logo.RUNS.length; i += 4) g.fill(Logo.RUNS[i], Logo.RUNS[i + 1], Logo.RUNS[i] + Logo.RUNS[i + 2], Logo.RUNS[i + 1] + 1, 0xFF000000 | Logo.RUNS[i + 3]);
        g.getMatrices().popMatrix();
    }
}
