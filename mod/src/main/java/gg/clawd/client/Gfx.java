package gg.clawd.client;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;

/** Small drawing kit: rounded boxes at half-pixel detail, text, and Clawd as pixels. */
public final class Gfx {
    /** Accent, background, panels and text come from the launcher's theme. The rest is mixed from them. */
    private static final int[] THEME = theme(System.getProperty("clawd.colors", ""));
    public static final int ACCENT = THEME[0], BG = (THEME[1] & 0xFFFFFF) | 0xF2000000, PANEL = THEME[2], TEXT = THEME[3];
    public static final int INK = light(ACCENT) ? 0xFF1A1517 : 0xFFFFFFFF, MUTED = mix(PANEL, TEXT, 0.68f), FAINT = mix(PANEL, TEXT, 0.48f);
    public static final int RAISED = mix(PANEL, TEXT, 0.08f), HOVER = mix(PANEL, TEXT, 0.16f), LINE = mix(PANEL, TEXT, 0.13f), OK = light(PANEL) ? 0xFF1F8F45 : 0xFF6FCF97, BAD = light(PANEL) ? 0xFFC9352C : 0xFFF2706B;
    /** On top of the world instead of on a panel, so always light on dark. */
    public static final int HUD = 0xFFF7F1E8;

    private static int[] theme(String s) {
        int[] c = {0xFFFE8455, 0xFF1A181B, 0xFF252227, 0xFFF7F1E8}; String[] p = s.split(",");
        if (p.length == 4) try { int[] n = new int[4]; for (int i = 0; i < 4; i++) n[i] = 0xFF000000 | Integer.parseInt(p[i], 16); return n; } catch (NumberFormatException e) { return c; }
        return c;
    }
    private static boolean light(int c) { return ((c >> 16 & 255) * 299 + (c >> 8 & 255) * 587 + (c & 255) * 114) / 1000 > 128; }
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
