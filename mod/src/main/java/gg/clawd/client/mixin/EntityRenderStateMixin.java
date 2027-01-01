package gg.clawd.client.mixin;

import gg.clawd.client.ItemPhysics;
import net.minecraft.client.render.entity.state.EntityRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;

/** One extra flag on render states: is this dropped item still in the air? */
@Mixin(EntityRenderState.class)
public class EntityRenderStateMixin implements ItemPhysics.Airborne {
    @Unique private boolean clawd$air;
    @Override public boolean clawd$airborne() { return clawd$air; }
    @Override public void clawd$airborne(boolean v) { clawd$air = v; }
}
