package net.minecraft.client.gui;
import java.awt.*; import java.awt.image.BufferedImage; import net.minecraft.client.font.TextRenderer; import org.joml.Matrix3x2fStack;
/** Preview only: the drawing calls the mod uses, on a Java image. */
public class DrawContext {
    public static final int PX = 3; public final BufferedImage img; final Graphics2D g; final Matrix3x2fStack m = new Matrix3x2fStack(); final int w, h; public int depth, scissors;
    public DrawContext(int w, int h) { this.w = w; this.h = h; img = new BufferedImage(w * PX, h * PX, BufferedImage.TYPE_INT_RGB); g = img.createGraphics(); g.setPaint(new GradientPaint(0, 0, new Color(0x7FA7C9), 0, h * PX, new Color(0x5E7F4E))); g.fillRect(0, 0, w * PX, h * PX); }
    public Matrix3x2fStack getMatrices() { return m; } public int getScaledWindowWidth() { return w; } public int getScaledWindowHeight() { return h; }
    int X(float x) { return Math.round((m.tx + x * m.s) * PX); } int Y(float y) { return Math.round((m.ty + y * m.s) * PX); }
    public void fill(int a, int b, int c, int d, int col) { g.setColor(new Color(col, true)); g.fillRect(X(a), Y(b), X(c) - X(a), Y(d) - Y(b)); }
    public void drawText(TextRenderer f, String s, int x, int y, int c, boolean shadow) { if (shadow) text(s, x + 1, y + 1, 0xFF202020); text(s, x, y, c); }
    void text(String s, int x, int y, int c) { if ((c >>> 24) == 0) throw new IllegalStateException("invisible text: " + s); g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON); g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON); g.setFont(TextRenderer.F.deriveFont(8.4f * m.s * PX)); g.setColor(new Color(c, true)); g.drawString(s, X(x), Y(y + 7)); }
    public void enableScissor(int a, int b, int c, int d) { scissors++; g.setClip(X(a), Y(b), X(c) - X(a), Y(d) - Y(b)); } public void disableScissor() { scissors--; g.setClip(null); }
    public void drawItem(net.minecraft.item.ItemStack s, int x, int y) { fill(x + 2, y + 2, x + 14, y + 14, 0xFF7FD0D8); fill(x + 5, y + 5, x + 11, y + 11, 0xFF4E9C8C); }
    public void drawStackOverlay(TextRenderer f, net.minecraft.item.ItemStack s, int x, int y) {}
}
