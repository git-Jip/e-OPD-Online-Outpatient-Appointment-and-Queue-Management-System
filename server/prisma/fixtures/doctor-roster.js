// Names and specialty groups from the supplied hospital roster.
// All account identifiers, contacts, and licenses below are synthetic.
const groups = {
  "INTERNAL MEDICINE": [
    ["Advent Genesis", "Araja"],
    ["Katherine Jane", "Barredo"],
    ["Winston", "Esguerra"],
    ["Bernadette", "Magnaye"],
    ["Ma. Belen", "Pilit"],
    ["Edgardo", "Salazar"],
    ["Janelle", "Saldaña"],
    ["Lauren", "Valera"],
  ],
  SURGEON: [
    ["John Emmanuel", "Custodio"],
    ["Valerian", "Rodriguez"],
    ["Emanuel", "Saldaña"],
    ["Earl Andrei", "Tapales"],
    ["Jose Jesse", "Villanueva"],
  ],
  "OB-GYNECOLOGIST": [
    ["Buenaventura", "Magboo"],
    ["Maria Sirikit", "Macatangay"],
    ["Merinel", "Rodriguez"],
    ["Roberto", "Saunar"],
    ["Breshel Bea", "Sarabia"],
    ["Ivy", "Turno"],
  ],
  PEDIATRICIAN: [
    ["Rowena", "De Padua"],
    ["Arlene", "Endaya"],
    ["Rosalinda", "Manalo"],
    ["Lorna", "Magistrado"],
    ["Michael", "Valera"],
  ],
  ENT: [["Carlos", "Hernandez"]],
};

export const doctorRoster = Object.entries(groups).flatMap(([specialization, names]) =>
  names.map(([firstName, lastName]) => ({ firstName, lastName, specialization })),
).map((doctor, index) => ({
  ...doctor,
  email: `${doctor.firstName}.${doctor.lastName}`.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".")
    + "@roster.demo.eopd.test",
  contactNumber: `0000000${String(index + 1).padStart(4, "0")}`,
  licenseNumber: `DEMO-ROSTER-MD-${String(index + 1).padStart(3, "0")}`,
}));
