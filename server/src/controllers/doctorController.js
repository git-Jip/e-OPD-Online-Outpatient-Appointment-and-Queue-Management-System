import {
  availabilityQuerySchema,
  idParamSchema,
  monthlyAvailabilityQuerySchema,
} from "../common/validators/patientSchemas.js";
import {
  getDoctorAvailability,
  getDoctorMonthlyAvailability,
  listAvailableDoctors,
} from "../services/doctorService.js";

export async function getDoctors(_req, res) {
  const doctors = await listAvailableDoctors();
  res.json({ doctors });
}

export async function getAvailability(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const { date } = availabilityQuerySchema.parse(req.query);
  const availability = await getDoctorAvailability(id, date);
  res.json(availability);
}

export async function getMonthlyAvailability(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const { month } = monthlyAvailabilityQuerySchema.parse(req.query);
  const availability = await getDoctorMonthlyAvailability(id, month);
  res.json(availability);
}
