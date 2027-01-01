package gg.clawd.client;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.option.GameOptions;
import net.minecraft.entity.Entity;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.effect.StatusEffectInstance;
import net.minecraft.item.ItemStack;
import net.minecraft.text.Text;
import net.minecraft.world.World;
import net.minecraft.world.entity.UniquelyIdentifiable;

/** Everything drawn over the game. Values that do not change every frame are refreshed ten times a second. */
public final class Hud {
    private static final ArrayDeque<Long> LEFT = new ArrayDeque<>(), RIGHT = new ArrayDeque<>();
    private static final long[] FRAMES = new long[400];
    private static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm");
    private static int frames, low;
    private static long lastFrame, lastText, joined;
    private static double px, pz, speed;
    private static final List<Line> LINES = new ArrayList<>();
    private record Line(Modules.Module m, List<String> text) {}
    private Hud() {}

    public static int low() { return low; }
    public static synchronized void click(int button) { if (button == 0) LEFT.add(System.currentTimeMillis()); else if (button == 1) RIGHT.add(System.currentTimeMillis()); }
    private static synchronized int cps(ArrayDeque<Long> q) { long min = System.currentTimeMillis() - 1000; while (!q.isEmpty() && q.peek() < min) q.poll(); return q.size(); }

    public static void tick(MinecraftClient mc) {
        Entity p = mc.player;
        if (p == null) { joined = 0; return; }
        if (joined == 0) { joined = System.currentTimeMillis(); px = p.getX(); pz = p.getZ(); }
        double dx = p.getX() - px, dz = p.getZ() - pz;
        px = p.getX(); pz = p.getZ();
        speed += (Math.min(200, Math.sqrt(dx * dx + dz * dz) * 20) - speed) * 0.25;
    }

    public static void render(DrawContext g) {
        long now = System.nanoTime();
        if (lastFrame != 0) FRAMES[frames++ % FRAMES.length] = now - lastFrame;
        lastFrame = now;
        MinecraftClient mc = MinecraftClient.getInstance();
        if (mc.player == null || mc.options.hudHidden) return;
        if (now - lastText > 100_000_000L) { lastText = now; refresh(mc, false); }
        if (!(mc.currentScreen instanceof ClawdScreen)) draw(g, mc, false);
        Toasts.render(g);
    }

