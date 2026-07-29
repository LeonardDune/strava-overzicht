import { useRef, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

export interface PanelTab {
    key: string;
    label: string;
    icon: LucideIcon;
}

interface Props {
    tabs: PanelTab[];
    activeTab: string;
    onTabChange: (key: string) => void;
    expanded: boolean;
    onToggleExpanded: () => void;
    children: ReactNode;
}

const SWIPE_THRESHOLD = 30; // px of vertical travel that counts as a swipe

export default function Panel({ tabs, activeTab, onTabChange, expanded, onToggleExpanded, children }: Props) {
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
        const wantExpanded = dy < 0; // swipe up = open, down = close
        if (wantExpanded !== expanded) onToggleExpanded();
    }

    return (
        <aside className={`panel glass${expanded ? ' expanded' : ''}`}>
            <button
                className="panel-handle"
                onClick={onToggleExpanded}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
                aria-label={expanded ? 'Paneel inklappen' : 'Paneel uitklappen'}
                aria-expanded={expanded}
            >
                <span className="panel-handle-grip" />
                <ChevronDown size={16} className={`panel-handle-chevron${expanded ? '' : ' up'}`} />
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

            <div className="panel-body">{children}</div>
        </aside>
    );
}
