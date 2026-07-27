import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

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

export default function Panel({ tabs, activeTab, onTabChange, expanded, onToggleExpanded, children }: Props) {
    return (
        <aside className={`panel glass${expanded ? ' expanded' : ''}`}>
            <button className="panel-handle" onClick={onToggleExpanded} aria-label="Paneel in-/uitklappen">
                <span className="panel-handle-grip" />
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
