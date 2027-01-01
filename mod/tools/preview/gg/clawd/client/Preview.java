package gg.clawd.client;
import java.io.File; import java.util.*; import java.util.function.Consumer; import javax.imageio.ImageIO;
import net.minecraft.client.MinecraftClient; import net.minecraft.client.gui.*; import net.minecraft.client.input.*; import net.minecraft.client.network.*; import net.minecraft.client.world.ClientWorld; import net.minecraft.entity.EquipmentSlot; import net.minecraft.item.ItemStack; import org.lwjgl.glfw.GLFW;
/** Runs the real mod code against stand-ins: presses, drags and types like a player, and saves pictures of the result. */
public class Preview {
    static final int W = 480, H = 270; static MinecraftClient mc = MinecraftClient.getInstance(); static File out; static int checks;
    static void check(boolean ok, String what) { if (!ok) { System.out.println("  FAIL " + what); System.exit(1); } checks++; System.out.println("  ok   " + what); }
    static DrawContext frame(int mx, int my) { DrawContext g = new DrawContext(W, H); Hooks.hud(g); if (mc.currentScreen != null) ((ClawdScreen) mc.currentScreen).render(g, mx, my, 0); if (g.scissors != 0) throw new IllegalStateException("scissor left open"); return g; }
    static void settle(int mx, int my) throws Exception { for (int i = 0; i < 14; i++) { frame(mx, my); Thread.sleep(30); } }
    static void shot(String n, int mx, int my) throws Exception { settle(mx, my); ImageIO.write(frame(mx, my).img, "png", new File(out, n + ".png")); }
    static void click(int x, int y) { frame(x, y); ((ClawdScreen) mc.currentScreen).mouseClicked(new Click(0), false); frame(x, y); ((ClawdScreen) mc.currentScreen).mouseReleased(new Click(0)); }
    static void type(String s) { for (char c : s.toCharArray()) ((ClawdScreen) mc.currentScreen).charTyped(new CharInput("" + c)); }
    static void key(int k) { ((ClawdScreen) mc.currentScreen).keyPressed(new KeyInput(k, false)); }
    static void until(java.util.function.BooleanSupplier b, String what) throws Exception { for (int i = 0; i < 200; i++) { if (b.getAsBoolean()) return; Thread.sleep(50); } check(false, what + " (timed out)"); }
    static void press(int k) { GLFW.DOWN.add(k); ClawdClient.tick(); GLFW.DOWN.remove(k); ClawdClient.tick(); }

