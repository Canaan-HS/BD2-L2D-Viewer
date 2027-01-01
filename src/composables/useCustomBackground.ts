import type { Ref } from "vue";

import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";

export type BackgroundResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export interface BackgroundRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

const MIN_BACKGROUND_SIZE = 60;

export function useCustomBackground(frame: Ref<HTMLElement | null>, autoSrc: Ref<string>) {
    const customSrc = ref<string | null>(null);
    const backgroundIsAuto = ref(true);
    const editing = ref(false);
    const dragging = ref(false);
    const resizing = ref(false);
    const resizeHandles: BackgroundResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

    const image = reactive({
        src: "",
        naturalWidth: 0,
        naturalHeight: 0,
        initialized: false,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
    });

    const activeSrc = computed(() => customSrc.value || (backgroundIsAuto.value ? autoSrc.value : ""));
    const ready = computed(() => image.initialized && image.width > 0 && image.height > 0);
    const rectStyle = computed(() => ({
        left: `${image.x}px`,
        top: `${image.y}px`,
        width: `${image.width}px`,
        height: `${image.height}px`,
    }));
    const placement = computed(() => {
        const frameWidth = frame.value?.clientWidth || 0;
        const frameHeight = frame.value?.clientHeight || 0;
        if (!ready.value || !frameWidth || !frameHeight)
            return undefined;

        return {
            src: image.src,
            x: image.x / frameWidth,
            y: image.y / frameHeight,
            width: image.width / frameWidth,
            height: image.height / frameHeight,
        };
    });

    let resizeObserver: ResizeObserver | null = null;
    let pointerCleanup: (() => void) | null = null;
    let lastWidth = 0;
    let lastHeight = 0;
    const pointerStart = { x: 0, y: 0 };
    const initialRect: BackgroundRect = { x: 0, y: 0, width: 0, height: 0 };

    function stopPointerTracking() {
        pointerCleanup?.();
        pointerCleanup = null;
        dragging.value = false;
        resizing.value = false;
    }

    function initialize(force = false) {
        if (!image.src || !image.naturalWidth || !image.naturalHeight)
            return;

        const width = frame.value?.clientWidth || 0;
        const height = frame.value?.clientHeight || 0;
        if (!width || !height || (image.initialized && !force))
            return;

        const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
        image.width = image.naturalWidth * scale;
        image.height = image.naturalHeight * scale;
        image.x = (width - image.width) / 2;
        image.y = (height - image.height) / 2;
        image.initialized = true;
    }

    function setSource(src: string | null) {
        stopPointerTracking();
        editing.value = false;
        image.initialized = false;
        image.naturalWidth = 0;
        image.naturalHeight = 0;
        image.x = 0;
        image.y = 0;
        image.width = 0;
        image.height = 0;
        image.src = src ?? "";
        if (!src)
            return;

        const probe = new Image();
        probe.onload = () => {
            if (image.src !== src)
                return;
            image.naturalWidth = probe.naturalWidth;
            image.naturalHeight = probe.naturalHeight;
            initialize(true);
        };
        probe.onerror = () => {
            if (image.src !== src || customSrc.value)
                return;
            backgroundIsAuto.value = false;
            setSource(null);
        };
        probe.src = src;
    }

    function syncAuto() {
        if (customSrc.value)
            return;

        const src = autoSrc.value || null;
        if (activeSrc.value === src)
            return;

        backgroundIsAuto.value = !!src;
        setSource(src);
    }

    function upload(src: string) {
        customSrc.value = src;
        backgroundIsAuto.value = false;
        setSource(src);
    }

    function clear() {
        customSrc.value = null;
        backgroundIsAuto.value = false;
        setSource(null);
    }

    function toggleEditing() {
        if (!ready.value)
            return;
        editing.value = !editing.value;
        if (!editing.value)
            stopPointerTracking();
    }

    function trackPointer(move: (event: PointerEvent) => void) {
        const up = () => stopPointerTracking();
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
        pointerCleanup = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            pointerCleanup = null;
            dragging.value = false;
            resizing.value = false;
        };
    }

    function onBackgroundPointerDown(event: PointerEvent) {
        if (!editing.value || resizing.value)
            return;

        event.preventDefault();
        event.stopPropagation();
        stopPointerTracking();
        dragging.value = true;
        pointerStart.x = event.clientX;
        pointerStart.y = event.clientY;
        initialRect.x = image.x;
        initialRect.y = image.y;
        trackPointer((moveEvent) => {
            image.x = initialRect.x + moveEvent.clientX - pointerStart.x;
            image.y = initialRect.y + moveEvent.clientY - pointerStart.y;
        });
    }

    function onResizeHandlePointerDown(handle: BackgroundResizeHandle, event: PointerEvent) {
        if (!editing.value)
            return;

        event.preventDefault();
        event.stopPropagation();
        stopPointerTracking();
        resizing.value = true;
        pointerStart.x = event.clientX;
        pointerStart.y = event.clientY;
        initialRect.x = image.x;
        initialRect.y = image.y;
        initialRect.width = image.width;
        initialRect.height = image.height;
        trackPointer((moveEvent) => {
            const dx = moveEvent.clientX - pointerStart.x;
            const dy = moveEvent.clientY - pointerStart.y;
            let newX = initialRect.x;
            let newY = initialRect.y;
            let newWidth = initialRect.width;
            let newHeight = initialRect.height;

            if (handle.includes("e"))
                newWidth = Math.max(MIN_BACKGROUND_SIZE, initialRect.width + dx);
            if (handle.includes("s"))
                newHeight = Math.max(MIN_BACKGROUND_SIZE, initialRect.height + dy);
            if (handle.includes("w")) {
                const width = Math.max(MIN_BACKGROUND_SIZE, initialRect.width - dx);
                newX = initialRect.x + initialRect.width - width;
                newWidth = width;
            }
            if (handle.includes("n")) {
                const height = Math.max(MIN_BACKGROUND_SIZE, initialRect.height - dy);
                newY = initialRect.y + initialRect.height - height;
                newHeight = height;
            }

            image.x = newX;
            image.y = newY;
            image.width = newWidth;
            image.height = newHeight;
        });
    }

    watch(autoSrc, syncAuto, { immediate: true });
    watch(frame, (element) => {
        resizeObserver?.disconnect();
        resizeObserver = null;
        lastWidth = 0;
        lastHeight = 0;
        if (!element)
            return;

        if (typeof ResizeObserver === "undefined") {
            initialize();
            return;
        }

        resizeObserver = new ResizeObserver((entries) => {
            const size = entries[0]?.contentRect;
            if (!size?.width || !size.height)
                return;

            if (!image.initialized) {
                lastWidth = size.width;
                lastHeight = size.height;
                initialize();
            }
            else if (lastWidth > 0 && lastHeight > 0 && (size.width !== lastWidth || size.height !== lastHeight)) {
                const widthRatio = size.width / lastWidth;
                const heightRatio = size.height / lastHeight;
                image.x *= widthRatio;
                image.y *= heightRatio;
                image.width *= widthRatio;
                image.height *= heightRatio;
                lastWidth = size.width;
                lastHeight = size.height;
            }
        });
        resizeObserver.observe(element);
    }, { immediate: true, flush: "post" });

    onBeforeUnmount(() => {
        stopPointerTracking();
        resizeObserver?.disconnect();
        resizeObserver = null;
    });

    return {
        activeSrc,
        backgroundIsAuto,
        customSrc,
        editing,
        dragging,
        image,
        placement,
        rectStyle,
        ready,
        resizeHandles,
        upload,
        clear,
        toggleEditing,
        onBackgroundPointerDown,
        onResizeHandlePointerDown,
    };
}
