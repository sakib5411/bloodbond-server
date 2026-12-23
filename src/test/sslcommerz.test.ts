import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { AddressInfo } from "node:net";
import { MongoMemoryServer } from "mongodb-memory-server";

// ── Boot the API against an in-memory MongoDB with a mocked SSLCommerz ──
const mongod = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongod.getUri();
process.env.DB_NAME = "bloodbond_ssl_test";
process.env.BETTER_AUTH_SECRET = "sslcommerz-test-secret-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost:5201";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.NODE_ENV = "test";
process.env.PORT = "5201";
process.env.SSLCOMMERZ_STORE_ID = "teststore";
process.env.SSLCOMMERZ_STORE_PASSWORD = "testpass";
process.env.SSLCOMMERZ_SANDBOX = "true";

let currentTranId = "";
// The mock gateway can be made to answer INVALID so we can prove the server
// never credits a fund without a genuine validation response.
let validationStatus = "VALID";
let validationAmount = "1000.00";
let validationTranId = "";

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : (input as URL).toString();
  if (url.includes("/gwprocess/v4/api.php")) {
    return new Response(
      JSON.stringify({
        status: "SUCCESS",
        sessionkey: "ssl-session-1",
        GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/ssl-session-1",
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }
  if (url.includes("/validator/api/validationserverAPI.php")) {
    return new Response(
      JSON.stringify({
        status: validationStatus,
        amount: validationAmount,
        currency: "BDT",
        store_id: "teststore",
        tran_id: validationTranId || currentTranId,
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }
  return realFetch(input, init);
};

const { createApp } = await import("../app.js");
const { closeDatabase } = await import("../config/db.js");

const app = createApp();
const server = app.listen(5201);
const { port } = server.address() as AddressInfo;
const base = `http://127.0.0.1:${port}`;

after(async () => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDatabase();
  await mongod.stop();
});

async function call(
  path: string,
  options: { method?: string; token?: string; cookie?: string; body?: unknown } = {}
): Promise<{ status: number; body: Record<string, any>; headers: Headers }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body) headers["content-type"] = "application/json";
  const response = await realFetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: "manual",
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, any>;
  return { status: response.status, body, headers: response.headers };
}

async function formCall(
  path: string,
  fields: Record<string, string>
): Promise<{ status: number; location: string | null; body: Record<string, any> }> {
  const response = await realFetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
    redirect: "manual",
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, any>;
  return { status: response.status, location: response.headers.get("location"), body };
}

async function startCheckout(amount = 1000): Promise<string> {
  const result = await call("/api/funds/checkout", {
    method: "POST",
    token,
    body: { amount, gateway: "sslcommerz" },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  currentTranId = result.body.data.tranId as string;
  return currentTranId;
}

async function fundCount(tranId: string): Promise<number> {
  const ledger = await call("/api/funds", { token });
  assert.equal(ledger.status, 200);
  return ledger.body.data.filter((item: any) => item.sslTranId === tranId).length;
}

let token = "";

test("register a donor for payment tests", async () => {
  const result = await call("/api/auth/sign-up/email", {
    method: "POST",
    body: {
      name: "SSL Donor",
      email: "ssl-donor@bloodbond.test",
      password: "secret123",
      bloodGroup: "O+",
      district: "Dhaka",
      upazila: "Uttara",
    },
  });
  assert.equal(result.status, 200);
  const cookie = result.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
  const issued = await call("/api/auth/token", { cookie });
  token = issued.body.token as string;
  assert.ok(token);
});

test("checkout starts an SSLCommerz transaction and returns the gateway URL", async () => {
  const result = await call("/api/funds/checkout", {
    method: "POST",
    token,
    body: { amount: 1000, gateway: "sslcommerz" },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.data.gateway, "sslcommerz");
  assert.match(result.body.data.url, /^https:\/\/sandbox\.sslcommerz\.com\//);
  assert.ok(result.body.data.tranId, "a transaction id must be returned");
  currentTranId = result.body.data.tranId as string;
});

test("SSLCommerz IPN records a validated fund in the ledger", async () => {
  const ipn = await formCall("/api/funds/ssl/ipn", {
    tran_id: currentTranId,
    status: "VALID",
    val_id: "val-ssl-1",
    amount: "1000.00",
    bank_tran_id: "bank-ssl-1",
  });
  assert.equal(ipn.status, 200);

  assert.equal(await fundCount(currentTranId), 1);
  const ledger = await call("/api/funds", { token });
  const fund = ledger.body.data.find((item: any) => item.sslTranId === currentTranId);
  assert.equal(fund.amount, 1000);
  assert.equal(fund.gateway, "sslcommerz");
  assert.equal(fund.transactionId, "val-ssl-1");
  assert.equal(fund.paymentStatus, "paid");
  assert.equal(ledger.body.meta.totalAmount, 1000, "total comes from the server, not the page");
});

test("success redirect sends the browser back to the client success page", async () => {
  const redirect = await formCall("/api/funds/ssl/success", {
    tran_id: currentTranId,
    val_id: "val-ssl-1",
  });
  assert.equal(redirect.status, 302);
  assert.ok(redirect.location?.startsWith("http://localhost:3000/payment/success?tran_id="));
});

test("success page can confirm an SSLCommerz payment", async () => {
  const confirm = await call(
    `/api/funds/ssl/confirm?tran_id=${encodeURIComponent(currentTranId)}&val_id=val-ssl-1`,
    { token }
  );
  assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
  assert.equal(confirm.body.data.amount, 1000);
  assert.equal(confirm.body.data.gateway, "sslcommerz");
});

test("a second IPN is idempotent and does not duplicate the fund", async () => {
  await formCall("/api/funds/ssl/ipn", {
    tran_id: currentTranId,
    status: "VALID",
    val_id: "val-ssl-1",
  });
  assert.equal(await fundCount(currentTranId), 1);
});

test("an INVALID validation response never credits a fund", async () => {
  const tranId = await startCheckout();
  validationStatus = "FAILED";
  try {
    const ipn = await formCall("/api/funds/ssl/ipn", {
      tran_id: tranId,
      status: "VALID",
      val_id: "val-forged-1",
    });
    assert.equal(ipn.status, 200, "IPN is always acknowledged");
    assert.equal(await fundCount(tranId), 0, "no fund without gateway validation");
  } finally {
    validationStatus = "VALID";
  }
});

test("a gateway amount that differs from the session is rejected", async () => {
  const tranId = await startCheckout();
  validationAmount = "1.00";
  try {
    await formCall("/api/funds/ssl/ipn", {
      tran_id: tranId,
      status: "VALID",
      val_id: "val-wrong-amount",
    });
    assert.equal(await fundCount(tranId), 0);
  } finally {
    validationAmount = "1000.00";
  }
});

test("a validation for a different transaction is rejected", async () => {
  const tranId = await startCheckout();
  validationTranId = "another-transaction";
  try {
    await formCall("/api/funds/ssl/ipn", {
      tran_id: tranId,
      status: "VALID",
      val_id: "val-wrong-tran",
    });
    assert.equal(await fundCount(tranId), 0);
  } finally {
    validationTranId = "";
  }
});

test("failed and canceled IPNs do not create funds", async () => {
  for (const status of ["FAILED", "CANCELLED"]) {
    const tranId = await startCheckout();
    const ipn = await formCall("/api/funds/ssl/ipn", { tran_id: tranId, status });
    assert.equal(ipn.status, 200);
    assert.equal(await fundCount(tranId), 0);
    const confirm = await call(`/api/funds/ssl/confirm?tran_id=${tranId}`, { token });
    assert.equal(confirm.status, 400);
  }
});

test("confirm cannot credit a pending payment without a validation reference", async () => {
  const tranId = await startCheckout();
  const confirm = await call(`/api/funds/ssl/confirm?tran_id=${tranId}`, { token });
  assert.equal(confirm.status, 400);
  assert.equal(await fundCount(tranId), 0);
});

test("a payment cannot be confirmed by another user", async () => {
  const tranId = await startCheckout();
  const other = await call("/api/auth/sign-up/email", {
    method: "POST",
    body: {
      name: "Other User",
      email: "other@bloodbond.test",
      password: "secret123",
      bloodGroup: "A+",
      district: "Dhaka",
      upazila: "Uttara",
    },
  });
  const cookie = other.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
  const issued = await call("/api/auth/token", { cookie });
  const confirm = await call(
    `/api/funds/ssl/confirm?tran_id=${tranId}&val_id=val-ssl-1`,
    { token: issued.body.token as string }
  );
  assert.equal(confirm.status, 403);
  assert.equal(await fundCount(tranId), 0);
});
