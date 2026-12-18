import { LAYER_DEFS, type LayerKey, type LayerVisibility } from '../lib/layers';

interface Props {
    visibility: LayerVisibility;
    onToggle: (key: LayerKey) => void;
}

export default function LayerToggles({ visibility, onToggle }: Props) {
    return (
        <ul className="layer-toggles">
            {LAYER_DEFS.map(({ key, label, icon: Icon, color }) => {
                const on = visibility[key];
                return (
                    <li key={key}>
                        <button
                            className={`layer-toggle${on ? ' on' : ''}`}
                            onClick={() => onToggle(key)}
                            aria-pressed={on}
                        >
                            <span className="layer-swatch" style={{ background: color }}>
                                <Icon size={14} />
                            </span>
                            <span className="layer-label">{label}</span>
                            <span className={`layer-switch${on ? ' on' : ''}`} aria-hidden />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
