import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/** A short message at the bottom of the screen, with an optional action (F19.1). */
export interface ToastMessage {
    message: string;
    action?: { label: string; onClick: () => void };
    /** How long it stays, in ms. */
    duration?: number;
}

/** One toast at a time: a new one replaces the current one. */
export function useToast() {
    const [toast, setToast] = useState<(ToastMessage & { id: number }) | null>(null);
    const nextId = useRef(1);
    const show = useCallback((t: ToastMessage) => setToast({ ...t, id: nextId.current++ }), []);
    const dismiss = useCallback(() => setToast(null), []);
    useEffect(() => {
        if (!toast) return;
        const timer = window.setTimeout(() => setToast(null), toast.duration ?? 5000);
        return () => window.clearTimeout(timer);
    }, [toast]);
    return { toast, show, dismiss };
}

export default function Toast({ toast, onDismiss }: { toast: ToastMessage | null; onDismiss: () => void }) {
    if (!toast) return null;
    return (
        <div className="app-toast glass" role="status" aria-live="polite">
            <span className="app-toast-message">{toast.message}</span>
            {toast.action && (
                <button
                    className="app-toast-action"
                    onClick={() => {
                        toast.action?.onClick();
                        onDismiss();
                    }}
                >
                    {toast.action.label}
                </button>
            )}
            <button className="app-toast-close" onClick={onDismiss} aria-label="Sluit melding">
                <X size={14} />
            </button>
        </div>
    );
}
