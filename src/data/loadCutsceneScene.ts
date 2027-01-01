import type { ImageMedia, SpineMedia } from "@/types/media";
import type { SceneManifest, SceneTimeline } from "@/types/scene";
import type { AudioMedia } from "@/types/audio";

import { readJson } from "./readAsset";

export interface CutsceneScene extends Omit<SceneManifest, "media" | "timeline"> {
    media: Record<string, SpineMedia | ImageMedia | AudioMedia>;
    timeline: SceneTimeline;
}

export async function loadCutsceneScene(catalogUrl: string, signal: AbortSignal): Promise<{
    name: string;
    scene: CutsceneScene;
}> {
    const catalog = await readJson<{ items: Array<{ name: string; options: Array<{ sceneUrl: string }> }> }>(catalogUrl, signal);
    const item = catalog.items[0];
    const scene = await readJson<CutsceneScene>(item.options[0].sceneUrl, signal, "default");

    return { name: item.name, scene: { ...scene, schemaVersion: 1 } };
}
