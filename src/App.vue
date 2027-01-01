<script setup lang="ts">
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { CutscenePreviewEntry } from "@/data/loadCatalog";
import type { ImportedSpine, SpineMatch } from "@/data/importSpineModel";
import type { Playback } from "@/components/PlaybackBar.vue";

import SettingsModal from "@/components/SettingsModal.vue";
import ModelLoading from "@/components/ModelLoading.vue";
import ScreenshotModal from "@/components/ScreenshotModal.vue";
import AnimationExportModal from "@/components/AnimationExportModal.vue";
import ImportSpineModal from "@/components/ImportSpineModal.vue";
import AnimationPicker from "@/components/AnimationPicker.vue";
import AnimationPanel from "@/components/AnimationPanel.vue";
import LibraryPanel from "@/components/LibraryPanel.vue";
import PlaybackBar from "@/components/PlaybackBar.vue";
import PlusIcon from "@/components/icons/PlusIcon.vue";
import KoFiIcon from "@/components/icons/KoFiIcon.vue";
import PatreonIcon from "@/components/icons/PatreonIcon.vue";
import SettingsIcon from "@/components/icons/SettingsIcon.vue";
import ChangelogIcon from "@/components/icons/ChangelogIcon.vue";
import GithubIcon from "@/components/icons/GithubIcon.vue";
import MinusIcon from "@/components/icons/MinusIcon.vue";
import InspectAnimationIcon from "@/components/icons/InspectAnimationIcon.vue";
import LayerSelectIcon from "@/components/icons/LayerSelectIcon.vue";
import BgEditIcon from "@/components/icons/BgEditIcon.vue";
import FullscreenIcon from "@/components/icons/FullscreenIcon.vue";
import HeartIcon from "@/components/icons/HeartIcon.vue";

import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useStandingPlayer } from "@/composables/useStandingPlayer";
import { useCutscenePlayer } from "@/composables/useCutscenePlayer";
import { useCanvasFullscreen } from "@/composables/useCanvasFullscreen";
import { useCustomBackground } from "@/composables/useCustomBackground";
import { useViewerStore } from "@/stores/viewerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useCatalogStore } from "@/stores/catalogStore";
import { MIN_CANVAS_ZOOM } from "@/scene/clampCanvasZoom";
import { loadBackgroundImage, withBackgroundComposite } from "@/scene/backgroundComposite";
import { copyText } from "@/utils/copyText";
import { locale, locales, t } from "@/i18n";

const ChangelogModal = defineAsyncComponent(() => import("@/components/ChangelogModal.vue"));
const SupportersModal = defineAsyncComponent(() => import("@/components/SupportersModal.vue"));
const siteHomeUrl = import.meta.env.BASE_URL;
const siteIconUrl = `${siteHomeUrl}favicon.ico`;

const viewer = useViewerStore();
const settings = useSettingsStore();
const catalog = useCatalogStore();
const { standingEntry, cinematicEntry, localScene, mediaOverrides } = storeToRefs(catalog);

const host = ref<HTMLDivElement | null>(null);
const frame = ref<HTMLDivElement | null>(null);
const stageView = ref<HTMLDivElement | null>(null);
const playbackBar = ref<HTMLDivElement | null>(null);
const playbackHeight = ref(0);
const colorInput = ref<HTMLInputElement | null>(null);
const imageInput = ref<HTMLInputElement | null>(null);
const showControlsButton = ref<HTMLButtonElement | null>(null);

const narrowQuery = window.matchMedia("(max-width: 1023px)");
const narrow = ref(narrowQuery.matches);
const drawer = ref<"left" | "right" | null>(null);

const importOpen = ref(false);
const settingsOpen = ref(false);
const changelogOpen = ref(false);
const supportersOpen = ref(false);
const screenshotOpen = ref(false);
const animationExportOpen = ref(false);
const animationPickerOpen = ref(false);
const screenshotSize = ref({ width: 1, height: 1 });
const controlsHidden = ref(false);
const scrubbing = ref(false);
const idle = ref(false);

const standing = useStandingPlayer(host, standingEntry, localScene, mediaOverrides);
const cutscene = useCutscenePlayer(host, cinematicEntry, mediaOverrides, advanceFatedAnimation);
const { active: fullscreen, toggle: toggleFullscreen } = useCanvasFullscreen(frame);

const isCinematic = computed(() => viewer.mode !== "character");
const status = computed(() => isCinematic.value ? cutscene.status.value : standing.status.value);
const error = computed(() => isCinematic.value ? cutscene.error.value : standing.error.value);
const ready = computed(() => status.value === "Ready");
const playing = computed(() => isCinematic.value ? cutscene.state.value.playing : viewer.playing);
const duration = computed(() => isCinematic.value
    ? cutscene.state.value.duration ?? cutscene.state.value.cycleDuration ?? null
    : standing.state.value.duration);

