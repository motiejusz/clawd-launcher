package gg.clawd.client;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.Click;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.input.CharInput;
import net.minecraft.client.input.KeyInput;
import net.minecraft.text.Text;
import org.lwjgl.glfw.GLFW;

/** Right Shift: mods with their options, the HUD editor, and friends. Drawn by hand so it looks like the launcher. */
public final class ClawdScreen extends Screen {
    private enum Tab { MODS, FRIENDS }
    private record Hit(int x, int y, int w, int h, Runnable run) { boolean has(int mx, int my) { return mx >= x && mx < x + w && my >= y && my < y + h; } }
    private static Tab tab = Tab.MODS;
    private static boolean hudOnly; // filter on the Mods page

    private final Screen back;
    private final long opened = System.nanoTime();
    private final List<Hit> hits = new ArrayList<>();
    private Modules.Module detail, slideModule, dragging;
    private Modules.Option slideOption;
    private int slideX, slideW, grabX, grabY;
    private boolean editor, typingName;
    private float scroll, scrollTo;
    private int contentH, viewH, chatSize = -1;
    private String draft = "", name = "";
    private int mx, my;
    private long last = System.nanoTime();
    private float dt;

    public ClawdScreen(Screen back) {
        super(Text.literal("Clawd"));
        this.back = back;
        String from = Toasts.current();
        if (from != null) { tab = Tab.FRIENDS; openChat(from); Toasts.clear(); }
        else if (!Friends.openId.isEmpty()) openChat(Friends.openId);
    }

    @Override public boolean shouldPause() { return false; }
    @Override public void close() { MinecraftClient.getInstance().setScreen(back); }
    @Override public void removed() { Modules.save(); Bridge.send("open", ""); }

    /* ------------------------------------ frame ------------------------------------ */
    @Override public void render(DrawContext g, int mouseX, int mouseY, float delta) {
        mx = mouseX; my = mouseY;
        long now = System.nanoTime(); dt = Math.min(0.1f, (now - last) / 1e9f); last = now;
        Safe.run("menu", () -> frame(g));
    }
    private float ease(float from, float to) { return from + (to - from) * (1 - (float) Math.exp(-dt * 18)); }

