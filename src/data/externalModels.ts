import type { Revisions } from "./loadCatalog";
import type { MediaFile } from "@/types/media";

import { checkCandidates, createLooseScene, findCandidates, type ImportedSpine, type SpineMatch, type SpineMode } from "./importSpineModel";
import { inspectSkeleton } from "@/spine/loadSpineRuntime";

interface ExternalModel {
    id: string;
    name: string;
    stem: string;
    mode: "separate" | "replace";
    format: "binary" | "json";
    version: string;
    skeleton: string;
    atlas: string;
    pages: Record<string, string>;
    backgrounds: string[];
    date: string;
    added: number;
}

export interface ExternalResult {
    model: ImportedSpine;
    tags?: Set<SpineMode>;
    matches?: SpineMatch[];
}

// Only reads the listing; skeletons are parsed when a model is shown.
export async function listExternalModels(signal: AbortSignal): Promise<ImportedSpine[]> {
    const response = await fetch("/external-models/list", { signal });
    if (!response.ok || !response.headers.get("content-type")?.includes("json"))
        return [];

    const file = (url: string) => ({ url }) as MediaFile;

    return (await response.json() as ExternalModel[]).map((model): ImportedSpine => ({
        entry: { id: `ex-${model.id}`, label: model.name, kind: "custom", catalogUrl: "", voices: null, group: "EX" },
        scene: createLooseScene(model.name, {
            kind: "spine",
            format: model.format,
            version: model.version,
            skeleton: file(model.skeleton),
            atlas: file(model.atlas),
            pages: Object.fromEntries(Object.entries(model.pages).map(([name, url]) => [name, file(url)])),
            parseScale: 1,
            defaultMixSeconds: 0,
            mixes: []
        }, "first"),
        filename: model.stem,
        date: model.date,
        added: model.added,
        external: model.mode,
        customBackgrounds: model.backgrounds,
        key: async () => (await fetch(`/external-models/key/${model.id}`)).text(),
        inspect: async () => {
            const [skeleton, atlas] = await Promise.all([fetch(model.skeleton), fetch(model.atlas)]);

            return inspectSkeleton(await skeleton.arrayBuffer(), await atlas.text(), model.format);
        },
        dispose() {}
    }));
}

const idle = () => new Promise<void>((resolve) => window.requestIdleCallback
    ? window.requestIdleCallback(() => resolve(), { timeout: 200 })
    : setTimeout(resolve, 16));

// Background queue: one model at a time, yielding to the UI, publishing results in batches.
export async function classifyExternalModels(
    models: ImportedSpine[],
    revisions: Revisions,
    signal: AbortSignal,
    publish: (results: ExternalResult[]) => void
) {
    let results: ExternalResult[] = [];
    let published = performance.now();

    for (const model of models)
    {
        await idle();
        if (signal.aborted)
            return;

        try
        {
            const candidates = await findCandidates(model, revisions);

            if (candidates.length && model.external === "separate")
            {
                results.push({ model, tags: new Set(candidates.map((candidate) => candidate.mode)) });
            }
            else if (candidates.length)
            {
                const { matches, issues } = await checkCandidates(model, candidates);
                if (matches.length)
                    results.push({ model, matches });
                else
                    console.warn(`[external-models] ${model.entry.label}: ${issues.join(" ")}`);
            }
        }
        catch (error)
        {
            console.warn(`[external-models] Could not classify ${model.entry.label}:`, error);
        }

        if (results.length && performance.now() - published > 250)
        {
            publish(results);
            results = [];
            published = performance.now();
        }
    }

    if (results.length && !signal.aborted)
        publish(results);
}