const playbackTime = computed(() => {
    if (!isCinematic.value)
        return standing.state.value.time;

    const state = cutscene.state.value;
    const cycle = state.cycleDuration;

    return state.duration === null && cycle && state.time !== cycle
        ? state.time % cycle
        : state.time;
});

const player = {
    reload: () => isCinematic.value ? cutscene.reload() : standing.reload(),
    zoomBy: (factor: number) => isCinematic.value ? cutscene.zoomBy(factor) : standing.zoomBy(factor),
    resetView: () => isCinematic.value ? cutscene.resetView() : standing.resetView()
};

const playback: Playback = {
    ready,
    playing,
    duration,
    time: playbackTime,
    scrubbing,
    toggle() {
        if (isCinematic.value)
            void cutscene.toggle();
        else
            viewer.playing = !viewer.playing;
    },
    play() {
        if (isCinematic.value)
            void cutscene.play();
        else
            viewer.playing = true;
    },
    pause() {
        if (isCinematic.value)
        {
            void cutscene.pause();
        }
        else
        {
            viewer.playing = false;
            standing.stopVoice();
        }
    },
    seek: (time, preview = false) => void (isCinematic.value ? cutscene.seek(time, preview) : standing.seek(time)),
    canResume: (time) => !isCinematic.value || cutscene.state.value.duration === null || duration.value !== null && time < duration.value
};

const layers = computed(() => isCinematic.value ? cutscene.layers.value : standing.layers.value);
const selectedLayer = computed(() => layers.value?.state.items.find((item) => item.id === layers.value?.state.selected)?.label ?? "");
const zoom = computed(() => isCinematic.value ? cutscene.zoom.value : standing.zoom.value);

function optionLabel(option: CutscenePreviewEntry) {
    if (option.variant === "cutscene")
        return t("panel.fullCutscene");

    const loops = catalog.ultimateOptions.filter((item) => item.variant === "loop");
    return t("panel.loop", { n: loops.findIndex((item) => item.id === option.id) + 1 });
}

const animationOptions = computed(() => viewer.mode === "dating"
    ? catalog.fatedOptions.map((option) => ({ id: option.id, label: option.label }))
    : viewer.mode === "ultimate"
        ? catalog.ultimateOptions.map((option) => ({ id: option.id, label: optionLabel(option) }))
        : [{ id: "", label: t("panel.default") }, ...standing.animations.value.map((name) => ({ id: name, label: name }))]);

const animation = computed({
    get: () => viewer.mode === "dating" ? viewer.fatedId : viewer.mode === "ultimate" ? viewer.ultimateId : viewer.animation,
    set: (id: string) => {
        if (viewer.mode === "dating")
            viewer.fatedId = id;
        else if (viewer.mode === "ultimate")
            viewer.ultimateId = id;
        else
            viewer.animation = id;
    }
});
const animationLabel = computed(() => animationOptions.value.find((option) => option.id === animation.value)?.label ?? t("panel.animations"));

function selectAnimation(id: string) {
    animation.value = id;
    animationPickerOpen.value = false;
    drawer.value = null;
}

const captureFilename = computed(() => ((catalog.selected?.label ?? "animation") +
    (viewer.characterVersion === "original" ? "" : `-${viewer.characterVersion}`))
    .replace(/[^\p{L}\p{N}_-]+/gu, "-"));

const customBackgroundUrl = computed(() => catalog.selectedImport?.customBackgrounds?.[0] ?? "");
const {
    activeSrc: activeBackgroundUrl,
    editing: editingBackground,
    dragging: isDraggingBackground,
    image: backgroundImage,
    placement: backgroundPlacement,
    rectStyle: backgroundRectStyle,
    ready: backgroundReady,
    resizeHandles: backgroundResizeHandles,
    upload: uploadBackground,
    clear: clearCustomBackground,
    toggleEditing: toggleBackgroundEditing,
    onBackgroundPointerDown,
    onResizeHandlePointerDown
} = useCustomBackground(stageView, customBackgroundUrl);

const idleActive = computed(() => idle.value && !layers.value?.state.picking && !editingBackground.value);

function onBackgroundFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file)
        return;

    const reader = new FileReader();
    reader.onload = () => uploadBackground(reader.result as string);
    reader.readAsDataURL(file);
}

function selectModel(id: string) {
    catalog.selectModel(id);
    drawer.value = null;
}

