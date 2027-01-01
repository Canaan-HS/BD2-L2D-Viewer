<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { t } from "@/i18n";

const props = defineProps<{
    options: ReadonlyArray<{ id: string; label: string }>;
    selected: string;
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "select", id: string): void;
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const list = ref<HTMLDivElement | null>(null);
const search = ref("");
const offset = ref(0);
const focused = ref(props.selected);

let drag: { id: number; y: number } | undefined;
let dismissFrame = 0;

const filtered = computed(() => {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return props.options.filter((option) => terms.every((term) => option.label.toLowerCase().includes(term)));
});

const order = new Intl.Collator("en", { numeric: true });

// "mix2_attack" belongs to mix2 and "idle3" to idle; default playback sits with the idles.
function groupOf(option: { id: string; label: string }) {
    if (!option.id)
        return "idle";

    const name = option.label.toLowerCase();

    return /^([^_/]+)[_/]/.exec(name)?.[1] ?? name.replace(/[\s.-]*\d+$/, "");
}

const groups = computed(() => {
    const byKey = new Map<string, Array<{ id: string; label: string }>>();

    for (const option of filtered.value)
    {
        const key = groupOf(option);
        const items = byKey.get(key);
        if (items)
            items.push(option);
        else
            byKey.set(key, [option]);
    }

    const sorted = [...byKey].sort(([a], [b]) => Number(b === "idle") - Number(a === "idle") || order.compare(a, b));
    // Names without siblings share one trailing group instead of a row each.
    const singles = sorted.filter(([key, items]) => items.length === 1 && key !== "idle");
    const result = sorted
        .filter((group) => !singles.includes(group))
        .map(([key, items]) => ({ key, items: items.sort((a, b) => Number(Boolean(a.id)) - Number(Boolean(b.id)) || order.compare(a.label, b.label)) }));

    if (singles.length)
        result.push({ key: "", items: singles.map(([, items]) => items[0]) });

    return result;
});
const focusId = computed(() => filtered.value.some(option => option.id === focused.value)
    ? focused.value
    : groups.value[0]?.items[0].id);

function backdrop(event: MouseEvent) {
    if (event.target === dialog.value)
        emit("close");
}

function startDrag(event: TouchEvent) {
    if (event.touches.length !== 1 || (event.target as HTMLElement).closest("button"))
        return;

    const touch = event.touches[0];
    drag = { id: touch.identifier, y: touch.clientY };
}

function moveDrag(event: TouchEvent) {
    const touch = [...event.touches].find((item) => item.identifier === drag?.id);

    if (touch && drag)
        offset.value = Math.max(0, touch.clientY - drag.y);
}

function endDrag(event: TouchEvent) {
    if (!drag || ![...event.changedTouches].some((touch) => touch.identifier === drag?.id))
        return;

    drag = undefined;

    if (offset.value >= 72 && event.type !== "touchcancel")
    {
        dismissFrame = requestAnimationFrame(() => emit("close"));
        return;
    }

    offset.value = 0;
}

function moveFocus(event: KeyboardEvent) {
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        return;

    const buttons = [...list.value!.querySelectorAll<HTMLButtonElement>("button")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1)));

    event.preventDefault();
    buttons[next]?.focus();
}

function focusFirst() {
    list.value?.querySelector<HTMLButtonElement>("button")?.focus();
}

onMounted(async () => {
    dialog.value!.showModal();

    await nextTick();

    const selected = list.value?.querySelector<HTMLButtonElement>("[aria-selected=true]");
    selected?.scrollIntoView({ block: "nearest" });
    selected?.focus({ preventScroll: true });
});

onBeforeUnmount(() => {
    cancelAnimationFrame(dismissFrame);
    dialog.value?.close();
});
</script>

