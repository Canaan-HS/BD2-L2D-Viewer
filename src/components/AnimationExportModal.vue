<script setup lang="ts">
import type { BackgroundImagePlacement, ScreenshotOptions } from "@/scene/captureScreenshot";
import type { AnimationSource } from "@/scene/createAnimationSource";
import type { AnimationExportOptions } from "@/scene/exportAnimation";
import type { FrameArchiveEstimate } from "@/utils/estimateFrameArchive";

import { validateScreenshotSize } from "@/scene/captureScreenshot";
import { vBackdrop } from "@/utils/closeOnBackdrop";
import { t } from "@/i18n";
import { animationFrameCount, exportAnimation, validateAnimationExport } from "@/scene/exportAnimation";
import { estimateFrameArchive, formatArchiveBytes } from "@/utils/estimateFrameArchive";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

const props = defineProps<{
    createSource: (options: ScreenshotOptions, signal: AbortSignal) => Promise<AnimationSource>;
    width: number;
    height: number;
    background: string;
    backgroundImage?: BackgroundImagePlacement;
    filename: string;
    speed: number;
}>();

const emit = defineEmits<{
    close: []
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const canvasHost = ref<HTMLDivElement | null>(null);
const videoPreview = ref<HTMLVideoElement | null>(null);
const width = ref(Math.max(2, Math.min(4096, Math.floor(props.width / 2) * 2)));
const height = ref(Math.max(2, Math.min(4096, Math.floor(props.height / 2) * 2)));
const kind = ref<"animation" | "frames">("animation");
const format = ref<"mp4" | "webm">("mp4");
const fps = ref(60);
const seconds = ref(0);
const transparent = ref(false);
const currentCamera = ref(true);
const includeAudio = ref(true);
const voiceLineId = ref("");
const source = shallowRef<AnimationSource>();
const preparing = ref(true);
const busy = ref(false);
const error = ref("");
const progress = ref(0);
const message = ref("");
const time = ref(0);
const resultUrl = ref("");
const resultMime = ref("");
const resultBytes = ref(0);
const fallbackNotice = ref("");
const hasWebCodecs = typeof VideoEncoder !== "undefined";
const archiveEstimate = ref<FrameArchiveEstimate | null>(null);

let request: AbortController | undefined;
let job: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let version = 0;

const duration = computed(() => source.value?.finite ? source.value.duration / props.speed : seconds.value);
const alphaAllowed = computed(() => kind.value === "frames" || format.value === "webm");
const voiceLines = computed(() => source.value?.audio.voiceLines ?? []);
const audioChecked = computed({
    get: () => kind.value === "animation" && !!source.value?.audio.cues.length && includeAudio.value,
    set: (value: boolean) => { includeAudio.value = value; }
});

const options = computed<AnimationExportOptions>(() => ({
    kind: kind.value,
    format: format.value,
    fps: fps.value,
    duration: duration.value,
    speed: props.speed,
    transparent: transparent.value,
    includeAudio: includeAudio.value,
    voiceLineId: voiceLineId.value || undefined
}));

const validation = computed(() => {
    try
    {
        validateScreenshotSize(width.value, height.value);
        if (source.value)
            validateAnimationExport(options.value, width.value, height.value);

        return "";
    }
    catch (reason)
    {
        return reason instanceof Error ? reason.message : String(reason);
    }
});

const frameCount = computed(() => animationFrameCount(options.value));

function clearResult() {
    if (resultUrl.value)
    {
        // Revoked late: the dialog closes right after starting the download.
        const url = resultUrl.value;
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    resultUrl.value = "";
    resultMime.value = "";
    resultBytes.value = 0;
    fallbackNotice.value = "";
    archiveEstimate.value = null;
}

function closeSource() {
    request?.abort();
    request = undefined;
    source.value?.dispose();
    source.value = undefined;
}

function render() {
    if (!source.value || busy.value)
        return;

    try
    {
        source.value.render(time.value * props.speed);
    }
    catch (reason)
    {
        error.value = reason instanceof Error ? reason.message : String(reason);
    }
}

function refresh() {
    const current = ++version;
    job?.abort();

    clearTimeout(timer);
    clearResult();
    closeSource();

    error.value = "";
    time.value = 0;
    preparing.value = true;

    try
    {
        validateScreenshotSize(width.value, height.value);
    }
    catch
    {
        preparing.value = false;
        return;
    }

    const settings = {
        width: width.value,
        height: height.value,
        background: props.background,
        backgroundImage: props.backgroundImage,
        transparent: transparent.value,
        currentCamera: currentCamera.value
    };

    const owner = new AbortController();
    request = owner;

    timer = setTimeout(async () => {
        try
        {
            const created = await props.createSource(settings, owner.signal);

            if (version !== current || owner.signal.aborted)
            {
                created.dispose();
                return;
            }

            source.value = created;
            if (!created.audio.voiceLines?.some((line) => line.id === voiceLineId.value))
                voiceLineId.value = created.audio.voiceLines?.[0]?.id ?? "";

            if (seconds.value === 0)
                seconds.value = Math.min(300, created.duration / props.speed);

            canvasHost.value!.replaceChildren(created.canvas);
            created.canvas.setAttribute("aria-label", t("export.frameAlt"));
            created.render(0);
        }
        catch (reason)
        {
            if (version === current && !owner.signal.aborted)
                error.value = reason instanceof Error ? reason.message : String(reason);
        }
        finally
        {
            if (version === current)
                preparing.value = false;
        }
    }, 200);
}

function download() {
    const extension = kind.value === "frames"
        ? "zip"
        : resultMime.value.includes("mp4") ? "mp4" : "webm";

    const link = document.createElement("a");
    link.href = resultUrl.value;
    link.download = `${props.filename}-${width.value}x${height.value}.${extension}`;
    link.click();
    emit("close");
}

async function prepare(save: boolean) {
    if (!source.value || busy.value || validation.value)
        return;

    if (resultUrl.value)
    {
        if (save)
            download();
        else
            void videoPreview.value?.play().catch(() => {});

        return;
    }

    const current = source.value;
    const key = JSON.stringify(options.value);
    const owner = new AbortController();
    job = owner;
    busy.value = true;
    error.value = "";
    progress.value = 0;
    message.value = t(kind.value === "frames" ? "export.preparingZip" : "export.preparingAnimation");

    try
    {
        const { blob, fallback } = await exportAnimation(current, { ...options.value }, owner.signal, (value, label) => {
            if (job === owner && !owner.signal.aborted)
            {
                progress.value = value;
                message.value = label;
            }
        });
        owner.signal.throwIfAborted();

        if (job !== owner || source.value !== current || JSON.stringify(options.value) !== key)
            return;

        resultBytes.value = blob.size;
        resultMime.value = blob.type;
        resultUrl.value = URL.createObjectURL(blob);

        if (fallback)
            fallbackNotice.value = `${t("export.fallback", { type: blob.type.includes("mp4") ? "MP4" : "WebM" })}${options.value.transparent && !blob.type.includes("mp4") ? ` ${t("export.noAlpha")}` : ""}`;

        if (save)
        {
            download();
        }
        else
        {
            await nextTick();
            void videoPreview.value?.play().catch(() => {});
        }
    }
    catch (reason)
    {
        if (job === owner && !owner.signal.aborted)
            error.value = reason instanceof Error ? reason.message : String(reason);
    }
    finally
    {
        if (job === owner)
        {
            busy.value = false;
            job = undefined;

            if (source.value === current)
                render();
        }
    }
}

async function estimateSize() {
    if (!source.value || busy.value || validation.value || kind.value !== "frames")
        return;

    const current = source.value;
    const settings = { ...options.value };
    const key = JSON.stringify(settings);
    const owner = new AbortController();
    job = owner;

    busy.value = true;
    error.value = "";
    progress.value = 0;
    message.value = t("export.estimating");

    try
    {
        const estimate = await estimateFrameArchive(current, settings, owner.signal, (value, label) => {
            if (job === owner && !owner.signal.aborted)
            {
                progress.value = value;
                message.value = label;
            }
        });
        owner.signal.throwIfAborted();

        if (job === owner && source.value === current && JSON.stringify(options.value) === key)
            archiveEstimate.value = estimate;
    }
    catch (reason)
    {
        if (job === owner && !owner.signal.aborted)
            error.value = reason instanceof Error ? reason.message : String(reason);
    }
    finally
    {
        if (job === owner)
        {
            busy.value = false;
            job = undefined;

            if (source.value === current)
                render();
        }
    }
}

watch([width, height, transparent, currentCamera], refresh);
watch([kind, format, fps, seconds, includeAudio, voiceLineId, () => props.speed], () => {
    job?.abort();

    if (!alphaAllowed.value)
        transparent.value = false;

    clearResult();
    error.value = "";
});

watch([voiceLineId, includeAudio, kind, () => props.speed], () => {
    const cue = voiceLines.value.length ? source.value?.audio.cues.find((item) => item.id === voiceLineId.value) : undefined;

    if (source.value && !source.value.finite && cue && includeAudio.value && kind.value === "animation")
        seconds.value = Math.min(300, Math.max(seconds.value, cue.sourceWindowSeconds / props.speed));
});

watch(duration, (value) => {
    if (Number.isFinite(value) && value >= 0 && time.value > value)
    {
        time.value = value;
        render();
    }
});

onMounted(() => {
    if (!hasWebCodecs && format.value === "mp4")
        format.value = "webm";

    dialog.value!.showModal();
    refresh();
});

onBeforeUnmount(() => {
    version++;
    job?.abort();
    job = undefined;
    clearTimeout(timer);
    closeSource();
    clearResult();
    dialog.value?.close();
});
</script>

<template>
    <Teleport to="body">
        <dialog
            ref="dialog"
            v-backdrop="() => !busy && emit('close')"
            class="capture-dialog animation-dialog"
            aria-labelledby="animation-export-title"
            @cancel.prevent="emit('close')"
        >
            <header>
                <h2 id="animation-export-title">{{ t("export.title") }}</h2>
                <button
                    class="close-button"
                    type="button"
                    :aria-label="t('common.close')"
                    @click="emit('close')"
                >
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        aria-hidden="true"
                    >
                        <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                </button>
            </header>

            <div class="preview" :aria-busy="preparing || busy">
                <div
                    v-show="source && !(resultUrl && kind === 'animation')"
                    ref="canvasHost"
                    class="render-host"
                ></div>
                <video
                    v-if="resultUrl && kind === 'animation'"
                    ref="videoPreview"
                    :src="resultUrl"
                    :width="width"
                    :height="height"
                    controls
                    playsinline
                    preload="metadata"
                ></video>
                <p v-if="!source">{{ error || validation || t("shot.preparing") }}</p>
            </div>
            <label v-if="source && !(resultUrl && kind === 'animation')" class="frame-position">
                {{ t("export.previewFrame", { time: time.toFixed(2) }) }}
                <input
                    v-model.number="time"
                    type="range"
                    min="0"
                    :max="duration || 0"
                    :step="1 / fps"
                    :disabled="busy || !!validation"
                    @input="render"
                >
            </label>

            <fieldset class="export-settings" :disabled="busy">
                <div class="dimensions">
                    <label>
                        {{ t("export.type") }}
                        <select v-model="kind">
                            <option value="animation">{{ t("export.animation") }}</option>
                            <option value="frames">{{ t("export.frames") }}</option>
                        </select>
                    </label>
                    <label v-if="kind === 'animation'">
                        {{ t("export.format") }}
                        <select v-model="format">
                            <option v-if="hasWebCodecs" value="mp4">MP4</option>
                            <option value="webm">WebM</option>
                        </select>
                    </label>
                    <label>
                        {{ t("shot.width") }}
                        <input v-model.number="width" type="number" min="1" max="4096" step="1">
                    </label>
                    <label>
                        {{ t("shot.height") }}
                        <input v-model.number="height" type="number" min="1" max="4096" step="1">
                    </label>
                    <label>
                        {{ t("export.fps") }}
                        <select v-model.number="fps">
                            <option :value="24">24 FPS</option>
                            <option :value="30">30 FPS</option>
                            <option :value="60">60 FPS</option>
                        </select>
                    </label>
                    <label v-if="kind === 'animation' && voiceLines.length">
                        {{ t("export.voice") }}
                        <select v-model="voiceLineId" :disabled="!includeAudio">
                            <option v-for="line in voiceLines" :key="line.id" :value="line.id">{{ line.label }}</option>
                        </select>
                    </label>
                    <label v-if="source?.finite">
                        {{ t("export.duration") }}
                        <input :value="duration.toFixed(3)" type="number" readonly>
                    </label>
                    <label v-else>
                        {{ t("export.duration") }}
                        <input v-model.number="seconds" type="number" min="0.01" max="300" step="0.1">
                    </label>
                </div>
                <div class="options">
                    <label>
                        <input v-model="transparent" type="checkbox" :disabled="!alphaAllowed">
                        {{ t("shot.transparent") }}
                    </label>
                    <label>
                        <input v-model="currentCamera" type="checkbox">
                        {{ t("shot.camera") }}
                    </label>
                    <label>
                        <input v-model="audioChecked" type="checkbox" :disabled="kind === 'frames' || !source?.audio.cues.length">
                        {{ t("export.audio") }}
                    </label>
                </div>
            </fieldset>

            <p class="hint">{{ t(kind === "frames" ? "export.framesHint" : "export.videoHint") }}</p>
            <p v-if="kind === 'animation' && voiceLines.length && includeAudio" class="hint">{{ t("export.voiceHint") }}</p>
            <p v-if="source && kind === 'animation' && !source.audio.cues.length" class="hint">{{ t("export.noAudio") }}</p>
            <div v-if="kind === 'frames' && source && !validation" class="archive-size" aria-live="polite">

                <span>{{ t("export.frameCount", { n: frameCount.toLocaleString() }) }}</span>
                <strong v-if="resultBytes">{{ t("export.zipSize", { size: formatArchiveBytes(resultBytes) }) }}</strong>
                <template v-else-if="archiveEstimate">
                    <strong>{{ t("export.estimated", { size: formatArchiveBytes(archiveEstimate.bytes) }) }}</strong>
                    <span>{{ t("export.samples", { n: archiveEstimate.samples }) }}</span>
                </template>
                <span v-else>{{ t("export.estimateFirst") }}</span>
                <p v-if="(resultBytes || archiveEstimate?.bytes || 0) >= 1024 ** 3" class="archive-warning">{{ t("export.large") }}</p>
            </div>

            <p v-if="error || validation" class="export-error" role="alert">{{ error || validation }}</p>
            <div v-if="busy" class="export-progress" role="status">
                <span>{{ message }}</span>
                <progress :value="progress" max="1"></progress>
            </div>
            <footer>
                <span>{{ width }} × {{ height }} px · {{ fps }} FPS · {{ duration > 0 ? duration.toFixed(2) : "0.00" }} s · {{ speed }}×</span>
                <div class="export-actions">
                    <button v-if="busy" type="button" @click="job?.abort()">{{ t("common.cancel") }}</button>
                    <template v-else>
                        <button v-if="kind === 'animation'" type="button" :disabled="preparing || !source || !!validation" @click="prepare(false)">{{ t(resultUrl ? "export.playPreview" : "export.preview") }}</button>
                        <button
                            type="button"
                            :disabled="preparing || !source || !!validation"
                            @click="kind === 'frames' && !archiveEstimate ? estimateSize() : prepare(true)"
                        >
                            {{ t(kind === "frames" && !archiveEstimate ? "export.estimate" : "common.download") }}
                        </button>
                    </template>
                </div>
            </footer>
        </dialog>
    </Teleport>
</template>

<style scoped src="../assets/captureModal.css"></style>

<style scoped>
.render-host {
    display: contents;
}

.animation-dialog .preview :deep(canvas),
.animation-dialog .preview video {
    max-height: 36dvh;
}

.frame-position {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
    font-size: 0.875rem;
}

.frame-position input {
    width: 100%;
    accent-color: #a78bfa;
}

.export-settings {
    min-width: 0;
    border: 0;
    padding: 0;
}

.export-actions {
    display: flex;
    gap: 0.5rem;
}

.export-error {
    margin-top: 0.75rem;
    color: #fca5a5;
}

.export-progress {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
}

.export-progress progress {
    width: 100%;
    accent-color: #a78bfa;
}

.archive-size {
    display: grid;
    gap: 0.375rem;
    margin-top: 1rem;
    padding: 0.875rem 1rem;
    border: 1px solid #374151;
    border-radius: 0.5rem;
    background: #1f2937;
    color: #cbd5e1;
    font-size: 0.875rem;
}

.archive-size strong {
    color: #ede9fe;
}

.archive-warning {
    color: #fcd34d;
}
</style>
