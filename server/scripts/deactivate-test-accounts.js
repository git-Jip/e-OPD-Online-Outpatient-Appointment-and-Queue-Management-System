/* Integration tests create their own staff, doctors and patients on the
 * @eopd.test domain and delete them again at the end. A run that is stopped
 * partway never reaches its cleanup, so those accounts stay ACTIVE and keep
 * appearing in the app's own pickers -- "Operations Doctor", "Queue Doctor",
 * "Claim Doctor" in the walk-in doctor list, for example.
 *
 * This marks them INACTIVE, which is what every list in the app filters on.
 * Nothing is deleted: their visits, queues and bills stay on record, and an
 * administrator can set an account back to Active from Admin > Users.
 *
 *   node scripts/deactivate-test-accounts.js            # list them only
 *   node scripts/deactivate-test-accounts.js --apply    # mark them inactive
 *   node scripts/deactivate-test-accounts.js --apply --match=queue,claim
 *   node scripts/deactivate-test-accounts.js --apply --all-roles
 */

import { prisma } from "../src/config/prisma.js";

const testEmailDomain = "@eopd.test";
const apply = process.argv.includes("--apply");
const allRoles = process.argv.includes("--all-roles");
/* Without --match every test account in scope is listed; with it, only the
 * ones whose name contains one of the given words. */
const matchTerms = (
  process.argv
    .find((argument) => argument.startsWith("--match="))
    ?.slice("--match=".length) ?? ""
)
  .split(",")
  .map((term) => term.trim().toLowerCase())
  .filter(Boolean);

try {
  const everyAccount = await prisma.user.findMany({
    where: {
      email: { endsWith: testEmailDomain },
      status: "ACTIVE",
      ...(allRoles ? {} : { role: { code: "DOCTOR" } }),
    },
    select: {
      id: true,
      email: true,
      role: { select: { code: true } },
      doctor: { select: { firstName: true, lastName: true } },
    },
    orderBy: { email: "asc" },
  });

  const accounts = everyAccount.filter((account) => {
    if (matchTerms.length === 0) {
      return true;
    }

    const name = account.doctor
      ? `${account.doctor.firstName} ${account.doctor.lastName}`.toLowerCase()
      : "";

    return matchTerms.some((term) => name.includes(term));
  });

  if (accounts.length === 0) {
    console.log(`No active ${testEmailDomain} accounts found.`);
  } else {
    console.log(
      `${accounts.length} active ${testEmailDomain} account(s)${
        allRoles ? "" : " with the doctor role"
      }:`,
    );

    for (const account of accounts) {
      const name = account.doctor
        ? `${account.doctor.firstName} ${account.doctor.lastName}`
        : "(no profile)";
      console.log(`  ${account.role.code.padEnd(18)} ${name.padEnd(28)} ${account.email}`);
    }

    if (!apply) {
      console.log("\nNothing changed. Re-run with --apply to mark them inactive.");
    } else {
      const { count } = await prisma.user.updateMany({
        where: { id: { in: accounts.map((account) => account.id) } },
        data: { status: "INACTIVE" },
      });
      console.log(
        `\n${count} account(s) marked INACTIVE. They no longer appear in the` +
          " doctor pickers, and Admin > Users can set any of them back to Active.",
      );
    }
  }
} finally {
  await prisma.$disconnect();
}
