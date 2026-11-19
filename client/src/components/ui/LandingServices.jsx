import ecg from "../../assets/services/ecg.webp";
import consultation from "../../assets/services/medical-consultation.webp";
import ultrasound from "../../assets/services/obstetrics-gynecology.webp";
import pediatrics from "../../assets/services/pediatrics.webp";
import surgery from "../../assets/services/surgery.webp";

const consultationPhoto = { src: consultation, alt: "A clinician measuring an adult patient's blood pressure" };

/* Services without a licensed photograph yet render as a plain panel of the same
 * size, rather than borrowing an unrelated image. */
const services = [
  { name: "Gastroenterology" },
  { name: "Cardiology", src: ecg, alt: "Hands holding a printed electrocardiogram tracing" },
  { name: "Pulmonology" },
  { name: "Oncology" },
  { name: "Endocrinology" },
  { name: "Nephrology" },
  { name: "Internal Medicine", ...consultationPhoto },
  { name: "Surgery", src: surgery, alt: "Masked surgeons working together in an operating room" },
  { name: "Urology" },
  { name: "General Orthopedics" },
  { name: "Pediatrics", src: pediatrics, alt: "A clinician examining a child with a stethoscope" },
  { name: "Obstetrics-Gynecology", src: ultrasound, alt: "A clinician using an ultrasound probe during a prenatal exam" },
];

function ServicePhotos({ duplicate = false }) {
  return (
    <ul className="landing-service-group" aria-hidden={duplicate || undefined}>
      {services.map(({ name, src, alt }) => (
        <li key={name}>
          <figure className={`landing-service-photo${src ? "" : " landing-service-placeholder"}`}>
            {src ? (
              <img
                src={src}
                alt={duplicate ? "" : alt}
                width="640"
                height="853"
                decoding="async"
                fetchPriority="low"
              />
            ) : null}
            <figcaption>{name}</figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

export function LandingServices() {
  return (
    <section id="services" className="public-anchor-offset landing-section landing-hospital-services">
      <div className="landing-container">
        <div className="landing-section-heading">
          <h2>Our OPD Services</h2>
          <p>Explore the hospital’s outpatient medical specialties.</p>
        </div>
      </div>

      <div className="landing-service-gallery" role="region" aria-label="Hospital outpatient services" tabIndex={0}>
        <div className="landing-service-track">
          <ServicePhotos />
          <ServicePhotos duplicate />
        </div>
      </div>
    </section>
  );
}