    private void frame(DrawContext g) {
        hits.clear();
        if (editor) { editor(g); return; }
        int W = g.getScaledWindowWidth(), H = g.getScaledWindowHeight();
        int w = Math.min(430, W - 16), h = Math.min(260, H - 16);
        float k = Math.min(1, (System.nanoTime() - opened) / 2.2e8f); k = 1 - (1 - k) * (1 - k) * (1 - k);
        int x = (W - w) / 2, y = (H - h) / 2 + Math.round((1 - k) * 14);
        g.fill(0, 0, W, H, Gfx.alpha(0x66000000, k));
        Gfx.card(g, x, y, w, h, 8, Gfx.BG, Gfx.LINE);

        /* sidebar */
        int sw = 92;
        Gfx.clawd(g, x + 9, y + 9, 24); Gfx.text(g, "Clawd", x + 38, y + 17, Gfx.TEXT);
        side(g, x + 6, y + 44, sw - 6, Lang.t("Mods"), tab == Tab.MODS, 0, () -> { tab = Tab.MODS; detail = null; scrollTo = scroll = 0; });
        side(g, x + 6, y + 66, sw - 6, Lang.t("Friends"), tab == Tab.FRIENDS, Friends.unread(), () -> { tab = Tab.FRIENDS; scrollTo = scroll = 0; });
        side(g, x + 6, y + h - 46, sw - 6, Lang.t("Move HUD"), false, 0, () -> { editor = true; Hud.refresh(MinecraftClient.getInstance(), true); });
        side(g, x + 6, y + h - 26, sw - 6, Lang.t("Close"), false, 0, this::close);

        int cx = x + sw + 8, cw = w - sw - 16, cy = y + 8, ch = h - 16;
        if (tab == Tab.FRIENDS) friends(g, cx, cy, cw, ch); else if (detail != null) detail(g, cx, cy, cw, ch); else mods(g, cx, cy, cw, ch);
    }
    private void side(DrawContext g, int x, int y, int w, String s, boolean on, int badge, Runnable run) {
        boolean hov = add(x, y, w, 18, run);
        if (on) Gfx.round(g, x, y, w, 18, 5, Gfx.ACCENT); else if (hov) Gfx.round(g, x, y, w, 18, 5, Gfx.RAISED);
        Gfx.text(g, Gfx.fit(s, w - 14), x + 8, y + 5, on ? Gfx.INK : hov ? Gfx.TEXT : Gfx.MUTED);
        if (badge > 0) { String n = badge > 9 ? "9+" : "" + badge; int bw = Gfx.width(n) + 6; Gfx.round(g, x + w - bw - 4, y + 4, bw, 11, 5, on ? Gfx.INK : Gfx.ACCENT); Gfx.text(g, n, x + w - bw - 1, y + 6, on ? Gfx.ACCENT : Gfx.INK); }
    }
    private boolean add(int x, int y, int w, int h, Runnable run) { Hit t = new Hit(x, y, w, h, run); hits.add(t); return t.has(mx, my); }
    private boolean button(DrawContext g, int x, int y, int w, int h, String s, boolean primary, Runnable run) {
        boolean hov = add(x, y, w, h, run);
        Gfx.round(g, x, y, w, h, 4, primary ? Gfx.mix(Gfx.ACCENT, 0xFFFFFFFF, hov ? 0.15f : 0) : hov ? Gfx.HOVER : Gfx.RAISED);
        Gfx.textMid(g, s, x + w / 2, y + (h - 8) / 2, primary ? Gfx.INK : Gfx.TEXT); return hov;
    }

    /* ------------------------------------- mods ------------------------------------- */
    private void mods(DrawContext g, int x, int y, int w, int h) {
        Gfx.text(g, Lang.t("Mods"), x, y + 4, Gfx.TEXT);
        button(g, x + w - 62, y, 62, 15, Lang.t("HUD style"), false, () -> detail = Modules.STYLE);
        button(g, x + w - 62 - 52, y, 48, 15, Lang.t(hudOnly ? "HUD" : "All"), hudOnly, () -> { hudOnly = !hudOnly; scrollTo = 0; });
        int top = y + 21, gap = 5, cw = (w - gap - 4) / 2, rh = 38; viewH = h - 21;
        List<Modules.Module> list = new ArrayList<>(); for (Modules.Module m : Modules.ALL) if (!hudOnly || m.hud) list.add(m);
        contentH = (list.size() + 1) / 2 * (rh + gap) - gap; wheel();
        g.enableScissor(x, top, x + w, top + viewH);
        for (int i = 0; i < list.size(); i++) {
            Modules.Module m = list.get(i); int cx = x + i % 2 * (cw + gap), cy = top + i / 2 * (rh + gap) - Math.round(scroll);
            if (cy + rh < top || cy > top + viewH) continue;
            boolean seen = my >= top && my < top + viewH;
            boolean hov = seen && mx >= cx && mx < cx + cw && my >= cy && my < cy + rh;
            Gfx.card(g, cx, cy, cw, rh, 5, hov ? Gfx.RAISED : Gfx.PANEL, m.on() ? Gfx.mix(Gfx.LINE, Gfx.ACCENT, 0.55f) : Gfx.LINE);
            m.anim = m.anim < 0 ? (m.on() ? 1 : 0) : ease(m.anim, m.on() ? 1 : 0);
            Gfx.toggle(g, cx + cw - 26, cy + 6, m.anim);
            Gfx.text(g, Gfx.fit(Lang.t(m.name), cw - 38), cx + 7, cy + 8, Gfx.TEXT);
            Gfx.text(g, Gfx.fit(Lang.t(m.text), cw - (m.options.isEmpty() ? 14 : 30)), cx + 7, cy + 23, Gfx.MUTED);
            if (seen && !m.options.isEmpty()) { boolean gh = add(cx + cw - 24, cy + 19, 20, 16, () -> detail = m); for (int d = 0; d < 3; d++) Gfx.round(g, cx + cw - 20 + d * 5, cy + 26, 3, 3, 1, gh ? Gfx.ACCENT : Gfx.MUTED); }
            if (seen) add(cx, cy, cw, rh, () -> m.on(!m.on()));
        }
        g.disableScissor(); bar(g, x + w - 2, top);
    }
    private void wheel() { scrollTo = Math.max(0, Math.min(Math.max(0, contentH - viewH), scrollTo)); scroll = ease(scroll, scrollTo); if (Math.abs(scroll - scrollTo) < 0.3f) scroll = scrollTo; }
    private void bar(DrawContext g, int x, int top) { if (contentH <= viewH) return; int bh = Math.max(16, viewH * viewH / contentH); Gfx.round(g, x, top + Math.round((viewH - bh) * scroll / (contentH - viewH)), 2, bh, 1, Gfx.LINE); }

