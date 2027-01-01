package gg.clawd.client;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.entity.state.EntityRenderState;
import net.minecraft.client.render.entity.state.ItemStackEntityRenderState;
import net.minecraft.client.util.math.MatrixStack;
import net.minecraft.entity.Entity;
import net.minecraft.entity.ItemEntity;
import net.minecraft.util.math.Box;

/** What the mixins call. Each hook is guarded, so a surprise in one of them cannot reach the game. */
public final class Hooks {
    private Hooks() {}
    public static void hud(DrawContext g) { if (!Safe.off("hud")) try { Hud.render(g); } catch (Throwable t) { Safe.fail("hud", t); } }
    public static void click(int button) { if (!Safe.off("clicks")) try { Hud.click(button); } catch (Throwable t) { Safe.fail("clicks", t); } }
    public static float zoom(float fov) { if (!Safe.off("zoom")) try { return Zoom.apply(fov); } catch (Throwable t) { Safe.fail("zoom", t); } return fov; }
    public static boolean noTilt() { try { return Modules.NO_TILT.on(); } catch (Throwable t) { return false; } }
    public static void item(Entity entity, EntityRenderState state) {
        if (entity instanceof ItemEntity && state instanceof ItemPhysics.Airborne a && !Safe.off("item physics")) try { a.clawd$airborne(!entity.isOnGround() && !entity.isSubmergedInWater()); } catch (Throwable t) { Safe.fail("item physics", t); }
    }
    public static void pose(MatrixStack m, ItemStackEntityRenderState state, Box box) { if (!Safe.off("item physics")) try { ItemPhysics.pose(m, state, box); } catch (Throwable t) { Safe.fail("item physics", t); } }
}
