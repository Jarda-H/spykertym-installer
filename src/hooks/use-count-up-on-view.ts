import { useLayoutEffect, useRef, useState } from 'react';

export function useCountUpOnView<T extends Element>(
    target: number,
    { enabled = true, durationMs = 1200 } = {},
) {
    const ref = useRef<T>(null);
    const [value, setValue] = useState(target);

    useLayoutEffect(() => {
        const element = ref.current;

        if (
            !enabled ||
            !element ||
            !('IntersectionObserver' in window) ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            setValue(target);

            return;
        }

        setValue(target);
        let frame = 0;
        let isFirstEntry = true;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (isFirstEntry) {
                    isFirstEntry = false;

                    if (entry.isIntersecting) {
                        observer.disconnect();
                    } else {
                        setValue(0);
                    }

                    return;
                }

                if (entry.intersectionRatio < 0.4) {
                    return;
                }

                observer.disconnect();
                let start: number | null = null;

                const tick = (now: number) => {
                    start ??= now;
                    const progress = Math.min(1, (now - start) / durationMs);
                    setValue(Math.round(target * (1 - (1 - progress) ** 3)));

                    if (progress < 1) {
                        frame = requestAnimationFrame(tick);
                    }
                };

                frame = requestAnimationFrame(tick);
            },
            { threshold: [0, 0.4] },
        );

        observer.observe(element);

        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [target, enabled, durationMs]);

    return [ref, value] as const;
}
