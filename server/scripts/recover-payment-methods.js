import { prisma } from "../src/config/prisma.js";
import { recoverPayMongoPaymentMethod } from "../src/services/paymentService.js";

const args = process.argv.slice(2);
if (args.some(arg => !["--apply", "--dry-run"].includes(arg)) || args.length > 1) {
  throw new Error("Use --dry-run (default) to inspect, or --apply to save verified gateway method details.");
}
const dryRun = !args.includes("--apply");
const counts = { mode: dryRun ? "dry-run" : "apply", inspected: 0, recoverable: 0, updated: 0 };
let cursor;
try {
  do {
    const payments = await prisma.paymentRecord.findMany({
      where: { status: "VERIFIED", paymongoPaymentId: { not: null },
        OR: [{ paymongoPaymentMethodType: null }, { paymongoPaymentMethodType: { in: ["qrph", "dob"] } }],
        ...(cursor ? { id: { gt: cursor } } : {}) },
      select: { id: true }, orderBy: { id: "asc" }, take: 100,
    });
    for (const payment of payments) {
      const result = await recoverPayMongoPaymentMethod(payment.id, { dryRun });
      counts.inspected++;
      if (result.recoverable) counts.recoverable++;
      if (result.updated) counts.updated++;
    }
    cursor = payments.length === 100 ? payments.at(-1).id : null;
  } while (cursor);
  console.log(JSON.stringify(counts));
} catch (error) {
  console.error("Payment method recovery stopped.", { ...counts, status: error.statusCode ?? null,
    reason: error.statusCode === 401 ? "PayMongo authentication failed." : "Review the gateway connection and matching payment evidence before retrying." });
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
