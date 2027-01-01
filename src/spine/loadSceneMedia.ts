import type { ImageMedia, MediaFile, SpineMedia } from "@/types/media";
import type { SkeletonData, SpineTexture, TextureAtlas } from "@esotericsoftware/spine-pixi-v7";

import { readAsset } from "@/data/readAsset";
import { loadSpineRuntime, parseSkeleton, type SpineLibrary } from "./loadSpineRuntime";
import { createTaskQueue } from "@/utils/createTaskQueue";
import { ALPHA_MODES, MIPMAP_MODES, WRAP_MODES, BaseTexture, Texture } from "pixi.js";

export type LoadedMedia =
    | { kind: "image"; texture: Texture }
    | {
        kind: "spine";
        data: SkeletonData;
        lib: SpineLibrary;
        multiplyTextures?: ReadonlyMap<SpineTexture, SpineTexture>;
        rawTextures?: ReadonlyMap<SpineTexture, SpineTexture>;
    };

export interface SceneMedia {
    readonly items: ReadonlyMap<string, LoadedMedia>;
    readonly textures: ReadonlySet<BaseTexture>;
    dispose(): void;
}

const loadTexture = createTaskQueue(3);

export async function loadSceneMedia(
    media: Readonly<Record<string, ImageMedia | SpineMedia>>,
    signal: AbortSignal,
    rawSpineMedia: ReadonlySet<string> = new Set()
): Promise<SceneMedia> {
    const controller = new AbortController();
    const items = new Map<string, LoadedMedia>();
    const bases = new Set<BaseTexture>();
    const images = new Set<Texture>();
    const atlases = new Set<TextureAtlas>();
    let disposed = false;

    function dispose() {
        if (disposed)
            return;

        disposed = true;

        controller.abort(signal.aborted ? signal.reason : undefined);
        signal.removeEventListener("abort", dispose);

        for (const image of images)
            image.destroy(false);

        for (const atlas of atlases)
            atlas.dispose();

        for (const base of bases)
            base.destroy();

        items.clear();
        images.clear();
        atlases.clear();
        bases.clear();
    }

    async function decode(file: MediaFile): Promise<HTMLImageElement> {
        return loadTexture(async () => {
            const bytes = await readAsset(file, controller.signal);
            controller.signal.throwIfAborted();

            const image = new Image();
            const url = URL.createObjectURL(new Blob([bytes]));

            let rejectAbort: (reason: unknown) => void = () => {};
            const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
            const onAbort = () => {
                rejectAbort(controller.signal.reason);
                image.src = "";
            };

            controller.signal.addEventListener("abort", onAbort, { once: true });

            try
            {
                image.src = url;
                controller.signal.throwIfAborted();

                await Promise.race([image.decode(), aborted]);
                controller.signal.throwIfAborted();

                return image;
            }
            finally
            {
                controller.signal.removeEventListener("abort", onAbort);
                URL.revokeObjectURL(url);
            }
        });
    }

    function base(image: HTMLImageElement, alphaMode: ALPHA_MODES): BaseTexture {
        controller.signal.throwIfAborted();

        const texture = new BaseTexture(image, { alphaMode });
        bases.add(texture);

        return texture;
    }

    async function loadSpine(media: SpineMedia, raw = false): Promise<LoadedMedia> {
        const [binary, atlasBytes] = await Promise.all([
            readAsset(media.skeleton, controller.signal),
            readAsset(media.atlas, controller.signal)
        ]);

        const { lib } = await loadSpineRuntime(media.version);
        controller.signal.throwIfAborted();

        const atlas = new lib.TextureAtlas(new TextDecoder().decode(atlasBytes));
        atlases.add(atlas);

        const multiplyTextures = (media.multiplyBlend === "spine-ui" || media.multiplyBlend === "mobile" || raw)
            ? new Map<SpineTexture, SpineTexture>()
            : undefined;

        await Promise.all(atlas.pages.map(async (page) => {
            if (!media.pages[page.name])
                throw new Error(`Missing atlas image: ${page.name}`);

            const image = await decode(media.pages[page.name]);
            const texture = base(image, page.pma ? ALPHA_MODES.PMA : ALPHA_MODES.UNPACK);
            const spineTexture = lib.SpineTexture.from(texture);
            const logicalImage = new Image(page.width, page.height);

            spineTexture.getImage = () => logicalImage;
            page.setTexture(spineTexture);

            if (multiplyTextures)
            {
                const raw = lib.SpineTexture.from(base(image, ALPHA_MODES.NPM));
                images.add(raw.texture);

                raw.getImage = () => logicalImage;
                raw.setFilters(page.minFilter, page.magFilter);
                raw.setWraps(page.uWrap, page.vWrap);

                multiplyTextures.set(spineTexture, raw);
            }
        }));

        const data = parseSkeleton(lib, binary, atlas, media.format, media.parseScale);

        return {
            kind: "spine",
            data,
            lib,
            ...(multiplyTextures ? { multiplyTextures } : {}),
            ...(raw ? { rawTextures: multiplyTextures } : {})
        };
    }

    signal.addEventListener("abort", dispose, { once: true });

    try
    {
        signal.throwIfAborted();

        await Promise.all(Object.entries(media).map(async ([id, entry]) => {
            controller.signal.throwIfAborted();

            if (entry.kind === "spine")
            {
                const loaded = await loadSpine(entry, rawSpineMedia.has(id));

                controller.signal.throwIfAborted();
                items.set(id, loaded);
            }
            else
            {
                const image = await decode(entry.file);
                const texture = new Texture(base(image, entry.premultiplyAlpha === "shader" ? ALPHA_MODES.NPM : ALPHA_MODES.UNPACK));

                if (entry.wrapMode === "repeat")
                    texture.baseTexture.wrapMode = WRAP_MODES.REPEAT;

                if (entry.mipmap === false)
                    texture.baseTexture.mipmap = MIPMAP_MODES.OFF;

                images.add(texture);
                items.set(id, { kind: "image", texture });
            }
        }));

        controller.signal.throwIfAborted();
        return { items, textures: bases, dispose };
    }
    catch (error)
    {
        dispose();
        throw error;
    }
}