function importModel(model: ImportedSpine, match?: SpineMatch) {
    catalog.addImport(model, match);
    drawer.value = null;
}

function showLoenCelebrityBunny() {
    const id = "003203";
    if (catalog.byId.get(id)?.kind !== "character")
        return;

    selectModel(id);
    catalog.selectMode("character");
    viewer.animation = "";
    viewer.playing = true;
}

async function openCapture(kind: "screenshot" | "animation") {
    if (!ready.value)
        return;

    playback.pause();
    drawer.value = null;
    await nextTick();

    if (!ready.value || !host.value?.querySelector("canvas"))
        return;

    const resolution = Math.min(window.devicePixelRatio || 1, 2);

    screenshotSize.value = {
        width: Math.max(1, Math.round(host.value.clientWidth * resolution)),
        height: Math.max(1, Math.round(host.value.clientHeight * resolution))
    };
    screenshotOpen.value = kind === "screenshot";
    animationExportOpen.value = kind === "animation";
}

function capture(options: ScreenshotOptions) {
    return isCinematic.value ? cutscene.capture(options) : standing.capture(options);
}

async function createExportSource(options: ScreenshotOptions, signal: AbortSignal) {
    const exportOptions = !options.transparent && options.backgroundImage
        ? { ...options, transparent: true }
        : options;
    let source = isCinematic.value
        ? await cutscene.createExport(exportOptions, signal)
        : await standing.createExport(exportOptions, signal);

    if (!options.transparent && options.backgroundImage)
    {
        try
        {
            const image = await loadBackgroundImage(options.backgroundImage.src);
            source = withBackgroundComposite(source, options, image);
        }
        catch {}
    }

    const { abStart: start, abEnd: end } = viewer;
    if (start === null || end === null || duration.value === null || end <= start || end > duration.value + 0.001)
        return source;

    const span = Math.max(0.001, end - start);
    const full = source;

    return {
        ...full,
        duration: Math.min(full.duration, span),
        render(timeSeconds: number) {
            full.render(start + (timeSeconds >= span ? 0 : timeSeconds));
        }
    };
}

function advanceFatedAnimation(): boolean {
    if (
        viewer.mode !== "dating" || !settings.autoAdvanceFatedGuests || animationPickerOpen.value ||
        settingsOpen.value || screenshotOpen.value || animationExportOpen.value || scrubbing.value
    )
        return false;

    const options = catalog.fatedOptions;
    const index = options.findIndex((option) => option.id === viewer.fatedId);

    if (index < 0)
        return false;

    const next = options[(index + 1) % options.length];

    if (next.id === viewer.fatedId)
    {
        void cutscene.play(true);
        return false;
    }

    viewer.fatedId = next.id;
    return true;
}

function prepareAudioTest() {
    void cutscene.pause();
    standing.stopVoice();
}

async function hideFullscreenControls() {
    if (!fullscreen.value || !ready.value)
        return;

    controlsHidden.value = true;
    await nextTick();
    showControlsButton.value?.focus({ preventScroll: true });
}

function zoomWithWheel(event: WheelEvent) {
    if (!ready.value || controlsHidden.value || event.ctrlKey || event.metaKey || event.defaultPrevented)
        return;

    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? Math.max(1, host.value?.clientHeight ?? 1)
            : 1;
    const delta = event.deltaY * unit;
    if (!delta)
        return;

    event.preventDefault();
    player.zoomBy(Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.0015));
}

let idleTimer = 0;

// Stage buttons, playback bar, and the fullscreen cursor fade after a moment without input.
function wake() {
    idle.value = false;
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => { idle.value = true; }, 2000);
}

// Mouse clicks should not leave keyboard focus on a stage control, so Space still toggles playback.
function blurPointerFocus(event: MouseEvent) {
    const active = document.activeElement as HTMLElement | null;
    if (active && frame.value?.contains(active) && event.detail > 0 && !active.matches(":focus-visible"))
        active.blur();
}

function togglePanel(side: "left" | "right") {
    if (narrow.value)
        drawer.value = drawer.value === side ? null : side;
    else if (side === "left")
        settings.leftOpen = !settings.leftOpen;
    else
        settings.rightOpen = !settings.rightOpen;
}

function resizePanel(side: "left" | "right", event: PointerEvent) {
    if (!(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId))
        return;

    const width = side === "left" ? event.clientX : window.innerWidth - event.clientX;
    const size = Math.max(15, Math.min(width, window.innerWidth * 0.4) / settings.fontSize);

    if (side === "left")
        settings.leftSize = Math.min(size, 34);
    else
        settings.rightSize = Math.min(size, 34);
}

