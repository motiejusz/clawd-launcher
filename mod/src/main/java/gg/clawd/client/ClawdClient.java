package gg.clawd.client;

import net.fabricmc.api.ClientModInitializer;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.GameMenuScreen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.network.ServerInfo;
import org.lwjgl.glfw.GLFW;

/** Entry point and the once-per-tick work: menu key, toggle sprint, and telling the launcher what is going on. */
public final class ClawdClient implements ClientModInitializer {
    private static boolean menuKeyDown;
    private static String lastServer = null;
    private static int ticks;
    private static boolean holdingSprint;

    @Override
    public void onInitializeClient() {
        Safe.run("start", () -> { Modules.load(); Bridge.start(); });
    }

    public static void tick() {
        Safe.run("tick", () -> {
            MinecraftClient mc = MinecraftClient.getInstance();
            if (mc == null || mc.getWindow() == null) return;
            long window = mc.getWindow().getHandle();
            boolean down = GLFW.glfwGetKey(window, GLFW.GLFW_KEY_RIGHT_SHIFT) == GLFW.GLFW_PRESS;
            boolean free = mc.currentScreen == null || mc.currentScreen instanceof TitleScreen || mc.currentScreen instanceof GameMenuScreen;
            if (down && !menuKeyDown && free) mc.setScreen(new ClawdScreen(mc.currentScreen));
            menuKeyDown = down;

            Zoom.held = mc.currentScreen == null && Modules.ZOOM.on() && GLFW.glfwGetKey(window, GLFW.GLFW_KEY_C) == GLFW.GLFW_PRESS;
            sprint(mc);
            Hud.tick(mc);
            if (++ticks % 40 == 0) report(mc);
        });
    }

    private static void sprint(MinecraftClient mc) {
        boolean want = Modules.SPRINT.on() && mc.player != null && mc.currentScreen == null && mc.options.forwardKey.isPressed();
        if (want) mc.options.sprintKey.setPressed(true);
        else if (holdingSprint) mc.options.sprintKey.setPressed(false);
        holdingSprint = want;
    }

    private static void report(MinecraftClient mc) {
        if (mc.player != null) Bridge.send("fps", String.valueOf(mc.getCurrentFps()), String.valueOf(Hud.low()));
        String server = server(mc);
        if (!server.equals(lastServer)) { lastServer = server; Bridge.send("server", server); }
    }

    /** "" in the menus, "singleplayer", or the address as typed. */
    public static String server(MinecraftClient mc) {
        if (mc.player == null) return "";
        if (mc.isInSingleplayer()) return "singleplayer";
        ServerInfo s = mc.getCurrentServerEntry();
        return s == null || s.address == null ? "multiplayer" : s.address;
    }
}