    private void detail(DrawContext g, int x, int y, int w, int h) {
        Modules.Module m = detail;
        button(g, x, y, 15, 15, "<", false, () -> detail = null);
        Gfx.text(g, Lang.t(m.name), x + 21, y + 4, Gfx.TEXT);
        Gfx.text(g, Gfx.fit(Lang.t(m.text), w), x, y + 24, Gfx.MUTED);
        int yy = y + 42;
        for (Modules.Option o : m.options.values()) {
            Gfx.card(g, x, yy, w, 22, 5, Gfx.PANEL, Gfx.LINE); Gfx.text(g, Lang.t(o.name()), x + 8, yy + 7, Gfx.TEXT);
            if (o.slider()) {
                int sx = x + w - 138, sw = 96; float t = (m.num(o.id()) - o.min()) / (o.max() - o.min());
                Gfx.round(g, sx, yy + 10, sw, 3, 1, Gfx.LINE); Gfx.round(g, sx, yy + 10, Math.round(sw * t), 3, 1, Gfx.ACCENT); Gfx.round(g, sx + Math.round(sw * t) - 4, yy + 7, 8, 8, 4, Gfx.ACCENT);
                Gfx.textRight(g, String.format("%.1fx", m.num(o.id())), x + w - 8, yy + 7, Gfx.MUTED);
                add(sx - 4, yy, sw + 8, 22, () -> { slideModule = m; slideOption = o; slideX = sx; slideW = sw; });
            } else { Gfx.toggle(g, x + w - 27, yy + 6, m.flag(o.id()) ? 1 : 0); add(x, yy, w, 22, () -> m.num(o.id(), m.flag(o.id()) ? 0 : 1)); }
            yy += 26;
        }
        button(g, x, y + h - 16, 90, 16, Lang.t("Reset"), false, m::reset);
        if (slideModule != null) slideModule.num(slideOption.id(), slideOption.min() + (slideOption.max() - slideOption.min()) * Math.max(0, Math.min(1, (mx - slideX) / (float) slideW)));
    }

