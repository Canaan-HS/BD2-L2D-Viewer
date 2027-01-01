import { Spine, type Slot, type ISlotMesh } from "@esotericsoftware/spine-pixi-v7";
import { Mesh } from "pixi.js";

export function withLayers(Base: typeof Spine) {
    return class extends Base {
        readonly hiddenSlots = new Set<string>();
        readonly layerMeshes = new Map<string, Mesh>();
        hidingSlots = false;

        override getMeshForSlot(slot: Slot): ISlotMesh {
            const mesh = super.getMeshForSlot(slot);
            if (mesh instanceof Mesh)
                this.layerMeshes.set(slot.data.name, mesh);

            return mesh;
        }

        override updateTransform(): void {
            if (this.hidingSlots)
            {
                for (const mesh of this.layerMeshes.values())
                    mesh.renderable = true;
            }

            super.updateTransform();
            this.hidingSlots = this.hiddenSlots.size > 0;

            for (const name of this.hiddenSlots)
            {
                const mesh = this.layerMeshes.get(name);
                if (mesh)
                    mesh.renderable = false;
            }
        }
    };
}

export const LayeredSpine = withLayers(Spine);
export type LayeredSpine = InstanceType<typeof LayeredSpine>;
