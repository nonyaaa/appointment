const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

let accessToken = null;
let csrfToken = null;

export function setSession(tokens) {
  if (tokens?.accessToken) accessToken = tokens.accessToken;
  if (tokens?.csrfToken) csrfToken = tokens.csrfToken;
}

export function clearSession() {
  accessToken = null;
  csrfToken = null;
}

export function getSession() {
  return { accessToken, csrfToken };
}

async function parseResponse(res) {
  const data = await res.json().catch(() => ({}));
  return data;
}

async function refreshSession() {
  if (!csrfToken) return false;
  try {
    const res = await fetch(BASE + "/auth/refresh", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      cache: "no-store",
    });
    const data = await parseResponse(res);
    if (!res.ok) {
      clearSession();
      return false;
    }
    setSession(data);
    return true;
  } catch {
    clearSession();
    return false;
  }
}

async function request(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (accessToken && !headers.Authorization) {
    headers.Authorization = "Bearer " + accessToken;
  }

  let res;
  try {
    res = await fetch(BASE + path, {
      ...options,
      headers,
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new Error("Cannot reach the server. Check that the backend is running.");
  }

  const data = await parseResponse(res);

  if (res.status === 401 && !options._retry && path !== "/auth/refresh" && accessToken) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return request(path, { ...options, _retry: true });
    }
  }

  if (!res.ok) {
    const err = new Error(data?.error?.message || data?.error || "Something went wrong.");
    err.status = res.status;
    err.code = data?.error?.code;
    err.details = data?.error?.details;
    throw err;
  }
  return data;
}

export const api = {
  get: (path, headers) => request(path, { headers }),
  post: (path, body, headers) =>
    request(path, { method: "POST", body: JSON.stringify(body), headers }),
  patch: (path, body, headers) =>
    request(path, { method: "PATCH", body: JSON.stringify(body), headers }),
  put: (path, body, headers) =>
    request(path, { method: "PUT", body: JSON.stringify(body), headers }),
  delete: (path, headers) => request(path, { method: "DELETE", headers }),
};

export async function registerUser(payload) {
  return request("/auth/register", { method: "POST", body: JSON.stringify(payload) });
}

export async function loginUser(email, password) {
  const data = await request("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
  setSession(data);
  return data;
}

export async function logoutUser() {
  try {
    await request("/auth/logout", {
      method: "POST",
      headers: csrfToken ? { "X-CSRF-Token": csrfToken } : {},
    });
  } finally {
    clearSession();
  }
}

export async function fetchMe() {
  return request("/me");
}

export async function refreshAccessToken() {
  return refreshSession();
}

export const pad = (n) => String(n).padStart(2, "0");

export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function formatTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${pad(m)} ${suffix}`;
}

export function formatDateLong(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export const formatPrice = (cents) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
