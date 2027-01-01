import java.io.*; import java.nio.file.*; import java.util.*; import java.util.stream.*;
import jdk.internal.org.objectweb.asm.*; import jdk.internal.org.objectweb.asm.commons.*;

/** Turns readable (Yarn) names into the intermediary names Fabric uses at run time, and stops on any name that does not exist. */
public class Remap {
    static final Map<String, String> cls = new HashMap<>(), mem = new HashMap<>(); static final Map<String, Boolean> isStatic = new HashMap<>();
    static final Map<String, String[]> sup = new HashMap<>(); static final Map<String, Integer> acc = new HashMap<>();
    static final List<String> errors = new ArrayList<>(); static final Set<String> used = new TreeSet<>();
    static final Set<String> PLAIN = Set.of("net/minecraft/text/Text.getString()Ljava/lang/String;", "net/minecraft/util/math/RotationAxis.rotationDegrees(F)Lorg/joml/Quaternionf;"); // kept under their own name by Mojang

    static String find(String owner, String key) { // walks up the class hierarchy
        String m = mem.get(owner + "." + key); if (m != null) { used.add(owner + "." + key); return m; }
        for (String s : sup.getOrDefault(owner, new String[0])) { m = s == null ? null : find(s, key); if (m != null) return m; }
        return null;
    }
    static Remapper mapper = new Remapper() {
        @Override public String map(String n) { String m = cls.get(n); if (m == null && n.startsWith("net/minecraft/")) errors.add("class " + n); return m == null ? n : m; }
        @Override public String mapMethodName(String o, String n, String d) { return name(o, n, d, n + d); }
        @Override public String mapFieldName(String o, String n, String d) { return name(o, n, d, n + ":" + d); }
        String name(String o, String n, String d, String key) {
            if (n.startsWith("<") || o.startsWith("[")) return n;
            String m = find(o, key); if (m != null) return m;
            if (o.startsWith("net/minecraft/") && !PLAIN.contains(o + "." + key)) errors.add(o + "." + key);
            return n;
        }
    };
    public static void main(String[] a) throws Exception { // mappings.tsv classesDir stubsDir outDir
        for (String l : Files.readAllLines(Path.of(a[0]))) { String[] p = l.split("\t"); if (p[0].equals("c")) cls.put(p[1], p[2]); else { mem.put(p[1], p[2]); } }
        for (String dir : new String[] { a[2], a[1] }) for (Path p : walk(dir)) { ClassReader r = new ClassReader(Files.readAllBytes(p)); sup.put(r.getClassName(), Stream.concat(Stream.of(r.getSuperName()), Arrays.stream(r.getInterfaces())).toArray(String[]::new)); acc.put(r.getClassName(), r.getAccess()); }
        for (Path p : walk(a[1])) {
            ClassReader r = new ClassReader(Files.readAllBytes(p)); String[] target = { null };
            r.accept(new ClassVisitor(Opcodes.ASM8) { @Override public AnnotationVisitor visitAnnotation(String d, boolean v) { return !d.endsWith("/Mixin;") ? null : new AnnotationVisitor(Opcodes.ASM8) { @Override public AnnotationVisitor visitArray(String n) { return new AnnotationVisitor(Opcodes.ASM8) { @Override public void visit(String x, Object o) { if (o instanceof Type t) target[0] = t.getInternalName(); } }; } }; } }, 0);
            ClassWriter w = new ClassWriter(0);
            ClassVisitor fix = new ClassVisitor(Opcodes.ASM8, new ClassRemapper(w, mapper)) {
                @Override public MethodVisitor visitMethod(int ac, String n, String d, String s, String[] e) {
                    return new MethodVisitor(Opcodes.ASM8, super.visitMethod(ac, n, d, s, e)) {
                        @Override public AnnotationVisitor visitAnnotation(String ad, boolean v) {
                            AnnotationVisitor out = super.visitAnnotation(ad, v); if (!ad.endsWith("/Inject;")) return out;
                            return new AnnotationVisitor(Opcodes.ASM8, out) { @Override public AnnotationVisitor visitArray(String an) {
                                AnnotationVisitor arr = super.visitArray(an); if (!an.equals("method")) return arr;
                                return new AnnotationVisitor(Opcodes.ASM8, arr) { @Override public void visit(String x, Object o) {
                                    String t = (String) o; int i = t.indexOf('('); String m = mem.get(target[0] + "." + t); if (m == null) { errors.add("inject " + target[0] + "." + t); m = t; }
                                    used.add(target[0] + "." + t); String desc = t.substring(i);
                                    // the handler must take exactly the target's parameters plus the callback
                                    String params = desc.substring(1, desc.indexOf(')')), cb = desc.endsWith(")V") ? "Lorg/spongepowered/asm/mixin/injection/callback/CallbackInfo;" : "Lorg/spongepowered/asm/mixin/injection/callback/CallbackInfoReturnable;";
                                    if (!d.equals("(" + params + cb + ")V")) errors.add("handler " + n + d + " does not fit " + t);
                                    super.visit(x, m + mapper.mapMethodDesc(desc));
                                } };
                            } };
                        }
                    };
                }
            };
            r.accept(fix, 0); Path out = Path.of(a[3], r.getClassName() + ".class"); Files.createDirectories(out.getParent()); Files.write(out, w.toByteArray());
        }
        if (!errors.isEmpty()) { new TreeSet<>(errors).forEach(e -> System.out.println("NOT FOUND  " + e)); System.exit(1); }
        Files.write(Path.of(a[3] + ".used"), used); System.out.println(used.size() + " Minecraft members used, all present in the 1.21.11 mappings");
    }
    static List<Path> walk(String d) throws IOException { try (Stream<Path> s = Files.walk(Path.of(d))) { return s.filter(p -> p.toString().endsWith(".class")).toList(); } }
}