    /* ---------------------------------- HUD editor ---------------------------------- */
    private void editor(DrawContext g) {
        int W = g.getScaledWindowWidth(), H = g.getScaledWindowHeight(); float s = Hud.scale();
        g.fill(0, 0, W, H, 0x80000000);
        Hud.refresh(MinecraftClient.getInstance(), true); Hud.draw(g, MinecraftClient.getInstance(), true);
        if (dragging != null) {
            Modules.Module m = dragging; float freeX = W / s - m.w, freeY = H / s - m.h;
            float fx = (mx / s - grabX) / freeX, fy = (my / s - grabY) / freeY;
            if (Math.abs(fx - 0.5f) * freeX < 4) { fx = 0.5f; g.fill(W / 2, 0, W / 2 + 1, H, Gfx.ACCENT); } // snaps to the middle and the edges
            if (Math.abs(fy - 0.5f) * freeY < 4) { fy = 0.5f; g.fill(0, H / 2, W, H / 2 + 1, Gfx.ACCENT); }
            float ex = 4 / freeX, ey = 4 / freeY; fx = fx < ex ? 0 : fx > 1 - ex ? 1 : fx; fy = fy < ey ? 0 : fy > 1 - ey ? 1 : fy;
            m.at(fx, fy);
        }
        for (Modules.Module m : Modules.ALL) if (m.hud && m.on()) {
            int x = Math.round(Hud.left(m, W) * s), y = Math.round(Hud.top(m, H) * s), w = Math.round(m.w * s), h = Math.round(m.h * s);
            boolean hov = add(x, y, w, h, () -> { dragging = m; grabX = Math.round((mx - x) / s); grabY = Math.round((my - y) / s); });
            int c = m == dragging || hov ? Gfx.ACCENT : Gfx.alpha(Gfx.ACCENT, 0.4f); g.fill(x - 1, y - 1, x + w + 1, y, c); g.fill(x - 1, y + h, x + w + 1, y + h + 1, c); g.fill(x - 1, y, x, y + h, c); g.fill(x + w, y, x + w + 1, y + h, c);
        }
        Gfx.textMid(g, Lang.t("Drag anything to move it"), W / 2, H / 2 - 24, Gfx.TEXT);
        button(g, W / 2 - 40, H / 2 - 8, 80, 18, Lang.t("Done"), true, () -> { editor = false; Modules.save(); });
    }

    /* ------------------------------------ friends ------------------------------------ */
    private void openChat(String id) { Friends.openId = id; Friends.chat = List.of(); chatSize = -1; draft = ""; typingName = false; Bridge.send("open", id); }

    private void friends(DrawContext g, int x, int y, int w, int h) {
        String st = Friends.state;
        if (!st.equals("online")) {
            Gfx.clawd(g, x + w / 2 - 24, y + h / 2 - 56, 48);
            Gfx.textMid(g, Lang.t(st.equals("none") ? "Start the game from Clawd Launcher to chat here" : st.equals("off") ? "Turn on Friends in the launcher" : "Connecting to friends..."), x + w / 2, y + h / 2 + 4, Gfx.MUTED);
            return;
        }
        int lw = 108, yy = y;
        /* add a friend */
        field(g, x, yy, lw - 18, name, Lang.t("Add by name"), typingName, () -> typingName = true);
        button(g, x + lw - 16, yy, 16, 16, "+", true, this::addFriend); yy += 20;
        if (!Friends.notice.isEmpty()) { Gfx.text(g, Gfx.fit(Friends.notice, lw), x, yy, Gfx.MUTED); yy += 12; }
        for (Friends.Friend r : Friends.requests) {
            Gfx.card(g, x, yy, lw, 30, 5, Gfx.PANEL, Gfx.ACCENT); Gfx.text(g, Gfx.fit(r.name(), lw - 12), x + 6, yy + 5, Gfx.TEXT);
            button(g, x + 5, yy + 16, 46, 11, Lang.t("Accept"), true, () -> Bridge.send("accept", r.id())); button(g, x + 54, yy + 16, 48, 11, Lang.t("Decline"), false, () -> Bridge.send("decline", r.id())); yy += 33;
        }
        g.enableScissor(x, yy, x + lw, y + h);
        for (Friends.Friend f : Friends.friends) {
            if (yy > y + h) break; boolean on = f.id().equals(Friends.openId); boolean hov = add(x, yy, lw, 24, () -> openChat(f.id()));
            Gfx.round(g, x, yy, lw, 24, 5, on ? Gfx.HOVER : hov ? Gfx.RAISED : 0);
            Gfx.round(g, x + 6, yy + 9, 6, 6, 3, f.online() ? Gfx.OK : Gfx.FAINT);
            Gfx.text(g, Gfx.fit(f.name(), lw - 34), x + 17, yy + 4, Gfx.TEXT); Gfx.text(g, Gfx.fit(Lang.t(f.status()), lw - 34), x + 17, yy + 14, Gfx.FAINT);
            if (f.unread() > 0) { String n = f.unread() > 9 ? "9+" : "" + f.unread(); int bw = Gfx.width(n) + 6; Gfx.round(g, x + lw - bw - 4, yy + 7, bw, 11, 5, Gfx.ACCENT); Gfx.text(g, n, x + lw - bw - 1, yy + 9, Gfx.INK); }
            yy += 26;
        }
        g.disableScissor();
        chat(g, x + lw + 8, y, w - lw - 8, h);
    }

