import { useCallback, useEffect, useState } from "react";
import {
  canInstallOnIos,
  dismissInstallHint,
  iosBrowser,
  isIpad,
  isStandalone,
  promptInstall,
  shareBehindMore,
  shouldShowInstallHint,
  shouldOfferAndroidInstall,
  useInstallAvailable,
} from "../lib/pwa";

/* Drawings of Safari's own buttons, so the person looks for the same shape. */

function ShareGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      className="glyph"
    >
      <path
        d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 17.5 10H16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MoreGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      className="glyph"
    >
      <circle cx="5.5" cy="12" r="1.8" fill="currentColor" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

function AddGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      className="glyph"
    >
      <rect
        x="3.5"
        y="3.5"
        width="17"
        height="17"
        rx="4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M12 8v8M8 12h8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** One of Safari's buttons as a small key: icon plus its name. */
function Key({
  icon,
  label,
  iconOnly = false,
}: {
  icon: JSX.Element;
  label: string;
  iconOnly?: boolean;
}) {
  return (
    <span
      className={iconOnly ? "ios-key icon-only" : "ios-key"}
      role={iconOnly ? "img" : undefined}
      aria-label={iconOnly ? label : undefined}
    >
      {icon}
      {!iconOnly && <span>{label}</span>}
    </span>
  );
}

/** The two steps in Safari, drawn with the same icons Safari shows. */
export function InstallSteps() {
  const behindMore = shareBehindMore();
  return (
    <ol className="install-steps">
      <li>
        <span className="step-n" aria-hidden="true">
          1
        </span>
        <span>
          {behindMore ? (
            <>
              Toca <Key icon={<MoreGlyph />} label="Más (···)" iconOnly /> en la
              barra de Safari y luego{" "}
              <Key icon={<ShareGlyph />} label="Compartir" />.
            </>
          ) : (
            <>
              Toca <Key icon={<ShareGlyph />} label="Compartir" /> en la barra
              de Safari.
            </>
          )}
        </span>
      </li>
      <li>
        <span className="step-n" aria-hidden="true">
          2
        </span>
        <span>
          Toca <Key icon={<AddGlyph />} label="Añadir a pantalla de inicio" /> y
          después <strong>Añadir</strong>.
          <span className="muted small install-tip">
            Si no lo ves, desliza la lista hacia arriba o toca <em>Ver más</em>.
            {behindMore && (
              <>
                {" "}
                Deja activado <em>Abrir como app web</em>.
              </>
            )}
          </span>
        </span>
      </li>
    </ol>
  );
}

/** iPhone in Chrome, Firefox, Instagram…: first open CatTrainer in Safari. */
function OpenInSafari() {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const url = window.location.origin + "/";
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }
  const inApp = iosBrowser() === "in-app";
  return (
    <>
      <p>
        Para ponerla en tu pantalla de inicio, abre CatTrainer en{" "}
        <strong>Safari</strong>.
        {inApp && (
          <>
            {" "}
            Toca <Key icon={<MoreGlyph />} label="Más (···)" iconOnly /> o el
            icono de la brújula y elige <em>Abrir en Safari</em>.
          </>
        )}
      </p>
      {!inApp && (
        <p className="muted small">
          Copia el enlace, abre Safari y pégalo en la barra de direcciones.
        </p>
      )}
      <p className="row">
        <button type="button" className="small" onClick={copy}>
          {copied === "yes" ? "Enlace copiado ✓" : "Copiar enlace"}
        </button>
      </p>
      {copied === "failed" && (
        <p className="small">
          Copia este enlace: <span className="install-url">{url}</span>
        </p>
      )}
    </>
  );
}

/** Bouncing arrow at the screen edge, pointing at where Safari keeps the button. */
function PointerArrow() {
  const ipad = isIpad();
  const where = ipad
    ? "top-right"
    : shareBehindMore()
      ? "bottom-right"
      : "bottom-center";
  return (
    <div
      className={`install-arrow ${where}`}
      aria-hidden="true"
      data-testid="install-arrow"
    >
      <svg viewBox="0 0 24 24" width="40" height="40">
        <path
          d="M12 3v16M5 12l7 7 7-7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/**
 * First visit in a phone browser: a sheet at the bottom of the screen.
 *  - iPhone/iPad in Safari: the two steps drawn, with an arrow at Safari's button
 *    (Apple lets no web install itself, so we guide).
 *  - iPhone in another browser: open it in Safari.
 *  - Android: a real «Instalar» button (the browser's own window).
 * «Ahora no» hides it for good; Ajustes keeps the guide. Never shown once
 * installed or inside the Android app.
 */
export default function InstallHint() {
  const [iosOpen, setIosOpen] = useState(shouldShowInstallHint);
  const [closed, setClosed] = useState(false);
  const androidReady = useInstallAvailable();
  // androidReady re-renders the sheet when the browser offers the install.
  const androidOpen =
    !closed && !iosOpen && androidReady && shouldOfferAndroidInstall();

  const close = useCallback(() => {
    dismissInstallHint();
    setIosOpen(false);
    setClosed(true);
  }, []);

  useEffect(() => {
    if (!iosOpen && !androidOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [iosOpen, androidOpen, close]);

  if (iosOpen) {
    const safari = iosBrowser() === "safari";
    return (
      <>
        <section
          className="card install-sheet"
          role="dialog"
          aria-labelledby="install-title"
        >
          <h2 id="install-title">
            Instala CatTrainer en tu {isIpad() ? "iPad" : "iPhone"}
          </h2>
          <p className="muted small">
            Se abre como una app, a pantalla completa, y te puede avisar.
          </p>
          {safari ? <InstallSteps /> : <OpenInSafari />}
          <p className="row install-actions">
            <button type="button" className="ghost small" onClick={close}>
              Ahora no
            </button>
            <span className="muted small">También está en Ajustes.</span>
          </p>
        </section>
        {safari && <PointerArrow />}
      </>
    );
  }

  if (androidOpen) {
    return (
      <section
        className="card install-sheet"
        role="dialog"
        aria-labelledby="install-title"
      >
        <h2 id="install-title">Instala CatTrainer</h2>
        <p className="muted small">
          Un icono en tu móvil: se abre como una app, a pantalla completa, y te
          puede avisar.
        </p>
        <p className="row install-actions">
          <button
            type="button"
            onClick={async () => {
              const r = await promptInstall();
              if (r === "accepted") close();
            }}
          >
            Instalar
          </button>
          <button type="button" className="ghost small" onClick={close}>
            Ahora no
          </button>
        </p>
      </section>
    );
  }
  return null;
}

/**
 * Ajustes: always there while CatTrainer is not installed. iPhone: the drawn
 * steps (or «abre en Safari»). Android and computers with Chrome/Edge: one
 * «Instalar» button.
 */
export function InstallCard() {
  const available = useInstallAvailable();
  if (canInstallOnIos()) {
    return (
      <section className="card" aria-label="Pantalla de inicio">
        <h2>Añadir a la pantalla de inicio</h2>
        <p className="muted small">
          CatTrainer se abrirá como una app, a pantalla completa, y podrá
          avisarte.
        </p>
        {iosBrowser() === "safari" ? <InstallSteps /> : <OpenInSafari />}
      </section>
    );
  }
  if (!available || isStandalone()) return null;
  return (
    <section className="card" aria-label="Instalar CatTrainer">
      <h2>Instalar CatTrainer</h2>
      <p className="muted small">
        Pon un icono en este dispositivo: se abrirá como una app, a pantalla
        completa.
      </p>
      <button type="button" onClick={() => void promptInstall()}>
        Instalar
      </button>
    </section>
  );
}
