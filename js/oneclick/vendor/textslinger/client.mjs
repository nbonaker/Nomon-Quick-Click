/**
 * Generic browser transport. The client owns text and session state;
 * this module sends snapshots and correlates responses without interpreting predictions.
 *
 * @typedef {object} TransportResult
 * @property {object} response Parsed API envelope; inspect its `status` before using `data`.
 * @property {string} protocol Negotiated HTTP protocol, `unknown`, or `websocket`.
 * @property {number} responseBytes Decoded response size, excluding transport headers.
 * @property {object|null} [httpTiming] Resource Timing details, available for HTTP only.
 * @property {string} [contentEncoding] HTTP content encoding when exposed by the browser.
 */

/** Cancelable response watchdog; absent deadlines leave predictions untimed. */
function responseTimeout(callback, deadlineMs) {
  if (deadlineMs == null) {
    return () => {};
  }
  const delay = deadlineMs + 5000;
  const maximumDelay = 2147483647;
  if (delay <= maximumDelay) {
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  }
  // Browser timers wrap delays beyond a signed 32-bit integer. Re-arm bounded
  // chunks against a monotonic clock so a long budget never expires immediately.
  const end = performance.now() + delay;
  let timer;
  const schedule = () => {
    const remaining = end - performance.now();
    if (remaining <= 0) {
      callback();
    } else {
      timer = setTimeout(schedule, Math.min(remaining, maximumDelay));
    }
  };
  schedule();
  return () => clearTimeout(timer);
}

/**
 * Reusable HTTP(S)/WebSocket transport for prediction and session messages.
 * Open explicitly before sending. Reconnection and session re-registration belong
 * to the caller; non-`ok` API statuses are returned rather than thrown as errors.
 */
export class PredictionClient {
  /**
   * @param {string} baseUrl Server origin, including a port when required.
   * @param {"http"|"websocket"} transport Transport to use for all messages.
   * @param {string} [token=""] API bearer token, used only for authentication.
   */
  constructor(baseUrl, transport, token = "") {
    if (!["http", "websocket"].includes(transport)) {
      throw new Error(`Unsupported transport: ${transport}`);
    }
    this.base = baseUrl.replace(/\/$/, "");
    this.transport = transport;
    this.token = token;
    this.pending = new Map();
    this.socket = null;
    this.connectionMs = null;
  }

