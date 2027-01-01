package gg.clawd.client;

/** Hold C. Eases in and out so the view glides instead of jumping. */
public final class Zoom {
    public static volatile boolean held;
    private static float amount;
    private static long last;
    private Zoom() {}

    public static float apply(float fov) {
        long now = System.nanoTime();
        float dt = last == 0 ? 0 : Math.min(0.1f, (now - last) / 1e9f);
        last = now;
        amount += ((held ? 1f : 0f) - amount) * (1f - (float) Math.exp(-dt * 14f));
        if (amount < 0.002f) return fov;
        return fov / (1f + (Modules.ZOOM.num("level") - 1f) * amount);
    }
}
