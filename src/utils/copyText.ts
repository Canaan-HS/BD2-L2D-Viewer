import { t } from "@/i18n";

export async function copyText(text: string, event: MouseEvent) {
    await navigator.clipboard?.writeText(text);

    const tip = document.createElement("div");
    tip.className = "toast";
    tip.textContent = t("common.copied");
    tip.style.left = `${event.clientX}px`;
    tip.style.top = `${event.clientY}px`;

    document.body.appendChild(tip);
    setTimeout(() => tip.remove(), 1200);
}
