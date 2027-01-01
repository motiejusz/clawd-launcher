package gg.clawd.client;

import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.io.Reader;
import java.io.Writer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;

/** Every feature, its options and where its settings live (config/clawd.properties in the instance). */
public final class Modules {
    public static final List<Module> ALL = new ArrayList<>();
    static final Properties FILE = new Properties();
    private static final File PATH = new File("config", "clawd.properties");

    // x and y are fractions of the free space: 0 = left/top, 1 = right/bottom
    public static final Module FPS = hud("fps", "FPS", "Frames per second", true, 0.01f, 0.02f).toggle("low", "Show 1% low", false);
    public static final Module CPS = hud("cps", "CPS", "Clicks per second", false, 0.01f, 0.08f).toggle("right", "Show right clicks", true);
    public static final Module PING = hud("ping", "Ping", "Delay to the server", false, 0.01f, 0.14f);
    public static final Module COORDS = hud("coords", "Coordinates", "Where you are and which way you face", true, 0.01f, 0.20f).toggle("facing", "Show direction", true);
    public static final Module SPEED = hud("speed", "Speed", "Blocks per second", false, 0.01f, 0.32f);
    public static final Module KEYS = hud("keys", "Keystrokes", "The movement keys and mouse buttons you press", false, 0.01f, 0.60f).toggle("mouse", "Show mouse buttons", true).toggle("space", "Show space bar", true);
    public static final Module ARMOR = hud("armor", "Armor", "Armor and held item with durability", true, 0.99f, 0.75f).toggle("percent", "Show percent", true);
    public static final Module EFFECTS = hud("effects", "Potion effects", "Active effects and time left", false, 0.99f, 0.30f);
    public static final Module SERVER = hud("server", "Server address", "The server you are on", false, 0.5f, 0.01f);
    public static final Module CLOCK = hud("clock", "Clock", "Your local time", false, 0.99f, 0.02f);
    public static final Module DAY = hud("day", "World day", "Day number and time in the world", false, 0.99f, 0.08f);
    public static final Module SESSION = hud("session", "Session time", "How long you have been playing", false, 0.99f, 0.14f);
    public static final Module MEMORY = hud("memory", "Memory", "Memory Minecraft is using", false, 0.99f, 0.20f);
    public static final Module PHYSICS = world("physics", "Item physics", "Dropped items lie down and tumble as they fall", true).slider("speed", "Tumble speed", 0.25f, 2f, 1f);
    public static final Module ZOOM = world("zoom", "Zoom", "Hold C to zoom in smoothly", true).slider("level", "Zoom level", 2f, 10f, 4f);
    public static final Module SPRINT = world("sprint", "Toggle sprint", "Sprint whenever you walk forward", false);
    public static final Module NO_TILT = world("notilt", "No hurt shake", "The view stays still when you take damage", false);
    public static final Module MESSAGES = world("messages", "Friend messages", "Show a message from a friend while you play", true);
    public static final Module STYLE = new Module("style", "HUD style", "Looks shared by everything on the HUD", true, false, 0, 0).slider("scale", "Size", 0.6f, 2f, 1f).toggle("background", "Background", true).toggle("shadow", "Text shadow", true);

    private Modules() {}
    private static Module hud(String id, String name, String text, boolean on, float x, float y) { Module m = new Module(id, name, text, on, true, x, y); ALL.add(m); return m; }
    private static Module world(String id, String name, String text, boolean on) { Module m = new Module(id, name, text, on, false, 0, 0); ALL.add(m); return m; }

    public static void load() {
        if (PATH.isFile()) try (Reader r = new FileReader(PATH)) { FILE.load(r); } catch (Exception e) { Safe.fail("settings", e); }
    }
    public static void save() {
        Safe.run("save", () -> {
            PATH.getParentFile().mkdirs();
            try (Writer w = new FileWriter(PATH)) { FILE.store(w, "Clawd Client"); } catch (Exception e) { throw new RuntimeException(e); }
        });
    }

    public record Option(String id, String name, boolean slider, float min, float max, float def) {}

    public static final class Module {
        public final String id, name, text;
        public final boolean hud;
        private final boolean defOn;
        private final float defX, defY;
        public final Map<String, Option> options = new LinkedHashMap<>();
        /** Size in HUD pixels, measured the last time it was drawn. */
        public int w = 40, h = 14;
        public float anim = -1f;

        Module(String id, String name, String text, boolean on, boolean hud, float x, float y) { this.id = id; this.name = name; this.text = text; this.defOn = on; this.hud = hud; this.defX = x; this.defY = y; }
        Module toggle(String k, String label, boolean def) { options.put(k, new Option(k, label, false, 0, 1, def ? 1 : 0)); return this; }
        Module slider(String k, String label, float min, float max, float def) { options.put(k, new Option(k, label, true, min, max, def)); return this; }

        private float get(String k, float def) {
            String s = FILE.getProperty(id + "." + k);
            if (s == null) return def;
            try { float v = Float.parseFloat(s); return Float.isFinite(v) ? v : def; } catch (NumberFormatException e) { return def; }
        }
        private void put(String k, float v) { FILE.setProperty(id + "." + k, String.valueOf(v)); }

        public boolean on() { return get("on", defOn ? 1 : 0) > 0.5f; }
        public void on(boolean v) { put("on", v ? 1 : 0); }
        public float num(String k) { Option o = options.get(k); return Math.max(o.min, Math.min(o.max, get("o." + k, o.def))); }
        public void num(String k, float v) { Option o = options.get(k); put("o." + k, Math.max(o.min, Math.min(o.max, v))); }
        public boolean flag(String k) { return num(k) > 0.5f; }
        public float x() { return Math.max(0, Math.min(1, get("x", defX))); }
        public float y() { return Math.max(0, Math.min(1, get("y", defY))); }
        public void at(float x, float y) { put("x", Math.max(0, Math.min(1, x))); put("y", Math.max(0, Math.min(1, y))); }
        public void reset() { FILE.keySet().removeIf(k -> String.valueOf(k).startsWith(id + ".")); }
    }
}
