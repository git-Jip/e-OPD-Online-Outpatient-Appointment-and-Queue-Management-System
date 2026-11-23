import cardiology from "../../assets/services/cardiology.jpeg";
import endocrinology from "../../assets/services/endocrinology.jpeg";
import gastroenterology from "../../assets/services/gastroenterology.jpeg";
import generalOrthopedics from "../../assets/services/general-orthopedics.jpg";
import internalMedicine from "../../assets/services/internal-medicine.webp";
import nephrology from "../../assets/services/nephrology.jpeg";
import obstetricsGynecology from "../../assets/services/obstetrics-gynecology.jpg";
import oncology from "../../assets/services/oncology.jpeg";
import pediatrics from "../../assets/services/pediatrics.webp";
import pulmonology from "../../assets/services/pulmonology.jpeg";
import surgery from "../../assets/services/surgery.jpg";
import urology from "../../assets/services/urology.webp";

/* Services without a licensed photograph yet render as a plain panel of the same
 * size, rather than borrowing an unrelated image. */
const services = [
  { name: "Gastroenterology", src: gastroenterology, alt: "A clinician showing an illustration of the digestive tract on a tablet", position: "65% center" },
  { name: "Cardiology", src: cardiology, alt: "A clinician holding an illustration of a heart" },
  { name: "Pulmonology", src: pulmonology, alt: "An illustration of the lungs and airways" },
  { name: "Oncology", src: oncology, alt: "An illustration of a cancer cell", position: "center 80%" },
  { name: "Endocrinology", src: endocrinology, alt: "An illustration highlighting the thyroid gland", fit: "contain" },
  { name: "Nephrology", src: nephrology, alt: "An illustration showing both kidneys" },
  { name: "Internal Medicine", src: internalMedicine, alt: "A clinician with an illustration of the body's internal organs" },
  { name: "Surgery", src: surgery, alt: "Masked surgeons working together in an operating room" },
  { name: "Urology", src: urology, alt: "A clinician with an illustration of the urinary system", position: "65% center" },
  { name: "General Orthopedics", src: generalOrthopedics, alt: "A clinician holding a model of the knee joint" },
  { name: "Pediatrics", src: pediatrics, alt: "A clinician examining a child with a stethoscope", position: "center top" },
  { name: "Obstetrics-Gynecology", src: obstetricsGynecology, alt: "A clinician examining a pregnant patient's abdomen with a stethoscope" },
];

function ServicePhotos({ duplicate = false }) {
  return (
    <ul className="landing-service-group" aria-hidden={duplicate || undefined}>
      {services.map(({ name, src, alt, position, fit }) => (
        <li key={name}>
          <figure className={`landing-service-photo${src ? "" : " landing-service-placeholder"}`}>
            {src ? (
              <img
                src={src}
                alt={duplicate ? "" : alt}
                width="600"
                height="400"
                style={{ objectPosition: position, objectFit: fit }}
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
