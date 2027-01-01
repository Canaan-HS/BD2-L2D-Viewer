<script setup lang="ts">
import type { SceneLayers } from "@/scene/createSceneLayers";
import type { SpineMode } from "@/data/importSpineModel";

import LayerPanel from "@/components/LayerPanel.vue";
import PlayIcon from "@/components/icons/PlayIcon.vue";

import { computed, nextTick, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useViewerStore } from "@/stores/viewerStore";
import { useSettingsStore, type AudioLanguage } from "@/stores/settingsStore";
import { useCatalogStore } from "@/stores/catalogStore";
import { useAudioTest } from "@/composables/useAudioTest";
import { characterVersions } from "@/data/loadCatalog";
import { t } from "@/i18n";

const props = defineProps<{
    options: ReadonlyArray<{ id: string; label: string }>;
    selected: string;
    ready: boolean;
    layers?: SceneLayers;
}>();

const emit = defineEmits<{
    select: [id: string];
    "test-audio": [];
}>();

const viewer = useViewerStore();
const settings = useSettingsStore();
const catalog = useCatalogStore();
const { volume, loadAudio } = storeToRefs(settings);

const tab = ref<"animations" | "layers">("animations");
const search = ref("");
const list = ref<HTMLDivElement | null>(null);
const languages: Array<{ value: AudioLanguage; label: string; name: string }> = [
    { value: "JP", label: "JP", name: "voice.jp" },
    { value: "KR", label: "KR", name: "voice.kr" },
    { value: "JP_R18", label: "JP R18", name: "voice.jpr18" }
];

let unmutedVolume = 1;

const testFile = computed(() => catalog.byId.get("067804")?.voices?.[settings.audioLanguage]?.find((line) => line.line === 1)?.file);
const audioTest = useAudioTest(testFile, volume, loadAudio);

const filtered = computed(() => {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);

    return props.options.filter((option) => terms.every((term) => option.label.toLowerCase().includes(term)));
});

const modes = computed<Array<{ id: SpineMode; label: string; enabled: boolean }>>(() => [
    {
        id: "character",
        label: t(catalog.selected?.kind === "other" ? "panel.spine" : "panel.character"),
        enabled: catalog.hasMode(viewer.selectedId, "character")
    },
    { id: "ultimate", label: t("panel.ultimate"), enabled: catalog.ultimateOptions.length > 0 },
    { id: "dating", label: t("panel.dating"), enabled: catalog.fatedOptions.length > 0 }
]);

const showVersions = computed(() => catalog.versionDefinition &&
    (catalog.selected?.kind === "character" || catalog.selectedImport?.preset));

function toggleMute() {
    if (settings.volume)
    {
        unmutedVolume = settings.volume;
        settings.volume = 0;
    }
    else
    {
        settings.volume = unmutedVolume;
    }
}

function toggleTest() {
    if (audioTest.state.value !== "idle")
    {
        audioTest.stop();
        return;
    }

    emit("test-audio");
    void audioTest.play();
}

function onListKeydown(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || event.ctrlKey || event.metaKey || event.altKey)
        return;

    event.preventDefault();

    const ids = filtered.value.map((option) => option.id);
    if (!ids.length)
        return;

    const current = ids.indexOf(props.selected);
    const next = current === -1
        ? (event.key === "ArrowDown" ? 0 : ids.length - 1)
        : Math.max(0, Math.min(ids.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)));

    emit("select", ids[next]);
}

watch([() => viewer.selectedId, () => viewer.mode], () => { search.value = ""; });

watch([() => props.selected, () => props.options.length, tab], async () => {
    await nextTick();

    const element = list.value;
    const active = element?.querySelector<HTMLElement>("[aria-pressed=true]");

    if (element && active && (active.offsetTop < element.scrollTop || active.offsetTop + active.offsetHeight > element.scrollTop + element.clientHeight))
        element.scrollTop = active.offsetTop - element.clientHeight / 2;
});
</script>

