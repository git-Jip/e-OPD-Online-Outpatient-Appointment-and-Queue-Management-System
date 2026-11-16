import laboratory from "../../assets/services/clinical-laboratory.webp";
import microscopy from "../../assets/services/clinical-microscopy.webp";
import ecg from "../../assets/services/ecg.webp";
import consultation from "../../assets/services/medical-consultation.webp";
import ultrasound from "../../assets/services/obstetrics-gynecology.webp";
import pediatrics from "../../assets/services/pediatrics.webp";
import surgery from "../../assets/services/surgery.webp";
import xRay from "../../assets/services/x-ray.webp";

const labPhoto = { src: laboratory, alt: "Yellow-capped blood sample tubes in a laboratory rack" };
const consultationPhoto = { src: consultation, alt: "A clinician measuring an adult patient's blood pressure" };

const services = [
  { name: "Clinical Chemistry", ...labPhoto },
  { name: "Clinical Microscopy", src: microscopy, alt: "A scientist examining a sample with a microscope" },
  { name: "ECG", src: ecg, alt: "Hands holding a printed electrocardiogram tracing" },
  { name: "General Medicine", ...consultationPhoto },
  { name: "Hematology Tests", ...labPhoto },
  { name: "Internal Medicine", ...consultationPhoto },
  { name: "Obstetrics and Gynecology", src: ultrasound, alt: "A clinician using an ultrasound probe during a prenatal exam" },
  { name: "Pediatrics", src: pediatrics, alt: "A clinician examining a child with a stethoscope" },
  { name: "Surgery", src: surgery, alt: "Masked surgeons working together in an operating room" },
  { name: "X-ray", src: xRay, alt: "A technician adjusting an overhead X-ray machine" },
];

function ServicePhotos({ duplicate = false }) {
  return (
    <ul className="landing-service-group" aria-hidden={duplicate || undefined}>
      {services.map(({ name, src, alt }) => (
        <li key={name}>
          <figure className="landing-service-photo">
            <img
              src={src}
              alt={duplicate ? "" : alt}
              width="640"
              height="853"
              decoding="async"
              fetchPriority="low"
            />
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
          <h2>Services</h2>
          <p>Explore the hospital’s medical, laboratory, and diagnostic services.</p>
        </div>
      </div>

      <div className="landing-service-gallery" role="region" aria-label="Hospital service photographs" tabIndex={0}>
        <div className="landing-service-track">
          <ServicePhotos />
          <ServicePhotos duplicate />
        </div>
      </div>
    </section>
  );
}
