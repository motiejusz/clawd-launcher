package net.minecraft.client;
import net.minecraft.client.font.TextRenderer; import net.minecraft.client.gui.screen.Screen; import net.minecraft.client.option.*; import net.minecraft.client.network.*; import net.minecraft.client.util.Window; import net.minecraft.client.world.ClientWorld;
public class MinecraftClient {
    static final MinecraftClient I = new MinecraftClient(); public static MinecraftClient getInstance() { return I; }
    public TextRenderer textRenderer = new TextRenderer(); public Screen currentScreen; public ClientPlayerEntity player; public ClientWorld world; public GameOptions options = new GameOptions(); public Keyboard keyboard; public ServerInfo server; public boolean single; final Window win = new Window(); public int fps = 240;
    public MinecraftClient() { options.forwardKey = new KeyBinding(); options.backKey = new KeyBinding(); options.leftKey = new KeyBinding(); options.rightKey = new KeyBinding(); options.jumpKey = new KeyBinding(); options.attackKey = new KeyBinding(); options.useKey = new KeyBinding(); options.sprintKey = new KeyBinding(); }
    public Window getWindow() { return win; } public int getCurrentFps() { return fps; } public boolean isInSingleplayer() { return single; } public ServerInfo getCurrentServerEntry() { return server; } public ClientPlayNetworkHandler getNetworkHandler() { return null; }
    public void setScreen(Screen s) { Screen o = currentScreen; currentScreen = s; if (o != null) o.removed(); }
}