  /**
   * Verify HTTP reachability or wait for the WebSocket authentication/ready handshake.
   * Sets `connectionMs` to the elapsed setup time. Browser HTTP negotiation is automatic.
   * @returns {Promise<void>}
   * @throws {Error} If HTTP setup fails or the WebSocket handshake fails or times out.
   */
  async open() {
    const started = performance.now();
    if (this.transport === "http") {
      const response = await fetch(`${this.base}/health`, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Health request: ${response.status}`);
      }
    } else {
      const url = new URL(`${this.base}/api/v1/ws`);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      this.socket = new WebSocket(url, ["textslinger.v1"]);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.socket.close();
          reject(new Error("WebSocket setup timed out"));
        }, 10000);
        this.socket.onopen = () => {
          if (this.token) {
            this.socket.send(JSON.stringify({ type: "authenticate", token: this.token }));
          }
        };
        this.socket.onerror = () => {
          clearTimeout(timer);
          reject(new Error("WebSocket connection failed"));
        };
        this.socket.onclose = () => {
          clearTimeout(timer);
          reject(new Error("WebSocket closed during setup"));
          this.failPending();
        };
        this.socket.onmessage = (event) => {
          const response = JSON.parse(event.data);
          if (response.type === "ready") {
            clearTimeout(timer);
            this.socket.onmessage = (message) => this.receive(message);
            resolve();
          } else {
            clearTimeout(timer);
            reject(new Error(`Unexpected setup response: ${response.status}`));
          }
        };
      });
    }
    this.connectionMs = performance.now() - started;
  }

  /**
   * Reject and release pending WebSocket calls when their connection closes.
   * @private
   */
  failPending() {
    for (const item of this.pending.values()) {
      item.cancelTimeout();
      item.reject(new Error("WebSocket closed before response"));
    }
    this.pending.clear();
  }

  /**
   * Resolve a WebSocket reply by request ID; expired calls have already been removed.
   * @private
   */
  receive(event) {
    const response = JSON.parse(event.data);
    const item = this.pending.get(response.request_id);
    if (item) {
      this.pending.delete(response.request_id);
      item.cancelTimeout();
      item.resolve({
        response,
        protocol: "websocket",
        responseBytes: new TextEncoder().encode(event.data).length,
      });
    }
  }

  /**
   * Register immutable session defaults. Save the returned `session_config_id`
   * and include it in prediction snapshots that should inherit those defaults.
   * @param {object} payload Request/session IDs and a `settings` object.
   * @returns {Promise<TransportResult>} The session acknowledgement or API error envelope.
   */
  async configureSession(payload) {
    return this.request({ version: 1, ...payload, type: "configure_session" }, "/api/v1/sessions");
  }

  /**
   * Send a prediction snapshot. API errors remain in `response.status`;
   * network failures, invalid HTTP JSON, and explicit-deadline watchdog failures reject the promise.
   * @param {object} payload A prediction request matching `/api/v1/schema`.
   * @returns {Promise<TransportResult>}
   */
  async predict(payload) {
    return this.request(payload, "/api/v1/predict");
  }

  /**
   * Send one correlated message over the selected transport.
   * @private
   */
  async request(payload, path) {
    if (this.transport === "http") {
      // Unique URLs let Resource Timing identify the negotiated HTTP protocol
      // even when several predictions are in flight. No typed text goes in URLs.
      const url = `${this.base}${path}?request_id=${encodeURIComponent(payload.request_id)}`;
      const controller = new AbortController();
      const cancelTimeout = responseTimeout(() => controller.abort(), payload.deadline_ms);
      try {
        const result = await fetch(url, {
          method: "POST",
          cache: "no-store",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          },
          body: JSON.stringify(payload),
        });
        const text = await result.text();
        const bodyCallback = performance.now();
        const timing = performance.getEntriesByName(url).at(-1);
        // A non-2xx HTTP reply may still contain a useful, correlated API error envelope.
        const response = JSON.parse(text);
        const responseBytes = new TextEncoder().encode(text).length;
        const processingMs = performance.now() - bodyCallback;
        const detailsAvailable = Boolean(timing?.requestStart > 0 && timing?.responseStart > 0);
        const httpTiming = timing
          ? {
              details_available: detailsAvailable,
              start_time_ms: timing.startTime,
              duration_ms: timing.duration,
              fetch_to_request_ms: detailsAvailable
                ? timing.requestStart - timing.fetchStart
                : null,
              request_to_first_byte_ms: detailsAvailable
                ? timing.responseStart - timing.requestStart
                : null,
              download_ms: detailsAvailable ? timing.responseEnd - timing.responseStart : null,
              response_end_to_body_callback_ms:
                timing.responseEnd > 0 ? Math.max(0, bodyCallback - timing.responseEnd) : null,
              body_processing_ms: processingMs,
            }
          : null;
        return {
          response,
          protocol: timing?.nextHopProtocol || "unknown",
          httpTiming,
          contentEncoding: result.headers.get("Content-Encoding") || "identity",
          responseBytes,
        };
      } finally {
        cancelTimeout();
      }
    }
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket is not open");
    }
    if (this.pending.has(payload.request_id)) {
      throw new Error("Duplicate request ID");
    }
    return new Promise((resolve, reject) => {
      const cancelTimeout = responseTimeout(() => {
        this.pending.delete(payload.request_id);
        reject(new Error("Response timed out"));
      }, payload.deadline_ms);
      this.pending.set(payload.request_id, { resolve, reject, cancelTimeout });
      try {
        this.socket.send(JSON.stringify(payload));
      } catch (error) {
        this.pending.delete(payload.request_id);
        cancelTimeout();
        reject(error);
      }
    });
  }

  /**
   * Close the WebSocket and reject its pending calls. HTTP fetches already in
   * flight continue, and already-running model calls cannot be interrupted.
   */
  close() {
    this.socket?.close();
    this.failPending();
  }
}