function capturePointer(event: PointerEvent) {
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

const layoutStyle = computed(() => ({
    "--left": settings.leftOpen ? `min(${settings.leftSize}rem, 32vw)` : "0px",
    "--right": settings.rightOpen ? `min(${settings.rightSize}rem, 32vw)` : "0px"
}));

function placeMenu(event: Event) {
    const menu = event.target as HTMLElement;
    if (!menu.matches(":popover-open"))
        return;

    const anchor = document.querySelector(`[popovertarget="${menu.id}"]`)!.getBoundingClientRect();
    menu.style.top = `${anchor.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - 8))}px`;
}

function stepAnimation(step: number) {
    const options = animationOptions.value;
    if (!options.length || viewer.mode === "character" && !ready.value)
        return;

    const index = options.findIndex((option) => option.id === animation.value);
    animation.value = options[Math.max(0, Math.min(options.length - 1, index + step))].id;
}

function onKeyDown(event: KeyboardEvent) {
    const target = event.target as Element;

    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]") ||
        target.closest?.("input, select, textarea, [contenteditable=true]") ||
        event.code === "Space" && target.closest?.("button, a, summary") && target.matches?.(":focus-visible"))
        return;

    if (event.code === "Space" && ready.value)
        playback.toggle();
    else if (event.key.toLowerCase() === "f")
        void toggleFullscreen();
    else if (event.key === "[")
        togglePanel("left");
    else if (event.key === "]")
        togglePanel("right");
    else if (event.key === "ArrowUp" || event.key === "ArrowDown")
        stepAnimation(event.key === "ArrowUp" ? -1 : 1);
    else
        return;

    event.preventDefault();
}

function onNarrowChange() {
    narrow.value = narrowQuery.matches;
    drawer.value = null;
}

watch([() => catalog.ultimateOptions, () => catalog.fatedOptions], () => {
    if (viewer.mode === "ultimate" && !catalog.ultimateOptions.some((option) => option.id === viewer.ultimateId))
        viewer.ultimateId = catalog.ultimateOptions[0]?.id ?? "";

    if (viewer.mode === "dating" && !catalog.fatedOptions.some((option) => option.id === viewer.fatedId))
        viewer.fatedId = catalog.fatedOptions[0]?.id ?? "";
});

watch(cinematicEntry, () => {
    screenshotOpen.value = false;
    animationExportOpen.value = false;
}, { flush: "sync" });

watch([
    () => viewer.selectedId,
    () => viewer.animation,
    () => viewer.mode,
    () => viewer.ultimateId,
    () => viewer.fatedId,
    () => viewer.characterVersion
], () => {
    viewer.clearAbLoop();

    if (!catalog.selected)
        return;

    screenshotOpen.value = false;
    animationExportOpen.value = false;

    const url = new URL(window.location.href);

    if (catalog.selected.kind === "custom")
    {
        for (const key of ["char", "type", "anim", "skin", "version"])
            url.searchParams.delete(key);
    }
    else
    {
        url.searchParams.set("char", viewer.selectedId);
        url.searchParams.set("type", viewer.mode);

        if (animation.value)
            url.searchParams.set("anim", animation.value);
        else
            url.searchParams.delete("anim");

        url.searchParams.delete("skin");

        if (viewer.characterVersion === "original")
            url.searchParams.delete("version");
        else
            url.searchParams.set("version", viewer.characterVersion);
    }

    history.replaceState(history.state, "", url);
}, { flush: "post" });

watch([() => settings.audioLanguage, () => settings.loadBackgrounds, () => settings.loadAudio], () => {
    screenshotOpen.value = false;
    animationExportOpen.value = false;
});

watch([fullscreen, playing, ready], ([active, isPlaying, isReady]) => {
    if (!active || !isPlaying || !isReady)
        controlsHidden.value = false;
}, { flush: "sync" });

watch(fullscreen, (active) => {
    if (active)
        wake();
});

watch(playing, (value) => {
    if (isCinematic.value)
        return;

    if (value)
        standing.resumeVoice();
    else
        standing.pauseVoice();
});

watch([ready, fullscreen, controlsHidden, () => viewer.selectedId, () => viewer.mode, () => viewer.characterVersion], () => {
    animationPickerOpen.value = false;
});

let playbackResizeObserver: ResizeObserver | undefined;

onMounted(() => {
    narrowQuery.addEventListener("change", onNarrowChange);
    window.addEventListener("keydown", onKeyDown);

    if (playbackBar.value && typeof ResizeObserver !== "undefined")
    {
        playbackResizeObserver = new ResizeObserver(() => {
            playbackHeight.value = playbackBar.value?.getBoundingClientRect().height ?? 0;
        });
        playbackResizeObserver.observe(playbackBar.value);
    }

    wake();
    void catalog.load();
});