<template>
    <aside class="panel" :aria-label="t('panel.animations')">
        <div class="seg" role="group" :aria-label="t('panel.category')">
            <button
                v-for="mode in modes"
                :key="mode.id"
                type="button"
                :aria-pressed="viewer.mode === mode.id"
                :disabled="!mode.enabled"
                @click="viewer.mode !== mode.id && catalog.selectMode(mode.id)"
            >{{ mode.label }}</button>
        </div>
        <div v-if="showVersions" class="seg" role="group" :aria-label="t('panel.version')">
            <button
                v-for="version in characterVersions"
                :key="version.id"
                type="button"
                :aria-pressed="viewer.characterVersion === version.id"
                :disabled="!catalog.versionEnabled(version.id)"
                @click="viewer.characterVersion = settings.characterVersion = version.id"
            >{{ t(`version.${version.id}`) }}</button>
        </div>

        <div v-if="catalog.selectedImport?.preset?.mode === viewer.mode" class="notice">
            <span>{{ t("panel.imported") }}</span>
            <button type="button" @click="catalog.toggleOriginal()">{{ t("panel.useOriginal") }}</button>
        </div>
        <div v-else-if="catalog.replacement" class="notice">
            <span>{{ catalog.originalOnly.has(viewer.selectedId)
                ? t("panel.original")
                : t("panel.replaced", { names: catalog.replacement.models.join(", ") }) }}</span>
            <button type="button" @click="catalog.toggleOriginal()">
                {{ t(catalog.originalOnly.has(viewer.selectedId) ? "panel.useExternal" : "panel.useOriginal") }}
            </button>
        </div>

        <div class="tabs">
            <button type="button" :aria-pressed="tab === 'animations'" @click="tab = 'animations'">
                {{ t("panel.animations") }} <small>{{ options.length }}</small>
            </button>
            <button type="button" :aria-pressed="tab === 'layers'" @click="tab = 'layers'">
                {{ t("panel.layers") }} <small>{{ layers?.state.items.length ?? 0 }}</small>
            </button>
        </div>

        <LayerPanel v-if="tab === 'layers'" class="grow" :layers="layers" :disabled="!ready" />
        <template v-else>
            <input v-if="options.length > 8" v-model="search" class="field" type="search" :placeholder="t('panel.search')" :aria-label="t('panel.search')">
            <div ref="list" class="list grow scroll" role="group" :aria-label="t('panel.animations')" tabindex="0" @keydown="onListKeydown">
                <button
                    v-for="option in filtered"
                    :key="option.id"
                    type="button"
                    :disabled="viewer.mode === 'character' && !ready"
                    :aria-pressed="selected === option.id"
                    :title="option.label"
                    @click="emit('select', option.id)"
                >{{ option.label }}</button>
                <p v-if="!filtered.length" class="hint">{{ t("panel.noAnimations") }}</p>
            </div>
        </template>

        <details class="settings" open>
            <summary>{{ t("panel.playback") }}</summary>
            <label class="slider">
                <span>{{ t("panel.speed") }}</span>
                <input v-model.number="settings.speed" type="range" min="0.1" max="2" step="0.05">
                <button type="button" class="value" :title="t('panel.resetSpeed')" @click="settings.speed = 1">{{ settings.speed.toFixed(2) }}×</button>
            </label>
            <div class="slider">
                <button type="button" class="label-button" :title="t(settings.volume ? 'panel.mute' : 'panel.unmute')" :aria-pressed="!settings.volume" @click="toggleMute">
                    {{ t("panel.volume") }}
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4 9v6h4l5 4V5L8 9H4Z" />
                        <path :d="settings.volume ? 'M16.5 8.5a5 5 0 0 1 0 7' : 'm16 9 5 6m0-6-5 6'" />
                    </svg>
                </button>
                <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    :value="settings.volume"
                    :aria-label="t('panel.volume')"
                    @input="settings.volume = ($event.target as HTMLInputElement).valueAsNumber"
                >
                <span class="value">{{ Math.round(settings.volume * 100) }}%</span>
            </div>
            <div class="voice">
                <span>{{ t("panel.voice") }}</span>
                <div class="seg" :title="t('panel.voiceHint')">
                    <button
                        v-for="language in languages"
                        :key="language.value"
                        type="button"
                        :title="t(language.name)"
                        :disabled="!settings.loadAudio"
                        :aria-pressed="settings.audioLanguage === language.value"
                        @click="settings.audioLanguage = language.value"
                    >{{ language.label }}</button>
                </div>
                <button
                    type="button"
                    class="icon-btn"
                    :disabled="!settings.loadAudio || !testFile"
                    :title="t(audioTest.state.value === 'idle' ? 'panel.testVoice' : 'panel.stopVoice')"
                    :aria-busy="audioTest.state.value === 'loading'"
                    @click="toggleTest"
                >
                    <PlayIcon v-if="audioTest.state.value === 'idle'" />
                    <span v-else>■</span>
                </button>
            </div>
            <p v-if="audioTest.error.value" class="error" role="alert">{{ audioTest.error.value }}</p>
            <label class="check" :title="t('panel.repeatHint')">
                <input v-model="settings.autoPlayAndLoop" type="checkbox">
                {{ t("panel.repeat") }}
            </label>
            <label v-if="viewer.mode === 'dating'" class="check" :title="t('panel.autoNextHint')">
                <input v-model="settings.autoAdvanceFatedGuests" type="checkbox">
                {{ t("panel.autoNext") }}
            </label>
        </details>
    </aside>
