<script lang="ts">
import type { Ref } from "vue";

export interface Playback {
    ready: Ref<boolean>;
    playing: Ref<boolean>;
    duration: Ref<number | null>;
    time: Ref<number>;
    scrubbing: Ref<boolean>;
    toggle(): void;
    play(): void;
    pause(): void;
    seek(time: number, preview?: boolean): void;
    canResume(time: number): boolean;
}
</script>

<script setup lang="ts">
import PlayIcon from "@/components/icons/PlayIcon.vue";
import PauseIcon from "@/components/icons/PauseIcon.vue";

import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useViewerStore } from "@/stores/viewerStore";
import { useCatalogStore } from "@/stores/catalogStore";
import { t } from "@/i18n";

const props = defineProps<{
    playback: Playback;
    label: string;
}>();

const emit = defineEmits<{
    choose: [];
}>();

// Only this component reads the per-frame playback time, so the rest of the UI is not re-rendered while playing.
const { ready, playing, duration, time, scrubbing } = props.playback;
const viewer = useViewerStore();
const catalog = useCatalogStore();
const seekStep = 0.001;
const position = ref(0);

let scrubFrame: number | undefined;
let scrubPointer: number | undefined;
let resumeAfterScrub = false;
let nextScrubPreview = 0;

const loopStyle = computed(() => {
    const total = duration.value;
    const { abStart, abEnd } = viewer;
    if (!total || abStart === null && abEnd === null)
        return undefined;

    const start = abStart ?? 0;
    const end = abEnd ?? total;

    return { left: `${start / total * 100}%`, width: `${Math.max(0, end - start) / total * 100}%` };
});

function clearScrubbing() {
    if (scrubFrame !== undefined)
        cancelAnimationFrame(scrubFrame);

    scrubFrame = undefined;
    scrubPointer = undefined;
    resumeAfterScrub = false;
    nextScrubPreview = 0;
    scrubbing.value = false;

    window.removeEventListener("pointerup", finishPointerScrubbing);
    window.removeEventListener("pointercancel", finishPointerScrubbing);
    window.removeEventListener("blur", finishScrubbing);
}

function beginScrubbing(event?: PointerEvent) {
    if (event && (event.button !== 0 || !event.isPrimary))
        return;
    if (scrubbing.value || !ready.value || !duration.value)
        return;

    resumeAfterScrub = playing.value;
    position.value = time.value;
    scrubPointer = event?.pointerId;
    scrubbing.value = true;
    props.playback.pause();

    window.addEventListener("pointerup", finishPointerScrubbing);
    window.addEventListener("pointercancel", finishPointerScrubbing);
    window.addEventListener("blur", finishScrubbing);
}

function scrub(event: Event) {
    beginScrubbing();

    if (!scrubbing.value)
        return;

    const value = (event.target as HTMLInputElement).valueAsNumber;
    position.value = duration.value !== null && duration.value - value < seekStep ? duration.value : value;
    scrubFrame ??= requestAnimationFrame(previewScrub);
}

function previewScrub(now: number) {
    scrubFrame = undefined;

    if (!scrubbing.value || !ready.value)
        return;

    if (now < nextScrubPreview)
    {
        scrubFrame = requestAnimationFrame(previewScrub);
        return;
    }

    const start = performance.now();
    props.playback.seek(position.value, true);
    const cost = performance.now() - start;

    nextScrubPreview = performance.now() + Math.max(1000 / 30 - cost, cost);
}

function finishScrubbing() {
    if (!scrubbing.value)
        return;

    const value = position.value;
    const resume = resumeAfterScrub && ready.value && props.playback.canResume(value);

    clearScrubbing();
    props.playback.seek(value, true);

    if (resume)
        props.playback.play();
}

function finishPointerScrubbing(event: PointerEvent) {
    if (scrubPointer === undefined || event.pointerId === scrubPointer)
        finishScrubbing();
}

