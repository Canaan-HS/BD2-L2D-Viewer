<script setup lang="ts">
import { onMounted, ref } from "vue";
import { APPEARANCE_DEFAULTS, useSettingsStore } from "@/stores/settingsStore";
import { vBackdrop } from "@/utils/closeOnBackdrop";
import { t } from "@/i18n";

const emit = defineEmits<{
    close: [];
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const settings = useSettingsStore();
const tab = ref<"general" | "appearance">("general");
const shortcuts = [
    ["Space", "shortcut.play"],
    ["↑ ↓", "shortcut.animation"],
    ["F", "shortcut.fullscreen"],
    ["[ ]", "shortcut.panels"],
    ["H U Esc", "shortcut.layers"]
];

onMounted(() => dialog.value!.showModal());
</script>

<template>
    <Teleport to="body">
        <dialog ref="dialog" v-backdrop="() => emit('close')" class="modal" aria-labelledby="settings-title" @cancel.prevent="emit('close')">
            <header>
                <h2 id="settings-title">{{ t("settings.title") }}</h2>
                <button type="button" class="icon-btn" :aria-label="t('common.close')" @click="emit('close')">✕</button>
            </header>

            <div class="seg">
                <button type="button" :aria-pressed="tab === 'general'" @click="tab = 'general'">{{ t("settings.general") }}</button>
                <button type="button" :aria-pressed="tab === 'appearance'" @click="tab = 'appearance'">{{ t("settings.appearance") }}</button>
            </div>

            <template v-if="tab === 'general'">
                <label class="option">
                    <input v-model="settings.loadAudio" type="checkbox">
                    <span>{{ t("settings.audio") }}<small>{{ t("settings.audioHint") }}</small></span>
                </label>

                <h3>{{ t("settings.shortcuts") }}</h3>
                <dl>
                    <template v-for="[keys, label] in shortcuts" :key="keys">
                        <dt><kbd>{{ keys }}</kbd></dt>
                        <dd>{{ t(label) }}</dd>
                    </template>
                </dl>
            </template>

            <template v-else>
                <label class="slider">
                    <span>{{ t("settings.fontSize") }}</span>
                    <!-- Applied on release: resizing the dialog under the pointer would make the slider jump. -->
                    <input type="range" min="13" max="22" step="1" :value="settings.fontSize" @change="settings.fontSize = ($event.target as HTMLInputElement).valueAsNumber">
                    <output>{{ settings.fontSize }} px</output>
                </label>
                <label class="slider">
                    <span>{{ t("settings.spacing") }}</span>
                    <input v-model.number="settings.spacing" type="range" min="0.5" max="1.75" step="0.05">
                    <output>{{ Math.round(settings.spacing * 100) }}%</output>
                </label>
                <small>{{ t("settings.appearanceHint") }}</small>
                <button type="button" class="btn reset" @click="Object.assign(settings, APPEARANCE_DEFAULTS)">{{ t("settings.reset") }}</button>
            </template>
        </dialog>
    </Teleport>
</template>

<style scoped>
.modal {
    width: min(30rem, calc(100vw - 2rem));
    min-height: min(28rem, calc(100dvh - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: 1rem 1.25rem 1.25rem;
    border: 1px solid var(--line);
    border-radius: 0.875rem;
    background: var(--surface);
    color: var(--text);
}

.modal::backdrop {
    background: rgb(0 0 0 / 45%);
}

header,
.slider {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
}

h2 {
    font-size: 1.125rem;
    font-weight: 600;
}

h3 {
    margin: 1.25rem 0 0.5rem;
    color: var(--muted);
}

.seg {
    margin: 0.75rem 0;
}

.option {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.375rem 0;
    cursor: pointer;
}

.option input {
    width: 1.125rem;
    height: 1.125rem;
    margin-top: 0.2rem;
}

small {
    display: block;
    color: var(--muted);
}

dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.5rem 1rem;
}

dt {
    text-align: center;
}

kbd {
    padding: 0.125rem 0.5rem;
    border: 1px solid var(--line);
    border-radius: 0.25rem;
    background: var(--raised);
    font: inherit;
    font-size: 0.875rem;
}

.slider {
    min-height: 3rem;
}

.slider span {
    flex: 0 0 6rem;
}

.slider input {
    flex: 1;
    min-width: 0;
}

.slider output {
    flex: 0 0 4rem;
    text-align: right;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
}

.reset {
    display: flex;
    margin: 1rem 0 0 auto;
}
</style>