onBeforeUnmount(() => {
    narrowQuery.removeEventListener("change", onNarrowChange);
    window.removeEventListener("keydown", onKeyDown);
    playbackResizeObserver?.disconnect();
    window.clearTimeout(idleTimer);
    catalog.dispose();
});
</script>

<template>
    <div class="app" :class="drawer && `drawer-${drawer}`" :style="layoutStyle">
        <header class="topbar">
            <button type="button" class="icon-btn" :title="t('header.toggleAnimations')" :aria-label="t('header.toggleAnimations')" @click="togglePanel('left')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
            </button>
            <button type="button" class="logo" :disabled="!catalog.catalog" :aria-label="t('header.loadBrand')" :title="t('header.loadBrand')" @click="showLoenCelebrityBunny">
                <img :src="siteIconUrl" alt="" width="28" height="28">
            </button>
            <a class="brand" :href="siteHomeUrl" :title="t('header.reload')">BD2 <span>L2D</span> <em>Viewer</em></a>
            <button v-if="catalog.selected" type="button" class="now" :title="t('header.copyName')" @click="copyText(catalog.selected.label, $event)">
                {{ catalog.selected.label }}
            </button>

            <div class="actions">
                <button type="button" class="btn" :title="t('header.import')" @click="importOpen = true"><PlusIcon /><span class="wide-only">{{ t("header.import") }}</span></button>
                <select v-model="locale" class="field language" :aria-label="t('header.language')" :title="t('header.language')">
                    <option v-for="(messages, code) in locales" :key="code" :value="code">{{ messages._name }}</option>
                </select>
                <button type="button" class="icon-btn" :aria-label="t('header.settings')" :title="t('header.settings')" @click="settingsOpen = true"><SettingsIcon /></button>
                <button type="button" class="icon-btn" popovertarget="more-menu" :aria-label="t('header.more')" :title="t('header.more')">⋯</button>
                <div id="more-menu" popover class="menu" @toggle="placeMenu" @click="($event.currentTarget as HTMLElement).hidePopover()">
                    <a href="https://ko-fi.com/jelosus1" target="_blank" rel="noopener"><KoFiIcon />Ko-fi</a>
                    <a href="https://www.patreon.com/cw/jelosus1" target="_blank" rel="noopener"><PatreonIcon />Patreon</a>
                    <button type="button" @click="supportersOpen = true"><HeartIcon />{{ t("header.supporters") }}</button>
                    <button type="button" @click="changelogOpen = true"><ChangelogIcon />{{ t("header.changelog") }}</button>
                    <a href="https://github.com/Jelosus2/BD2-L2D-Viewer" target="_blank" rel="noopener"><GithubIcon />GitHub</a>
                </div>
                <button type="button" class="icon-btn" :title="t('header.toggleLibrary')" :aria-label="t('header.toggleLibrary')" @click="togglePanel('right')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
                </button>
            </div>
        </header>

        <AnimationPanel
            class="side left"
            :class="{ closed: !settings.leftOpen }"
            :options="animationOptions"
            :selected="animation"
            :ready="ready"
            :layers="layers"
            @select="selectAnimation"
            @test-audio="prepareAudioTest"
        />

        <main class="stage" :aria-label="catalog.selected?.label ?? t('stage.viewer')">
            <div
                ref="frame"
                class="frame"
                :class="{ 'fullscreen-view': fullscreen, idle: idleActive, 'cursor-hidden': fullscreen && idleActive }"
                :style="{ '--playback-height': `${playbackHeight}px` }"
                :data-fullscreen="fullscreen"
                @pointermove="wake"
                @pointerdown="wake"
                @focusin="wake"
                @keydown="wake"
                @click="blurPointerFocus"
            >
                <div
                    ref="stageView"
                    class="view"
                    :style="{ backgroundColor: settings.background }"
                >
                    <div v-if="backgroundReady" class="bg-image-wrapper" :style="backgroundRectStyle" @pointerdown="onBackgroundPointerDown">
                        <img :src="backgroundImage.src" alt="" draggable="false">
                    </div>
                    <div
                        v-if="backgroundReady && editingBackground"
                        class="bg-editable"
                        :class="{ 'bg-editable--dragging': isDraggingBackground }"
                        :style="backgroundRectStyle"
                        @pointerdown="onBackgroundPointerDown"
                    >
                        <span
                            v-for="handle in backgroundResizeHandles"
                            :key="handle"
                            class="bg-resize-handle"
                            :class="`bg-resize-handle--${handle}`"
                            @pointerdown.stop.prevent="(event) => onResizeHandlePointerDown(handle, event)"
                        />
                    </div>
                    <div ref="host" class="canvas-host" :style="{ pointerEvents: editingBackground ? 'none' : 'auto' }" @wheel="zoomWithWheel" />

                    <div v-show="!controlsHidden" class="overlay tools">
                        <button type="button" class="icon-btn" :aria-pressed="fullscreen" :aria-label="t(fullscreen ? 'stage.exitFullscreen' : 'stage.fullscreen')" :title="t(fullscreen ? 'stage.exitFullscreen' : 'stage.fullscreen')" @click="toggleFullscreen">
                            <FullscreenIcon :active="fullscreen" />
                        </button>
                        <button v-if="fullscreen" type="button" class="icon-btn" :disabled="!ready || !playing" :aria-label="t('stage.hideControls')" :title="t('stage.hideControls')" @click="hideFullscreenControls">
                            <InspectAnimationIcon :active="false" />
                        </button>
                        <button type="button" class="icon-btn" :disabled="!ready" :aria-label="t('stage.selectLayers')" :title="t('stage.selectLayers')" :aria-pressed="layers?.state.picking ?? false" @click="layers?.setPicking(!layers.state.picking)">
                            <LayerSelectIcon :active="layers?.state.picking ?? false" />
                        </button>
                        <button type="button" class="icon-btn" popovertarget="background-menu" :aria-label="t('stage.background')" :title="t('stage.background')">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="m3 18 5-5 4 4 4-5 5 6" /></svg>
                        </button>
                        <div id="background-menu" popover class="menu" @toggle="placeMenu">
                            <button type="button" @click="colorInput?.click()">
                                <span class="swatch" :style="{ background: settings.background }" />{{ t("stage.bgColor") }}
                            </button>
                            <button type="button" popovertarget="background-menu" popovertargetaction="hide" @click="imageInput?.click()">{{ t("stage.bgImage") }}</button>
                            <button v-if="activeBackgroundUrl" type="button" popovertarget="background-menu" popovertargetaction="hide" @click="clearCustomBackground">{{ t("stage.clearBg") }}</button>
                            <label><input v-model="settings.loadBackgrounds" type="checkbox">{{ t("settings.backgrounds") }}</label>
                        </div>
                        <input ref="colorInput" v-model="settings.background" type="color" class="hidden-input" tabindex="-1" :aria-label="t('stage.bgColor')">
                        <input ref="imageInput" type="file" accept="image/*" hidden @change="onBackgroundFile">
                        <button v-if="backgroundReady" type="button" class="icon-btn" :aria-pressed="editingBackground" :aria-label="t('stage.editBackground')" :title="t(editingBackground ? 'stage.finishBackground' : 'stage.editBackground')" @click="toggleBackgroundEditing">
                            <BgEditIcon />
                        </button>
                        <button type="button" class="icon-btn" :disabled="!ready" :aria-label="t('stage.screenshot')" :title="t('stage.screenshot')" @click="openCapture('screenshot')">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4V8Z" /><circle cx="12" cy="13" r="3.5" /></svg>
                        </button>
                        <button type="button" class="icon-btn" :disabled="!ready" :aria-label="t('stage.export')" :title="t('stage.export')" @click="openCapture('animation')">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3" /></svg>
                        </button>
                    </div>

                    <div v-show="!controlsHidden" class="overlay zoom" role="group" :aria-label="t('stage.zoom')">
                        <button type="button" class="icon-btn" :disabled="!ready || zoom <= MIN_CANVAS_ZOOM" :aria-label="t('stage.zoomOut')" @click="player.zoomBy(1 / 1.2)"><MinusIcon /></button>
                        <button type="button" class="btn" :disabled="!ready" :title="t('stage.resetView')" @click="player.resetView">{{ Math.round(zoom * 100) }}%</button>
                        <button type="button" class="icon-btn" :disabled="!ready" :aria-label="t('stage.zoomIn')" @click="player.zoomBy(1.2)"><PlusIcon /></button>
                    </div>

                    <aside v-if="layers?.state.picking && ready" v-show="!controlsHidden" class="layer-hint" :aria-label="t('layers.selection')">
                        <strong aria-live="polite" :title="selectedLayer">{{ selectedLayer || t("layers.select") }}</strong>
                        <button type="button" class="icon-btn" :disabled="!layers.state.selected" :aria-label="t('layers.hide')" :title="t('layers.hide')" @click="layers.setVisible(layers.state.selected, false)">
                            <InspectAnimationIcon :active="false" />
                        </button>
                        <button type="button" class="icon-btn" :disabled="!layers.state.hidden.length" :aria-label="t('layers.undo')" :title="t('layers.undo')" @click="layers.undo()">↶</button>
                        <button type="button" class="icon-btn" :disabled="!layers.state.hidden.length && !layers.state.selected" :aria-label="t('layers.reset')" :title="t('layers.reset')" @click="layers.reset()">⟲</button>
                    </aside>

                    <div v-if="!catalog.selected" class="empty">
                        <template v-if="catalog.error">
                            <p>{{ catalog.error }}</p>
                            <button type="button" class="btn" @click="catalog.load()">{{ t("loading.retryCatalog") }}</button>
                        </template>
                        <p v-else>{{ t(catalog.catalog ? "stage.empty" : "loading.label") }}</p>
                    </div>
                    <ModelLoading v-else-if="!ready" :error="error" @retry="player.reload" />

                    <button
                        v-if="controlsHidden"
                        ref="showControlsButton"
                        type="button"
                        class="show-controls"
                        :aria-label="t('stage.showControls')"
                        @pointerdown.stop
                        @click.stop="controlsHidden = false"
                        @wheel.prevent
                        @keydown.tab.prevent="controlsHidden = false"
                    />
                </div>

                <div ref="playbackBar" v-show="!controlsHidden" class="playback-bar-wrap">
                    <PlaybackBar :playback="playback" :label="animationLabel" @choose="animationPickerOpen = true" />
                </div>
                <AnimationPicker
                    v-if="animationPickerOpen"
                    :options="animationOptions"
                    :selected="animation"
                    @close="animationPickerOpen = false"
                    @select="selectAnimation"
                />
            </div>
            <span class="sr-only" role="status">{{ status }}</span>
        </main>

        <LibraryPanel class="side right" :class="{ closed: !settings.rightOpen }" @select="selectModel" />

        <div
            v-show="settings.leftOpen"
            class="resizer left"
            :title="t('panel.resize')"
            @pointerdown="capturePointer"
            @pointermove="resizePanel('left', $event)"
            @dblclick="settings.leftSize = 20"
        />
        <div
            v-show="settings.rightOpen"
            class="resizer right"
            :title="t('panel.resize')"
            @pointerdown="capturePointer"
            @pointermove="resizePanel('right', $event)"
            @dblclick="settings.rightSize = 21"
        />
        <div v-if="drawer" class="scrim" @click="drawer = null" />

        <ImportSpineModal v-if="importOpen" :import-model="importModel" @close="importOpen = false" />
        <ScreenshotModal
            v-if="screenshotOpen"
            :capture="capture"
            :width="screenshotSize.width"
            :height="screenshotSize.height"
            :background="settings.background"
            :background-image="backgroundPlacement"
            :filename="captureFilename"
            @close="screenshotOpen = false"
        />
        <AnimationExportModal
            v-if="animationExportOpen"
            :create-source="createExportSource"
            :width="screenshotSize.width"
            :height="screenshotSize.height"
            :background="settings.background"
            :background-image="backgroundPlacement"
            :filename="captureFilename"
            :speed="settings.speed"
            @close="animationExportOpen = false"
        />
        <SettingsModal v-if="settingsOpen" @close="settingsOpen = false" />
        <SupportersModal v-if="supportersOpen" @close="supportersOpen = false" />
        <ChangelogModal v-if="changelogOpen" @close="changelogOpen = false" />
    </div>
