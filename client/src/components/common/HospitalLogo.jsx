import logoArtwork from "../../assets/brand/logo-full.webp";

/* The hospital's complete logo, as supplied.
 *
 * Used where there is room for the wordmark to be legible -- the landing page's
 * About block. In the app chrome, where the mark is 44px tall, BrandMark is
 * used instead: at that size the lettering here is around four pixels and the
 * whole thing reads as a smudge.
 *
 * The artwork carries a lot of white margin, and its wordmark is set in white
 * with a black outline, so it can only sit on a white surface. Both are handled
 * here rather than by editing the file: the crop is CSS, so the original stays
 * untouched, and the white card the logo needs is part of the component.
 *
 * The inset numbers come from the artwork's own ink bounds inside its 1254px
 * square: x 24..1233, y 361..939.
 */
const INK = { x: 24, y: 361, w: 1209, h: 578, canvas: 1254 };

/* `plated` is the default so every existing caller is untouched. The public
 * header needs the same crop with no card around it -- it sits on white already,
 * and a second white plate inside a white bar reads as a box. It is sized by
 * HEIGHT there, so the bare box is inline-flex and the aspect-ratio child runs
 * full height; the width falls out of the ratio. */
export function HospitalLogo({ className = "", plated = true }) {
  return (
    <div
      className={
        plated
          ? `overflow-hidden rounded-2xl bg-white p-5 ring-1 ring-ink/10 ${className}`
          : `inline-flex shrink-0 overflow-hidden ${className}`
      }
    >
      <div
        className={`relative overflow-hidden ${plated ? "" : "h-full"}`}
        style={{ aspectRatio: `${INK.w} / ${INK.h}` }}
      >
        <img
          alt="Balayan Bayview Hospital and Medical Center"
          className="absolute max-w-none"
          src={logoArtwork}
          style={{
            width: `${(INK.canvas / INK.w) * 100}%`,
            left: `${(-INK.x / INK.w) * 100}%`,
            top: `${(-INK.y / INK.h) * 100}%`,
          }}
        />
      </div>
    </div>
  );
}
