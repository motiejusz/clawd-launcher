package gg.clawd.client;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Nothing in this mod may take the game down. A part that keeps failing is switched off and says so once in the log. */
public final class Safe {
    private static final Map<String, Integer> FAILS = new ConcurrentHashMap<>();
    private static final int LIMIT = 3;
    private Safe() {}

    public static boolean off(String part) { return FAILS.getOrDefault(part, 0) >= LIMIT; }

    public static void run(String part, Runnable r) {
        if (off(part)) return;
        try { r.run(); } catch (Throwable t) { fail(part, t); }
    }

    public static void fail(String part, Throwable t) {
        int n = FAILS.merge(part, 1, Integer::sum);
        if (n == 1) { System.err.println("[Clawd] " + part + " failed: " + t); t.printStackTrace(); }
        if (n == LIMIT) System.err.println("[Clawd] " + part + " is switched off for this session");
    }
}
