package gg.clawd.client;

import net.minecraft.client.render.entity.state.EntityRenderState;
import net.minecraft.client.render.entity.state.ItemEntityRenderState;
import net.minecraft.client.render.entity.state.ItemStackEntityRenderState;
import net.minecraft.client.util.math.MatrixStack;
import net.minecraft.util.math.Box;
import net.minecraft.util.math.RotationAxis;

/**
 * Dropped items lie on the ground and tumble while they fall.
 * Runs right before the item is drawn: takes back Minecraft's bob and spin, then applies its own pose.
 */
public final class ItemPhysics {
    private ItemPhysics() {}

    public static void pose(MatrixStack m, ItemStackEntityRenderState state, Box box) {
        if (!Modules.PHYSICS.on() || !(state instanceof ItemEntityRenderState item)) return;
        float age = ((EntityRenderState) item).age;
        float lift = bob(age, item.uniqueOffset) + 0.0625f - (float) box.minY;
        m.multiply(RotationAxis.POSITIVE_Y.rotationDegrees((float) Math.toDegrees(-(age / 20f + item.uniqueOffset))));
        m.translate(0f, -lift, 0f);

        boolean flat = box.maxZ - box.minZ < 0.13; // sprites are thin, blocks are not
        float mid = (float) (box.minY + box.maxY) / 2f;
        float half = flat ? (float) (box.maxZ - box.minZ) / 2f : (float) (box.maxY - box.minY) / 2f;
        boolean air = ((Airborne) item).clawd$airborne();
        m.translate(0f, half + 0.01f, 0f);
        m.multiply(RotationAxis.POSITIVE_Y.rotationDegrees(item.uniqueOffset * 57.3f)); // every item faces its own way
        if (air) m.multiply(RotationAxis.POSITIVE_X.rotationDegrees((age * 18f * Modules.PHYSICS.num("speed")) % 360f + (flat ? 90f : 0f)));
        else if (flat) m.multiply(RotationAxis.POSITIVE_X.rotationDegrees(90f));
        m.translate(0f, -mid, 0f);
    }

    /** The same bob Minecraft uses for dropped items. */
    static float bob(float age, float offset) { return (float) Math.sin(age / 10f + offset) * 0.1f + 0.1f; }

    /** Added to render states by a mixin. */
    public interface Airborne {
        boolean clawd$airborne();
        void clawd$airborne(boolean v);
    }
}
