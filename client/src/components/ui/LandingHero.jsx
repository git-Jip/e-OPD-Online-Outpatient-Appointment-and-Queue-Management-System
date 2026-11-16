export function LandingHero({ tagline, title, description, images, className = "" }) {
  return (
    <section className={`landing-intro public-header-offset ${className}`}>
      <div className="landing-container landing-hero-layout">
        <div className="landing-hero-copy">
          <p className="landing-portal-label">
            <span aria-hidden="true" />
            {tagline}
          </p>
          <h1>{title}</h1>
          <p className="landing-hero-description">{description}</p>
          <a className="landing-explore" href="#what-you-can-do">
            Explore your patient portal
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 12h15m-6-6 6 6-6 6"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
        </div>

        <div className="landing-hero-collage">
          <span className="landing-collage-shape landing-collage-circle" aria-hidden="true" />
          <span className="landing-collage-shape landing-collage-square" aria-hidden="true" />
          <span className="landing-collage-shape landing-collage-dot" aria-hidden="true" />
          {images.map(({ src, alt, width, height }, index) => (
            <div className="landing-collage-photo" key={src}>
              <img
                src={src}
                alt={alt}
                width={width}
                height={height}
                decoding="async"
                fetchPriority={index === 0 ? "high" : undefined}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