</template>

<style scoped>
.app {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: var(--left) minmax(0, 1fr) var(--right);
    height: 100dvh;
    overflow: hidden;
    position: relative;
}

.topbar {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--gap);
    min-width: 0;
    height: var(--header);
    padding: 0 var(--gap);
    border-bottom: 1px solid var(--line);
    background: var(--surface);
}

.logo {
    flex: none;
}

.logo img {
    border-radius: 0.375rem;
}

.brand {
    flex: none;
    font-size: 1.125rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--accent);
}

.brand span {
    color: #8cc8f2;
}

.brand em {
    font-style: normal;
    color: var(--text);
}

.now {
    min-width: 0;
    margin-left: 0.5rem;
    padding-left: 0.75rem;
    border-left: 1px solid var(--line);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
}

.actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
}

.language {
    max-width: 8rem;
}

.side {
    grid-row: 2;
    min-width: 0;
    background: var(--surface);
}

.side.left {
    grid-column: 1;
    border-right: 1px solid var(--line);
}

.side.right {
    grid-column: 3;
    border-left: 1px solid var(--line);
}

.side.closed {
    visibility: hidden;
    overflow: hidden;
    padding-inline: 0;
    border: 0;
}

.stage {
    grid-row: 2;
    grid-column: 2;
    min-width: 0;
    min-height: 0;
}

