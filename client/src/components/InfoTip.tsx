import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';

interface Props {
    /** Accessible name of the button, e.g. "Uitleg meewind". */
    label: string;
    children: React.ReactNode;
    /** Which side of the icon the pop-up lines up with (default: start = opens to the right). */
    align?: 'start' | 'end';
}

/**
 * Small info icon that opens a short explanation in a pop-up, so the planner
 * shows no long explanatory texts by default. Closes on a tap outside or Esc.
 */
export default function InfoTip({ label, children, align = 'start' }: Props) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLSpanElement | null>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);
    return (
        <span className="info-tip" ref={ref}>
            <button type="button" className="info-tip-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <Info size={15} />
            </button>
            {open && (
                <span className={`info-tip-pop info-tip-pop--${align}`} role="tooltip">
                    {children}
                </span>
            )}
        </span>
    );
}
