import type { StandingScene } from "@/data/loadStandingScene";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { AnimationSource } from "@/scene/createAnimationSource";
import type { TextureAtlas } from "@esotericsoftware/spine-pixi-v7";

import { readAsset } from "@/data/readAsset";
import { resolveRectLayout } from "./resolveRectLayout";
import { captureScreenshot } from "@/scene/captureScreenshot";
import { createStandingAnimationSource } from "@/scene/createStandingAnimationSource";
import { createSceneLayers, type SceneLayers } from "@/scene/createSceneLayers";
import { bindCanvasGestures } from "@/scene/bindCanvasGestures";
import { clampCanvasZoom } from "@/scene/clampCanvasZoom";
import { seekStandingAnimation } from "./seekStandingAnimation";
import { loadSpineRuntime, parseSkeleton } from "./loadSpineRuntime";
import { ALPHA_MODES, Application, BaseTexture, Container, extensions, type FederatedPointerEvent } from "pixi.js";
import { DarkTintRenderer } from "@esotericsoftware/spine-pixi-v7";

extensions.add(DarkTintRenderer);

export interface StandingPlayer {
    animations: string[];
    readonly layers: SceneLayers;
    readonly zoom: number;
    dispose(): void;
    setAnimation(name: string): void;
    setPlaying(value: boolean): void;
    setSpeed(value: number): void;
    zoomBy(factor: number): void;
    resetView(): void;
    capture(options: ScreenshotOptions): Promise<Blob>;
    createExport(options: ScreenshotOptions, signal: AbortSignal): Promise<AnimationSource>;
    seek(time: number): void;
}

export interface StandingPlaybackSnapshot {
    time: number;
    duration: number | null;
}