function setAbPoint(point: "a" | "b") {
    if (!ready.value || duration.value === null)
        return;

    const value = Math.min(Math.max(time.value, 0), duration.value);

    if (point === "a")
    {
        viewer.abStart = value;
        if (viewer.abEnd !== null && value >= viewer.abEnd)
            viewer.abEnd = null;
    }
    else
    {
        viewer.abEnd = value;
        if (viewer.abStart !== null && value <= viewer.abStart)
            viewer.abStart = null;
    }
}

watch(time, (value) => {
    if (!scrubbing.value)
        position.value = value;
}, { immediate: true });

watch([
    () => catalog.cinematicEntry,
    () => viewer.selectedId,
    () => viewer.animation,
    () => viewer.mode,
    () => viewer.characterVersion
], clearScrubbing, { flush: "sync" });

watch(ready, (value) => {
    if (!value)
        clearScrubbing();
}, { flush: "sync" });

onBeforeUnmount(clearScrubbing);
</script>

<template>
    <div class="playback-bar">
        <button
            type="button"
            class="icon-btn play"
            :disabled="!ready"
            :aria-label="playing ? t('playback.pause') : t('playback.play')"
            :title="playing ? t('playback.pause') : t('playback.play')"
            @click="playback.toggle()"
        >
            <PauseIcon v-if="playing" />
            <PlayIcon v-else />
        </button>
        <button type="button" class="btn current" :disabled="!ready" :title="t('playback.choose')" @click="emit('choose')">
            <span>{{ label }}</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m7 14 5-5 5 5" /></svg>
        </button>
        <div class="timeline">
            <div v-if="loopStyle" class="loop-range" :style="loopStyle" />
            <input
                v-model.number="position"
                type="range"
                min="0"
                :max="duration ?? 0"
                :step="seekStep"
                :disabled="!ready || !duration"
                :aria-label="t('playback.position')"
                @pointerdown="beginScrubbing"
                @input="scrub"
                @change="finishScrubbing"
                @blur="finishScrubbing"
            >
        </div>
        <span class="time">{{ (scrubbing ? position : time).toFixed(2) }} / {{ (duration ?? 0).toFixed(2) }} s</span>
        <div class="ab">
            <button
                type="button"
                class="icon-btn"
                :aria-pressed="viewer.abStart !== null"
                :disabled="!ready || duration === null"
                :title="viewer.abStart === null ? t('playback.setA') : t('playback.aAt', { time: viewer.abStart.toFixed(2) })"
                @click="setAbPoint('a')"
            >A</button>
            <button
                type="button"
                class="icon-btn"
                :aria-pressed="viewer.abEnd !== null"
                :disabled="!ready || duration === null"
                :title="viewer.abEnd === null ? t('playback.setB') : t('playback.bAt', { time: viewer.abEnd.toFixed(2) })"
                @click="setAbPoint('b')"
            >B</button>
            <button
                type="button"
                class="icon-btn"
                :disabled="viewer.abStart === null && viewer.abEnd === null"
                :title="t('playback.clearAb')"
                :aria-label="t('playback.clearAb')"
                @click="viewer.clearAbLoop()"
            >↺</button>
        </div>
    </div>
</template>

<style scoped>
.playback-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--gap) var(--pad);
    padding: var(--gap) var(--pad) max(var(--gap), env(safe-area-inset-bottom));
    border-top: 1px solid var(--line);
    background: rgb(24 26 32 / 60%);
}

.play {
    color: var(--accent);
}

.current {
    max-width: 16rem;
}

.current span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.current svg {
    flex: none;
    width: 0.875rem;
    height: 0.875rem;
}

.timeline {
    position: relative;
    display: flex;
    flex: 1 1 12rem;
    align-items: center;
    height: 2.25rem;
}

.timeline input {
    position: relative;
    width: 100%;
}

.loop-range {
    position: absolute;
    inset-block: 0.25rem;
    border-inline: 2px solid var(--accent);
    background: var(--accent-soft);
}

.time {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ab {
    display: flex;
    gap: 0.125rem;
    margin-left: auto;
}
</style>
