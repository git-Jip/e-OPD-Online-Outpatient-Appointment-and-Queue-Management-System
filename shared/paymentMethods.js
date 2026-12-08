const gatewayLabels = {
  gcash: "GCash",
  paymaya: "Maya",
  maya: "Maya",
  grab_pay: "GrabPay",
  shopee_pay: "ShopeePay",
  card: "Card",
  qrph: "QR Ph",
  dob: "Online banking",
  brankas: "Online banking",
  billease: "BillEase",
};

// PayMongo payment.source.provider.bank_institution_code identifies the QR
// payer's institution. These BICs come from its published bank list.
const qrInstitutions = {
  gxchphm2xxx: "GCash",
  paphphm1xxx: "Maya",
  bopiphmmxxx: "BPI",
  bnorphmmxxx: "BDO",
  gotyphm2xxx: "GoTyme",
  mbtcphmmxxx: "Metrobank",
  tlbpphmmxxx: "LandBank",
};

export function normalizedGatewayMethod(value) {
  if (typeof value !== "string") return null;
  const method = value.trim().toLowerCase();
  return /^[a-z0-9_]{1,50}$/.test(method) ? method : null;
}

export function gatewayMethodDetail(source) {
  const type = normalizedGatewayMethod(source?.type);
  if (type === "qrph") {
    const code = normalizedGatewayMethod(source.provider?.bank_institution_code);
    return code && code.length <= 35 ? `qrph_${code}` : type;
  }
  if (type === "dob") {
    const bank = normalizedGatewayMethod(source.provider);
    return bank && bank.length <= 35 ? `dob_${bank}` : type;
  }
  return type;
}

export function paymentMethodLabel(payment) {
  const method = normalizedGatewayMethod(payment.paymongoPaymentMethodType);
  const specific = Object.hasOwn(gatewayLabels, method) ? gatewayLabels[method] : null;
  if (specific) return specific;
  if (method?.startsWith("qrph_")) {
    const code = method.slice(5);
    return Object.hasOwn(qrInstitutions, code) ? `${qrInstitutions[code]} (QR Ph)` : "QR Ph";
  }
  if (method?.startsWith("dob_")) {
    const banks = { ubp: "UnionBank", bpi: "BPI" };
    const code = method.slice(4);
    const bank = Object.hasOwn(banks, code) ? banks[code] : null;
    return bank ? `${bank} online banking` : "Online banking";
  }
  if (method) return "Online payment";
  if (payment.paymentProvider === "PayMongo QR Ph" && payment.paymongoPaymentId) return "QR Ph";
  const legacyLabels = {
    CASH: "Cash",
    CARD: "Card",
    E_WALLET: "E-wallet (not recorded)",
    ONLINE: "Online payment (not recorded)",
    FULL_DISCOUNT: "Full discount",
  };
  return Object.hasOwn(legacyLabels, payment.method) ? legacyLabels[payment.method] : "Not recorded";
}