export async function createStandingPreview(
    host: HTMLElement,
    scene: StandingScene,
    signal: AbortSignal,
    onInteract?: () => boolean | void,
    onZoomChange?: (value: number) => void,
    onChange?: (value: StandingPlaybackSnapshot) => void
): Promise<StandingPlayer> {
    const controller = new AbortController();
    const textures: BaseTexture[] = [];
    let atlas: TextureAtlas | undefined;
    let app: Application<HTMLCanvasElement> | undefined;
    let observer: ResizeObserver | undefined;
    let onVisibility: (() => void) | undefined;
    let removeInteraction: (() => void) | undefined;
    let disposed = false;
    let playing = true;
    let speed = 1;
    let selectedAnimation = "";
    let startupPending = false;
    let layers: SceneLayers | undefined;
    let seekTime: number | undefined;

    function dispose() {
        if (disposed)
            return;

        disposed = true;

        controller.abort();
        signal.removeEventListener("abort", dispose);
        observer?.disconnect();
        removeInteraction?.();

        if (onVisibility)
            document.removeEventListener("visibilitychange", onVisibility);

        layers?.dispose();

        app?.destroy(true, { children: true, texture: false, baseTexture: false });
        app = undefined;

        atlas?.dispose();
        atlas = undefined;

        for (const texture of textures)
            texture.destroy();

        textures.length = 0;
    }

    signal.addEventListener("abort", dispose, { once: true });

    try
    {
        signal.throwIfAborted();

        const { media, component } = scene;
        const [{ lib, createSpine }, binary, atlasBytes] = await Promise.all([
            loadSpineRuntime(media.version),
            readAsset(media.skeleton, controller.signal),
            readAsset(media.atlas, controller.signal)
        ]);

        controller.signal.throwIfAborted();
        atlas = new lib.TextureAtlas(new TextDecoder().decode(atlasBytes));

        await Promise.all(atlas.pages.map(async (page) => {
            const file = media.pages[page.name];
            if (!file)
                throw new Error(`Missing atlas image: ${page.name}`);

            const objectUrl = URL.createObjectURL(new Blob([await readAsset(file, controller.signal)]));
            const image = new Image();
            image.src = objectUrl;

            try
            {
                await image.decode();
            }
            finally
            {
                URL.revokeObjectURL(objectUrl);
            }

            controller.signal.throwIfAborted();

            const texture = new BaseTexture(image, {
                alphaMode: page.pma ? ALPHA_MODES.PMA : ALPHA_MODES.UNPACK
            });

            textures.push(texture);

            const spineTexture = lib.SpineTexture.from(texture);
            const uvSize = new Image(page.width || image.naturalWidth, page.height || image.naturalHeight);

            spineTexture.getImage = () => uvSize;
            page.setTexture(spineTexture);
        }));

        controller.signal.throwIfAborted();

        const data = parseSkeleton(lib, binary, atlas, media.format, media.parseScale);

        const framingAnimation = data.findAnimation("idle") ?? data.animations[0];

        if (scene.fit)
        {
            const initial = scene.fit === "first" ? data.animations[0] : framingAnimation;

            component.skin ||= (data.defaultSkin ?? data.skins[0])?.name ?? "";
            component.initialAnimation = initial?.name ?? "";
            component.startupSequence = initial ? [{ animation: initial.name, loop: true }] : [];
        }

        const animationName = (name: string) => scene.animationMap?.[name] ?? name;
        const startupSequence = (component.startupSequence ?? [{
            animation: component.initialAnimation,
            loop: component.initialLoop
        }]).filter((entry) => entry.animation);

        for (const entry of startupSequence)
        {
            if (!data.findAnimation(entry.animation))
                throw new Error(`Animation not found: ${entry.animation}`);
        }

        if (component.skin && !data.findSkin(component.skin))
            throw new Error(`Skin not found: ${component.skin}`);

        const application = new Application<HTMLCanvasElement>({
            autoStart: false,
            sharedTicker: false,
            backgroundAlpha: 0,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2)
        });

        app = application;
        host.appendChild(application.view);

        const view = { x: 0, y: 0, zoom: 1 };

        function mount(stage: Container) {
            const camera = new Container();
            const root = new Container();

            stage.addChild(camera);
            camera.addChild(root);

            let parent = root;
            const containers = scene.nodes.map((node) => {
                const container = new Container();
                container.alpha = node.opacity;
                container.visible = node.active;

                parent.addChild(container);
                parent = container;

                return container;
            });

            const spine = createSpine(data);

            parent.addChild(spine);
            spine.scale.set(scene.referencePixelsPerUnit * component.renderScale);

            if (component.skin)
                spine.skeleton.setSkinByName(component.skin);

            spine.skeleton.setSlotsToSetupPose();
            spine.skeleton.scaleX = component.flipX ? -1 : 1;
            spine.skeleton.scaleY = component.flipY ? -1 : 1;

            const { r, g, b, a } = component.color;
            spine.skeleton.color.set(r, g, b, a);
            spine.visible = component.enabled;
            spine.state.data.defaultMix = media.defaultMixSeconds;

            for (const mix of media.mixes)
                spine.state.data.setMix(mix.from, mix.to, mix.seconds);

            function arrange(width: number, height: number, currentCamera: boolean) {
                const orientation = width >= height ? "landscape" : "portrait";
                const profile = scene.layoutProfiles.find((value) => value.orientation === orientation);
                const referenceSize = profile?.referenceSize ?? scene.referenceSize;
                const xRatio = width / referenceSize.x;
                const yRatio = height / referenceSize.y;
                const fit = scene.screenMatch === "expand"
                    ? Math.min(xRatio, yRatio)
                    : Math.max(xRatio, yRatio);

                root.position.set(width / 2, height / 2);
                root.scale.set(fit);

                let parentSize = { x: width / fit, y: height / fit };
                let parentPivot = { x: 0.5, y: 0.5 };

                scene.nodes.forEach((node, index) => {
                    const layout = profile?.nodeLayouts[node.id] ?? node.layout;
                    const resolved = resolveRectLayout(layout, parentSize, parentPivot);
                    const container = containers[index];

                    container.position.set(resolved.position.x, -resolved.position.y);
                    container.scale.set(layout.scale.x, layout.scale.y);
                    container.rotation = -layout.rotationDegrees * Math.PI / 180;

                    parentSize = resolved.size;
                    parentPivot = layout.pivot;
                });

                camera.pivot.set(width / 2, height / 2);
                camera.position.set(
                    width / 2 + (currentCamera ? view.x * width / Math.max(1, host.clientWidth) : 0),
                    height / 2 + (currentCamera ? view.y * height / Math.max(1, host.clientHeight) : 0)
                );
                camera.scale.set(currentCamera ? view.zoom : 1);
            }

            return { spine, arrange };
        }

        const { spine, arrange } = mount(application.stage);

        if (scene.fit)
        {
            if (framingAnimation)
                spine.state.setAnimation(0, framingAnimation.name, true);

            spine.state.apply(spine.skeleton);
            spine.skeleton.updateWorldTransform(lib.Physics?.update);

            const offset = new lib.Vector2();
            const size = new lib.Vector2();
            spine.skeleton.getBounds(offset, size, []);

            let { x, y } = offset;
            let { x: width, y: height } = size;

            if (!(width > 0 && height > 0 && Number.isFinite(width + height)))
                ({ x, y, width, height } = { x: data.x, y: -data.y - data.height, width: data.width, height: data.height });
            if (!(width > 0 && height > 0))
                ({ x, y, width, height } = { x: 0, y: 0, width: 1000, height: 1000 });

            const units = 900 / Math.max(width, height);
            const layout = scene.nodes[0].layout;

            layout.scale = { x: units, y: units };
            layout.anchoredPosition = { x: -(x + width / 2) * units, y: (y + height / 2) * units };
            delete scene.fit;
        }

        function render() {
            application.render();
            onZoomChange?.(view.zoom);
        }

        function updateCamera() {
            arrange(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), true);
            render();
        }

        function zoomBy(factor: number) {
            if (disposed || !(factor > 0))
                return;

            view.zoom = clampCanvasZoom(view.zoom * factor);
            updateCamera();
        }

        function resetView() {
            if (disposed)
                return;

            Object.assign(view, { x: 0, y: 0, zoom: 1 });
            updateCamera();
        }

        function snapshot(): StandingPlaybackSnapshot {
            const entry = spine.state.getCurrent(0);
            const duration = entry ? entry.animationEnd - entry.animationStart : 0;

            return {
                time: seekTime ?? (entry ? entry.getAnimationTime() - entry.animationStart : 0),
                duration
            };
        }

        function setAnimation(name: string) {
            if (disposed)
                return;

            name = animationName(name);

            if (name && !data.findAnimation(name))
                throw new Error(`Animation not found: ${name}`);

            selectedAnimation = name;
            startupPending = !name && startupSequence.length > 1;
            seekTime = undefined;

            spine.state.clearTracks();
            spine.skeleton.setToSetupPose();
            spine.skeleton.physicsConstraints?.forEach((constraint) => constraint.reset());

            const sequence = name ? [{ animation: name, loop: true }] : startupSequence;

            sequence.forEach((entry, index) => {
                if (index === 0)
                    spine.state.setAnimation(0, entry.animation, entry.loop);
                else
                    spine.state.addAnimation(0, entry.animation, entry.loop, 0);
            });

            spine.update(0);
            application.render();
            onChange?.(snapshot());
        }

        layers = createSceneLayers(application);
        layers.bind(new Map([["export-spine", spine]]));

        setAnimation("");

        let gesture: { id: number; x: number; y: number } | undefined;

        function clearGesture() {
            gesture = undefined;
        }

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
                layers!.state.picking || !playing || !click || click.id !== event.pointerId ||
                Math.hypot(event.clientX - click.x, event.clientY - click.y) > 8 ||
                !(idleReady || startupMotion) || !motion ||
                !data.findAnimation(idleName) || onInteract?.() === false
            )
            {
                return;
            }

            startupPending = false;
            spine.state.setAnimation(0, motionName, false);
            spine.state.addAnimation(0, idleName, true, motion.duration);

            seekTime = undefined;
            onChange?.(snapshot());
        });

        const removeGestures = bindCanvasGestures(application.view, view, updateCamera, () => {
            gesture = undefined;
            layers?.cancelGesture();
        });

        window.addEventListener("pointerup", clearGesture);
        window.addEventListener("pointercancel", clearGesture);
        window.addEventListener("blur", clearGesture);

        removeInteraction = () => {
            removeGestures();
            window.removeEventListener("pointerup", clearGesture);
            window.removeEventListener("pointercancel", clearGesture);
            window.removeEventListener("blur", clearGesture);
            gesture = undefined;
        };

        function resize() {
            if (disposed)
                return;

            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);

            application.renderer.resize(width, height);
            arrange(width, height, true);
            render();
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
            if (document.hidden || !playing)
                application.stop();
            else
                application.start();
        };

        document.addEventListener("visibilitychange", onVisibility);
        application.render();
        onVisibility();

        return {
            animations: scene.animationMap ? Object.keys(scene.animationMap) : data.animations.map((animation) => animation.name),
            layers,
            get zoom() {
                return view.zoom;
            },
            dispose,
            setAnimation,
            seek(time) {
                if (disposed)
                    return;

                startupPending = false;
                seekStandingAnimation(spine, time);
                seekTime = time;

                application.render();
                onChange?.(snapshot());
            },
            setPlaying(value) {
                if (disposed)
                    return;

                playing = value;
                onVisibility?.();
            },
            setSpeed(value) {
                speed = value;
            },
            zoomBy,
            resetView,
            capture(options) {
                if (disposed)
                    throw new Error("Standing player has been disposed.");

                return captureScreenshot(application, options, () => arrange(options.width, options.height, options.currentCamera), resize);
            },
            async createExport(options, selection) {
                if (disposed)
                    throw new Error("The standing player is unavailable.");

                return createStandingAnimationSource(
                    scene,
                    data,
                    lib,
                    selectedAnimation,
                    options,
                    {
                        x: view.x / Math.max(1, host.clientWidth),
                        y: view.y / Math.max(1, host.clientHeight),
                        zoom: view.zoom
                    },
                    [controller.signal, selection],
                    layers!.snapshot()
                );
            }
        };
    }
    catch (error)
    {
        dispose();
        throw error;
    }
}
