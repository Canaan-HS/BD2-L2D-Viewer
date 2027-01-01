import { ref, watch } from "vue";

type Messages = Record<string, string>;

// Drop another JSON file into ./locales and it shows up in the language menu.
const files = import.meta.glob<Messages>("./locales/*.json", { eager: true, import: "default" });
export const locales: Record<string, Messages> = Object.fromEntries(
    Object.entries(files).map(([path, messages]) => [path.slice("./locales/".length, -".json".length), messages])
);

const STORAGE_KEY = "bd2-l2d-viewer-locale";
const stored = window.localStorage.getItem(STORAGE_KEY) ?? "";
export const locale = ref(stored in locales ? stored : "en");

watch(locale, (value) => {
    window.localStorage.setItem(STORAGE_KEY, value);
    document.documentElement.lang = value;
}, { immediate: true });

export function t(key: string, params?: Record<string, string | number>): string {
    const text = locales[locale.value]?.[key] ?? locales.en[key] ?? key;

    return params ? text.replace(/\{(\w+)\}/g, (match, name) => String(params[name] ?? match)) : text;
}
