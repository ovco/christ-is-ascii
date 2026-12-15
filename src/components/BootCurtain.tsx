import { useEffect, useState } from 'react';

export interface BootCurtainProps {
  visible: boolean;
  statusText: string;
}

export function BootCurtain({ visible, statusText }: BootCurtainProps) {
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!mounted) return null;

  return (
    <div
      className={`boot-curtain${visible ? '' : ' is-hidden'}`}
      role="status"
      aria-live="polite"
      aria-label="Initializing CHRIST IS ASCii"
    >
      <div className="boot-frame">
        <span className="boot-corner tl" aria-hidden="true" />
        <span className="boot-corner tr" aria-hidden="true" />
        <span className="boot-corner bl" aria-hidden="true" />
        <span className="boot-corner br" aria-hidden="true" />

        <div className="boot-eyebrow">MICROGRAPHIC PHYSICS STUDIO</div>
        <div className="boot-wordmark">
          CHRIST IS ASC<span>ii</span>
        </div>
        <div className="boot-bar-track" aria-hidden="true">
          <div className="boot-bar-sweep" />
        </div>
        <div className="boot-status">{statusText}</div>
      </div>
    </div>
  );
}
