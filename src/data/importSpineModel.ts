import type { StandingScene } from "./loadStandingScene";
import type { StandingPreviewEntry, Revisions } from "./loadCatalog";
import type { MediaFile, SpineMedia } from "@/types/media";

import { registerLocalAsset, releaseLocalAsset } from "./localAssets";
import { readJson } from "./readAsset";
import { inspectSkeleton } from "@/spine/loadSpineRuntime";
import { createLocalId } from "@/utils/createLocalId";
import { hashSha256 } from "@/utils/hashSha256";
import { t } from "@/i18n";

export type SpineMode = "character" | "ultimate" | "dating";

export interface SpineMatch {
    ownerId: string;
    mode: SpineMode;
    optionId: string;
    label: string;
    skeletonSha256: string;
    characterVersion?: "original" | "onestore" | "r18";
}

export interface ImportedSpine {
    entry: StandingPreviewEntry;
    scene: StandingScene;
    filename: string;
    date: string;
    added: number;
    key(): Promise<string>;
    inspect(): ReturnType<typeof inspectSkeleton>;
    info?: Awaited<ReturnType<typeof inspectSkeleton>>;
    preset?: SpineMatch;
    overrides?: ReadonlyMap<string, SpineMedia>;
    tags?: ReadonlySet<SpineMode>;
    external?: "separate" | "replace";
    iconCharacterId?: string;
    customBackgrounds?: string[];
    dispose(): void;
}

type Candidate = SpineMatch & {
    keys: string[];
    names: string[];
    animations: string[];
    requiredSkins: string[];
    requiredBones: string[];
};

interface ImportIndex {
    sources: Revisions;
    byName: Map<string, Candidate[]>;
    byKey: Map<string, Candidate[]>;
}

// Auto-framed scene for models that are not part of the game data.
export function createLooseScene(name: string, media: SpineMedia, fit: "idle" | "first"): StandingScene {
    return {
        name,
        media,
        fit,
        referenceSize: { x: 1000, y: 1000 },
        referencePixelsPerUnit: 1,
        screenMatch: "expand",
        layoutProfiles: [],
        nodes: [{
            id: "local-root",
            active: true,
            opacity: 1,
            layout: {
                kind: "rect",
                anchorMin: { x: 0.5, y: 0.5 },
                anchorMax: { x: 0.5, y: 0.5 },
                pivot: { x: 0.5, y: 0.5 },
                anchoredPosition: { x: 0, y: 0 },
                sizeDelta: { x: 1000, y: 1000 },
                scale: { x: 1, y: 1 },
                rotationDegrees: 0
            }
        }],
        component: {
            kind: "spine",
            id: "local-spine",
            mediaId: "local-model",
            enabled: true,
            color: { r: 1, g: 1, b: 1, a: 1 },
            skin: "",
            flipX: false,
            flipY: false,
            renderScale: 1,
            initialAnimation: "",
            initialLoop: true
        }
    };
}

