import { LAYER_DEFS, type LayerKey, type LayerVisibility } from '../lib/layers';
import Segmented from './Segmented';
import ToggleTiles from './ToggleTiles';

interface Props {
    visibility: LayerVisibility;
    onToggle: (key: LayerKey) => void;
    showSquadrats: boolean;
    onToggleSquadrats: () => void;
    reliefMap: boolean;
    onReliefMap: (on: boolean) => void;
}

const SQUADRATS = 'squadrats';

/** Base map and map layers: a segmented choice plus on/off tiles. */
export default function LayerToggles({ visibility, onToggle, showSquadrats, onToggleSquadrats, reliefMap, onReliefMap }: Props) {
    const options = [
        ...LAYER_DEFS.map(({ key, label, color }) => ({ key, label, color })),
        { key: SQUADRATS, label: 'Squadrats', color: '#7c3aed' },
    ];
    return (
        <div className="layer-picker">
            <Segmented
                label="Ondergrond"
                options={[
                    { key: 'relief', label: 'Met reliëf' },
                    { key: 'classic', label: 'Klassiek' },
                ]}
                value={reliefMap ? 'relief' : 'classic'}
                onChange={(k) => onReliefMap(k === 'relief')}
            />
            <ToggleTiles
                options={options}
                isOn={(k) => (k === SQUADRATS ? showSquadrats : visibility[k as LayerKey])}
                onToggle={(k) => (k === SQUADRATS ? onToggleSquadrats() : onToggle(k as LayerKey))}
            />
            {showSquadrats && (
                <div className="squadrats-legend">
                    <span>
                        <i className="sw sw-14" /> Squadrats (z14), vanaf zoom 11
                    </span>
                    <span>
                        <i className="sw sw-17" /> Squadratinhos (z17), vanaf zoom 14
                    </span>
                    <span className="planner-hint">Gevuld = aangetikt, lege cellen = nog te pakken</span>
                </div>
            )}
        </div>
    );
}
