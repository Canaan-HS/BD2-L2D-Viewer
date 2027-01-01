import type { ImportedSpine, SpineMatch, SpineMode } from "@/data/importSpineModel";
import type { SpineMedia } from "@/types/media";

import { defineStore } from "pinia";
import { computed, ref, shallowRef } from "vue";

import {
    isCharacterVersion,
    loadCatalog,
    type CharacterVersion,
    type ContentBadge,
    type CutscenePreviewEntry,
    type FatedGuestOption,
    type StandingPreviewEntry
} from "@/data/loadCatalog";
import { classifyExternalModels, listExternalModels, type ExternalResult } from "@/data/externalModels";
import { createExternalModelMatcher } from "@/utils/externalModelMatcher";
import { useViewerStore } from "@/stores/viewerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useFavoritesStore } from "@/stores/favoritesStore";
import { t } from "@/i18n";

type Catalog = Awaited<ReturnType<typeof loadCatalog>>;

export interface Replacement {
    media: Map<string, SpineMedia>;
    models: string[];
    added: number;
}

export const nameOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export const useCatalogStore = defineStore("catalog", () => {
    const viewer = useViewerStore();
    const settings = useSettingsStore();
    const favorites = useFavoritesStore();

    const catalog = shallowRef<Catalog>();
    const others = shallowRef<StandingPreviewEntry[]>([]);
    const imports = shallowRef<ImportedSpine[]>([]);
    const replacements = shallowRef(new Map<string, Replacement>());
    const originalOnly = ref(new Set<string>());
    const releaseDates = shallowRef(new Map<string, string>());
    const badges = shallowRef(new Map<string, ContentBadge>());
    const icons = shallowRef(new Map<string, string>());
    const error = ref("");
    const otherError = ref("");

    const imported = computed(() => new Map(imports.value.map((model) => [model.entry.id, model])));
    const entries = computed(() => [
        ...imports.value.map((model) => model.entry),
        ...catalog.value?.standing.items ?? [],
        ...others.value
    ]);
    const byId = computed(() => new Map(entries.value.map((entry) => [entry.id, entry])));

    const selected = computed(() => byId.value.get(viewer.selectedId));
    const selectedImport = computed(() => imported.value.get(viewer.selectedId));
    const sourceId = computed(() => selectedImport.value?.preset?.ownerId ?? viewer.selectedId);
    const versionDefinition = computed(() => catalog.value?.versions.get(sourceId.value));
    const replacement = computed(() => replacements.value.get(viewer.selectedId));

    function hasMode(id: string, mode: SpineMode) {
        const model = imported.value.get(id);
        if (model)
            return (model.preset?.mode ?? "character") === mode;

        return mode === "character" || Boolean(catalog.value?.[mode === "ultimate" ? "ultimate" : "fated"].has(id));
    }

    // Badges and filters also count the type detected for separately listed external models.
    function isTagged(id: string, mode: SpineMode) {
        return imported.value.get(id)?.tags?.has(mode) || hasMode(id, mode);
    }

    function isImported(id: string) {
        return imported.value.has(id) || replacements.value.has(id);
    }

    function iconFor(id: string) {
        const model = imported.value.get(id);

        return icons.value.get(model?.iconCharacterId ?? model?.preset?.ownerId ?? id);
    }

    const ultimateOptions = computed<CutscenePreviewEntry[]>(() => hasMode(viewer.selectedId, "ultimate")
        ? versionDefinition.value?.ultimate[viewer.characterVersion] ?? catalog.value?.ultimate.get(sourceId.value) ?? []
        : []);

    const fatedOptions = computed<FatedGuestOption[]>(() => {
        const options = hasMode(viewer.selectedId, "dating")
            ? versionDefinition.value?.dating[viewer.characterVersion] ?? catalog.value?.fated.get(sourceId.value) ?? []
            : [];

        return [...options].sort((a, b) => {
            if (a.animation === null || b.animation === null)
                return Number(a.animation !== null) - Number(b.animation !== null);

            return nameOrder.compare(a.animation, b.animation);
        });
    });

    const standingEntry = computed(() => {
        const entry = selected.value;
        if (viewer.mode !== "character" || !entry)
            return undefined;

        const choice = versionDefinition.value?.standing[viewer.characterVersion];

        return choice && Object.keys(choice.animations).length
            ? { ...entry, catalogUrl: choice.catalogUrl, animationMap: choice.animations }
            : entry;
    });

    const cinematicEntry = computed(() => viewer.mode === "dating"
        ? fatedOptions.value.find((item) => item.id === viewer.fatedId)
        : viewer.mode === "ultimate" ? ultimateOptions.value.find((item) => item.id === viewer.ultimateId) : undefined);

    const localScene = computed(() => selectedImport.value?.preset ? undefined : selectedImport.value?.scene);
    const mediaOverrides = computed(() => {
        const model = selectedImport.value;
        if (model)
            return model.preset?.mode === viewer.mode ? model.overrides : undefined;

        return originalOnly.value.has(viewer.selectedId) ? undefined : replacement.value?.media;
    });

    function dateOf(id: string) {
        const model = imported.value.get(id);
        const owner = model ? model.preset?.ownerId ?? model.iconCharacterId : id;

        return (owner && releaseDates.value.get(catalog.value?.standing.aliases[owner] ?? owner)) || model?.date || "";
    }

    // Sorted once per sort order; every filter keeps this order.
    const sorted = computed(() => {
        const order = settings.sortOrder;
        const byAdded = order.startsWith("added");
        const byDate = byAdded || order.startsWith("release");
        const direction = order.endsWith("desc") ? -1 : 1;
        const priority = { new: 2, updated: 1 };

        return entries.value
            .map((entry) => {
                const badge = badges.value.get(entry.id);

                return {
                    entry,
                    favorite: Number(favorites.allIds.has(entry.id)),
                    badge: !byDate && badge ? priority[badge] : 0,
                    // Only imported and external files have an "added" time; game models follow by release date.
                    added: byAdded ? imported.value.get(entry.id)?.added ?? replacements.value.get(entry.id)?.added ?? 0 : 0,
                    date: byDate ? dateOf(entry.id) : ""
                };
            })
            .sort((a, b) =>
                b.favorite - a.favorite ||
                b.badge - a.badge ||
                Number(b.added > 0) - Number(a.added > 0) ||
                (a.added - b.added) * direction ||
                (a.date === b.date ? 0 : !a.date ? 1 : !b.date ? -1 : a.date < b.date ? -direction : direction) ||
                (byDate ? 1 : direction) * (nameOrder.compare(a.entry.label, b.entry.label) || nameOrder.compare(a.entry.id, b.entry.id))
            )
            .map((item) => item.entry);
    });

    const searchText = computed(() => {
        const oldIds = new Map<string, string>();

        for (const [old, id] of Object.entries(catalog.value?.standing.aliases ?? {}))
            oldIds.set(id, `${oldIds.get(id) ?? ""} ${old}`);

        return new Map(entries.value.map((item) => {
            const model = imported.value.get(item.id);
            const owner = model?.preset?.ownerId ?? item.id;

            return [item.id, [
                item.label, item.group, item.id, owner, byId.value.get(owner)?.label, model?.filename,
                oldIds.get(owner), ...replacements.value.get(item.id)?.models ?? []
            ].join(" ").toLowerCase()];
        }));
    });

    function selectModel(id: string) {
        if (viewer.selectedId === id)
            return;

        viewer.select(id);

        const preset = imported.value.get(id)?.preset;
        if (!preset)
            return;

        viewer.characterVersion = preset.characterVersion ?? "original";
        viewer.mode = preset.mode;

        if (preset.mode === "ultimate")
            viewer.ultimateId = preset.optionId;
        else if (preset.mode === "dating")
            viewer.fatedId = preset.optionId;
    }

    function selectMode(value: SpineMode) {
        if (selectedImport.value && value !== (selectedImport.value.preset?.mode ?? "character"))
            return;

        if (value === "dating" && fatedOptions.value.length)
        {
            viewer.fatedId = fatedOptions.value[0].id;
            viewer.mode = "dating";
        }
        else if (value === "ultimate" && ultimateOptions.value.length)
        {
            viewer.ultimateId = ultimateOptions.value[0].id;
            viewer.mode = "ultimate";
        }
        else
        {
            viewer.mode = "character";
        }
    }

    function versionEnabled(version: CharacterVersion) {
        const model = selectedImport.value;
        const match = model?.preset;
        const definition = versionDefinition.value;

        if (!model || !match || !definition)
            return true;

        const choice = match.mode === "character"
            ? definition.standing[version]
            : definition[match.mode][version].find((option) => option.id === (viewer.mode === "dating" ? viewer.fatedId : viewer.ultimateId))
                ?? definition[match.mode][version][0];

        if (!choice)
            return false;
        if (!choice.requirements)
            return true;

        const required = choice.requirements[match.skeletonSha256];
        const info = model.info!;

        return required !== undefined &&
            required.animations.every((name) => info.animations.includes(name)) &&
            required.skins.every((name) => info.skins.includes(name)) &&
            required.bones.every((name) => info.bones.includes(name)) &&
            (match.mode !== "character" || Object.values(definition.standing[version].animations).every((name) => info.animations.includes(name)));
    }

    function addImport(model: ImportedSpine, match?: SpineMatch) {
        if (match)
        {
            const owner = catalog.value?.standing.items.find((item) => item.id === match.ownerId);
            const options = match.mode === "character"
                ? undefined
                : catalog.value?.[match.mode === "ultimate" ? "ultimate" : "fated"].get(match.ownerId);

            if (!owner || match.mode !== "character" && !options?.some((option) => option.id === match.optionId))
                throw new Error(t("import.unavailable"));

            model.preset = match;
            model.overrides = new Map([[match.skeletonSha256, model.scene.media]]);
            model.entry.catalogUrl = owner.catalogUrl;
            model.entry.voices = match.mode === "character" ? owner.voices : null;
        }

        imports.value = [model, ...imports.value];
        selectModel(model.entry.id);
    }

    function toggleOriginal() {
        const preset = selectedImport.value?.preset;

        if (preset)
        {
            const { mode, ultimateId, fatedId, animation, characterVersion } = viewer;

            selectModel(preset.ownerId);
            viewer.$patch({ mode, ultimateId, fatedId, animation, characterVersion });
            return;
        }

        const next = new Set(originalOnly.value);
        if (!next.delete(viewer.selectedId))
            next.add(viewer.selectedId);

        originalOnly.value = next;
    }

    function matchNames(models: ImportedSpine[], items: StandingPreviewEntry[]) {
        const match = createExternalModelMatcher(items);
        const owners = new Map(items.map((item) => [item.id, item]));

        for (const model of models)
        {
            const id = match(model.entry.label)?.id;

            model.iconCharacterId = id;
            model.entry.voices = (id && owners.get(id)?.voices) || null;
        }

        imports.value = imports.value.map((model) => models.includes(model) ? { ...model, entry: { ...model.entry } } : model);
    }

    function applyResults(results: ExternalResult[]) {
        const tags = new Map(results.filter((result) => result.tags).map((result) => [result.model.entry.id, result.tags!]));
        const nextReplacements = new Map(replacements.value);
        const moved = new Map<string, SpineMatch>();

        for (const { model, matches } of results)
        {
            for (const match of matches ?? [])
            {
                const current = nextReplacements.get(match.ownerId);
                const media = new Map(current?.media);
                media.set(match.skeletonSha256, model.scene.media);

                nextReplacements.set(match.ownerId, {
                    media,
                    models: [...new Set([...current?.models ?? [], model.entry.label])],
                    added: Math.max(current?.added ?? 0, model.added)
                });
                moved.set(model.entry.id, match);
            }
        }

        replacements.value = nextReplacements;
        imports.value = imports.value
            .filter((model) => !moved.has(model.entry.id))
            .map((model) => tags.has(model.entry.id) ? { ...model, tags: tags.get(model.entry.id) } : model);

        // The model on screen was folded into its game entry: follow it there.
        const match = moved.get(viewer.selectedId);
        if (match)
        {
            selectModel(match.ownerId);
            selectMode(match.mode);

            if (match.mode === "ultimate")
                viewer.ultimateId = match.optionId;
            else if (match.mode === "dating")
                viewer.fatedId = match.optionId;
        }
    }

    function initialSelection(data: Catalog, other: StandingPreviewEntry[]) {
        const params = new URLSearchParams(window.location.search);
        const id = params.get("char") ?? "";
        const canonical = data.standing.aliases[id] ?? id;
        const requestedEntry = [...data.standing.items, ...other].find((item) => item.id === canonical);

        // Keep a model the user already opened while the game data was still loading.
        if (!requestedEntry && viewer.selectedId)
            return;

        const gameIds = new Set(data.standing.items.map((item) => item.id));
        const selectedId = requestedEntry?.id ?? sorted.value.find((item) => gameIds.has(item.id))?.id ?? "";
        const requestedVersion = params.get("version");
        const characterVersion = requestedEntry && isCharacterVersion(requestedVersion) ? requestedVersion : settings.characterVersion;
        const versions = data.versions.get(selectedId);
        const requested = requestedEntry ? params.get("anim") : null;
        const mode = requestedEntry ? params.get("type") : null;

        const choices = versions?.ultimate[characterVersion] ?? data.ultimate.get(selectedId) ?? [];
        const choice = choices.find((item) => item.id === requested)
            ?? choices.find((item) => item.variant === (requested === "loop" ? "loop" : "cutscene"));
        const fatedChoices = versions?.dating[characterVersion] ?? data.fated.get(selectedId) ?? [];
        const fatedChoice = fatedChoices.find((item) => item.id === requested || item.animation === requested) ?? fatedChoices[0];
        const ultimate = mode === "ultimate" && choice !== undefined;
        const dating = mode === "dating" && fatedChoice !== undefined;

        viewer.$patch({
            selectedId,
            characterVersion,
            mode: dating ? "dating" : ultimate ? "ultimate" : "character",
            fatedId: dating ? fatedChoice.id : "",
            ultimateId: ultimate ? choice.id : "",
            animation: ultimate || dating ? "" : requested ?? ""
        });
    }

    let request: AbortController | undefined;

    async function load() {
        request?.abort();

        const current = new AbortController();
        request = current;
        error.value = otherError.value = "";

        // External models appear as soon as the folder listing returns, without waiting for game data.
        const external = listExternalModels(current.signal).then((models) => {
            imports.value = [...models, ...imports.value.filter((model) => !model.external)];
            replacements.value = new Map();
            return models;
        }, () => [] as ImportedSpine[]);

        try
        {
            const data = await loadCatalog(current.signal);
            const [dates, contentBadges] = await Promise.all([data.releaseDates, data.badges]);
            const wantsOther = new URLSearchParams(window.location.search).get("char")?.startsWith("other");
            const other = data.other.catch((reason) => {
                otherError.value = reason instanceof Error ? reason.message : String(reason);
                return [] as StandingPreviewEntry[];
            });
            const initialOther = wantsOther ? await other : [];
            current.signal.throwIfAborted();

            releaseDates.value = dates;
            badges.value = contentBadges;
            catalog.value = data;
            initialSelection(data, initialOther);

            void other.then((items) => { others.value = items; });
            void data.icons.then((value) => { icons.value = value; });

            const models = await external;
            current.signal.throwIfAborted();

            matchNames(models, data.standing.items);
            void classifyExternalModels(
                imports.value.filter((model) => model.external),
                data.revisions,
                current.signal,
                applyResults
            ).catch((reason) => console.warn("[external-models]", reason));
        }
        catch (reason)
        {
            if (!current.signal.aborted)
                error.value = reason instanceof Error ? reason.message : String(reason);
        }
    }

    function dispose() {
        request?.abort();
        imports.value.forEach((model) => model.dispose());
    }

    return {
        catalog, imports, imported, replacements, replacement, originalOnly, releaseDates, badges, error, otherError,
        entries, byId, sorted, searchText, selected, selectedImport, sourceId, versionDefinition,
        ultimateOptions, fatedOptions, standingEntry, cinematicEntry, localScene, mediaOverrides,
        hasMode, isTagged, isImported, iconFor, versionEnabled,
        selectModel, selectMode, addImport, toggleOriginal, load, dispose
    };
});
