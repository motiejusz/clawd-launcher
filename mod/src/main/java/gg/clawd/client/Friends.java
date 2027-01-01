package gg.clawd.client;

import java.util.ArrayList;
import java.util.List;

/** What the launcher told us about friends. Written by the bridge thread, read by the screen: lists are replaced, never changed. */
public final class Friends {
    public record Friend(String id, String name, boolean online, String status, int unread) {}
    public record Message(boolean mine, long time, String text) {}
    public static volatile String state = "none"; // none = not started from the launcher, off, connecting, online, offline
    public static volatile String notice = "";
    public static volatile List<Friend> friends = List.of(), requests = List.of();
    public static volatile String openId = "";
    public static volatile List<Message> chat = List.of();
    private Friends() {}

    public static void receive(String[] p) {
        switch (p[0]) {
            case "state" -> state = p[1];
            case "notice" -> notice = p[1];
            case "friends" -> friends = list(p);
            case "requests" -> requests = list(p);
            case "chat" -> {
                if (!p[1].equals(openId)) return;
                List<Message> l = new ArrayList<>();
                for (int i = 2; i + 2 < p.length; i += 3) l.add(new Message(p[i].equals("1"), Long.parseLong(p[i + 1]), p[i + 2]));
                chat = List.copyOf(l);
            }
            case "message" -> Toasts.show(p[1], p[2], p[3]);
            default -> { }
        }
    }
    private static List<Friend> list(String[] p) {
        List<Friend> l = new ArrayList<>();
        for (int i = 1; i + 4 < p.length; i += 5) l.add(new Friend(p[i], p[i + 1], p[i + 2].equals("1"), p[i + 3], Integer.parseInt(p[i + 4])));
        return List.copyOf(l);
    }
    public static Friend byId(String id) { for (Friend f : friends) if (f.id().equals(id)) return f; return null; }
    public static int unread() { int n = requests.size(); for (Friend f : friends) n += f.unread(); return n; }
}