    private void chat(DrawContext g, int x, int y, int w, int h) {
        Gfx.card(g, x, y, w, h, 6, Gfx.PANEL, Gfx.LINE);
        Friends.Friend f = Friends.byId(Friends.openId);
        if (f == null) { Gfx.textMid(g, Lang.t(Friends.friends.isEmpty() ? "Add a friend to start chatting" : "Choose a friend"), x + w / 2, y + h / 2 - 4, Gfx.MUTED); return; }
        Gfx.text(g, Gfx.fit(f.name(), w - 80), x + 8, y + 7, Gfx.TEXT); Gfx.textRight(g, Gfx.fit(Lang.t(f.status()), 90), x + w - 8, y + 7, Gfx.FAINT);
        g.fill(x + 1, y + 20, x + w - 1, y + 21, Gfx.LINE);
        int top = y + 22, bottom = y + h - 23, max = w * 7 / 10; viewH = bottom - top;
        List<Friends.Message> msgs = Friends.chat; List<List<String>> wrapped = new ArrayList<>(); int total = 6;
        for (Friends.Message m : msgs) { List<String> l = wrap(m.text(), max - 12); wrapped.add(l); total += l.size() * 10 + 10; }
        contentH = total; if (chatSize != msgs.size()) { chatSize = msgs.size(); scrollTo = total; } wheel();
        g.enableScissor(x + 1, top, x + w - 1, bottom);
        int yy = top + 4 - Math.round(scroll) + Math.max(0, viewH - total); SimpleDateFormat hm = new SimpleDateFormat("HH:mm");
        for (int i = 0; i < msgs.size(); i++) {
            List<String> l = wrapped.get(i); boolean me = msgs.get(i).mine(); int bw = 0; for (String s : l) bw = Math.max(bw, Gfx.width(s)); bw += 12; int bh = l.size() * 10 + 6;
            if (yy + bh > top && yy < bottom) {
                int bx = me ? x + w - 7 - bw : x + 7; Gfx.round(g, bx, yy, bw, bh, 5, me ? Gfx.ACCENT : Gfx.HOVER);
                for (int k = 0; k < l.size(); k++) Gfx.text(g, l.get(k), bx + 6, yy + 4 + k * 10, me ? Gfx.INK : Gfx.TEXT);
                String t = hm.format(new Date(msgs.get(i).time())); if (me) Gfx.textRight(g, t, bx - 4, yy + bh - 11, Gfx.FAINT); else Gfx.text(g, t, bx + bw + 4, yy + bh - 11, Gfx.FAINT);
            }
            yy += bh + 4;
        }
        g.disableScissor();
        field(g, x + 5, y + h - 20, w - 44, draft, Lang.t("Write a message"), !typingName, () -> typingName = false);
        button(g, x + w - 36, y + h - 20, 31, 16, Lang.t("Send"), true, this::sendDraft);
    }
    private void field(DrawContext g, int x, int y, int w, String s, String hint, boolean focus, Runnable run) {
        add(x, y, w, 16, run); Gfx.card(g, x, y, w, 16, 4, Gfx.RAISED, focus ? Gfx.ACCENT : Gfx.LINE);
        if (s.isEmpty() && !focus) { Gfx.text(g, Gfx.fit(hint, w - 10), x + 5, y + 4, Gfx.FAINT); return; }
        String v = s; while (Gfx.width(v) > w - 12) v = v.substring(1);
        Gfx.text(g, s.isEmpty() ? Gfx.fit(hint, w - 12) : v, x + 5, y + 4, s.isEmpty() ? Gfx.FAINT : Gfx.TEXT);
        if (focus && System.currentTimeMillis() / 500 % 2 == 0) { int cx = x + 5 + Gfx.width(v); g.fill(cx, y + 3, cx + 1, y + 13, Gfx.ACCENT); }
    }
    static List<String> wrap(String s, int max) {
        List<String> out = new ArrayList<>();
        for (String para : s.split("\n")) {
            String line = "";
            for (String word : para.split(" ")) {
                String next = line.isEmpty() ? word : line + " " + word;
                if (Gfx.width(next) <= max) { line = next; continue; }
                if (!line.isEmpty()) out.add(line);
                while (Gfx.width(word) > max && word.length() > 1) { String part = Gfx.font().trimToWidth(word, max); if (part.isEmpty()) part = word.substring(0, 1); out.add(part); word = word.substring(part.length()); }
                line = word;
            }
            out.add(line);
        }
        return out;
    }
    private void sendDraft() { String s = draft.trim(); if (s.isEmpty() || Friends.openId.isEmpty()) return; Bridge.send("send", Friends.openId, s); draft = ""; }
    private void addFriend() { String s = name.trim(); if (!s.isEmpty()) Bridge.send("add", s); name = ""; }

