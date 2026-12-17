import type { SearchResult } from '../types';
import { iconFor } from '../icons';

interface Props {
  results: SearchResult[] | null;
  searching: boolean;
  onPick: (result: SearchResult) => void;
  onClose: () => void;
}

export default function BottomSheet({ results, searching, onPick, onClose }: Props) {
  if (results === null) return null;

  return (
    <div className="bottom-sheet pixel-box" role="dialog" aria-label="Search results">
      <div className="sheet-handle" aria-hidden />
      <button className="sheet-close icon-btn" aria-label="Close search results" onClick={onClose}>×</button>
      <div className="sheet-body">
        {searching && <p className="pixel-font-sm muted">SEARCHING…</p>}
        {!searching && results.length === 0 && (
          <div className="empty-state">
            <p className="pixel-font-sm">NO MATCHES FOUND</p>
            <p className="muted">Try another name, or choose a destination in DeKUT Quest.</p>
          </div>
        )}
        {!searching && results.length > 0 && (
          <ul className="result-list">
            {results.map((result) => (
              <li key={`${result.layer}-${result.id}`}>
                <button className="result-row" onClick={() => onPick(result)}>
                  <img src={iconFor(result.layer)} alt="" aria-hidden />
                  <span className="result-main">
                    <span className="result-name">{result.name ?? `Untitled ${result.category}`}</span>
                    <span className="result-cat">{result.category} · SHOW ON MAP</span>
                  </span>
                  <span className="result-arrow" aria-hidden>›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
