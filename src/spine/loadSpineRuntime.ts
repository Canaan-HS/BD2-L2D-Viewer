import type { SpineVersion } from "./readSpineVersion";

import { readSpineVersion, readSpineVersionString } from "./readSpineVersion";

export type SkeletonFormat = "binary" | "json";

export interface SpineRuntime {
    version: SpineVersion;
    loadModule(): Promise<SpineRuntimeModule>;
}

export interface SpineRuntimeModule {
    Spine: new (data: any, options?: any) => any;
    SpineTexture: { from(baseTexture: any): any };
    TextureAtlas: new (text: string) => any;
    AtlasAttachmentLoader: new (atlas: any) => any;
    SkeletonBinary: new (loader: any) => any;
    SkeletonJson: new (loader: any) => any;
    Skeleton: new (data: any) => any;
    AnimationState: new (data: any) => any;
    AnimationStateData: new (data: any) => any;
    updateWorldTransform(skeleton: any, resetPhysics?: boolean): void;
}

let spine41: Promise<SpineRuntimeModule> | undefined;
let spine42: Promise<SpineRuntimeModule> | undefined;

export function loadSpineRuntime(version: SpineVersion): Promise<SpineRuntimeModule> {
    if (version === "4.1")
    {
        spine41 ??= import("@esotericsoftware/spine-pixi").then((module) => ({
            Spine: module.Spine as unknown as SpineRuntimeModule["Spine"],
            SpineTexture: module.SpineTexture as unknown as SpineRuntimeModule["SpineTexture"],
            TextureAtlas: module.TextureAtlas as unknown as SpineRuntimeModule["TextureAtlas"],
            AtlasAttachmentLoader: module.AtlasAttachmentLoader as unknown as SpineRuntimeModule["AtlasAttachmentLoader"],
            SkeletonBinary: module.SkeletonBinary as unknown as SpineRuntimeModule["SkeletonBinary"],
            SkeletonJson: module.SkeletonJson as unknown as SpineRuntimeModule["SkeletonJson"],
            Skeleton: module.Skeleton as unknown as SpineRuntimeModule["Skeleton"],
            AnimationState: module.AnimationState as unknown as SpineRuntimeModule["AnimationState"],
            AnimationStateData: module.AnimationStateData as unknown as SpineRuntimeModule["AnimationStateData"],
            updateWorldTransform(skeleton: any) {
                skeleton?.updateWorldTransform();
            },
        })).catch((error) => {
            spine41 = undefined;
            throw error;
        });

        return spine41;
    }

    spine42 ??= import("@esotericsoftware/spine-pixi-v7").then((module) => ({
        Spine: module.Spine as unknown as SpineRuntimeModule["Spine"],
        SpineTexture: module.SpineTexture as unknown as SpineRuntimeModule["SpineTexture"],
        TextureAtlas: module.TextureAtlas as unknown as SpineRuntimeModule["TextureAtlas"],
        AtlasAttachmentLoader: module.AtlasAttachmentLoader as unknown as SpineRuntimeModule["AtlasAttachmentLoader"],
        SkeletonBinary: module.SkeletonBinary as unknown as SpineRuntimeModule["SkeletonBinary"],
        SkeletonJson: module.SkeletonJson as unknown as SpineRuntimeModule["SkeletonJson"],
        Skeleton: module.Skeleton as unknown as SpineRuntimeModule["Skeleton"],
        AnimationState: module.AnimationState as unknown as SpineRuntimeModule["AnimationState"],
        AnimationStateData: module.AnimationStateData as unknown as SpineRuntimeModule["AnimationStateData"],
        updateWorldTransform(skeleton: any, resetPhysics = false) {
            skeleton?.updateWorldTransform(resetPhysics ? module.Physics.reset : module.Physics.update);
        },
    })).catch((error) => {
        spine42 = undefined;
        throw error;
    });

    return spine42;
}

export async function parseSpineSkeleton(
    bytes: ArrayBuffer,
    atlas: unknown,
    format: SkeletonFormat,
    scale = 1,
    version?: SpineVersion
) {
    const runtime = await loadSpineRuntime(version ?? readSpineVersion(bytes, format));
    const loader = new runtime.AtlasAttachmentLoader(atlas);

    if (format === "json")
    {
        const parser = new runtime.SkeletonJson(loader);
        parser.scale = scale;
        return parser.readSkeletonData(JSON.parse(new TextDecoder().decode(bytes)));
    }

    const parser = new runtime.SkeletonBinary(loader);
    parser.scale = scale;
    return parser.readSkeletonData(new Uint8Array(bytes));
}

export interface SpineInspection {
    version: string;
    skin: string;
    animations: string[];
    skins: string[];
    bones: string[];
    bounds: { x: number; y: number; width: number; height: number };
}

export async function inspectSpineSkeleton(
    bytes: ArrayBuffer,
    atlasText: string,
    format: SkeletonFormat
): Promise<SpineInspection> {
    const version = readSpineVersion(bytes, format);
    const runtime = await loadSpineRuntime(version);
    const atlas = new runtime.TextureAtlas(atlasText);

    // Inspection does not need real GPU textures, but SkeletonBinary/SkeletonJson
    // call region.page.texture.getImage() when computing linked mesh UVs.
    for (const page of atlas.pages ?? [])
    {
        const image = { width: page.width || 1, height: page.height || 1 };
        page.setTexture({
            getImage: () => image,
            setFilters() {},
            setWraps() {},
            dispose() {}
        });
    }

    let data: any;

    try
    {
        data = await parseSpineSkeleton(bytes, atlas, format, 1, version);
    }
    finally
    {
        atlas.dispose?.();
    }

    const skin = (data.defaultSkin ?? data.skins?.[0])?.name ?? "";
    const initial = data.findAnimation?.("idle") ?? data.animations?.[0];
    const pose = new runtime.Skeleton(data);
    pose.setSkinByName?.(skin);
    pose.setToSetupPose();

    if (initial)
    {
        const state = new runtime.AnimationState(new runtime.AnimationStateData(data));
        state.setAnimation(0, initial.name, true);
        state.apply(pose);
    }

    runtime.updateWorldTransform(pose);

    const valid = (bounds: SpineInspection["bounds"]) =>
        [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) &&
        bounds.width > 0 && bounds.height > 0;

    let bounds: SpineInspection["bounds"] = pose.getBoundsRect?.() ?? { x: 0, y: 0, width: 0, height: 0 };

    if (!valid(bounds))
    {
        pose.setToSetupPose();
        runtime.updateWorldTransform(pose);
        bounds = pose.getBoundsRect?.() ?? bounds;
    }

    if (!valid(bounds))
        bounds = { x: data.x ?? 0, y: data.y ?? 0, width: data.width ?? 0, height: data.height ?? 0 };

    return {
        version: readSpineVersionString(bytes, format),
        skin,
        animations: (data.animations ?? []).map((animation: any) => animation.name),
        skins: (data.skins ?? []).map((item: any) => item.name),
        bones: (data.bones ?? []).map((bone: any) => bone.name),
        bounds,
    };
}
