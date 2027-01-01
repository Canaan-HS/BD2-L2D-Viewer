<script setup lang="ts">
import type { BackgroundImagePlacement, ScreenshotOptions } from "@/scene/captureScreenshot";

import { validateScreenshotSize } from "@/scene/captureScreenshot";
import { vBackdrop } from "@/utils/closeOnBackdrop";
import { t } from "@/i18n";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = defineProps<{
    capture: (options: ScreenshotOptions) => Promise<Blob>;
    width: number;
    height: number;
    background: string;
    backgroundImage?: BackgroundImagePlacement;
    filename: string;
}>();

const emit = defineEmits<{
    close: []
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const width = ref(Math.min(4096, props.width));
const height = ref(Math.min(4096, props.height));
const transparent = ref(false);
const currentCamera = ref(true);
const preview = ref("");
const busy = ref(true);
const error = ref("");
const saving = ref(false);

let version = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let downloadUrl = "";

const validation = computed(() => {
    try
    {
        validateScreenshotSize(width.value, height.value);
        return "";
    }
    catch (reason)
    {
        return reason instanceof Error ? reason.message : String(reason);
    }
});

function clearPreview() {
    if (preview.value)
        URL.revokeObjectURL(preview.value);
    if (downloadUrl)
    {
        // Revoked late: the dialog closes right after starting the download.
        const url = downloadUrl;
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    preview.value = "";
    downloadUrl = "";
}

function update() {
    const current = ++version;

    clearTimeout(timer);
    clearPreview();

    error.value = "";
    busy.value = !validation.value;

    if (validation.value)
        return;

    const options = captureOptions();

    timer = setTimeout(async () => {
        try
        {
            const blob = await props.capture({ ...options, preview: true });

            if (version === current)
                preview.value = URL.createObjectURL(blob);
        }
        catch (reason)
        {
            if (version === current)
                error.value = reason instanceof Error ? reason.message : String(reason);
        }
        finally
        {
            if (version === current)
                busy.value = false;
        }
    }, 200);
}

async function download() {
    if (!preview.value || busy.value || saving.value || validation.value || error.value)
        return;

    const current = version;
    saving.value = true;

    try
    {
        if (!downloadUrl)
        {
            const blob = await props.capture(captureOptions());
            if (version !== current)
                return;

            downloadUrl = URL.createObjectURL(blob);
        }

        const link = document.createElement("a");
        link.href = downloadUrl;
        link.download = `${props.filename}-${width.value}x${height.value}.png`;
        link.click();
        emit("close");
    }
    catch (reason)
    {
        if (version === current)
            error.value = reason instanceof Error ? reason.message : String(reason);
    }
    finally
    {
        saving.value = false;
    }
}

function captureOptions(): ScreenshotOptions {
    return {
        width: width.value,
        height: height.value,
        transparent: transparent.value,
        background: props.background,
        backgroundImage: props.backgroundImage,
        currentCamera: currentCamera.value
    };
}

watch([width, height, transparent, currentCamera, () => props.background, () => props.backgroundImage], update);

onMounted(() => {
    dialog.value!.showModal();
    update();
});

onBeforeUnmount(() => {
    version++;

    clearTimeout(timer);
    clearPreview();
    dialog.value?.close();
});
</script>

<template>
    <Teleport to="body">
        <dialog
            ref="dialog"
            v-backdrop="() => emit('close')"
            class="screenshot-dialog capture-dialog"
            aria-labelledby="screenshot-title"
            @cancel.prevent="emit('close')"
        >
            <header>
                <h2 id="screenshot-title">{{ t("shot.title") }}</h2>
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

            <div class="preview" :aria-busy="busy || saving">
                <img
                    v-if="preview"
                    :src="preview"
                    :alt="t('shot.alt')"
                    :width="width"
                    :height="height"
                >
                <p v-else role="status">{{ validation || error || t("shot.preparing") }}</p>
            </div>

            <div class="dimensions">
                <label>
                    {{ t("shot.width") }}
                    <input v-model.number="width" type="number" min="1" max="4096" step="1" :disabled="saving">
                </label>
                <label>
                    {{ t("shot.height") }}
                    <input v-model.number="height" type="number" min="1" max="4096" step="1" :disabled="saving">
                </label>
            </div>

            <div class="options">
                <label><input v-model="transparent" type="checkbox" :disabled="saving"> {{ t("shot.transparent") }}</label>
                <label><input v-model="currentCamera" type="checkbox" :disabled="saving"> {{ t("shot.camera") }}</label>
            </div>

            <p class="hint">{{ t("shot.hint") }}</p>

            <footer>
                <span>{{ width }} × {{ height }} px · PNG</span>
                <button
                    type="button"
                    :disabled="busy || saving || !preview || !!validation || !!error"
                    @click="download"
                >
                    {{ t(saving ? "shot.preparingPng" : "common.download") }}
                </button>
            </footer>
        </dialog>
    </Teleport>
</template>

<style scoped src="../assets/captureModal.css"></style>
