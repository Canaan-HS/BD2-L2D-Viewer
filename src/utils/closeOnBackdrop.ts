import type { Directive } from "vue";

// Closes a modal <dialog> when a press starts and ends on its backdrop.
export const vBackdrop: Directive<HTMLDialogElement, () => void> = {
    mounted(dialog, binding) {
        let pressed = false;

        const outside = (event: MouseEvent) => {
            const box = dialog.getBoundingClientRect();

            return event.target === dialog &&
                (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
        };

        dialog.addEventListener("pointerdown", (event) => { pressed = event.button === 0 && outside(event); });
        dialog.addEventListener("click", (event) => {
            if (pressed && outside(event))
                binding.value();

            pressed = false;
        });
    }
};
