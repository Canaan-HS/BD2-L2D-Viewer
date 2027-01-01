<script setup lang="ts">
import type { SceneLayers } from "@/scene/createSceneLayers";

import { computed, ref, watch } from "vue";
import { t } from "@/i18n";

const props = defineProps<{
    layers?: SceneLayers;
    disabled: boolean;
}>();

const filter = ref("");
const hidden = computed(() => new Set(props.layers?.state.hidden));

const items = computed(() => {
    const terms = filter.value.toLowerCase().trim().split(/\s+/).filter(Boolean);

    return (props.layers?.state.items ?? []).filter((item) => terms.every((term) => item.label.toLowerCase().includes(term)));
});

watch(() => props.layers, () => {
    filter.value = "";
    props.layers?.setPreview("");
});
</script>

<template>
    <div class="layer-panel">
        <div class="tools">
            <input v-model="filter" class="field" :disabled="disabled" type="search" :placeholder="t('layers.filter')" :aria-label="t('layers.filter')">
            <button type="button" class="btn" :disabled="disabled" @click="layers?.reset()">{{ t("layers.showAll") }}</button>
        </div>
        <div class="list scroll">
            <p v-if="!items.length">{{ t("layers.none") }}</p>
            <label
                v-for="item in items"
                :key="item.id"
                :class="{ selected: layers?.state.selected === item.id || layers?.state.preview === item.id }"
                @mouseenter="!disabled && layers?.setPreview(item.id)"
                @mouseleave="layers?.setPreview('')"
                @click="!disabled && layers?.setSelected(item.id)"
            >
                <input type="checkbox" :disabled="disabled" :checked="!hidden.has(item.id)" @click.stop @change="layers?.setVisible(item.id, ($event.target as HTMLInputElement).checked)">
                <span :title="item.label">{{ item.label }}</span>
            </label>
        </div>
    </div>
</template>

<style scoped>
.layer-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
}

.tools {
    display: flex;
    gap: 0.25rem;
}

.tools input {
    flex: 1;
    min-width: 0;
}

.list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
}

.list label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.3125rem 0.5rem;
    border-radius: 0.375rem;
    cursor: pointer;
    content-visibility: auto;
    contain-intrinsic-size: auto 1.75rem;
}

.list span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.list label:hover,
.list .selected {
    background: var(--raised);
}
</style>
