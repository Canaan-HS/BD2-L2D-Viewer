import type { TrackEntry } from "@esotericsoftware/spine-pixi-v7";
import type { SpineLibrary } from "./loadSpineRuntime";

import { withLayers } from "./LayeredSpine";
import { correctSpineAppliedTransforms } from "./correctSpineAppliedTransforms";

interface VersionSpecific {
    internalUpdate?(frame: number, deltaSeconds: number): void;
    updateGeometry(): void;
}

// Scene graphs pose their skeletons explicitly; this gives the 4.1 and 4.2 runtimes the same behaviour.
function createSceneSpineClass(lib: SpineLibrary) {
    return class extends withLayers(lib.Spine) {
        constructor(...args: ConstructorParameters<SpineLibrary["Spine"]>) {
            super(...args);

            // Only the 4.2 runtime has bone inheritance modes (and needs the correction).
            if (lib.Inherit)
                correctSpineAppliedTransforms(this.skeleton);

            const runtime = this as unknown as VersionSpecific;
            if (runtime.internalUpdate)
                runtime.internalUpdate(0, 0);
            else
                this.applyPose();
        }

        override update(deltaSeconds: number): void {
            this.state.update(deltaSeconds);
            this.skeleton.update?.(deltaSeconds * this.state.timeScale);
        }

        // 4.1 only: its updateTransform would otherwise re-apply the animation state.
        updateSpineTransform(): void {
            (this as unknown as VersionSpecific).updateGeometry();
            this.sortChildren();
        }

        applyPose(updateWorld = true): void {
            this.state.apply(this.skeleton);

            if (updateWorld)
                this.skeleton.updateWorldTransform(lib.Physics?.update);
        }

        setThresholds(entry: TrackEntry, attachment: number, event: number, drawOrder: number): void {
            Object.assign(entry, {
                eventThreshold: event,
                mixAttachmentThreshold: attachment,
                mixDrawOrderThreshold: drawOrder,
                // 4.1 names
                attachmentThreshold: attachment,
                drawOrderThreshold: drawOrder
            });
        }

        initializePose(
            animation: string | null,
            loop: boolean,
            mixSeconds?: number,
            tracks: Array<{ animation: string; trackIndex: number; loop: boolean }> = []
        ): void {
            if (animation !== null)
                this.state.setAnimation(0, animation, loop);

            for (const track of tracks)
                this.state.setAnimation(track.trackIndex, track.animation, track.loop);

            this.update(0);
            this.applyPose();

            if (animation !== null && mixSeconds !== undefined)
            {
                const entry = this.state.setAnimation(0, animation, loop);
                entry.mixDuration = mixSeconds;
                this.setThresholds(entry, 0.5, 0.5, 0.5);

                this.update(0);
                this.applyPose();
            }
        }
    };
}

export type SceneSpine = InstanceType<ReturnType<typeof createSceneSpineClass>>;

const classes = new WeakMap<SpineLibrary, ReturnType<typeof createSceneSpineClass>>();

export function sceneSpineClass(lib: SpineLibrary) {
    let found = classes.get(lib);
    if (!found)
        classes.set(lib, found = createSceneSpineClass(lib));

    return found;
}
