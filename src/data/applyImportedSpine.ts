import type { StandingScene } from "./loadStandingScene";
import type { CutsceneScene } from "./loadCutsceneScene";
import type { SpineMedia } from "@/types/media";

// Keyed by the SHA-256 of the game skeleton being replaced.
export type MediaOverrides = ReadonlyMap<string, SpineMedia>;

function replaceMedia(media: SpineMedia, overrides: MediaOverrides): SpineMedia {
    const own = overrides.get(media.skeleton.sha256);

    return own
        ? { ...media, format: own.format, version: own.version, skeleton: own.skeleton, atlas: own.atlas, pages: own.pages }
        : media;
}

export function applyImportedStanding(scene: StandingScene, overrides?: MediaOverrides): StandingScene {
    return overrides ? { ...scene, media: replaceMedia(scene.media, overrides) } : scene;
}

export function applyImportedCutscene(scene: CutsceneScene, overrides?: MediaOverrides): CutsceneScene {
    if (!overrides)
        return scene;

    return {
        ...scene,
        media: Object.fromEntries(Object.entries(scene.media).map(([id, media]) =>
            [id, media.kind === "spine" ? replaceMedia(media, overrides) : media]
        ))
    };
}
