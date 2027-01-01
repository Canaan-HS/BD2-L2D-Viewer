import type { MediaFile } from "@/types/media";
import type { VoiceLanguage } from "@/types/audio";

import { readJson } from "./readAsset";
import { resolveAssetUrl } from "./dataOrigin";

export type StandingVoiceLanguage = VoiceLanguage;
export interface StandingVoiceLine { line: number; file: MediaFile }
export interface StandingPreviewEntry {
    id: string;
    label: string;
    kind: "character" | "npc" | "custom" | "other";
    catalogUrl: string;
    voices: Record<StandingVoiceLanguage, StandingVoiceLine[]> | null;
    group?: string;
    animationMap?: Record<string, string>;
}

export interface CutscenePreviewEntry {
    id: string;
    label: string;
    catalogUrl: string;
    variant: "cutscene" | "loop";
}

export interface FatedGuestOption extends CutscenePreviewEntry {
    animation: string | null;
}

export const characterVersions = [
    { id: "original", label: "Original" },
    { id: "onestore", label: "One Store" },
    { id: "r18", label: "R18" }
] as const;

export type CharacterVersion = typeof characterVersions[number]["id"];
export type ImportRequirements = Record<string, { animations: string[]; skins: string[]; bones: string[] }>;

export interface CharacterVersions {
    standing: Record<CharacterVersion, {
        catalogUrl: string;
        animations: Record<string, string>;
        requirements?: ImportRequirements;
    }>;
    ultimate: Record<CharacterVersion, Array<CutscenePreviewEntry & { requirements?: ImportRequirements }>>;
    dating: Record<CharacterVersion, Array<FatedGuestOption & { requirements?: ImportRequirements }>>;
}

export type ContentBadge = "new" | "updated";
export type Revisions = Record<"standing-previews" | "cutscene-previews" | "ultimate-options" | "fated-guest-options", string>;

export function isCharacterVersion(value: unknown): value is CharacterVersion {
    return characterVersions.some(version => version.id === value);
}

export async function loadStandingPreviewIndex(signal: AbortSignal) {
    const data = await readJson<{
        revision: string;
        defaultId: string;
        items: StandingPreviewEntry[];
        aliases?: Array<{ id: string; canonicalId: string }>;
    }>("data/standing-previews.json", signal);

    for (const { voices } of data.items)
    {
        if (voices)
            voices.JP_R18 ??= voices.JP;
    }

    return {
        revision: data.revision,
        defaultId: data.defaultId,
        items: data.items,
        aliases: Object.fromEntries((data.aliases ?? []).map(alias => [alias.id, alias.canonicalId])) as Record<string, string>
    };
}

export function loadCutscenePreviewIndex(signal: AbortSignal) {
    return readJson<{ revision: string; defaultId: string; items: CutscenePreviewEntry[] }>("data/cutscene-previews.json", signal);
}

export async function loadCatalog(signal: AbortSignal) {
    const optional = <T>(url: string) => readJson<T>(url, signal).catch(() => undefined);

    const releaseDates = optional<{ standingRevision: string; items: Array<{ id: string; date: string }> }>("data/model-release-dates.json");
    const release = optional<{ sources: Record<string, string>; items: Array<{ id: string; status: ContentBadge }> }>("data/content-release.json");
    const icons = optional<{ standingRevision: string; items: Array<{ id: string; file: MediaFile }> }>("data/character-icons.json");
    const other = readJson<{ items: StandingPreviewEntry[] }>("data/other-previews.json", signal);
    other.catch(() => {});

    const [standing, cutscenes, ultimate, fated, versions] = await Promise.all([
        loadStandingPreviewIndex(signal),
        loadCutscenePreviewIndex(signal),
        readJson<{ revision: string; standingRevision: string; cutsceneRevision: string; items: Array<{ id: string; options: string[] }> }>("data/ultimate-options.json", signal),
        readJson<{ revision: string; standingRevision: string; items: Array<{ id: string; options: FatedGuestOption[] }> }>("data/fated-guest-options.json", signal),
        readJson<{ revision: string; sources: Record<string, string>; items: Array<CharacterVersions & { id: string }> }>("data/character-version-options.json", signal)
    ]);

    const revisions: Revisions = {
        "standing-previews": standing.revision,
        "cutscene-previews": cutscenes.revision,
        "ultimate-options": ultimate.revision,
        "fated-guest-options": fated.revision
    };

    if (ultimate.standingRevision !== standing.revision || ultimate.cutsceneRevision !== cutscenes.revision)
        throw new Error("Ultimate options are stale; regenerate data/ultimate-options.json.");
    if (fated.standingRevision !== standing.revision)
        throw new Error("Fated Guest options are stale; republish them.");
    if (Object.entries(revisions).some(([name, revision]) => versions.sources[name] !== revision))
        throw new Error("Character versions are missing or outdated. Republish the character library.");

    const previews = new Map(cutscenes.items.map(item => [item.id, item]));

    return {
        standing,
        revisions,
        ultimate: new Map(ultimate.items.map(item => [item.id, item.options.map(id => previews.get(id)!)])),
        fated: new Map(fated.items.map(item => [item.id, item.options])),
        versions: new Map(versions.items.map(item => [item.id, item as CharacterVersions])),
        releaseDates: releaseDates.then(data => new Map(data?.standingRevision === standing.revision
            ? data.items.map(item => [item.id, item.date])
            : [])),
        badges: release.then(data => new Map(data && data.sources["character-version-options"] === versions.revision &&
            Object.entries(revisions).every(([name, revision]) => name === "standing-previews" || data.sources[name] === revision) &&
            data.sources["standing-previews"] === standing.revision
            ? data.items.map(item => [item.id, item.status])
            : [])),
        icons: icons.then(data => new Map(data?.standingRevision === standing.revision
            ? data.items.map(item => [item.id, resolveAssetUrl(item.file.url).href])
            : [])),
        other: other.then(data => data.items)
    };
}
