package gg.clawd.client;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.LinkedBlockingQueue;

/**
 * Talks to Clawd Launcher on this computer. The launcher holds the friends connection; this side only shows it.
 * One message per line, parts separated by tabs. The launcher passes "port:secret" when it starts the game.
 */
public final class Bridge {
    private static final LinkedBlockingQueue<String> OUT = new LinkedBlockingQueue<>(200);
    private static volatile boolean live;
    private Bridge() {}

    public static void start() {
        String at = System.getProperty("clawd.bridge", ""); int c = at.indexOf(':');
        if (c < 1) return; // started without the launcher: everything else still works
        int port = Integer.parseInt(at.substring(0, c)); String secret = at.substring(c + 1);
        thread("Clawd bridge", () -> {
            for (int wait = 1; ; wait = Math.min(30, wait * 2)) {
                try (Socket s = new Socket(InetAddress.getLoopbackAddress(), port)) {
                    OutputStream o = s.getOutputStream();
                    write(o, join("auth", secret));
                    live = true; wait = 1;
                    Thread w = thread("Clawd bridge writer", () -> { try { while (true) write(o, OUT.take()); } catch (Exception e) { /* the reader notices the closed socket */ } });
                    BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                    for (String line; (line = in.readLine()) != null; ) { String[] p = split(line); Safe.run("bridge", () -> Friends.receive(p)); }
                    w.interrupt();
                } catch (Exception e) { /* launcher closed or restarting: try again */ }
                live = false; OUT.clear(); Friends.state = "offline";
                try { Thread.sleep(wait * 1000L); } catch (InterruptedException e) { return; }
            }
        });
    }
    public static void send(String... parts) { if (live) OUT.offer(join(parts)); }

    private static Thread thread(String name, Runnable r) { Thread t = new Thread(r, name); t.setDaemon(true); t.start(); return t; }
    private static void write(OutputStream o, String line) throws java.io.IOException { o.write((line + "\n").getBytes(StandardCharsets.UTF_8)); o.flush(); }

    static String join(String... parts) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < parts.length; i++) { if (i > 0) b.append('\t'); b.append(parts[i].replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n").replace("\r", "")); }
        return b.toString();
    }
    static String[] split(String line) {
        String[] p = line.split("\t", -1);
        for (int i = 0; i < p.length; i++) {
            if (p[i].indexOf('\\') < 0) continue;
            StringBuilder b = new StringBuilder();
            for (int k = 0; k < p[i].length(); k++) { char c = p[i].charAt(k); if (c != '\\' || k + 1 == p[i].length()) { b.append(c); continue; } char n = p[i].charAt(++k); b.append(n == 't' ? '\t' : n == 'n' ? '\n' : n); }
            p[i] = b.toString();
        }
        return p;
    }
}
