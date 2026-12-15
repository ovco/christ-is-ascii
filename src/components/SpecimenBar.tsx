import type { PresetItem } from '../types';

export interface SpecimenBarProps {
  preset: PresetItem;
}

export function SpecimenBar({ preset }: SpecimenBarProps) {
  return (
    <footer className="specimen-bar" role="contentinfo">
      <div className="specimen-placard">
        <div
          className="specimen-headline"
          title={`${preset.code} · ${preset.artist} — ${preset.title}${preset.year ? ` · ${preset.year}` : ''}`}
        >
          <span className="specimen-code">{preset.code}</span>
          <span className="specimen-sep"> · </span>
          <span>
            {preset.artist.toUpperCase()} — {preset.title.toUpperCase()}
          </span>
          {preset.year && (
            <>
              <span className="specimen-sep"> · </span>
              <span>{preset.year}</span>
            </>
          )}
        </div>
        {preset.attribution && (
          <div className="specimen-credit">{preset.attribution}</div>
        )}
      </div>

      <div className="specimen-right">
        <a
          className="osa-badge-link"
          href="https://www.opensourcealternatives.to"
          target="_blank"
          rel="noopener"
          title="As seen on Open Source Alternatives"
        >
          <img
            src="https://www.opensourcealternatives.to/badge-osa.svg"
            alt="As seen on Open Source Alternatives"
            className="osa-badge-img"
          />
        </a>

        <div className="shortcut-strip" aria-label="Interaction and keyboard shortcuts">
          <span className="kbd-item">
            <kbd className="kbd-key">RMB</kbd>
            <span>Brush</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">WASD</kbd>
            <span>3D</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">WHEEL</kbd>
            <span>Zoom</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">X</kbd>
            <span>Random</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">T</kbd>
            <span>Theme</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">R</kbd>
            <span>Calm</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">P</kbd>
            <span>PNG</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">V</kbd>
            <span>REC</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">H</kbd>
            <span>Zen</span>
          </span>
          <span className="kbd-item">
            <kbd className="kbd-key">[</kbd>
            <kbd className="kbd-key">]</kbd>
            <span>Subject</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