.frame {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    background: var(--bg);
}

.frame.fullscreen-view {
    position: fixed;
    inset: 0;
    z-index: 40;
}

.view {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
}

.canvas-host {
    position: absolute;
    inset: 0;
    touch-action: none;
}

.bg-image-wrapper,
.bg-editable {
    position: absolute;
}

.bg-image-wrapper img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
    user-select: none;
}

.bg-editable {
    z-index: 1;
    border: 1px dashed var(--accent);
    cursor: move;
    touch-action: none;
}

.bg-editable--dragging {
    cursor: grabbing;
}

.bg-resize-handle {
    position: absolute;
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 2px;
    background: var(--accent);
    translate: -50% -50%;
}

.bg-resize-handle--nw { left: 0; top: 0; cursor: nwse-resize; }
.bg-resize-handle--n { left: 50%; top: 0; cursor: ns-resize; }
.bg-resize-handle--ne { left: 100%; top: 0; cursor: nesw-resize; }
.bg-resize-handle--e { left: 100%; top: 50%; cursor: ew-resize; }
.bg-resize-handle--se { left: 100%; top: 100%; cursor: nwse-resize; }
.bg-resize-handle--s { left: 50%; top: 100%; cursor: ns-resize; }
.bg-resize-handle--sw { left: 0; top: 100%; cursor: nesw-resize; }
.bg-resize-handle--w { left: 0; top: 50%; cursor: ew-resize; }

