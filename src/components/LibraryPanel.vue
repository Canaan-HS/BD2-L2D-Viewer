<script setup lang="ts">
import type { SortOrder } from "@/stores/settingsStore";

import unknownCharacterIcon from "@/assets/unknown-character.png";
import HeartIcon from "@/components/icons/HeartIcon.vue";
import LayerSelectIcon from "@/components/icons/LayerSelectIcon.vue";

import { computed, nextTick, ref, watch } from "vue";
import { useViewerStore } from "@/stores/viewerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useCatalogStore } from "@/stores/catalogStore";
import { useFavoritesStore } from "@/stores/favoritesStore";
import { copyText } from "@/utils/copyText";
import { t } from "@/i18n";

const emit = defineEmits<{
    select: [id: string];
}>();

const viewer = useViewerStore();
const settings = useSettingsStore();
const catalog = useCatalogStore();
const favorites = useFavoritesStore();

const section = ref<"characters" | "other">("characters");
const searches = ref({ characters: "", other: "" });
const kind = ref<"all" | "character" | "npc" | "custom">("all");
const fatedOnly = ref(false);
const ultimateOnly = ref(false);
const favoritesOnly = ref(false);
const list = ref<HTMLDivElement | null>(null);

const sortOrders: SortOrder[] = ["name-asc", "name-desc", "release-desc", "release-asc", "added-desc", "added-asc"];

// The store already sorted everything, so filtering keeps every group in the chosen order.
const filtered = computed(() => {
    const terms = searches.value[section.value].toLowerCase().trim().split(/\s+/).filter(Boolean);
    const other = section.value === "other";

    return catalog.sorted.filter((item) =>
        (item.kind === "other") === other &&
        (!favoritesOnly.value || favorites.allIds.has(item.id)) &&
        (other || kind.value === "all" || (kind.value === "custom" ? catalog.isImported(item.id) : item.kind === kind.value)) &&
        (other || !fatedOnly.value || catalog.isTagged(item.id, "dating")) &&
        (other || !ultimateOnly.value || catalog.isTagged(item.id, "ultimate")) &&
        terms.every((term) => catalog.searchText.get(item.id)!.includes(term))
    );
});

const filtering = computed(() => favoritesOnly.value || searches.value[section.value] !== "" ||
    section.value === "characters" && (kind.value !== "all" || fatedOnly.value || ultimateOnly.value));

// PC, NPC and IM are exclusive; pressing the active one again shows everything.
function toggleKind(value: "character" | "npc" | "custom") {
    kind.value = kind.value === value ? "all" : value;
}

function resetFilters() {
    searches.value[section.value] = "";
    kind.value = "all";
    fatedOnly.value = ultimateOnly.value = favoritesOnly.value = false;
}

// Scrolls only the list itself, so an off-screen drawer never shifts the page.
function showCurrent() {
    const element = list.value;
    const row = element?.querySelector<HTMLElement>(".current");

    if (!element)
        return;
    if (!row)
    {
        element.scrollTop = 0;
        return;
    }

    if (row.offsetTop < element.scrollTop || row.offsetTop + row.offsetHeight > element.scrollTop + element.clientHeight)
        element.scrollTop = row.offsetTop - (element.clientHeight - row.offsetHeight) / 2;
}

// Makes the current model visible, dropping whatever filter is hiding it.
async function locate() {
    const item = catalog.selected;
    if (!item)
        return;

    if (!filtered.value.some((entry) => entry.id === item.id))
    {
        section.value = item.kind === "other" ? "other" : "characters";
        resetFilters();
    }

    await nextTick();
    showCurrent();
}

watch([() => viewer.selectedId, () => Boolean(catalog.selected)], () => { void locate(); }, { flush: "post" });

watch(
    [() => settings.sortOrder, section, kind, fatedOnly, ultimateOnly, favoritesOnly, () => catalog.releaseDates],
    () => { void nextTick(showCurrent); }
);
</script>

