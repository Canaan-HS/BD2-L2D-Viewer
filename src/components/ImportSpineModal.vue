<script setup lang="ts">
import type { ImportedSpine, SpineMatch } from "@/data/importSpineModel";

import { checkCandidates, findCandidates, inspectSpineFiles } from "@/data/importSpineModel";
import { useCatalogStore } from "@/stores/catalogStore";
import { vBackdrop } from "@/utils/closeOnBackdrop";
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { t } from "@/i18n";

const props = defineProps<{
    importModel: (model: ImportedSpine, match?: SpineMatch) => void;
}>();

const emit = defineEmits<{
    close: [];
}>();

const catalog = useCatalogStore();
const dialog = ref<HTMLDialogElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const files = ref<File[]>([]);
const name = ref("");
const model = shallowRef<ImportedSpine>();
const matches = ref<SpineMatch[]>([]);
const selected = ref(0);
const busy = ref(false);
const error = ref("");
const warning = ref("");

let request: AbortController | undefined;
let transferred = false;

async function choose(selectedFiles: File[]) {
    request?.abort();
    model.value?.dispose();

    model.value = undefined;
    files.value = selectedFiles;
    matches.value = [];
    selected.value = 0;
    error.value = warning.value = "";
    busy.value = false;

    if (!selectedFiles.length)
        return;

    const current = new AbortController();
    request = current;
    busy.value = true;

    try
    {
        const created = await inspectSpineFiles(selectedFiles, name.value, current.signal);
        model.value = created;

        try
        {
            const revisions = catalog.catalog?.revisions;
            if (!revisions)
                throw new Error("The game data is not loaded.");

            const result = await checkCandidates(created, await findCandidates(created, revisions));
            current.signal.throwIfAborted();
            matches.value = result.matches;

            if (!result.matches.length && result.issues.length)
                warning.value = `${result.issues[0]} ${t("import.stillAlone")}`;
        }
        catch (reason)
        {
            current.signal.throwIfAborted();

            warning.value = t("import.noMatching");
            console.warn("Spine import matching:", reason);
        }
    }
    catch (reason)
    {
        if (!current.signal.aborted)
            error.value = reason instanceof Error ? reason.message : String(reason);
    }
    finally
    {
        if (request === current)
            busy.value = false;
    }
}

function accept(gameSettings: boolean) {
    if (!model.value || busy.value)
        return;

    try
    {
        const label = name.value.trim();
        if (label)
            model.value.scene.name = model.value.entry.label = label;

        props.importModel(model.value, gameSettings ? matches.value[selected.value] : undefined);
        transferred = true;

        emit("close");
    }
    catch (reason)
    {
        error.value = reason instanceof Error ? reason.message : String(reason);
    }
}

onMounted(() => dialog.value?.showModal());

onBeforeUnmount(() => {
    request?.abort();

    if (!transferred)
        model.value?.dispose();
});
</script>

<template>
    <dialog ref="dialog" v-backdrop="() => emit('close')" class="spine-import" aria-labelledby="spine-import-title" @cancel.prevent="emit('close')">
        <header>
            <h2 id="spine-import-title">{{ t("import.title") }}</h2>
            <button type="button" class="icon-btn" :aria-label="t('common.close')" @click="emit('close')">✕</button>
        </header>
        <p>{{ t("import.intro") }}</p>
        <label class="name">
            {{ t("import.name") }}
            <input v-model="name" class="field" type="text" :placeholder="t('import.namePlaceholder')" :disabled="busy">
        </label>
        <div class="drop-zone" :aria-busy="busy" @dragover.prevent @drop.prevent="choose(Array.from($event.dataTransfer?.files ?? []))">
            <input ref="fileInput" type="file" multiple accept=".skel,.json,.atlas,.txt,.png" hidden @change="choose(Array.from(($event.target as HTMLInputElement).files ?? []))">
            <button type="button" class="btn" :disabled="busy" @click="fileInput?.click()">{{ t("import.choose") }}</button>
            <span>{{ t("import.drop") }}</span>
            <small>{{ t("import.formats") }}</small>
        </div>
        <ul v-if="files.length" class="file-list scroll" :aria-label="t('import.files')">
            <li v-for="(file, index) in files" :key="index">{{ file.name }}</li>
        </ul>
        <p v-if="busy" role="status">{{ t("import.checking") }}</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="warning" class="warning">{{ warning }}</p>
        <section v-if="model && !busy">
            <template v-if="matches.length">
                <h3>{{ t("import.detected") }}</h3>
                <p>{{ t("import.detectedHint") }}</p>
                <select v-model.number="selected" class="field" :aria-label="t('import.setup')">
                    <option v-for="(match, index) in matches" :key="`${match.ownerId}:${match.mode}:${match.skeletonSha256}`" :value="index">{{ match.label }}</option>
                </select>
            </template>
            <p v-else-if="!warning">{{ t("import.ready") }}</p>
        </section>
        <footer>
            <button type="button" class="btn" :class="{ primary: !matches.length }" :disabled="!model || busy" @click="accept(false)">
                {{ t(matches.length ? "import.alone" : "import.model") }}
            </button>
            <button v-if="matches.length" type="button" class="btn primary" :disabled="!model || busy" @click="accept(true)">{{ t("import.useGame") }}</button>
        </footer>
    </dialog>
</template>

<style scoped>
.spine-import {
    width: min(32rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: 1rem 1.25rem 1.25rem;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 0.875rem;
    background: var(--surface);
    color: var(--text);
}

.spine-import::backdrop {
    background: rgb(0 0 0 / 60%);
}

header,
footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
}

footer {
    flex-wrap: wrap;
    justify-content: flex-end;
    margin-top: 1rem;
}

h2 {
    font-size: 1rem;
    font-weight: 600;
}

h3 {
    font-weight: 600;
}

p {
    margin: 0.625rem 0;
    color: var(--muted);
}

.name {
    display: grid;
    gap: 0.25rem;
    margin: 0.75rem 0;
}

select {
    width: 100%;
}

.drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    padding: 1.25rem;
    border: 1px dashed var(--muted);
    border-radius: 0.625rem;
}

.drop-zone small,
.file-list {
    color: var(--muted);
}

.file-list {
    max-height: 6rem;
    margin-top: 0.5rem;
    overflow-y: auto;
    overflow-wrap: anywhere;
}

.error {
    color: var(--danger);
}

.warning {
    color: var(--warning);
}

.btn.primary {
    background: var(--accent);
    color: var(--accent-ink);
}
</style>