.overlay {
    position: absolute;
    z-index: 30;
    display: flex;
    gap: 0.25rem;
    padding: 0.25rem;
    border-radius: 0.625rem;
    background: rgb(20 21 27 / 82%);
    transition: opacity 0.25s;
}

.playback-bar-wrap {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 30;
    transition: opacity 0.25s;
}

.frame.idle .overlay,
.frame.idle .playback-bar-wrap {
    opacity: 0;
}

.frame.idle .playback-bar-wrap {
    pointer-events: none;
}

.frame.cursor-hidden,
.frame.cursor-hidden * {
    cursor: none;
}

.frame.cursor-hidden .show-controls {
    cursor: pointer;
}

.tools {
    top: 0.5rem;
    left: 0.5rem;
}

.zoom {
    right: 0.5rem;
    bottom: calc(var(--playback-height, 3.5rem) + 0.5rem);
    align-items: center;
}

.hidden-input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
}

.swatch {
    width: 1rem;
    height: 1rem;
    border: 1px solid var(--muted);
    border-radius: 50%;
}

.layer-hint {
    position: absolute;
    z-index: 30;
    left: 50%;
    bottom: calc(var(--playback-height, 3.5rem) + 0.75rem);
    translate: -50% 0;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    max-width: calc(100% - 1rem);
    padding: 0.25rem 0.375rem 0.25rem 0.75rem;
    border-radius: 0.625rem;
    background: rgb(20 21 27 / 90%);
}

.layer-hint strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 1rem;
    text-align: center;
    color: var(--muted);
}

.show-controls {
    position: absolute;
    inset: 0;
    z-index: 50;
    cursor: pointer;
}

.resizer {
    position: absolute;
    top: var(--header);
    bottom: 0;
    z-index: 20;
    width: 7px;
    cursor: col-resize;
    touch-action: none;
}

.resizer:hover,
.resizer:active {
    background: var(--accent-soft);
}

.resizer.left {
    left: calc(var(--left) - 4px);
}

.resizer.right {
    right: calc(var(--right) - 4px);
}

.scrim {
    position: absolute;
    inset: var(--header) 0 0;
    z-index: 45;
    background: rgb(0 0 0 / 50%);
}

@media (max-width: 1023px) {
    .app {
        grid-template-columns: minmax(0, 1fr);
    }

    .stage {
        grid-column: 1;
    }

    .side.left,
    .side.right {
        grid-area: auto;
    }

    .side,
    .side.closed {
        position: absolute;
        top: var(--header);
        bottom: 0;
        z-index: 46;
        width: min(23rem, 90vw);
        padding: var(--pad);
        visibility: hidden;
        overflow-y: auto;
        transition: translate 0.18s, visibility 0.18s;
    }

    .side.left {
        left: 0;
        translate: -100% 0;
    }

    .side.right {
        right: 0;
        translate: 100% 0;
    }

    .drawer-left .side.left,
    .drawer-right .side.right {
        visibility: visible;
        translate: 0 0;
    }

    .resizer,
    .wide-only,
    .brand em {
        display: none;
    }
}

@media (max-width: 40rem) {
    .now,
    .brand,
    .logo {
        display: none;
    }

    .language {
        max-width: 6.5rem;
    }
}
</style>
