import type { StandingScene } from "@/data/loadStandingScene";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { AnimationSource } from "@/scene/createAnimationSource";
import type { StandingPlaybackSnapshot, StandingPlayer } from "./createStandingPreview";
import type { SpineRuntimeModule } from "./loadSpineRuntime";

import { readAsset } from "@/data/readAsset";
import { resolveRectLayout } from "./resolveRectLayout";
import { captureScreenshot, validateScreenshotSize } from "@/scene/captureScreenshot";
import { bindCanvasGestures } from "@/scene/bindCanvasGestures";
import { clampCanvasZoom } from "@/scene/clampCanvasZoom";
import { loadSpineRuntime, parseSpineSkeleton } from "./loadSpineRuntime";
import { getSpineVersion } from "./readSpineVersion";
import { ALPHA_MODES, Application, BaseTexture, Container, Point, type FederatedPointerEvent } from "pixi.js";
import { reactive } from "vue";

interface Layer41 {
    state: { items: Array<{ id: string; label: string }>; hidden: string[]; selected: string; preview: string; picking: boolean };
    setVisible(id: string, visible: boolean): void;
    undo(): void;
    reset(): void;
    cancelGesture(): void;
    snapshot(): string[];
    setPicking(value: boolean): void;
    setPreview(id: string): void;
    setSelected(id: string): void;
    bind(spine: any): void;
    dispose(): void;
}

