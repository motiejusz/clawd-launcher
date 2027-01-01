package demo;
/** Stand-in mod loader entry point. */
public class Loader { public static void main(String[] a) throws Exception { System.setProperty("demo.loader", "yes"); net.minecraft.client.main.Main.main(a); } }