<template>
    <aside class="panel" :aria-label="t('library.title')">
        <div class="seg" role="group" :aria-label="t('library.title')">
            <button type="button" :aria-pressed="section === 'characters'" @click="section = 'characters'">{{ t("library.characters") }}</button>
            <button type="button" :aria-pressed="section === 'other'" @click="section = 'other'">{{ t("library.other") }}</button>
        </div>
        <input v-model="searches[section]" class="field" type="search" :placeholder="t('library.search')" :aria-label="t('library.search')">

        <div class="chips">
            <button type="button" class="chip" data-tag="favorite" :title="t('library.favorites')" :aria-label="t('library.favorites')" :aria-pressed="favoritesOnly" @click="favoritesOnly = !favoritesOnly">♥</button>
            <template v-if="section === 'characters'">
                <button type="button" class="chip" data-tag="pc" :title="t('tag.pc')" :aria-pressed="kind === 'character'" @click="toggleKind('character')">PC</button>
                <button type="button" class="chip" data-tag="fg" :title="t('tag.fg')" :aria-pressed="fatedOnly" @click="fatedOnly = !fatedOnly">FG</button>
                <button type="button" class="chip" data-tag="u" :title="t('tag.u')" :aria-pressed="ultimateOnly" @click="ultimateOnly = !ultimateOnly">U</button>
                <button type="button" class="chip" data-tag="npc" :title="t('tag.npc')" :aria-pressed="kind === 'npc'" @click="toggleKind('npc')">NPC</button>
                <button type="button" class="chip" data-tag="im" :title="t('tag.im')" :aria-pressed="kind === 'custom'" @click="toggleKind('custom')">IM</button>
            </template>
        </div>

        <div class="toolbar">
            <select v-model="settings.sortOrder" class="field" :aria-label="t('library.sort')">
                <option
                    v-for="order in sortOrders"
                    :key="order"
                    :value="order"
                    :disabled="order.startsWith('release') && !catalog.releaseDates.size"
                >{{ t(`sort.${order}`) }}</option>
            </select>
            <button type="button" class="icon-btn" :title="t('library.locate')" :aria-label="t('library.locate')" :disabled="!catalog.selected" @click="locate">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="1.5" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
                </svg>
            </button>
        </div>
        <div class="summary">
            <span>{{ t("library.count", { n: filtered.length }) }}</span>
            <button v-if="filtering" type="button" @click="resetFilters">✕ {{ t("library.all") }}</button>
        </div>
        <p v-if="settings.sortOrder.startsWith('added')" class="note">{{ t("library.addedHint") }}</p>
        <p v-if="settings.sortOrder.startsWith('release')" class="note">
            <a href="https://browndust2.miraheze.org" target="_blank" rel="noopener noreferrer">{{ t("library.releaseSource") }}</a>
        </p>

        <p v-if="catalog.error || section === 'other' && catalog.otherError" class="error" role="alert">
            {{ catalog.error || catalog.otherError }}
            <button type="button" class="btn" @click="catalog.load()">{{ t("loading.retryCatalog") }}</button>
        </p>

        <div ref="list" class="list scroll">
            <div v-for="item in filtered" :key="item.id" class="row" :class="{ current: item.id === viewer.selectedId }">
                <button
                    type="button"
                    class="pick"
                    :aria-current="item.id === viewer.selectedId"
                    :title="item.label"
                    @click="emit('select', item.id)"
                    @dblclick.prevent="copyText(item.label, $event)"
                >
                    <span v-if="item.kind === 'other'" class="avatar"><LayerSelectIcon :active="true" /></span>
                    <img v-else class="avatar" :src="catalog.iconFor(item.id) || unknownCharacterIcon" alt="" width="40" height="40" loading="lazy" decoding="async">
                    <span class="info">
                        <span class="name">{{ item.label }}</span>
                        <span class="tags">
                            <span v-if="catalog.badges.get(item.id)" class="tag" :data-tag="catalog.badges.get(item.id)">{{ t(`library.${catalog.badges.get(item.id)}`) }}</span>
                            <span v-if="catalog.isTagged(item.id, 'dating')" class="tag" data-tag="fg" :title="t('tag.fg')">FG</span>
                            <span v-if="catalog.isTagged(item.id, 'ultimate')" class="tag" data-tag="u" :title="t('tag.u')">U</span>
                            <span v-if="item.kind === 'npc'" class="tag" data-tag="npc">NPC</span>
                            <span v-if="catalog.isImported(item.id)" class="tag" data-tag="im" :title="t('tag.im')">IM</span>
                        </span>
                    </span>
                </button>
                <button
                    type="button"
                    class="favorite"
                    :aria-pressed="favorites.allIds.has(item.id)"
                    :title="t(favorites.allIds.has(item.id) ? 'library.removeFavorite' : 'library.addFavorite')"
                    :aria-label="`${t(favorites.allIds.has(item.id) ? 'library.removeFavorite' : 'library.addFavorite')}: ${item.label}`"
                    @click="favorites.toggle(item.id, item.id.startsWith('local-'))"
                >
                    <HeartIcon />
                </button>
            </div>
            <p v-if="catalog.entries.length && !filtered.length" class="note">
                {{ t(favoritesOnly ? "library.noFavorites" : "library.noMatch") }}
            </p>
        </div>
    </aside>
