import type { SpineMedia } from "@/types/media";
import type { ISlotMesh, SkeletonData, TextureAtlas } from "@esotericsoftware/spine-pixi-v7";

import * as spine42 from "@esotericsoftware/spine-pixi-v7";
import { SceneSlotMesh } from "./SceneSlotMesh";
import { withLayers, type LayeredSpine } from "./LayeredSpine";
import { getSpineVersion, readSpineVersion } from "./readSpineVersion";

export type SpineLibrary = typeof spine42;

export interface SpineRuntime {
    lib: SpineLibrary;
    createSpine(data: SkeletonData): LayeredSpine;
}

function createRuntime(lib: SpineLibrary, slotMeshFactory?: () => ISlotMesh): SpineRuntime {
    const Spine = withLayers(lib.Spine);

    return {
        lib,
        createSpine: (data) => new Spine(data, { autoUpdate: false, ...(slotMeshFactory && { slotMeshFactory }) })
    };
}

let runtime41: Promise<SpineRuntime> | undefined;
let runtime42: SpineRuntime | undefined;

export async function loadSpineRuntime(version: string): Promise<SpineRuntime> {
    if (getSpineVersion(version) === "4.2")
        return runtime42 ??= createRuntime(spine42, () => new SceneSlotMesh());

    runtime41 ??= import("@esotericsoftware/spine-pixi").then(
        (lib) => createRuntime(lib as unknown as SpineLibrary),
        (error) => {
            runtime41 = undefined;
            throw error;
        }
    );

    return runtime41;
}

export function parseSkeleton(
    lib: SpineLibrary,
    bytes: ArrayBuffer,
    atlas: TextureAtlas,
    format: SpineMedia["format"] = "binary",
    scale = 1
): SkeletonData {
    const loader = new lib.AtlasAttachmentLoader(atlas);

    if (format === "json")
    {
        const parser = new lib.SkeletonJson(loader);
        parser.scale = scale;

        return parser.readSkeletonData(JSON.parse(new TextDecoder().decode(bytes)));
    }

    const parser = new lib.SkeletonBinary(loader);
    parser.scale = scale;

    return parser.readSkeletonData(new Uint8Array(bytes));
}

export async function inspectSkeleton(bytes: ArrayBuffer, atlasText: string, format: "binary" | "json") {
    const version = readSpineVersion(new Uint8Array(bytes), format);
    const { lib } = await loadSpineRuntime(version);
    const atlas = new lib.TextureAtlas(atlasText);

    for (const page of atlas.pages)
    {
        const image = { width: page.width, height: page.height };
        page.setTexture({ getImage: () => image, setFilters() {}, setWraps() {}, dispose() {} } as never);
    }

    const data = parseSkeleton(lib, bytes, atlas, format);

    return {
        version,
        pages: atlas.pages.map((page) => page.name),
        animations: data.animations.map((item) => item.name),
        skins: data.skins.map((item) => item.name),
        bones: data.bones.map((item) => item.name)
    };
}
