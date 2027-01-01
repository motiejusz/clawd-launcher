package net.minecraft.client.font;
import java.awt.Font; import java.awt.font.FontRenderContext;
public class TextRenderer { public static final Font F = new Font("SansSerif", Font.PLAIN, 8); static final FontRenderContext C = new FontRenderContext(null, true, true);
    public int getWidth(String s) { return (int) Math.ceil(F.deriveFont(8.4f).getStringBounds(s, C).getWidth()); }
    public String trimToWidth(String s, int w) { while (!s.isEmpty() && getWidth(s) > w) s = s.substring(0, s.length() - 1); return s; } }
