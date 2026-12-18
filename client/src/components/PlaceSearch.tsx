import { useEffect, useId, useRef, useState } from 'react';
import { Search, Loader2, X, MapPin } from 'lucide-react';
import { fetchGeocode } from '../api/client';
import type { GeocodeResult, LatLng } from '../types';

interface Props {
    placeholder: string;
    /** Point to bias results toward (map centre), read at search time. */
    getBias: () => LatLng | null;
    onSelect: (r: GeocodeResult) => void;
}

const DEBOUNCE_MS = 300;
const MIN_CHARS = 2;

/**
 * Search-as-you-type place search for planner points (EPIC 17 F17.1).
 * Combobox pattern: arrow keys move through the hits, Enter picks, Esc closes.
 */
export default function PlaceSearch({ placeholder, getBias, onSelect }: Props) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<GeocodeResult[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const listId = useId();
    const biasRef = useRef(getBias);
    biasRef.current = getBias;
    const boxRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const q = query.trim();
        if (q.length < MIN_CHARS) {
            setResults([]);
            setError(null);
            setLoading(false);
            return;
        }
        const ctrl = new AbortController();
        setLoading(true);
        const t = window.setTimeout(() => {
            fetchGeocode(q, biasRef.current(), ctrl.signal)
                .then((r) => {
                    setResults(r);
                    setError(null);
                    setActive(r.length ? 0 : -1);
                })
                .catch((e: Error) => {
                    if (e.name === 'AbortError') return;
                    setResults([]);
                    setError(e.message);
                })
                .finally(() => {
                    if (!ctrl.signal.aborted) setLoading(false);
                });
        }, DEBOUNCE_MS);
        return () => {
            window.clearTimeout(t);
            ctrl.abort();
        };
    }, [query]);

    // Close the list when clicking/tapping elsewhere.
    useEffect(() => {
        function onDown(e: PointerEvent) {
            if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
        }
        document.addEventListener('pointerdown', onDown);
        return () => document.removeEventListener('pointerdown', onDown);
    }, []);

    function pick(r: GeocodeResult) {
        onSelect(r);
        setQuery('');
        setResults([]);
        setOpen(false);
        setActive(-1);
    }

    function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'ArrowDown' && results.length) {
            e.preventDefault();
            setOpen(true);
            setActive((i) => (i + 1) % results.length);
        } else if (e.key === 'ArrowUp' && results.length) {
            e.preventDefault();
            setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
        } else if (e.key === 'Enter' && open && active >= 0 && results[active]) {
            e.preventDefault();
            pick(results[active]);
        } else if (e.key === 'Escape') {
            setOpen(false);
        }
    }

    const showList = open && query.trim().length >= MIN_CHARS && !loading;

    return (
        <div className="place-search" ref={boxRef}>
            <div className="place-search-field">
                <Search size={15} className="place-search-icon" />
                <input
                    type="search"
                    role="combobox"
                    aria-expanded={showList}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
                    aria-label="Zoek een plaats of adres"
                    placeholder={placeholder}
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setOpen(true);
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={onKeyDown}
                    autoComplete="off"
                    enterKeyHint="search"
                />
                {loading && <Loader2 size={15} className="spin place-search-status" />}
                {!loading && query && (
                    <button className="wp-btn place-search-clear" onClick={() => setQuery('')} aria-label="Wis zoekterm">
                        <X size={14} />
                    </button>
                )}
            </div>
            {showList && (
                <ul className="place-search-list" id={listId} role="listbox">
                    {error && <li className="place-search-empty">{error}</li>}
                    {!error && results.length === 0 && <li className="place-search-empty">Niets gevonden.</li>}
                    {results.map((r, i) => (
                        <li
                            key={`${r.lat},${r.lng},${i}`}
                            id={`${listId}-${i}`}
                            role="option"
                            aria-selected={i === active}
                            className={`place-search-item${i === active ? ' active' : ''}`}
                            onPointerEnter={() => setActive(i)}
                            // pointerdown, not click: the input's blur must not close the list first.
                            onPointerDown={(e) => {
                                e.preventDefault();
                                pick(r);
                            }}
                        >
                            <MapPin size={14} className="place-search-item-icon" />
                            <span className="place-search-text">
                                <b>{r.label}</b>
                                {r.sublabel && <span>{r.sublabel}</span>}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
