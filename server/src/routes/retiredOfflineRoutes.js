import { Router } from "express";

export const retiredOfflineRouter = Router();

// Keep an explicit terminal response for older installed clients. This handler
// neither reads nor deletes retained grants, captures, diagnoses or cash evidence.
retiredOfflineRouter.use((_req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(410).json({
    message: "Operational offline mode has been removed. Reconnect and update e-OPD before continuing.",
    details: { code: "OFFLINE_MODE_RETIRED", retainedWorkPreserved: true },
  });
});
