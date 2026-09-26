/* A payment needs secretary or staff review when the patient has submitted an
 * online reference that nobody has verified yet, or when a charge exists but
 * has never been posted.
 *
 * Shared so the dashboard tile and the payments worklist cannot drift: a tile
 * that disagrees with the page it links to is worse than no tile.
 */
export function isPaymentForReview(payment) {
  return (
    payment.status === "PENDING_VERIFICATION" ||
    (payment.status === "UNPAID" && !payment.isPosted)
  );
}