function create41Layers(app: Application<HTMLCanvasElement>, getSpine: () => any): Layer41 {
    const state = reactive({
        items: [] as Array<{ id: string; label: string }>,
        hidden: [] as string[],
        selected: "",
        preview: "",
        picking: false,
    });
    const overlay = document.createElement("canvas");
    overlay.className = "scene-layer-overlay";
    Object.assign(overlay.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
    });
    overlay.setAttribute("aria-hidden", "true");
    app.view.parentElement!.appendChild(overlay);

    let pointer: { id: number; x: number; y: number; moved: boolean } | undefined;
    let hoverFrame: number | undefined;
    let hoverEvent: PointerEvent | undefined;
    let disposed = false;

    function slotMeshes() {
        const result = new Map<string, any>();
        const spine = getSpine();
        if (!spine) return result;
        for (const child of spine.children ?? []) {
            if (child.name) result.set(child.name, child);
        }
        return result;
    }

    function apply() {
        const spine = getSpine();
        for (const slot of spine?.skeleton?.slots ?? []) {
            const id = slot.data.name;
            slot.color.a = state.hidden.includes(id) ? 0 : (slot.data.color?.a ?? 1);
        }
        app.render();
    }

    function draw() {
        const context = overlay.getContext("2d");
        if (!context) return;
        const ctx = context;
        const ratio = app.renderer.resolution;
        const width = Math.max(1, app.view.clientWidth);
        const height = Math.max(1, app.view.clientHeight);
        if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio)) {
            overlay.width = Math.round(width * ratio);
            overlay.height = Math.round(height * ratio);
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        const locked = state.picking ? state.selected : "";
        const preview = state.preview;
        const byId = slotMeshes();
        function stroke(id: string, fill: string, outline: string) {
            const mesh = byId.get(id);
            if (!mesh || !mesh.worldVisible || !mesh.renderable || mesh.worldAlpha <= 0) return;
            const vertices = mesh.geometry.getBuffer("aVertexPosition").data;
            const indices = mesh.geometry.getIndex().data;
            ctx.beginPath();
            for (let index = 0; index < indices.length; index += 3) {
                for (let corner = 0; corner < 3; corner++) {
                    const offset = indices[index + corner] * 2;
                    const point = mesh.worldTransform.apply({ x: vertices[offset], y: vertices[offset + 1] });
                    if (corner === 0) ctx.moveTo(point.x, point.y);
                    else ctx.lineTo(point.x, point.y);
                }
                ctx.closePath();
            }
            ctx.fillStyle = fill;
            ctx.strokeStyle = outline;
            ctx.lineWidth = 0.75;
            ctx.fill();
            ctx.stroke();
        }
        if (locked) stroke(locked, "rgba(129, 140, 248, 0.35)", "#818cf8");
        if (preview && preview !== locked) {
            const hidden = state.hidden.includes(preview);
            stroke(preview, hidden ? "rgba(248, 113, 113, 0.2)" : "rgba(129, 140, 248, 0.25)", hidden ? "#f87171" : "#a5b4fc");
        }
    }

    function setVisible(id: string, visible: boolean) {
        if (disposed || !state.items.some(item => item.id === id)) return;
        state.hidden = state.hidden.filter(key => key !== id);
        if (!visible) {
            state.hidden.push(id);
            if (state.selected === id) state.selected = "";
            if (state.preview === id) state.preview = "";
        }
        apply();
    }

    function keyDown(event: KeyboardEvent) {
        if (
            event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open], [role=dialog][aria-modal=true]") ||
            event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]")
        ) return;
        if (event.key.toLowerCase() === "h" && state.selected) {
            setVisible(state.selected, false);
        } else if (event.key.toLowerCase() === "u" && state.hidden.length) {
            const id = state.hidden[state.hidden.length - 1];
            state.selected = id;
            setVisible(id, true);
        } else if (event.key === "Escape" && (state.hidden.length || state.selected)) {
            state.hidden = [];
            state.selected = "";
            apply();
        } else return;
        event.preventDefault();
    }

    function pickAt(clientX: number, clientY: number): string {
        const rect = app.view.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return "";
        const point = new Point((clientX - rect.left) * app.screen.width / rect.width, (clientY - rect.top) * app.screen.height / rect.height);
        const meshes = slotMeshes();
        for (const [id, mesh] of meshes) {
            if (mesh.worldVisible && mesh.renderable && mesh.worldAlpha > 0 && typeof mesh.containsPoint === "function" && mesh.containsPoint(point))
                return id;
        }
        return "";
    }

    function flushHover() {
        hoverFrame = undefined;
        const event = hoverEvent;
        hoverEvent = undefined;
        if (!event || disposed || !state.picking) return;
        const rect = app.view.getBoundingClientRect();
        const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
        const next = inside ? pickAt(event.clientX, event.clientY) : "";
        if (next !== state.preview) {
            state.preview = next;
            app.render();
        }
    }

    function pointerDown(event: PointerEvent) {
        pointer = state.picking && event.button === 0 && event.isPrimary
            ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
            : undefined;
    }

    function pointerMove(event: PointerEvent) {
        if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8)
            pointer.moved = true;
        if (state.picking && !pointer) {
            hoverEvent = event;
            hoverFrame ??= requestAnimationFrame(flushHover);
        }
    }

    function pointerUp(event: PointerEvent) {
        const start = pointer;
        pointer = undefined;
        if (!state.picking || !start || start.moved || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8)
            return;
        const found = pickAt(event.clientX, event.clientY);
        state.selected = found === state.selected ? "" : found;
        app.render();
    }

    function cancelPointer() {
        pointer = undefined;
        hoverEvent = undefined;
        if (hoverFrame !== undefined) {
            cancelAnimationFrame(hoverFrame);
            hoverFrame = undefined;
        }
    }

    app.renderer.on("postrender", draw);
    app.view.addEventListener("pointerdown", pointerDown, true);
    window.addEventListener("pointermove", pointerMove, true);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("blur", cancelPointer);
    window.addEventListener("keydown", keyDown);

    return {
        state,
        setVisible,
        undo() {
            const id = state.hidden[state.hidden.length - 1];
            if (id) {
                state.selected = id;
                setVisible(id, true);
            }
        },
        reset() {
            state.hidden = [];
            state.selected = "";
            state.preview = "";
            apply();
        },
        cancelGesture: cancelPointer,
        snapshot: () => [...state.hidden],
        setPicking(value: boolean) {
            cancelPointer();
            state.picking = value;
            state.selected = "";
            state.preview = "";
            app.render();
        },
        setPreview(id: string) {
            if (disposed || state.preview === id) return;
            state.preview = id;
            app.render();
        },
        setSelected(id: string) {
            if (disposed || !state.items.some(item => item.id === id)) return;
            state.picking = true;
            state.selected = state.selected === id ? "" : id;
            state.preview = "";
            app.render();
        },
        bind(spine: any) {
            state.items = (spine?.skeleton?.slots ?? []).map((slot: any) => ({
                id: slot.data.name as string,
                label: slot.data.name as string,
            }));
            const ids = new Set(state.items.map(item => item.id));
            state.hidden = state.hidden.filter(id => ids.has(id));
            if (!ids.has(state.selected)) state.selected = "";
            if (!ids.has(state.preview)) state.preview = "";
            apply();
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            cancelPointer();
            app.renderer.off("postrender", draw);
            app.view.removeEventListener("pointerdown", pointerDown, true);
            window.removeEventListener("pointermove", pointerMove, true);
            window.removeEventListener("pointerup", pointerUp);
            window.removeEventListener("pointercancel", cancelPointer);
            window.removeEventListener("blur", cancelPointer);
            window.removeEventListener("keydown", keyDown);
            overlay.remove();
            state.items = [];
        },
    };
}

