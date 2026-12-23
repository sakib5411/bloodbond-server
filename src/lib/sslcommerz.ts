import { env } from "../config/env.js";
import { HttpError } from "../middleware/error.js";

const SSL_HOSTS = {
  sandbox: "https://sandbox.sslcommerz.com",
  live: "https://securepay.sslcommerz.com",
} as const;

export function sslBaseUrl(): string {
  return env.sslcommerzSandbox ? SSL_HOSTS.sandbox : SSL_HOSTS.live;
}

/** Fails fast with a readable 503 when the gateway credentials are missing. */
export function requireSslConfig(): { store_id: string; store_passwd: string } {
  if (!env.sslcommerzStoreId || !env.sslcommerzStorePassword) {
    throw new HttpError(503, "SSLCommerz is not configured. Add SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD to the server.");
  }
  return { store_id: env.sslcommerzStoreId, store_passwd: env.sslcommerzStorePassword };
}

/** Short, unique merchant transaction id (max 30 chars for SSLCommerz). */
export function createSslTranId(): string {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `BB${Date.now().toString().slice(-10)}${random}`;
}

export interface SslInitInput {
  tranId: string;
  amount: number;
  userName: string;
  userEmail: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
}

export interface SslInitResult {
  tranId: string;
  sessionKey: string;
  gatewayUrl: string;
}

/** Starts a Checkout transaction and returns the hosted payment page URL. */
export async function initSslPayment(input: SslInitInput): Promise<SslInitResult> {
  const { store_id, store_passwd } = requireSslConfig();
  const form = new URLSearchParams({
    store_id,
    store_passwd,
    total_amount: input.amount.toFixed(2),
    currency: "BDT",
    tran_id: input.tranId,
    success_url: input.successUrl,
    fail_url: input.failUrl,
    cancel_url: input.cancelUrl,
    ipn_url: input.ipnUrl,
    cus_name: input.userName,
    cus_email: input.userEmail,
    cus_add1: "Dhaka",
    cus_city: "Dhaka",
    cus_state: "Dhaka",
    cus_postcode: "1000",
    cus_country: "Bangladesh",
    cus_phone: "01700000000",
    shipping_method: "NO",
    product_name: "BloodBond Community Fund",
    product_category: "Donation",
    product_profile: "general",
  });

  let payload: { status?: string; sessionkey?: string; GatewayPageURL?: string; failedreason?: string };
  try {
    const response = await fetch(`${sslBaseUrl()}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    payload = (await response.json().catch(() => ({}))) as typeof payload;
    if (!response.ok) throw new Error("gateway error");
  } catch {
    throw new HttpError(502, "The payment gateway is unavailable right now. Please try again shortly.");
  }

  if (payload.status !== "SUCCESS" || !payload.GatewayPageURL) {
    throw new HttpError(502, payload.failedreason ?? "SSLCommerz could not start this payment.");
  }
  return {
    tranId: input.tranId,
    sessionKey: payload.sessionkey ?? "",
    gatewayUrl: payload.GatewayPageURL,
  };
}

export interface SslValidation {
  status: string;
  amount: number;
  currency: string;
  storeId: string;
  tranId: string;
}

/** Confirms an IPN with SSLCommerz before crediting a fund. Null on gateway failure. */
export async function validateSslTransaction(valId: string): Promise<SslValidation | null> {
  const { store_id, store_passwd } = requireSslConfig();
  const query = new URLSearchParams({
    val_id: valId,
    store_id,
    store_passwd,
    v: "1",
    format: "json",
  });
  try {
    const response = await fetch(
      `${sslBaseUrl()}/validator/api/validationserverAPI.php?${query.toString()}`
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      status?: string;
      amount?: string | number;
      currency?: string;
      store_id?: string;
      tran_id?: string;
    };
    return {
      status: String(data.status ?? "").toUpperCase(),
      amount: Number(data.amount ?? 0),
      currency: String(data.currency ?? "").toUpperCase(),
      storeId: String(data.store_id ?? ""),
      tranId: String(data.tran_id ?? ""),
    };
  } catch {
    return null;
  }
}
