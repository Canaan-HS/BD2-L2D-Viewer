<script setup lang="ts">
const emit = defineEmits<{
    close: [];
    "upload-bg": [dataUrl: string];
    "reset-bg": [];
}>();

const props = defineProps<{
    showReset?: boolean;
}>();

function onClose() {
    emit("close");
}

function onFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file)
        return;

    const reader = new FileReader();
    reader.onload = () => {
        if (typeof reader.result === "string")
            emit("upload-bg", reader.result);
    };
    reader.readAsDataURL(file);
}

function onReset() {
    emit("reset-bg");
    emit("close");
}
</script>

<template>
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" @click.self="onClose">
        <div class="w-full max-w-lg rounded-lg border border-gray-700 bg-gray-900 text-gray-100 shadow-xl">
            <header class="flex items-center justify-between border-b border-gray-700 px-5 py-4">
                <h2 class="text-lg font-semibold">Custom Background</h2>
                <button
                    type="button"
                    class="text-xl leading-none text-gray-300 transition-colors hover:text-white"
                    aria-label="Close"
                    @click="onClose"
                >
                    &times;
                </button>
            </header>
            <div class="space-y-4 px-5 py-4">
                <p class="text-sm text-gray-300">
                    You can upload your own background image to place behind the character. The image will be draggable and
                    resizable just like the built-in editor. Recommended formats: PNG or JPG.
                </p>
                <label
                    class="flex cursor-pointer flex-col items-center gap-3 rounded-lg border-2 border-dashed border-gray-600 bg-gray-800/60 px-8 py-10 text-center text-sm text-gray-300 transition-colors hover:border-indigo-400 hover:text-white"
                >
                    <span class="text-base font-medium">Click to select an image</span>
                    <span class="text-xs text-gray-400">Maximum file size depends on your browser</span>
                    <input type="file" accept="image/*" class="hidden" @change="onFileChange">
                </label>
            </div>
            <footer class="flex items-center justify-end gap-3 border-t border-gray-700 px-5 py-4">
                <button v-if="props.showReset" class="text-sm text-gray-300 hover:text-white" type="button" @click="onReset">
                    Reset background
                </button>
                <button class="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500" type="button" @click="onClose">
                    Close
                </button>
            </footer>
        </div>
    </div>
</template>
