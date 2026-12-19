import { useRef, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { Snap } from '../lib/sheet';

export interface PanelTab {
    key: string;
    label: string;
    icon: LucideIcon;
}

export interface PanelSubTab {
    key: string;
    label: string;
}

interface Props {
    tabs: PanelTab[];
    activeTab: string;
    onTabChange: (key: string) => void;
    /** Views within the active tab (EPIC 20: two per mode). */
    subTabs?: PanelSubTab[];
    activeSubTab?: string;
    onSubTabChange?: (key: string) => void;
    snap: Snap;
    /** Tap the handle: App advances the stand (peek→half→full→peek on touch). */
    onHandleTap: () => void;
    /** Swipe the handle: dir=1 opens one stand, dir=-1 closes one. */
    onSwipe: (dir: 1 | -1) => void;
    /** Only header and views, no body (Verkennen > Kaart: the filters sit on the map). */
    compact?: boolean;
    children: ReactNode;
}

const SWIPE_THRESHOLD = 30; // px of vertical travel that counts as a swipe

export default function Panel({ tabs, activeTab, onTabChange, subTabs, activeSubTab, onSubTabChange, snap, onHandleTap, onSwipe, compact = false, children }: Props) {
    const startY = useRef<number | null>(null);

    function onTouchStart(e: React.TouchEvent) {
        startY.current = e.touches[0].clientY;
    }
    function onTouchEnd(e: React.TouchEvent) {
        if (startY.current == null) return;
        const dy = e.changedTouches[0].clientY - startY.current;
        startY.current = null;
        if (Math.abs(dy) < SWIPE_THRESHOLD) return; // a tap → let onClick handle it
        e.preventDefault(); // swipe: suppress the click that would double-toggle
        onSwipe(dy < 0 ? 1 : -1); // swipe up (dy<0) opens a stand, down closes one
    }

    return (
        <aside className="panel glass" data-snap={snap} data-compact={compact || undefined}>
            <button
                className="panel-handle"
                onClick={onHandleTap}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
                aria-label={snap === 'full' ? 'Paneel inklappen' : 'Paneel verder openen'}
                aria-expanded={snap !== 'peek'}
            >
                <span className="panel-handle-grip" />
                <ChevronDown size={16} className={`panel-handle-chevron${snap === 'full' ? '' : ' up'}`} />
            </button>

            <nav className="panel-tabs" role="tablist">
                {tabs.map(({ key, label, icon: Icon }) => (
                    <button
                        key={key}
                        role="tab"
                        aria-selected={key === activeTab}
                        className={`panel-tab${key === activeTab ? ' active' : ''}`}
                        onClick={() => onTabChange(key)}
                    >
                        <Icon size={18} />
                        <span>{label}</span>
                    </button>
                ))}
            </nav>

            {subTabs && subTabs.length > 1 && (
                <div className="panel-subtabs" role="tablist" aria-label="Weergave">
                    {subTabs.map(({ key, label }) => (
                        <button
                            key={key}
                            role="tab"
                            aria-selected={key === activeSubTab}
                            className={`panel-subtab${key === activeSubTab ? ' active' : ''}`}
                            onClick={() => onSubTabChange?.(key)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            )}

            {!compact && <div className="panel-body">{children}</div>}
        </aside>
    );
}
