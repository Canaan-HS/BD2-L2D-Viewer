import type { SpineMedia } from "@/types/media";
import type { NodeLayout, SceneComponent, SceneLayoutProfile, SceneNode, Vec2 } from "@/types/scene";

import { readJson } from "./readAsset";

type RectLayout = Extract<NodeLayout, { kind: "rect" }>;

interface StandingNode extends Pick<SceneNode, "id" | "active" | "opacity"> {
    layout: RectLayout;
}

interface StandingLayoutProfile extends Omit<SceneLayoutProfile, "nodeLayouts"> {
    nodeLayouts: Record<string, RectLayout>;
}

export interface StandingScene {
    name: string;
    media: SpineMedia;
    referenceSize: Vec2;
    referencePixelsPerUnit: number;
    screenMatch: "expand" | "shrink";
    nodes: StandingNode[];
    layoutProfiles: StandingLayoutProfile[];
    component: Extract<SceneComponent, { kind: "spine" }> & { initialAnimation: string };
    animationMap?: Record<string, string>;
    // Auto-frame the model; the value picks the animation it starts with.
    fit?: "idle" | "first";
}

export async function loadStandingScene(catalogUrl: string, signal: AbortSignal): Promise<StandingScene> {
    const catalog = await readJson<{ items: Array<{ name: string; options: Array<{ sceneUrl: string; sceneSha256: string }> }> }>(catalogUrl, signal);
    const item = catalog.items[0];
    const scene = await readJson<{
        layout: { referenceSize: Vec2; referencePixelsPerUnit: number; screenMatch: { mode: "expand" | "shrink" } };
        media: Record<string, SpineMedia>;
        nodes: Array<StandingNode & { components: Array<StandingScene["component"]> }>;
        layoutProfiles?: StandingLayoutProfile[];
    }>(item.options[0].sceneUrl, signal, "default");
    const component = scene.nodes[scene.nodes.length - 1].components[0];

    return {
        name: item.name,
        referenceSize: scene.layout.referenceSize,
        referencePixelsPerUnit: scene.layout.referencePixelsPerUnit,
        screenMatch: scene.layout.screenMatch.mode,
        nodes: scene.nodes,
        layoutProfiles: scene.layoutProfiles ?? [],
        media: scene.media[component.mediaId],
        component
    };
}
