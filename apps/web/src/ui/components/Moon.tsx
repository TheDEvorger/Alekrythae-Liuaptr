import type { CSSProperties } from 'react';
import moonSmall from '../assets/bluemoon-320.webp';
import moonLarge from '../assets/bluemoon-960.webp';

/**
 * The "Mavi Ay" (blue moon) emblem: the project's blue-moon artwork with a soft cyan halo and,
 * optionally, twinkling sparkles around it. The images are bundled by Vite (same origin, so the
 * CSP's img-src 'self' covers them); the browser picks the 320 px or 960 px file for the size
 * and pixel density. Animations live in app.css and are disabled by prefers-reduced-motion.
 */
export function Moon({
  size = 120,
  sparkles = false,
  className = '',
  sizes,
}: {
  /** Rendered size in CSS pixels (the moon disk fills ~90% of it). */
  size?: number;
  sparkles?: boolean;
  className?: string;
  /** `sizes` hint for responsive layouts whose CSS overrides `size`. */
  sizes?: string;
}) {
  const style = { '--moon-size': `${size}px` } as CSSProperties;
  return (
    <span className={`moon ${className}`} style={style} aria-hidden="true">
      <img
        className="moon__img"
        src={moonSmall}
        srcSet={`${moonSmall} 320w, ${moonLarge} 960w`}
        sizes={sizes ?? `${size}px`}
        width={size}
        height={size}
        alt=""
        decoding="async"
        draggable={false}
      />
      {sparkles && (
        <svg className="moon__sparkles" viewBox="0 0 200 200" focusable="false">
          <g fill="#e2fbff">
            <path className="moon__spark" d="M30 40l2.4 6.6L39 49l-6.6 2.4L30 58l-2.4-6.6L21 49l6.6-2.4z" />
            <path
              className="moon__spark moon__spark--2"
              d="M170 30l1.8 4.9 4.9 1.8-4.9 1.8L170 43.4l-1.8-4.9-4.9-1.8 4.9-1.8z"
            />
            <path
              className="moon__spark moon__spark--3"
              d="M168 158l2.2 6 6 2.2-6 2.2-2.2 6-2.2-6-6-2.2 6-2.2z"
            />
            <circle className="moon__spark moon__spark--2" cx="34" cy="160" r="1.8" />
            <circle className="moon__spark moon__spark--3" cx="190" cy="104" r="1.4" />
          </g>
        </svg>
      )}
    </span>
  );
}

/** Large decorative moon rising in the top-right corner of the sky (non-lesson pages). */
export function SkyMoon() {
  return (
    <div className="sky-moon" aria-hidden="true">
      <Moon size={340} sizes="(max-width: 600px) 170px, 340px" sparkles />
    </div>
  );
}
