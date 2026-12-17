import { icons } from '../icons';

interface Props {
  value: string;
  searching: boolean;
  onChange: (v: string) => void;
}

export default function SearchBar({ value, searching, onChange }: Props) {
  return (
    <div className="searchbar pixel-box" role="search">
      <img className="searchbar-icon" src={icons.search} alt="" aria-hidden />
      <input
        type="search"
        value={value}
        placeholder="Search campus… e.g. library, hall, lab"
        aria-label="Search campus locations"
        onChange={(e) => onChange(e.target.value)}
      />
      {searching && <span className="spinner" aria-label="Searching" />}
      {value && (
        <button className="icon-btn" aria-label="Clear search" onClick={() => onChange('')}>
          ×
        </button>
      )}
    </div>
  );
}
