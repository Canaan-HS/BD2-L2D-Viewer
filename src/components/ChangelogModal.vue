<script setup lang="ts">
import localChangelog from "@/utils/changelog";
import { loadChangelog, type ChangelogEntry } from "@/data/loadChangelog";
import { vBackdrop } from "@/utils/closeOnBackdrop";
import { locale, t } from "@/i18n";

import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const emit = defineEmits<{
    close: []
}>();

const batchSize = 6;

const dialog = ref<HTMLDialogElement | null>(null);
const history = ref<HTMLDivElement | null>(null);
const search = ref("");
const visibleCount = ref(batchSize);

const dateFormat = new Intl.DateTimeFormat(locale.value, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function buildUpdates(entries: ChangelogEntry[]) {
    return entries.map((entry, index) => {
        const [day, month, year] = entry.date.split("/").map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        const changes = entry.changes;

        return {
            id: index,
            iso: date.toISOString().slice(0, 10),
            label: dateFormat.format(date),
            changes,
            text: `${entry.date} ${dateFormat.format(date)} ${changes.join(" ")}`.toLowerCase()
        };
    });
}

const updates = ref(buildUpdates(localChangelog));
const filteredUpdates = computed(() => {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return updates.value.filter(entry => terms.every(term => entry.text.includes(term)));
});

const visibleUpdates = computed(() => filteredUpdates.value.slice(0, visibleCount.value));

watch(search, () => {
    visibleCount.value = batchSize;
    if (history.value)
        history.value.scrollTop = 0;
});

let request: AbortController | undefined;

onMounted(() => {
    dialog.value?.showModal();
    request = new AbortController();
    void loadChangelog(request.signal)
        .then(entries => { updates.value = buildUpdates(entries); })
        .catch(() => {});
});

onBeforeUnmount(() => {
    request?.abort();
    dialog.value?.close();
});
</script>

<template>
    <Teleport to="body">
        <dialog
            ref="dialog"
            v-backdrop="() => emit('close')"
            class="changelog-dialog"
            aria-labelledby="changelog-title"
            @cancel.prevent="emit('close')"
            @keydown.stop
        >
            <header>
                <div class="heading">
                    <div>
                        <h2 id="changelog-title">{{ t("changelog.title") }}</h2>
                        <p>{{ t("changelog.subtitle") }}</p>
                    </div>
                    <button class="close" type="button" :aria-label="t('common.close')" @click="emit('close')">
                        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                            <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                    </button>
                </div>
                <label class="search">
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <circle cx="10.5" cy="10.5" r="6.5" />
                        <path d="m16 16 4 4" />
                    </svg>
                    <input v-model="search" type="search" :placeholder="t('changelog.search')" :aria-label="t('changelog.search')">
                </label>
            </header>

            <div ref="history" class="history sidebar-scroll">
                <article v-for="entry in visibleUpdates" :key="entry.id" class="release" :class="{ latest: entry.id === 0 }">
                    <div class="release-heading">
                        <h3><time :datetime="entry.iso">{{ entry.label }}</time></h3>
                        <span v-if="entry.id === 0" class="latest-label">{{ t("changelog.latest") }}</span>
                    </div>
                    <ul>
                        <li v-for="(change, index) in entry.changes" :key="index">{{ change }}</li>
                    </ul>
                </article>
                <p v-if="!filteredUpdates.length" class="empty">{{ t("changelog.none") }}</p>
                <button v-if="visibleUpdates.length < filteredUpdates.length" class="older" type="button" @click="visibleCount += batchSize">
                    {{ t("changelog.older") }}
                </button>
            </div>

            <footer>
                <span aria-live="polite">{{ t("changelog.count", { shown: visibleUpdates.length, total: filteredUpdates.length }) }}</span>
                <p>
                    {{ t("changelog.support") }}
                    <a href="https://ko-fi.com/jelosus1" target="_blank" rel="noopener noreferrer">Ko-Fi</a>
                    / <a href="https://www.patreon.com/cw/jelosus1" target="_blank" rel="noopener noreferrer">Patreon</a>
                </p>
            </footer>
        </dialog>
    </Teleport>
</template>

<style scoped>
.changelog-dialog {
    width: min(52rem, calc(100% - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 1rem;
    background: var(--surface);
    color: #f1f5f9;
    box-shadow: 0 24px 80px rgb(0 0 0 / 40%);
}

.changelog-dialog[open] {
    display: flex;
    flex-direction: column;
}

.changelog-dialog::backdrop {
    background: rgb(0 0 0 / 75%);
}

header {
    flex-shrink: 0;
    padding: 1.25rem;
    border-bottom: 1px solid var(--line);
    background: linear-gradient(120deg, rgb(124 58 237 / 12%), transparent);
}

.heading,
.release-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
}

.heading {
    align-items: flex-start;
}

h2 {
    font-size: 1.25rem;
    font-weight: 600;
}

.heading p {
    margin-top: 0.25rem;
    color: #94a3b8;
    font-size: 0.875rem;
}

.close {
    display: grid;
    flex-shrink: 0;
    width: 2rem;
    height: 2rem;
    place-items: center;
    border-radius: 0.5rem;
    color: #cbd5e1;
}

.close:hover,
.older:hover {
    background: var(--hover);
    color: white;
}

svg {
    width: 1.25rem;
    height: 1.25rem;
}

.search {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-top: 1rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--line);
    border-radius: 0.625rem;
    background: var(--raised);
    color: #94a3b8;
}

.search input {
    min-width: 0;
    width: 100%;
    background: transparent;
    color: #f1f5f9;
    outline: none;
}

.search:focus-within {
    border-color: #a78bfa;
    box-shadow: 0 0 0 1px #a78bfa;
}

.history {
    flex: 1;
    min-height: 0;
    padding: 1.25rem;
    overflow-y: auto;
    overscroll-behavior: contain;
}

.release {
    padding: 1rem;
    border: 1px solid var(--line);
    border-radius: 0.75rem;
    background: var(--raised);
}

.release + .release {
    margin-top: 1rem;
}

.latest {
    border-color: rgb(167 139 250 / 50%);
    background: rgb(139 92 246 / 8%);
}

h3 {
    font-weight: 600;
    color: #f8fafc;
}

.latest-label {
    padding: 0.2rem 0.5rem;
    border-radius: 0.375rem;
    background: rgb(139 92 246 / 20%);
    color: #ddd6fe;
    font-size: 0.75rem;
    font-weight: 600;
}

ul {
    margin-top: 0.875rem;
    padding: 0;
    list-style: none;
}

li {
    position: relative;
    padding-left: 1rem;
    color: #cbd5e1;
    font-size: 0.9375rem;
    line-height: 1.7;
    overflow-wrap: anywhere;
}

li + li {
    margin-top: 0.5rem;
}

li::before {
    position: absolute;
    top: 0.65rem;
    left: 0;
    width: 0.3rem;
    height: 0.3rem;
    border-radius: 50%;
    background: #a78bfa;
    content: "";
}

.older {
    width: 100%;
    margin-top: 1rem;
    padding: 0.75rem;
    border: 1px solid var(--line);
    border-radius: 0.625rem;
    color: #ddd6fe;
}

.empty {
    padding: 2rem 0;
    text-align: center;
    color: #94a3b8;
}

footer {
    display: flex;
    flex-shrink: 0;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--line);
    color: #94a3b8;
    font-size: 0.75rem;
}

a {
    color: #c4b5fd;
    text-decoration: underline;
    text-underline-offset: 0.2rem;
}

button {
    cursor: pointer;
}

button:focus-visible,
a:focus-visible {
    outline: 2px solid #a78bfa;
    outline-offset: 2px;
}

@media (max-width: 30rem) {
    header,
    .history {
        padding: 1rem;
    }

    .release-heading {
        gap: 0.5rem;
        font-size: 0.875rem;
    }
}
</style>
