import { iconSvg } from '../brand/logo';
import { APP_NAME } from '../legal/holder';

const SRC = `data:image/svg+xml,${encodeURIComponent(iconSvg())}`;

/** The app icon; decorative unless it stands alone. */
export function LogoIcon({ size = 40 }: { size?: number }) {
  return <img className="logo-icon" src={SRC} width={size} height={size} alt="" />;
}

/** Icon and name, as on the sign-in page and at the top of the menu. */
export function Wordmark({ size = 40 }: { size?: number }) {
  const cut = APP_NAME.indexOf('Trainer');
  return (
    <span className="wordmark">
      <LogoIcon size={size} />
      {cut > 0 ? (
        <span>
          {APP_NAME.slice(0, cut)}
          <span className="wordmark-accent">{APP_NAME.slice(cut)}</span>
        </span>
      ) : (
        <span>{APP_NAME}</span>
      )}
    </span>
  );
}
