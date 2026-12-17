import { useState } from 'react';
import type { LayerMeta } from '../types';
import { icons, iconFor } from '../icons';

interface Props {
  layers: LayerMeta[];
  visible: Record<string, boolean>;
  onToggle: (layer: string, value: boolean) => void;
  buildingLabelsVisible: boolean;
  onToggleBuildingLabels: (value: boolean) => void;
  onFit: (layer: string) => void;
  onFitAll: () => void;
}

export default function LayerPanel({
  layers,
  visible,
  onToggle,
  buildingLabelsVisible,
  onToggleBuildingLabels,
  onFit,
  onFitAll,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="layer-panel">
      <button
        className="pixel-btn pixel-box"
        aria-label="Toggle layer panel"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <img src={icons.layers} alt="" aria-hidden />
      </button>
      {open && (
        <div className="layer-dropdown pixel-box" role="menu" aria-label="Map layers">
          <div className="layer-dropdown-head">
            <span className="pixel-font-sm">MAP LAYERS</span>
            <button className="mini-btn" onClick={onFitAll}>Fit campus</button>
          </div>
          <label className="layer-label-toggle">
            <input
              type="checkbox"
              checked={buildingLabelsVisible}
              onChange={(event) => onToggleBuildingLabels(event.target.checked)}
            />
            <span className="pixel-font-sm">BUILDING LABELS</span>
          </label>
          <ul>
            {[...layers]
              .sort((a, b) => a.layer.localeCompare(b.layer))
              .map((l) => (
                <li key={l.layer}>
                  <label className="layer-row">
                    <input
                      type="checkbox"
                      checked={visible[l.layer] ?? false}
                      onChange={(e) => onToggle(l.layer, e.target.checked)}
                    />
                    <img src={iconFor(l.layer)} alt="" aria-hidden />
                    <span className="layer-name">{l.layer}</span>
                    <span className="layer-count">{l.count}</span>
                  </label>
                  <button className="mini-btn" title="Zoom to layer" onClick={() => onFit(l.layer)}>
                    <img src={icons.fit} alt="Zoom to layer" />
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}
