import { useEffect, useState } from 'react';
import { LAYER_DEFS, type LayerKey, type LayerVisibility } from '../lib/layers';
import { HEATMAP_STYLES, getHeatmapStyle, setHeatmapStyle, onHeatmapStyleChange } from '../lib/heatmapStyle';

interface Props {
    visibility: LayerVisibility;
    onToggle: (key: LayerKey) => void;
}

export default function LayerToggles({ visibility, onToggle }: Props) {
    const [heatStyle, setHeatStyle] = useState(getHeatmapStyle);
    useEffect(() => onHeatmapStyleChange(setHeatStyle), []);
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
                        {key === 'heatmap' && on && (
                            <div className="heatmap-styles" role="radiogroup" aria-label="Heatmap-stijl">
                                {HEATMAP_STYLES.map((st) => (
                                    <button
                                        key={st.key}
                                        role="radio"
                                        aria-checked={heatStyle === st.key}
                                        className={`chip${heatStyle === st.key ? ' active' : ''}`}
                                        title={st.hint}
                                        onClick={() => setHeatmapStyle(st.key)}
                                    >
                                        {st.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
