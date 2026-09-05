import { processPayMongoWebhook } from "../services/paymentService.js";

export async function receivePayMongoWebhook(req, res) {
  const result = await processPayMongoWebhook(
    req.body,
    req.get("Paymongo-Signature"),
  );
  res.json({ received: true, ...result });
}