<template>
    <dialog
        id="animation-dialog"
        ref="dialog"
        class="animation-sheet"
        aria-labelledby="animation-picker-title"
        @click="backdrop"
        @cancel.prevent="emit('close')"
    >
        <section class="sheet-panel" :style="{ transform: `translateY(${offset}px)` }">
            <header
                class="sheet-header"
                @touchstart="startDrag"
                @touchmove.prevent="moveDrag"
                @touchend="endDrag"
                @touchcancel="endDrag"
            >
                <span class="sheet-handle" aria-hidden="true"></span>
                <div class="sheet-heading">
                    <h2 id="animation-picker-title">{{ t("panel.animations") }} <span>{{ options.length }}</span></h2>
                    <button type="button" class="sheet-close" :aria-label="t('common.close')" @click="emit('close')">&times;</button>
                </div>
            </header>

            <div v-if="options.length > 8" class="sheet-search">
                <input
                    v-model="search"
                    type="search"
                    :placeholder="t('panel.search')"
                    :aria-label="t('panel.search')"
                    @keydown.down.prevent="focusFirst"
                >
            </div>

            <div ref="list" class="sheet-list" role="listbox" :aria-label="t('panel.animations')" @keydown="moveFocus">
                <div v-for="group in groups" :key="group.key" class="group" role="group">
                    <button
                        v-for="option in group.items"
                        :key="option.id"
                        type="button"
                        role="option"
                        :aria-selected="selected === option.id"
                        :tabindex="focusId === option.id ? 0 : -1"
                        @click="emit('select', option.id)"
                        @focus="focused = option.id"
                    >{{ option.label }}</button>
                </div>
                <p v-if="!filtered.length" role="status">{{ t("panel.noAnimations") }}</p>
            </div>
        </section>
    </dialog>
</template>

<style scoped>
.animation-sheet {
    position: fixed;
    inset: auto 0 0;
    width: 100%;
    max-width: 62rem;
    max-height: 76dvh;
    margin: 0 auto;
    padding: 0;
    overflow: visible;
    border: 0;
    background: transparent;
    color: var(--text);
}

.animation-sheet::backdrop {
    background: rgb(0 0 0 / 30%);
}

.sheet-panel {
    display: flex;
    flex-direction: column;
    max-height: 76dvh;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 1rem 1rem 0 0;
    background: var(--surface);
    box-shadow: 0 -12px 40px rgb(0 0 0 / 35%);
    animation: sheet-enter 160ms ease-out;
}

.sheet-header {
    flex-shrink: 0;
    padding: var(--gap) var(--pad) 0;
    touch-action: none;
}

.sheet-handle {
    display: block;
    width: 2rem;
    height: 0.25rem;
    margin: 0 auto 0.5rem;
    border-radius: 1rem;
    background: var(--muted);
}

.sheet-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.sheet-heading h2 {
    font-size: 1.125rem;
    font-weight: 600;
}

.sheet-heading h2 span {
    margin-left: 0.375rem;
    color: var(--muted);
    font-size: 0.875rem;
    font-weight: 400;
}

.sheet-close {
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 0.5rem;
    font-size: 1.5rem;
}

.sheet-search {
    flex-shrink: 0;
    padding: var(--gap) var(--pad);
}

.sheet-search input {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--line);
    border-radius: 0.625rem;
    background: var(--raised);
}

.sheet-list {
    min-height: 0;
    padding: 0 var(--pad) max(var(--pad), env(safe-area-inset-bottom));
    overflow-y: auto;
    overscroll-behavior: contain;
}

.group {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: var(--gap);
    padding: var(--pad) 0;
    border-top: 1px solid var(--line);
}

.group button {
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid transparent;
    border-radius: 0.5rem;
    background: var(--raised);
    text-align: left;
    overflow-wrap: anywhere;
}

.group button:hover {
    background: var(--hover);
}

.group button[aria-selected="true"] {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
}

.sheet-list p {
    padding: 1.5rem 0.75rem;
    color: var(--muted);
    text-align: center;
}

@keyframes sheet-enter {
    from {
        transform: translateY(1rem);
        opacity: 0;
    }
}

@media (min-width: 1024px) {
    .animation-sheet {
        inset: auto 0 4.75rem;
        width: min(62rem, calc(100vw - 2rem));
    }

    .sheet-panel {
        border-radius: 1rem;
    }

    .sheet-handle {
        display: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .sheet-panel {
        animation: none;
    }
}
</style>
