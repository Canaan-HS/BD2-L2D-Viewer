import type { BackgroundImagePlacement, ScreenshotOptions } from "./captureScreenshot";
import type { AnimationSource } from "./createAnimationSource";

const imageCache = new Map<string, Promise<HTMLImageElement>>();

export function loadBackgroundImage(src: string): Promise<HTMLImageElement> {
    const cached = imageCache.get(src);
    if (cached)
        return cached;

    const pending = new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Could not load the background image."));
        image.src = src;
    });
    imageCache.set(src, pending);
    pending.catch(() => imageCache.delete(src));
    return pending;
}

export function drawBackgroundImage(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    image: HTMLImageElement,
    placement: BackgroundImagePlacement
) {
    context.drawImage(
        image,
        placement.x * width,
        placement.y * height,
        placement.width * width,
        placement.height * height
    );
}

export function withBackgroundComposite(
    source: AnimationSource,
    options: ScreenshotOptions,
    image: HTMLImageElement
): AnimationSource {
    const canvas = document.createElement("canvas");
    canvas.width = source.canvas.width;
    canvas.height = source.canvas.height;
    const context = canvas.getContext("2d");
    const placement = options.backgroundImage;

    if (!context || !placement)
        return source;

    return {
        canvas,
        duration: source.duration,
        finite: source.finite,
        audio: source.audio,
        render(timeSeconds: number) {
            source.render(timeSeconds);
            context.fillStyle = options.background;
            context.fillRect(0, 0, canvas.width, canvas.height);
            drawBackgroundImage(context, canvas.width, canvas.height, image, placement);
            context.drawImage(source.canvas, 0, 0, canvas.width, canvas.height);
        },
        dispose: source.dispose,
    };
}