    /* ------------------------------------- input ------------------------------------- */
    @Override public boolean mouseClicked(Click click, boolean doubled) {
        if (click.button() != 0) return false;
        for (Hit h : List.copyOf(hits)) if (h.has(mx, my)) { Safe.run("menu", h.run); return true; }
        return true;
    }
    @Override public boolean mouseReleased(Click click) { slideModule = null; dragging = null; return true; }
    @Override public boolean mouseScrolled(double x, double y, double h, double v) { scrollTo -= (float) v * 26; return true; }
    @Override public boolean charTyped(CharInput input) { if (tab == Tab.FRIENDS && !editor) { type(input.asString()); return true; } return false; }
    private void type(String s) { s = s.replaceAll("\\p{Cntrl}", " "); if (typingName) { if (name.length() + s.length() <= 16) name += s; } else if (draft.length() + s.length() <= 500) draft += s; }
    @Override public boolean keyPressed(KeyInput input) {
        int k = input.getKeycode();
        if (k == GLFW.GLFW_KEY_ESCAPE) { if (editor) editor = false; else if (detail != null && tab == Tab.MODS) detail = null; else close(); return true; }
        if (k == GLFW.GLFW_KEY_RIGHT_SHIFT && System.nanoTime() - opened > 2e8 && !(tab == Tab.FRIENDS)) { close(); return true; }
        if (tab == Tab.FRIENDS && !editor) {
            if (k == GLFW.GLFW_KEY_BACKSPACE) { if (typingName) name = cut(name); else draft = cut(draft); return true; }
            if (k == GLFW.GLFW_KEY_ENTER || k == GLFW.GLFW_KEY_KP_ENTER) { if (typingName) addFriend(); else sendDraft(); return true; }
            if (input.isPaste()) { String c = MinecraftClient.getInstance().keyboard.getClipboard(); if (c != null && !c.isEmpty()) type(c.substring(0, Math.min(c.length(), typingName ? 16 - name.length() : 500 - draft.length()))); return true; }
        }
        return false;
    }
    private static String cut(String s) { return s.isEmpty() ? s : s.substring(0, s.offsetByCodePoints(s.length(), -1)); }
}