</template>

<style scoped>
.panel {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    min-height: 0;
    padding: var(--pad);
    overflow-y: auto;
}

.panel > * {
    flex-shrink: 0;
}

.panel > .grow {
    flex: 1 1 0;
    min-height: 14rem;
}

.notice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.125rem;
    padding: 0.5rem 0.625rem;
    border-radius: 0.5rem;
    background: var(--accent-soft);
    overflow-wrap: anywhere;
}

.notice button {
    color: var(--accent);
    text-decoration: underline;
    text-underline-offset: 2px;
}

.tabs {
    display: flex;
    gap: 1rem;
    border-bottom: 1px solid var(--line);
}

.tabs button {
    padding: 0.5rem 0;
    border-bottom: 2px solid transparent;
    color: var(--muted);
}

.tabs button[aria-pressed="true"] {
    border-color: var(--accent);
    color: var(--text);
}

.list {
    position: relative;
    overflow-y: auto;
    overscroll-behavior: contain;
}

.list button {
    display: block;
    width: 100%;
    padding: calc(0.5rem * var(--space)) 0.75rem;
    border-radius: 0.375rem;
    text-align: left;
    overflow-wrap: anywhere;
}

.list button:enabled:hover {
    background: var(--raised);
}

.list button[aria-pressed="true"] {
    background: var(--accent-soft);
    box-shadow: inset 3px 0 var(--accent);
    color: var(--accent);
}

.settings {
    border-top: 1px solid var(--line);
    padding-top: 0.5rem;
}

.settings summary {
    color: var(--muted);
    cursor: pointer;
}

.slider,
.voice,
.check {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-height: calc(2rem + 0.5rem * var(--space));
}

.slider > :first-child,
.voice > span {
    flex: 0 0 5rem;
}

.slider input {
    flex: 1;
    min-width: 0;
}

.value {
    flex: 0 0 3.25rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
}

.label-button {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    text-align: left;
}

.label-button svg {
    width: 1.25rem;
    height: 1.25rem;
}

.label-button[aria-pressed="true"] {
    color: var(--danger);
}

.voice {
    flex-wrap: wrap;
}

.voice > span {
    flex-basis: 100%;
}

.voice .seg {
    flex: 1;
}

.check input {
    width: 1.125rem;
    height: 1.125rem;
}

.hint {
    padding: 0.5rem;
    color: var(--muted);
}

.error {
    color: var(--danger);
}
</style>
