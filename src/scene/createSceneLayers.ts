import type { LayeredSpine } from "@/spine/LayeredSpine";

import { Application, Container, Mesh, Point, type DisplayObject } from "pixi.js";
import { reactive } from "vue";
import { t } from "@/i18n";

export type SceneLayers = ReturnType<typeof createSceneLayers>;

export const layerKey = (component: string, slot?: string) => JSON.stringify(slot === undefined ? [component] : [component, slot]);

export function hideSceneLayers(spines: ReadonlyMap<string, LayeredSpine>, images: ReadonlyMap<string, Mesh>, hidden: readonly string[]) {
    const keys = new Set(hidden);

    for (const [id, spine] of spines)
    {
        spine.hiddenSlots.clear();

        for (const slot of spine.skeleton.slots)
        {
            if (keys.has(layerKey(id, slot.data.name)))
                spine.hiddenSlots.add(slot.data.name);
        }
    }

    for (const [id, image] of images)
    {
        if (keys.has(layerKey(id)))
            image.renderable = false;
    }
}

export function createSceneLayers(app: Application<HTMLCanvasElement>) {
    const state = reactive({
        items: [] as Array<{ id: string; label: string }>,
        hidden: [] as string[],
        selected: "",
        preview: "",
        picking: false
    });

    const overlay = document.createElement("canvas");
    overlay.className = "scene-layer-overlay";

    Object.assign(overlay.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        pointerEvents: "none"
    });

    overlay.setAttribute("aria-hidden", "true");
    app.view.parentElement!.appendChild(overlay);

    let spines: ReadonlyMap<string, LayeredSpine> = new Map();
    let images: ReadonlyMap<string, Mesh> = new Map();
    let original = new Map<Mesh, boolean>();
    let pointer: { id: number; x: number; y: number; moved: boolean } | undefined;
    let hoverFrame: number | undefined;
    let hoverEvent: PointerEvent | undefined;
    let disposed = false;
    let highlighted = false;

    function meshById(key: string): Mesh | undefined {
        const [id, slot] = JSON.parse(key) as [string, string?];

        return slot === undefined ? images.get(id) : spines.get(id)?.layerMeshes.get(slot);
    }

    function meshes() {
        const result = new Map<DisplayObject, string>();

        for (const [id, spine] of spines)
        {
            for (const [slot, mesh] of spine.layerMeshes)
                result.set(mesh, layerKey(id, slot));
        }

        for (const [id, mesh] of images)
            result.set(mesh, layerKey(id));

        return result;
    }

    function apply() {
        for (const [image, renderable] of original)
            image.renderable = renderable;

        hideSceneLayers(spines, images, state.hidden);
    }

    function draw() {
        const locked = state.picking ? state.selected : "";
        const preview = state.preview;
        if (!locked && !preview && !highlighted)
            return;

        highlighted = Boolean(locked || preview);

        const context = overlay.getContext("2d");
        if (!context)
            return;
        const ctx = context;

        const ratio = app.renderer.resolution;
        const width = Math.max(1, app.view.clientWidth);
        const height = Math.max(1, app.view.clientHeight);

        if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio))
        {
            overlay.width = Math.round(width * ratio);
            overlay.height = Math.round(height * ratio);
        }

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);

        const point = new Point();

        function stroke(id: string, fill: string, outline: string) {
            const mesh = meshById(id);
            if (!mesh || !mesh.worldVisible || !mesh.renderable || mesh.worldAlpha <= 0)
                return;

            const vertices = mesh.geometry.getBuffer("aVertexPosition").data;
            const indices = mesh.geometry.getIndex().data;
            ctx.beginPath();

            for (let index = 0; index < indices.length; index += 3)
            {
                for (let corner = 0; corner < 3; corner++)
                {
                    const offset = indices[index + corner] * 2;
                    point.set(vertices[offset], vertices[offset + 1]);
                    mesh.worldTransform.apply(point, point);

                    if (corner === 0)
                        ctx.moveTo(point.x, point.y);
                    else
                        ctx.lineTo(point.x, point.y);
                }

                ctx.closePath();
            }

            ctx.fillStyle = fill;
            ctx.strokeStyle = outline;
            ctx.lineWidth = 0.75;
            ctx.fill();
            ctx.stroke();
        }

        if (locked)
            stroke(locked, "rgba(129, 140, 248, 0.35)", "#818cf8");

        if (preview && preview !== locked)
        {
            const hidden = state.hidden.includes(preview);
            stroke(preview, hidden ? "rgba(248, 113, 113, 0.2)" : "rgba(129, 140, 248, 0.25)", hidden ? "#f87171" : "#a5b4fc");
        }
    }

    function setVisible(id: string, visible: boolean) {
        if (disposed || !state.items.some((item) => item.id === id))
            return;

        state.hidden = state.hidden.filter((key) => key !== id);

        if (!visible)
        {
            state.hidden.push(id);

            if (state.selected === id)
                state.selected = "";
            if (state.preview === id)
                state.preview = "";
        }

        apply();
        app.render();
    }

    function undo() {
        const id = state.hidden[state.hidden.length - 1];
        if (disposed || !id)
            return;

        state.selected = id;
        setVisible(id, true);
    }

    function reset() {
        state.hidden = [];
        state.selected = "";
        state.preview = "";

        apply();
        app.render();
    }

    function pointerDown(event: PointerEvent) {
        pointer = state.picking && event.button === 0 && event.isPrimary
            ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
            : undefined;
    }

    function pickAt(clientX: number, clientY: number): string {
        const rect = app.view.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0)
            return "";

        const point = new Point((clientX - rect.left) * app.screen.width / rect.width, (clientY - rect.top) * app.screen.height / rect.height);
        const candidates = meshes();

        function pick(object: DisplayObject): string | undefined {
            if (!object.worldVisible || !object.renderable || object.worldAlpha <= 0)
                return;

            if (object instanceof Container)
            {
                for (const child of [...object.children].reverse())
                {
                    const found = pick(child);
                    if (found)
                        return found;
                }
            }

            return object instanceof Mesh && candidates.has(object) && object.containsPoint(point)
                ? candidates.get(object)
                : undefined;
        }

        return pick(app.stage) ?? "";
    }

    function flushHover() {
        hoverFrame = undefined;
        const event = hoverEvent;
        hoverEvent = undefined;
        if (!event || disposed || !state.picking)
            return;

        const rect = app.view.getBoundingClientRect();
        const inside = event.clientX >= rect.left && event.clientX <= rect.right &&
            event.clientY >= rect.top && event.clientY <= rect.bottom;
        const next = inside ? pickAt(event.clientX, event.clientY) : "";

        if (next !== state.preview)
        {
            state.preview = next;
            app.render();
        }
    }

    function pointerMove(event: PointerEvent) {
        if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8)
            pointer.moved = true;

        if (state.picking && !pointer)
        {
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
        if (hoverFrame !== undefined)
        {
            cancelAnimationFrame(hoverFrame);
            hoverFrame = undefined;
        }
    }

    function keyDown(event: KeyboardEvent) {
        if (
            event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open], [role=dialog][aria-modal=true]") ||
            event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]")
        )
        {
            return;
        }

        if (event.key.toLowerCase() === "h" && state.selected)
        {
            setVisible(state.selected, false);
        }
        else if (event.key.toLowerCase() === "u" && state.hidden.length)
        {
            undo();
        }
        else if (event.key === "Escape" && !app.view.closest("[data-fullscreen=true]") && (state.hidden.length || state.selected))
        {
            reset();
        }
        else
        {
            return;
        }

        event.preventDefault();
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
        undo,
        reset,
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
            if (disposed || state.preview === id)
                return;

            state.preview = id;
            app.render();
        },
        setSelected(id: string) {
            if (disposed || !state.items.some((item) => item.id === id))
                return;

            state.picking = true;
            state.selected = state.selected === id ? "" : id;
            state.preview = "";
            app.render();
        },
        bind(nextSpines: ReadonlyMap<string, LayeredSpine>, nextImages: ReadonlyMap<string, Mesh> = new Map()) {
            spines = nextSpines;
            images = nextImages;
            original = new Map([...images.values()].map((image) => [image, original.get(image) ?? image.renderable]));
            pointer = undefined;

            state.items = [...spines].flatMap(([id, spine], index) => spine.skeleton.slots.map((slot) => ({
                id: layerKey(id, slot.data.name),
                label: `${spines.size > 1 ? `${t("layers.model", { n: index + 1 })} · ` : ""}${slot.data.name}`
            }))).concat([...images.keys()].map((id, index) => ({
                id: layerKey(id),
                label: t("layers.background", { n: index + 1 })
            })));

            const ids = new Set(state.items.map((item) => item.id));
            state.hidden = state.hidden.filter((id) => ids.has(id));

            if (!ids.has(state.selected))
                state.selected = "";
            if (!ids.has(state.preview))
                state.preview = "";

            apply();
        },
        dispose() {
            if (disposed)
                return;

            disposed = true;

            app.renderer.off("postrender", draw);
            app.view.removeEventListener("pointerdown", pointerDown, true);
            window.removeEventListener("pointermove", pointerMove, true);
            window.removeEventListener("pointerup", pointerUp);
            window.removeEventListener("pointercancel", cancelPointer);
            window.removeEventListener("blur", cancelPointer);
            window.removeEventListener("keydown", keyDown);
            overlay.remove();

            state.items = [];
            original.clear();

            spines = new Map();
            images = new Map();
        }
    };
}