</template>

<style scoped>
.panel {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    min-height: 0;
    padding: var(--pad) 0.375rem 0 var(--pad);
}

.panel > :not(.list) {
    flex-shrink: 0;
    margin-right: 0.25rem;
}

.chips {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.25rem;
}

.chips .chip {
    min-width: 0;
    padding: 0;
}

.chip[data-tag="favorite"] {
    color: #ee7fa8;
}

.chip[data-tag="pc"] {
    color: #6fd8ae;
}

.chip[data-tag="fg"] {
    color: #93c0fa;
}

.chip[data-tag="u"] {
    color: #cfa6fc;
}

.chip[data-tag="npc"] {
    color: #ecc565;
}

.chip[data-tag="im"] {
    color: #b6c2d4;
}

.chip[data-tag="favorite"][aria-pressed="true"] {
    border-color: #f472b6;
    background: rgb(238 127 168 / 18%);
    color: #ee7fa8;
}

.chip[data-tag="pc"][aria-pressed="true"] {
    border-color: #34d399;
    background: rgb(52 211 153 / 16%);
    color: #6fd8ae;
}

.chip[data-tag="fg"][aria-pressed="true"] {
    border-color: #60a5fa;
    background: rgb(96 165 250 / 18%);
    color: #93c0fa;
}

.chip[data-tag="u"][aria-pressed="true"] {
    border-color: #c084fc;
    background: rgb(192 132 252 / 18%);
    color: #cfa6fc;
}

.chip[data-tag="npc"][aria-pressed="true"] {
    border-color: #fbbf24;
    background: rgb(251 191 36 / 16%);
    color: #ecc565;
}

.chip[data-tag="im"][aria-pressed="true"] {
    border-color: #94a3b8;
    background: rgb(148 163 184 / 18%);
    color: #b6c2d4;
}

.toolbar {
    display: flex;
    gap: 0.25rem;
}

.toolbar select {
    flex: 1;
    min-width: 0;
}

.summary {
    display: flex;
    justify-content: space-between;
    color: var(--muted);
    font-size: 0.875rem;
}

.summary button {
    color: var(--accent);
}

.note {
    color: var(--muted);
    font-size: 0.875rem;
}

.note a {
    text-decoration: underline;
}

.error {
    color: var(--danger);
}

.list {
    position: relative;
    flex: 1;
    min-height: 8rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: 0.625rem;
}

.row {
    display: flex;
    align-items: center;
    border-radius: 0.5rem;
    content-visibility: auto;
    contain-intrinsic-size: auto 4rem;
}

.row:hover {
    background: var(--raised);
}

.row.current {
    background: var(--accent-soft);
    box-shadow: inset 3px 0 var(--accent);
}

.pick {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    min-height: calc(3.25rem + 0.75rem * var(--space));
    padding: calc(0.375rem * var(--space)) 0.25rem calc(0.375rem * var(--space)) 0.625rem;
    text-align: left;
}

.avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 3rem;
    height: 3rem;
    border-radius: 50%;
    object-fit: cover;
    background: var(--raised);
}

.avatar :deep(svg) {
    width: 1.25rem;
    height: 1.25rem;
}

.info {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    min-width: 0;
}

.name {
    overflow-wrap: anywhere;
    line-height: 1.3;
}

.current .name {
    color: var(--accent);
    font-weight: 600;
}

.tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
}

.favorite {
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    display: grid;
    place-items: center;
    color: var(--muted);
    opacity: 0;
}

.favorite :deep(svg) {
    width: 1.25rem;
    height: 1.25rem;
}

.row:hover .favorite,
.favorite:focus-visible,
.favorite[aria-pressed="true"] {
    opacity: 1;
}

.favorite[aria-pressed="true"] {
    color: #ee7fa8;
}

.favorite[aria-pressed="true"] :deep(svg) {
    fill: currentColor;
}

@media (hover: none) {
    .favorite {
        opacity: 1;
    }
}
</style>