async function load41Media(
    scene: StandingScene,
    runtime: SpineRuntimeModule,
    controller: AbortController
) {
    const { media } = scene;
    const [binary, atlasBytes] = await Promise.all([
        readAsset(media.skeleton, controller.signal),
        readAsset(media.atlas, controller.signal),
    ]);
    controller.signal.throwIfAborted();

    const atlas = new runtime.TextureAtlas(new TextDecoder().decode(atlasBytes));
    const textures: BaseTexture[] = [];

    try {
        const pageNames = new Set(atlas.pages.map((page: any) => page.name));
        if (pageNames.size !== atlas.pages.length || pageNames.size !== Object.keys(media.pages).length)
            throw new Error("Atlas pages do not match scene media.");

        for (const page of atlas.pages) {
            if (!Object.prototype.hasOwnProperty.call(media.pages, page.name))
                throw new Error(`Atlas page not declared: ${page.name}`);

            const bytes = await readAsset(media.pages[page.name], controller.signal);
            const blob = new Blob([bytes]);
            controller.signal.throwIfAborted();
            const objectUrl = URL.createObjectURL(blob);
            const image = new Image();
            image.src = objectUrl;
            try {
                await image.decode();
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
            controller.signal.throwIfAborted();
            if (page.width <= 0 || page.height <= 0 || image.naturalWidth <= 0)
                throw new Error(`Invalid texture dimensions: ${page.name}`);

            const texture = new BaseTexture(image, {
                alphaMode: page.pma ? ALPHA_MODES.PMA : ALPHA_MODES.UNPACK,
            });
            textures.push(texture);
            const spineTexture = runtime.SpineTexture.from(texture);
            spineTexture.getImage = () => new Image(page.width, page.height);
            page.setTexture(spineTexture);
        }

        const data = await parseSpineSkeleton(binary, atlas, media.format ?? "binary", media.parseScale, "4.1");
        return { data, atlas, textures };
    } catch (error) {
        atlas.dispose?.();
        textures.forEach(texture => texture.destroy());
        throw error;
    }
}

export async function createStandingPreview41(
    host: HTMLElement,
    scene: StandingScene,
    signal: AbortSignal,
    onInteract?: () => boolean | void,
    onZoomChange?: (value: number) => void,
    onChange?: (value: StandingPlaybackSnapshot) => void
): Promise<StandingPlayer> {
    getSpineVersion(scene.media.version);
    const controller = new AbortController();
    const runtime = await loadSpineRuntime("4.1");
    let atlas: any;
    let textures: BaseTexture[] = [];
    let app: Application<HTMLCanvasElement> | undefined;
    let observer: ResizeObserver | undefined;
    let onVisibility: (() => void) | undefined;
    let removeInteraction: (() => void) | undefined;
    let layers: Layer41 | undefined;
    let disposed = false;
    let playing = true;
    let speed = 1;
    let selectedAnimation = "";
    let startupPending = false;
    let seekTime: number | undefined;

    function dispose() {
        if (disposed) return;
        disposed = true;
        controller.abort();
        signal.removeEventListener("abort", dispose);
        observer?.disconnect();
        removeInteraction?.();
        if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
        layers?.dispose();
        app?.destroy(true, { children: true, texture: false, baseTexture: false });
        app = undefined;
        atlas?.dispose?.();
        atlas = undefined;
        textures.forEach(texture => texture.destroy());
        textures = [];
    }

    signal.addEventListener("abort", dispose, { once: true });

    try {
        signal.throwIfAborted();
        const { media, component } = scene;
        const loaded = await load41Media(scene, runtime, controller);
        atlas = loaded.atlas;
        textures = loaded.textures;
        const data = loaded.data;

        const animationName = (name: string) => scene.animationMap?.[name] ?? name;
        const startupSequence = component.startupSequence ?? [{
            animation: component.initialAnimation,
            loop: component.initialLoop,
        }];
        for (const entry of startupSequence) {
            if (entry.animation && !data.findAnimation(entry.animation))
                throw new Error(`Animation not found: ${entry.animation}`);
        }

        const application = new Application<HTMLCanvasElement>({
            autoStart: false,
            sharedTicker: false,
            backgroundAlpha: 0,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2),
        });
        app = application;
        host.appendChild(application.view);

        const spine = new runtime.Spine(data, { autoUpdate: false });
        const camera = new Container();
        const canvasRoot = new Container();
        application.stage.addChild(camera);
        camera.addChild(canvasRoot);

        const view = { x: 0, y: 0, zoom: 1 };

        function updateCamera(width = host.clientWidth, height = host.clientHeight, currentCamera = true, render = true) {
            camera.pivot.set(width / 2, height / 2);
            camera.position.set(
                width / 2 + (currentCamera ? view.x * width / Math.max(1, host.clientWidth) : 0),
                height / 2 + (currentCamera ? view.y * height / Math.max(1, host.clientHeight) : 0)
            );
            camera.scale.set(currentCamera ? view.zoom : 1);
            if (render) {
                application.render();
                onZoomChange?.(view.zoom);
            }
        }

        let parent = canvasRoot;
        const containers = scene.nodes.map(node => {
            const container = new Container();
            container.alpha = node.opacity;
            container.visible = node.active;
            parent.addChild(container);
            parent = container;
            return container;
        });
        parent.addChild(spine);
        spine.scale.set(scene.referencePixelsPerUnit * component.renderScale);
        if (component.skin) spine.skeleton.setSkinByName(component.skin);
        spine.skeleton.setSlotsToSetupPose();
        spine.skeleton.scaleX = component.flipX ? -1 : 1;
        spine.skeleton.scaleY = component.flipY ? -1 : 1;
        const { r, g, b, a } = component.color;
        spine.skeleton.color.set(r, g, b, a);
        spine.visible = component.enabled;
        spine.state.data.defaultMix = media.defaultMixSeconds;
        for (const mix of media.mixes)
            spine.state.data.setMix(mix.from, mix.to, mix.seconds);

        layers = create41Layers(application, () => spine);
        layers.bind(spine);

        function snapshot(): StandingPlaybackSnapshot {
            const entry = spine.state.getCurrent(0);
            const duration = entry ? entry.animationEnd - entry.animationStart : 0;
            return {
                time: seekTime ?? (entry ? entry.getAnimationTime() - entry.animationStart : 0),
                duration,
            };
        }

        function setAnimation(name: string) {
            if (disposed) return;
            name = animationName(name);
            if (name && !data.findAnimation(name)) throw new Error(`Animation not found: ${name}`);
            selectedAnimation = name;
            startupPending = !name && startupSequence.length > 1;
            seekTime = undefined;
            spine.state.clearTracks();
            spine.skeleton.setToSetupPose();
            const sequence = name ? [{ animation: name, loop: true }] : startupSequence;
            sequence.forEach((entry: { animation: string; loop: boolean }, index: number) => {
                if (!entry.animation) return;
                if (index === 0) spine.state.setAnimation(0, entry.animation, entry.loop);
                else spine.state.addAnimation(0, entry.animation, entry.loop, 0);
            });
            spine.update(0);
            application.render();
            onChange?.(snapshot());
        }
        setAnimation("");

        let gesture: { id: number; x: number; y: number } | undefined;
        spine.eventMode = "static";
        spine.on("pointerdown", (event: FederatedPointerEvent) => {
            gesture = event.button === 0 && event.isPrimary
                ? { id: event.pointerId, x: event.clientX, y: event.clientY }
                : undefined;
        });
        spine.on("pointertap", (event: FederatedPointerEvent) => {
            const click = gesture;
            gesture = undefined;
            const current = spine.state.getCurrent(0);
            const idleName = animationName("idle");
            const motionName = animationName("motion");
            const motion = data.findAnimation(motionName);
            const idleReady = current?.animation?.name === idleName && !current.next;
            const startupMotion = startupPending && Boolean(current?.next);
            if (
                !playing || !click || click.id !== event.pointerId ||
                Math.hypot(event.clientX - click.x, event.clientY - click.y) > 8 ||
                !(idleReady || startupMotion) || !motion ||
                !data.findAnimation(idleName) || onInteract?.() === false
            ) return;
            startupPending = false;
            spine.state.setAnimation(0, motionName, false);
            spine.state.addAnimation(0, idleName, true, motion.duration);
            seekTime = undefined;
            onChange?.(snapshot());
        });

        const clearGesture = () => { gesture = undefined; };
        const removeGestures = bindCanvasGestures(application.view, view, updateCamera, clearGesture);
        window.addEventListener("pointerup", clearGesture);
        window.addEventListener("pointercancel", clearGesture);
        window.addEventListener("blur", clearGesture);
        removeInteraction = () => {
            removeGestures();
            window.removeEventListener("pointerup", clearGesture);
            window.removeEventListener("pointercancel", clearGesture);
            window.removeEventListener("blur", clearGesture);
        };

        function layout(width: number, height: number, currentCamera: boolean) {
            const orientation = width >= height ? "landscape" : "portrait";
            const profile = scene.layoutProfiles.find(value => value.orientation === orientation);
            const referenceSize = profile?.referenceSize ?? scene.referenceSize;
            const xRatio = width / referenceSize.x;
            const yRatio = height / referenceSize.y;
            const fit = scene.screenMatch === "expand" ? Math.min(xRatio, yRatio) : Math.max(xRatio, yRatio);
            canvasRoot.position.set(width / 2, height / 2);
            canvasRoot.scale.set(fit);
            let parentSize = { x: width / fit, y: height / fit };
            let parentPivot = { x: 0.5, y: 0.5 };
            scene.nodes.forEach((node, index) => {
                const nodeLayout = profile?.nodeLayouts[node.id] ?? node.layout;
                const resolved = resolveRectLayout(nodeLayout, parentSize, parentPivot);
                const container = containers[index];
                container.position.set(resolved.position.x, -resolved.position.y);
                container.scale.set(nodeLayout.scale.x, nodeLayout.scale.y);
                container.rotation = -nodeLayout.rotationDegrees * Math.PI / 180;
                parentSize = resolved.size;
                parentPivot = nodeLayout.pivot;
            });
            updateCamera(width, height, currentCamera, false);
        }

        function resize() {
            if (disposed) return;
            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);
            application.renderer.resize(width, height);
            layout(width, height, true);
            application.render();
        }
        observer = new ResizeObserver(resize);
        observer.observe(host);
        resize();

        application.ticker.add(() => {
            spine.update(Math.min(application.ticker.deltaMS / 1000, 0.05) * speed);
            if (startupPending && !spine.state.getCurrent(0)?.next)
                startupPending = false;
            seekTime = undefined;
            onChange?.(snapshot());
        });
        onVisibility = () => {
            if (document.hidden || !playing) application.stop();
            else application.start();
        };
        document.addEventListener("visibilitychange", onVisibility);
        application.render();
        onVisibility();

        return {
            animations: scene.animationMap ? Object.keys(scene.animationMap) : data.animations.map((item: any) => item.name),
            layers: layers as unknown as StandingPlayer["layers"],
            get zoom() { return view.zoom; },
            dispose,
            setAnimation,
            setPlaying(value) {
                playing = value;
                onVisibility?.();
            },
            setSpeed(value) {
                if (!Number.isFinite(value) || value < 0.1 || value > 4) throw new Error("Invalid animation speed.");
                speed = value;
            },
            zoomBy(factor: number) {
                if (!Number.isFinite(factor) || factor <= 0) throw new Error("Invalid zoom factor.");
                view.zoom = clampCanvasZoom(view.zoom * factor);
                updateCamera();
            },
            resetView() {
                Object.assign(view, { x: 0, y: 0, zoom: 1 });
                updateCamera();
            },
            seek(time: number) {
                startupPending = false;
                const entry = spine.state.getCurrent(0);
                const duration = entry ? entry.animationEnd - entry.animationStart : 0;
                if (!entry?.animation || !Number.isFinite(time) || time < 0 || time > duration)
                    throw new Error("Invalid standing animation position.");
                spine.state.clearTracks();
                spine.skeleton.setToSetupPose();
                spine.skeleton.time = 0;
                spine.state.setAnimation(0, entry.animation.name, false);
                const active = spine.state.getCurrent(0)!;
                active.animationStart = entry.animationStart;
                active.animationEnd = entry.animationEnd;
                active.trackTime = time;
                spine.update(0);
                seekTime = time;
                application.render();
                onChange?.(snapshot());
            },
            capture(options: ScreenshotOptions) {
                if (disposed) throw new Error("Standing player has been disposed.");
                return captureScreenshot(application, options, () => layout(options.width, options.height, false), resize);
            },
            async createExport(options: ScreenshotOptions, selection: AbortSignal): Promise<AnimationSource> {
                if (disposed) throw new Error("The standing player is unavailable.");
                validateScreenshotSize(options.width, options.height);
                const exportController = new AbortController();
                const stop = () => exportController.abort();
                selection.addEventListener("abort", stop, { once: true });
                const exportApp = new Application<HTMLCanvasElement>({
                    width: options.width,
                    height: options.height,
                    resolution: 1,
                    antialias: true,
                    backgroundColor: options.background,
                    backgroundAlpha: options.transparent ? 0 : 1,
                    autoStart: false,
                    sharedTicker: false,
                    preserveDrawingBuffer: true,
                });
                let exportData: any;
                let exportAtlas: any;
                let exportTextures: BaseTexture[] = [];
                let exportSpine: any;
                let exportDisposed = false;
                const disposeExport = () => {
                    if (exportDisposed) return;
                    exportDisposed = true;
                    selection.removeEventListener("abort", stop);
                    exportController.abort();
                    exportSpine?.destroy?.();
                    exportAtlas?.dispose?.();
                    exportTextures.forEach(texture => texture.destroy());
                    exportTextures = [];
                    exportApp.destroy(true, { children: true, texture: false, baseTexture: false });
                };
                try {
                    exportController.signal.throwIfAborted();
                    const loaded = await load41Media(scene, runtime, exportController);
                    exportAtlas = loaded.atlas;
                    exportTextures = loaded.textures;
                    exportData = loaded.data;
                    exportSpine = new runtime.Spine(exportData, { autoUpdate: false });
                    const exportRoot = new Container();
                    exportApp.stage.addChild(exportRoot);
                    let exportParent = exportRoot;
                    const exportContainers = scene.nodes.map(node => {
                        const container = new Container();
                        container.alpha = node.opacity;
                        container.visible = node.active;
                        exportParent.addChild(container);
                        exportParent = container;
                        return container;
                    });
                    exportParent.addChild(exportSpine);
                    exportSpine.scale.set(scene.referencePixelsPerUnit * component.renderScale);
                    if (component.skin) exportSpine.skeleton.setSkinByName(component.skin);
                    exportSpine.skeleton.setSlotsToSetupPose();
                    exportSpine.skeleton.scaleX = component.flipX ? -1 : 1;
                    exportSpine.skeleton.scaleY = component.flipY ? -1 : 1;
                    exportSpine.skeleton.color.set(r, g, b, a);
                    for (const id of layers?.snapshot() ?? []) {
                        for (const slot of exportSpine.skeleton.slots) {
                            if (slot.data.name === id) slot.color.a = 0;
                        }
                    }
                    const orientation = options.width >= options.height ? "landscape" : "portrait";
                    const profile = scene.layoutProfiles.find(value => value.orientation === orientation);
                    const referenceSize = profile?.referenceSize ?? scene.referenceSize;
                    const fit = (scene.screenMatch === "expand"
                        ? Math.min(options.width / referenceSize.x, options.height / referenceSize.y)
                        : Math.max(options.width / referenceSize.x, options.height / referenceSize.y)) * view.zoom;
                    exportRoot.scale.set(fit);
                    exportRoot.position.set(options.width / 2 + view.x * fit, options.height / 2 - view.y * fit);
                    let parentSize = { x: options.width / fit, y: options.height / fit };
                    let parentPivot = { x: 0.5, y: 0.5 };
                    scene.nodes.forEach((node, index) => {
                        const nodeLayout = profile?.nodeLayouts[node.id] ?? node.layout;
                        const resolved = resolveRectLayout(nodeLayout, parentSize, parentPivot);
                        const container = exportContainers[index];
                        container.position.set(resolved.position.x, -resolved.position.y);
                        container.scale.set(nodeLayout.scale.x, nodeLayout.scale.y);
                        container.rotation = -nodeLayout.rotationDegrees * Math.PI / 180;
                        parentSize = resolved.size;
                        parentPivot = nodeLayout.pivot;
                    });
                    const name = animationName(selectedAnimation);
                    const clip = name ? exportData.findAnimation(name) : undefined;
                    if (!clip) throw new Error("The selected animation is unavailable for export.");
                    exportSpine.state.setAnimation(0, name, true);
                    exportSpine.update(0);
                    return {
                        canvas: exportApp.view,
                        duration: clip.duration,
                        finite: false,
                        audio: { cues: [], buffers: new Map() },
                        render(timeSeconds: number) {
                            exportController.signal.throwIfAborted();
                            const track = exportSpine.state.getCurrent(0);
                            if (track) track.trackTime = timeSeconds % Math.max(clip.duration, 0.001);
                            exportSpine.update(0);
                            exportApp.render();
                        },
                        dispose: disposeExport,
                    };
                } catch (error) {
                    disposeExport();
                    throw error;
                }
            },
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