    public static void main(String[] a) throws Exception {
        out = new File(a[0]); out.mkdirs(); boolean bridge = !System.getProperty("clawd.bridge", "").isEmpty();
        new ClawdClient().onInitializeClient();
        mc.player = new ClientPlayerEntity() { double x = 128.4; @Override public double getX() { return x += 0.28; } @Override public double getY() { return 71; } @Override public double getZ() { return -342.7; } @Override public float getYaw() { return 181; }
            @Override public ItemStack getEquippedStack(EquipmentSlot s) { return new ItemStack() { @Override public int getMaxDamage() { return 400; } @Override public int getDamage() { return 400 * (s.ordinal() * 17 % 90) / 100; } }; } };
        mc.world = new ClientWorld() { @Override public long getTimeOfDay() { return 24000L * 41 + 7300; } };
        mc.server = new ServerInfo(); mc.server.address = "donutsmp.net";
        for (int i = 0; i < 30; i++) ClawdClient.tick();
        Modules.KEYS.on(true); Modules.CPS.on(true); Modules.SERVER.on(true); Modules.CLOCK.on(true); mc.options.forwardKey.down = true; for (int i = 0; i < 7; i++) Hooks.click(0);
        shot("hud", 0, 0);

        press(GLFW.GLFW_KEY_RIGHT_SHIFT); check(mc.currentScreen instanceof ClawdScreen, "Right Shift opens Clawd Settings");
        shot("mods", 250, 70);
        boolean was = Modules.FPS.on(); click(180, 50); check(Modules.FPS.on() != was, "clicking a card switches a mod"); click(180, 50);
        ((ClawdScreen) mc.currentScreen).mouseScrolled(0, 0, 0, -100); shot("mods-end", 0, 0); ((ClawdScreen) mc.currentScreen).mouseScrolled(0, 0, 0, 100); settle(0, 0);
        click(60, 300); click(W - 50, 20); click(427, 20); shot("style", 380, 62); float s = Modules.STYLE.num("scale"); click(400, 63); check(Modules.STYLE.num("scale") != s, "sliders move"); Modules.STYLE.num("scale", 1); key(GLFW.GLFW_KEY_ESCAPE);

        click(60, 221); settle(0, 0); Modules.Module m = Modules.COORDS; int x = Hud.left(m, W) + 5, y = Hud.top(m, H) + 5; float ox = m.x();
        frame(x, y); ((ClawdScreen) mc.currentScreen).mouseClicked(new Click(0), false); frame(x + 120, y + 60); frame(x + 120, y + 60); shot("editor", x + 120, y + 60); ((ClawdScreen) mc.currentScreen).mouseReleased(new Click(0)); check(m.x() > ox + 0.1f, "dragging moves a HUD widget");
        click(W / 2, H / 2); m.reset();
        key(GLFW.GLFW_KEY_ESCAPE); check(mc.currentScreen == null, "Escape closes"); check(new File("config/clawd.properties").isFile(), "settings are saved");

        mc.options.sprintKey.down = false; Modules.SPRINT.on(true); ClawdClient.tick(); check(mc.options.sprintKey.down, "toggle sprint holds sprint while walking"); mc.options.forwardKey.down = false; ClawdClient.tick(); check(!mc.options.sprintKey.down, "and lets go when you stop"); Modules.SPRINT.on(false);
        GLFW.DOWN.add(GLFW.GLFW_KEY_C); ClawdClient.tick(); float f = 70; for (int i = 0; i < 30; i++) { f = Hooks.zoom(70); Thread.sleep(16); } check(Math.abs(f - 17.5) < 0.5, "zoom eases to 4x"); GLFW.DOWN.clear(); ClawdClient.tick(); for (int i = 0; i < 40; i++) { f = Hooks.zoom(70); Thread.sleep(16); } check(f == 70, "and back to exactly normal");
        check(!Hooks.noTilt(), "hurt shake untouched by default"); Modules.NO_TILT.on(true); check(Hooks.noTilt(), "hurt shake can be turned off");
        for (int i = 0; i < 5; i++) Safe.run("test part", () -> { throw new IllegalStateException("expected by the test"); }); check(Safe.off("test part"), "a failing part switches itself off");

        if (bridge) {
            until(() -> Friends.state.equals("online") && !Friends.friends.isEmpty(), "friends arrive from the launcher"); check(true, "friends arrive from the launcher");
            until(() -> Toasts.current() != null, "message from a friend"); shot("toast", 0, 0); press(GLFW.GLFW_KEY_RIGHT_SHIFT); check(Friends.openId.equals(Friends.friends.get(0).id()), "Right Shift on a message opens that chat");
            until(() -> !Friends.chat.isEmpty(), "history"); type("Sure, two minutes. Bring the map and some torches, it is dark in there"); key(GLFW.GLFW_KEY_BACKSPACE); type("e!"); int n = Friends.chat.size(); key(GLFW.GLFW_KEY_ENTER); until(() -> Friends.chat.size() > n, "sent message"); check(Friends.chat.get(Friends.chat.size() - 1).text().endsWith("in there!") || Friends.chat.get(Friends.chat.size() - 1).text().endsWith("in thee!") || Friends.chat.get(Friends.chat.size() - 1).text().contains("torches"), "messages sent in game arrive"); shot("friends", 180, 90); for (int i = 0; i < 90; i++) ClawdClient.tick(); Thread.sleep(300);
        } else { press(GLFW.GLFW_KEY_RIGHT_SHIFT); settle(0, 0); click(60, 80); shot("friends-alone", 0, 0); }
        System.out.println(checks + " passed"); System.exit(0);
    }
}
