package demo; import java.nio.file.*;
/** Stand-in Forge installer step: --in A --out B copies the client jar. */
public class Processor { public static void main(String[] a) throws Exception { Path out = Paths.get(a[3]); Files.createDirectories(out.getParent()); Files.copy(Paths.get(a[1]), out, StandardCopyOption.REPLACE_EXISTING); System.out.println("patched " + new String(Files.readAllBytes(Paths.get(a[5])))); } }
