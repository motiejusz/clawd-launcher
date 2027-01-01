package net.minecraft.client.main;
import java.io.*; import java.nio.file.*;
/** Stand-in game used by the tests: records how it was started, prints Minecraft-style logs, runs until stopped. */
public class Main {
  static void log(String level, String msg) {
    System.out.println("<log4j:Event logger=\"x\" timestamp=\"" + System.currentTimeMillis() + "\" level=\"" + level + "\" thread=\"Render thread\">");
    System.out.println("  <log4j:Message><![CDATA[" + msg + "]]></log4j:Message>"); System.out.println("</log4j:Event>"); System.out.flush();
  }
  public static void main(String[] a) throws Exception {
    Class.forName("demo.Library"); // fails unless the class path is right
    StringBuilder sb = new StringBuilder();
    for (String s : java.lang.management.ManagementFactory.getRuntimeMXBean().getInputArguments()) sb.append("JVM ").append(s).append('\n');
    sb.append("CP ").append(System.getProperty("java.class.path")).append('\n').append("LOADER ").append(System.getProperty("demo.loader", "none")).append('\n');
    for (String s : a) sb.append("ARG ").append(s).append('\n');
    Files.write(Paths.get("started.txt"), sb.toString().getBytes("UTF-8"));
    log("INFO", "Setting user: test"); Thread.sleep(300);
    if (Files.exists(Paths.get("crash"))) { log("ERROR", "java.lang.OutOfMemoryError: Java heap space"); System.exit(1); }
    log("INFO", "Sound engine started");
    for (int i = 0; i < a.length; i++) if (a[i].equals("--quickPlayMultiplayer")) log("INFO", "Connecting to " + a[i + 1] + ", 25565");
    for (int i = 0; i < 1200 && !Files.exists(Paths.get("quit")); i++) Thread.sleep(50);
    log("INFO", "Stopping!");
  }
}
