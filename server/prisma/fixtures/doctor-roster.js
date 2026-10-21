// Names and specialty groups from the supplied hospital roster.
// All account identifiers, contacts, and licenses below are synthetic.
// Where the roster gives only a start time, the user approved a one-hour
// demo window. Unspecified appointment/secretary hours remain unbookable.
function clinic(dayOfWeek, startTime, endTime) {
  const [hour, minute] = startTime.split(":");
  return {
    dayOfWeek,
    startTime,
    endTime: endTime ?? `${String(Number(hour) + 1).padStart(2, "0")}:${minute}`,
  };
}

const groups = {
  "INTERNAL MEDICINE": [
    ["Advent Genesis", "Araja", [clinic("SATURDAY", "13:00")]],
    ["Katherine Jane", "Barredo", [clinic("THURSDAY", "11:30")]],
    ["Winston", "Esguerra", [clinic("FRIDAY", "15:00", "18:00")]],
    ["Bernadette", "Magnaye", [clinic("TUESDAY", "10:00"), clinic("THURSDAY", "10:00"), clinic("SATURDAY", "10:00")]],
    ["Ma. Belen", "Pilit", [clinic("THURSDAY", "14:00")]],
    ["Edgardo", "Salazar", [clinic("MONDAY", "12:00"), clinic("TUESDAY", "12:00"), clinic("WEDNESDAY", "12:00"), clinic("THURSDAY", "12:00"), clinic("FRIDAY", "12:00")]],
    ["Janelle", "Saldaña", [clinic("TUESDAY", "09:00"), clinic("WEDNESDAY", "13:00"), clinic("SATURDAY", "10:00")]],
    ["Lauren", "Valera", [clinic("MONDAY", "09:00"), clinic("WEDNESDAY", "09:00"), clinic("FRIDAY", "09:00")]],
  ],
  SURGEON: [
    ["John Emmanuel", "Custodio", [], "By appointment; clinic hours must be arranged before online booking."],
    ["Valerian", "Rodriguez", [clinic("TUESDAY", "09:00"), clinic("FRIDAY", "13:00")]],
    // The roster's Friday "2:00" is treated as 2 PM for the demo clinic.
    ["Emanuel", "Saldaña", [clinic("FRIDAY", "14:00")]],
    ["Earl Andrei", "Tapales", [clinic("WEDNESDAY", "11:00"), clinic("FRIDAY", "11:00")]],
    ["Jose Jesse", "Villanueva", [], "By appointment; clinic hours must be arranged before online booking."],
  ],
  "OB-GYNECOLOGIST": [
    ["Buenaventura", "Magboo", [clinic("MONDAY", "10:00"), clinic("FRIDAY", "10:00")]],
    ["Maria Sirikit", "Macatangay", [clinic("WEDNESDAY", "13:00"), clinic("SATURDAY", "10:00")]],
    ["Merinel", "Rodriguez", [clinic("WEDNESDAY", "09:00"), clinic("SATURDAY", "09:00")]],
    ["Roberto", "Saunar", [clinic("MONDAY", "10:00"), clinic("WEDNESDAY", "10:00"), clinic("THURSDAY", "09:00")]],
    ["Breshel Bea", "Sarabia", [], "Tuesday: contact the secretary for clinic hours."],
    ["Ivy", "Turno", [], "Saturday: by schedule; clinic hours must be arranged before online booking."],
  ],
  PEDIATRICIAN: [
    ["Rowena", "De Padua", [clinic("MONDAY", "10:00"), clinic("WEDNESDAY", "10:00")]],
    ["Arlene", "Endaya", [clinic("MONDAY", "12:00", "13:00"), clinic("TUESDAY", "12:00", "13:00"), clinic("WEDNESDAY", "12:00", "13:00"), clinic("FRIDAY", "12:00", "13:00")]],
    ["Rosalinda", "Manalo", [clinic("MONDAY", "10:00"), clinic("TUESDAY", "10:00"), clinic("WEDNESDAY", "13:00"), clinic("FRIDAY", "10:00")]],
    ["Lorna", "Magistrado", [clinic("MONDAY", "15:00")]],
    ["Michael", "Valera", [clinic("MONDAY", "09:00"), clinic("WEDNESDAY", "09:00"), clinic("FRIDAY", "09:00")]],
  ],
  ENT: [["Carlos", "Hernandez", [clinic("WEDNESDAY", "13:00")]]],
};

export const doctorRoster = Object.entries(groups).flatMap(([specialization, names]) =>
  names.map(([firstName, lastName, schedules, scheduleNote = ""]) => ({
    firstName, lastName, specialization, schedules, scheduleNote,
  })),
).map((doctor, index) => ({
  ...doctor,
  email: `${doctor.firstName}.${doctor.lastName}`.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".")
    + "@roster.demo.eopd.test",
  contactNumber: `0000000${String(index + 1).padStart(4, "0")}`,
  licenseNumber: `DEMO-ROSTER-MD-${String(index + 1).padStart(3, "0")}`,
}));
