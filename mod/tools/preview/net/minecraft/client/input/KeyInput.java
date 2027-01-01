package net.minecraft.client.input;
public class KeyInput { final int k; final boolean paste; public KeyInput(int k, boolean p) { this.k = k; paste = p; } public int getKeycode() { return k; } public boolean isPaste() { return paste; } }