export async function inspectSpineFiles(files: File[], name: string, signal: AbortSignal): Promise<ImportedSpine> {
    const skeletons = files.filter((file) => /\.(skel|json)$/i.test(file.name));
    const atlases = files.filter((file) => /\.atlas(?:\.txt)?$/i.test(file.name));

    if (skeletons.length !== 1 || atlases.length !== 1)
        throw new Error(t("import.chooseOne"));

    const format = /\.json$/i.test(skeletons[0].name) ? "json" : "binary";
    const [skeletonBytes, atlasText] = await Promise.all([skeletons[0].arrayBuffer(), atlases[0].text()]);
    const info = await inspectSkeleton(skeletonBytes, atlasText, format);
    signal.throwIfAborted();

    if (!info.pages.length)
        throw new Error(t("import.noPages"));
    if (!info.skins.length)
        throw new Error(t("import.noSkins"));

    const images = info.pages.map((page) => {
        const basename = page.replace(/\\/g, "/").split("/").pop()!.toLowerCase();
        const found = files.filter((file) => file.name.toLowerCase() === basename);

        if (found.length !== 1)
            throw new Error(t(found.length ? "import.ambiguousImage" : "import.missingImage", { name: page }));

        return found[0];
    });

    const sources = [skeletons[0], atlases[0], ...images];
    const hashes = await Promise.all(sources.map(async (file) => hashSha256(await file.arrayBuffer())));
    signal.throwIfAborted();

    const [skeleton, atlas, ...textures] = sources.map((file, index) => registerLocalAsset(file, hashes[index]));
    const pages = Object.fromEntries(info.pages.map((page, index) => [page, textures[index]]));
    const label = name.trim() || skeletons[0].name.replace(/\.(skel|json)$/i, "");
    const media: SpineMedia = {
        kind: "spine",
        format,
        version: info.version,
        skeleton,
        atlas,
        pages,
        parseScale: 1,
        defaultMixSeconds: 0,
        mixes: []
    };

    return {
        entry: { id: `local-${createLocalId()}`, label, kind: "custom", catalogUrl: "", voices: null },
        scene: createLooseScene(label, media, "idle"),
        filename: skeletons[0].name.replace(/\.(skel|json)$/i, "").toLowerCase(),
        date: new Date(skeletons[0].lastModified).toISOString().slice(0, 10),
        added: Date.now(),
        key: () => matchKey(skeleton, atlas, pages),
        inspect: async () => info,
        info,
        dispose: () => [skeleton, atlas, ...textures].forEach(releaseLocalAsset)
    };
}

async function matchKey(skeleton: MediaFile, atlas: MediaFile, pages: Record<string, MediaFile>) {
    const sorted = Object.entries(pages)
        .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([name, file]) => [name, file.sha256]);

    return hashSha256(new TextEncoder().encode(JSON.stringify([skeleton.sha256, atlas.sha256, sorted])).buffer);
}

let indexRequest: Promise<ImportIndex> | undefined;

export async function loadImportIndex(revisions: Revisions): Promise<ImportIndex> {
    indexRequest ??= readJson<{ schemaVersion: number; sources: Revisions; entries: Candidate[] }>("data/spine-import-index.json", new AbortController().signal)
        .then((index) => {
            if (index.schemaVersion !== 2)
                throw new Error("Regenerate the BD2 model index for filename-based matching.");

            const byName = new Map<string, Candidate[]>();
            const byKey = new Map<string, Candidate[]>();
            const add = (map: Map<string, Candidate[]>, key: string, entry: Candidate) => map.get(key)?.push(entry) ?? map.set(key, [entry]);

            for (const entry of index.entries)
            {
                for (const name of entry.names)
                    add(byName, name, entry);
                for (const key of entry.keys)
                    add(byKey, key, entry);
            }

            return { sources: index.sources, byName, byKey };
        });

    try
    {
        const index = await indexRequest;
        if (Object.entries(revisions).some(([name, revision]) => index.sources[name as keyof Revisions] !== revision))
            throw new Error("The BD2 model index needs to be regenerated.");

        return index;
    }
    catch (error)
    {
        indexRequest = undefined;
        throw error;
    }
}

export async function findCandidates(model: ImportedSpine, revisions: Revisions): Promise<Candidate[]> {
    const index = await loadImportIndex(revisions);

    return index.byName.get(model.filename) ?? index.byKey.get(await model.key()) ?? [];
}

export async function checkCandidates(model: ImportedSpine, candidates: Candidate[]) {
    const info = await model.inspect();
    const matches: SpineMatch[] = [];
    const issues: string[] = [];

    for (const entry of candidates)
    {
        const missing = ([
            ["import.animations", entry.animations, info.animations],
            ["import.skins", entry.requiredSkins, info.skins],
            ["import.bones", entry.requiredBones, info.bones]
        ] as const).flatMap(([kind, required, available]) => {
            const names = required.filter((name) => !available.includes(name));

            return names.length
                ? [`${t(kind)}: ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` (+${names.length - 5})` : ""}`]
                : [];
        });

        if (missing.length)
            issues.push(t("import.needs", { label: entry.label, missing: missing.join("; ") }));
        else
            matches.push(entry);
    }

    return { matches, issues };
}