    /** sample = the HUD editor is open: every widget that is on shows something, even if there is nothing to show right now. */
    static void refresh(MinecraftClient mc, boolean sample) {
        if (frames > 20) { int n = Math.min(frames, FRAMES.length); long[] s = Arrays.copyOf(FRAMES, n); Arrays.sort(s); long worst = s[Math.max(0, n - 1 - n / 100)]; low = worst > 0 ? (int) (1_000_000_000L / worst) : 0; }
        LINES.clear();
        Entity p = mc.player;
        if (Modules.FPS.on()) line(Modules.FPS, mc.getCurrentFps() + " FPS" + (Modules.FPS.flag("low") ? "  " + low + " " + Lang.t("low") : ""));
        if (Modules.CPS.on()) line(Modules.CPS, cps(LEFT) + (Modules.CPS.flag("right") ? " | " + cps(RIGHT) : "") + " CPS");
        if (Modules.PING.on()) { int ms = ping(mc); if (ms >= 0 || sample) line(Modules.PING, Math.max(0, ms) + " ms"); }
        if (Modules.COORDS.on()) {
            double x = p == null ? 0 : p.getX(), y = p == null ? 64 : p.getY(), z = p == null ? 0 : p.getZ();
            List<String> t = new ArrayList<>(); t.add(String.format("%d, %d, %d", (int) Math.floor(x), (int) Math.floor(y), (int) Math.floor(z)));
            if (Modules.COORDS.flag("facing")) t.add(facing(p == null ? 0 : p.getYaw()));
            LINES.add(new Line(Modules.COORDS, t));
        }
        if (Modules.SPEED.on()) line(Modules.SPEED, String.format("%.1f b/s", speed));
        if (Modules.SERVER.on()) { String s = ClawdClient.server(mc); if (sample && s.isEmpty()) s = "play.example.com"; if (!s.isEmpty()) line(Modules.SERVER, s.equals("singleplayer") ? Lang.t("Singleplayer") : s); }
        if (Modules.CLOCK.on()) line(Modules.CLOCK, LocalTime.now().format(HM));
        if (Modules.DAY.on()) { World w = mc.world; long t = w == null ? 0 : w.getTimeOfDay(); long m = ((t % 24000 + 6000) % 24000) * 60 / 1000; line(Modules.DAY, String.format("%s %d  %02d:%02d", Lang.t("Day"), t / 24000 + 1, m / 60, m % 60)); }
        if (Modules.SESSION.on()) { long s = joined == 0 ? 0 : (System.currentTimeMillis() - joined) / 1000; line(Modules.SESSION, String.format("%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)); }
        if (Modules.MEMORY.on()) { Runtime r = Runtime.getRuntime(); line(Modules.MEMORY, (r.totalMemory() - r.freeMemory()) / 1048576 + " / " + r.maxMemory() / 1048576 + " MB"); }
        if (Modules.EFFECTS.on()) { List<String> t = effects(p); if (t.isEmpty() && sample) t.add(Lang.t("Potion effects") + " 1:30"); if (!t.isEmpty()) LINES.add(new Line(Modules.EFFECTS, t)); }
    }
    private static void line(Modules.Module m, String s) { LINES.add(new Line(m, List.of(s))); }

    private static int ping(MinecraftClient mc) {
        if (mc.getNetworkHandler() == null || mc.isInSingleplayer()) return -1;
        PlayerListEntry e = mc.getNetworkHandler().getPlayerListEntry(((UniquelyIdentifiable) mc.player).getUuid());
        return e == null ? -1 : e.getLatency();
    }
    static String facing(float yaw) {
        int i = Math.floorMod(Math.round(yaw / 90f), 4);
        return Lang.t(new String[] { "South", "West", "North", "East" }[i]) + new String[] { " +Z", " -X", " -Z", " +X" }[i];
    }
    private static List<String> effects(Entity p) {
        List<String> out = new ArrayList<>();
        if (p instanceof LivingEntity l) for (Object o : l.getStatusEffects()) {
            StatusEffectInstance e = (StatusEffectInstance) o; int s = e.getDuration() / 20;
            Text name = Text.translatable(e.getTranslationKey());
            out.add(name.getString() + (e.getAmplifier() > 0 ? " " + (e.getAmplifier() + 1) : "") + (e.isInfinite() ? "" : String.format("  %d:%02d", s / 60, s % 60)));
        }
        return out;
    }

    /* ---- drawing: widgets live in HUD pixels, scaled by the size option ---- */
    static float scale() { return Modules.STYLE.num("scale"); }
    static int left(Modules.Module m, int screenW) { return Math.round(m.x() * (screenW / scale() - m.w)); }
    static int top(Modules.Module m, int screenH) { return Math.round(m.y() * (screenH / scale() - m.h)); }

    static void draw(DrawContext g, MinecraftClient mc, boolean edit) {
        int W = g.getScaledWindowWidth(), H = g.getScaledWindowHeight();
        g.getMatrices().pushMatrix();
        g.getMatrices().scale(scale(), scale());
        for (Line l : LINES) {
            Modules.Module m = l.m; if (!m.on()) continue;
            int w = 0; for (String s : l.text) w = Math.max(w, Gfx.width(s));
            m.w = w + 8; m.h = l.text.size() * 10 + 4;
            int x = left(m, W), y = top(m, H); box(g, x, y, m.w, m.h);
            boolean right = m.x() > 0.66f;
            for (int i = 0; i < l.text.size(); i++) { String s = l.text.get(i); put(g, s, right ? x + m.w - 4 - Gfx.width(s) : x + 4, y + 3 + i * 10, i == 0 ? Gfx.HUD : 0xFFB9B0A8); }
        }
        if (Modules.KEYS.on()) keys(g, mc, W, H);
        if (Modules.ARMOR.on()) armor(g, mc, W, H, edit);
        g.getMatrices().popMatrix();
    }
    private static void box(DrawContext g, int x, int y, int w, int h) { if (Modules.STYLE.flag("background")) Gfx.round(g, x, y, w, h, 3, 0x8C1E1C1F); }
    private static void put(DrawContext g, String s, int x, int y, int c) { g.drawText(Gfx.font(), s, x, y, c, Modules.STYLE.flag("shadow")); }

    private static void keys(DrawContext g, MinecraftClient mc, int W, int H) {
        Modules.Module m = Modules.KEYS; GameOptions o = mc.options; boolean mouse = m.flag("mouse"), space = m.flag("space");
        m.w = 62; m.h = 41 + (mouse ? 21 : 0) + (space ? 13 : 0);
        int x = left(m, W), y = top(m, H);
        key(g, "W", x + 21, y, 20, 20, o.forwardKey.isPressed());
        key(g, "A", x, y + 21, 20, 20, o.leftKey.isPressed()); key(g, "S", x + 21, y + 21, 20, 20, o.backKey.isPressed()); key(g, "D", x + 42, y + 21, 20, 20, o.rightKey.isPressed());
        int yy = y + 42;
        if (mouse) { key(g, "LMB", x, yy, 30, 20, o.attackKey.isPressed()); key(g, "RMB", x + 32, yy, 30, 20, o.useKey.isPressed()); yy += 21; }
        if (space) key(g, "", x, yy, 62, 12, o.jumpKey.isPressed());
    }
    private static void key(DrawContext g, String s, int x, int y, int w, int h, boolean down) {
        Gfx.round(g, x, y, w, h, 3, down ? Gfx.ACCENT : 0x8C1E1C1F);
        if (s.isEmpty()) Gfx.round(g, x + w / 2 - 9, y + h / 2 - 1, 18, 2, 1, down ? Gfx.INK : Gfx.HUD); else Gfx.textMid(g, s, x + w / 2, y + h / 2 - 4, down ? Gfx.INK : Gfx.HUD);
    }

    private static void armor(DrawContext g, MinecraftClient mc, int W, int H, boolean edit) {
        List<ItemStack> items = new ArrayList<>();
        if (mc.player != null) { LivingEntity l = mc.player; EquipmentSlot[] slots = EquipmentSlot.class.getEnumConstants(); for (int i : new int[] { 5, 4, 3, 2, 0 }) { ItemStack s = l.getEquippedStack(slots[i]); if (!s.isEmpty()) items.add(s); } } // head, chest, legs, feet, main hand
        Modules.Module m = Modules.ARMOR; boolean pct = m.flag("percent");
        int n = items.isEmpty() ? (edit ? 4 : 0) : items.size(); if (n == 0) return;
        m.w = pct ? 50 : 22; m.h = n * 17 + 4;
        int x = left(m, W), y = top(m, H); box(g, x, y, m.w, m.h);
        for (int i = 0; i < n; i++) {
            int yy = y + 2 + i * 17; boolean has = i < items.size();
            if (has) { g.drawItem(items.get(i), x + m.w - 19, yy); g.drawStackOverlay(Gfx.font(), items.get(i), x + m.w - 19, yy); } else Gfx.round(g, x + m.w - 18, yy + 1, 14, 14, 3, Gfx.LINE);
            if (!pct) continue;
            int max = has ? items.get(i).getMaxDamage() : 100; if (max <= 0) continue;
            int p = has ? Math.round(100f * (max - items.get(i).getDamage()) / max) : 100; String s = p + "%";
            put(g, s, x + m.w - 22 - Gfx.width(s), yy + 5, p > 50 ? Gfx.HUD : p > 20 ? 0xFFF2C94C : 0xFFFF6F66);
        }
    }
}
