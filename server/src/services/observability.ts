import crypto from 'crypto';
import {monitorEventLoopDelay, performance} from 'node:perf_hooks';
import type {NextFunction, Request, Response} from 'express';

const startedAt = Date.now();
const eventLoopDelay = monitorEventLoopDelay({resolution: 20});
eventLoopDelay.enable();
const eventLoopUtilizationStart = performance.eventLoopUtilization();
const toEventLoopMs = (nanoseconds: number) => Number.isFinite(nanoseconds) ? Math.round(nanoseconds / 1e6 * 100) / 100 : 0;
const LATENCY_SAMPLE_LIMIT = 512;
const latencySamples: number[] = [];
const statusCounts: Record<string, number> = {'1xx': 0, '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0};
let requestCount = 0;
let failedCount = 0;
let inFlight = 0;

export function requestObservability(req: Request, res: Response, next: NextFunction): void {
  const requestId = crypto.randomUUID();
  const started = process.hrtime.bigint();
  inFlight += 1;
  res.setHeader('X-Request-Id', requestId);
  let finalized = false;
  const finalize = () => {
    if (finalized) return;
    finalized = true;
    inFlight = Math.max(0, inFlight - 1);
    requestCount += 1;
    const closedEarly = !res.writableFinished;
    const statusCode = closedEarly ? 499 : res.statusCode;
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    statusCounts[statusClass] = (statusCounts[statusClass] || 0) + 1;
    if (statusCode >= 500) failedCount += 1;
    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    latencySamples.push(durationMs);
    if (latencySamples.length > LATENCY_SAMPLE_LIMIT) latencySamples.shift();
    // Log route templates only. Unmatched paths may contain customer/order identifiers.
    const routePath = req.route?.path ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    console.log(JSON.stringify({
      type: 'http_request', requestId, method: req.method, path: String(routePath).slice(0, 180),
      statusCode, closedEarly, durationMs: Math.round(durationMs * 100) / 100,
    }));
  };
  res.once('finish', finalize);
  res.once('close', finalize);
  next();
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] * 100) / 100;
}

export function getProcessMetrics() {
  const memory = process.memoryUsage();
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    processId: process.pid,
    nodeVersion: process.version,
    requestCount,
    failed5xxCount: failedCount,
    inFlightRequests: inFlight,
    statusCounts: {...statusCounts},
    latencyMs: {
      sampleCount: latencySamples.length,
      p50: percentile(latencySamples, 50),
      p95: percentile(latencySamples, 95),
      p99: percentile(latencySamples, 99),
      max: Math.round(Math.max(0, ...latencySamples) * 100) / 100,
    },
    memoryBytes: {rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal, external: memory.external},
    eventLoop: {
      delayMs: {mean: toEventLoopMs(eventLoopDelay.mean), p95: toEventLoopMs(eventLoopDelay.percentile(95)), p99: toEventLoopMs(eventLoopDelay.percentile(99)), max: toEventLoopMs(eventLoopDelay.max)},
      utilization: Math.round(performance.eventLoopUtilization(eventLoopUtilizationStart).utilization * 1000) / 1000,
      scope: 'This server process only; counters reset when the process restarts.',
    },
    capturedAt: new Date().toISOString(),
    scope: 'This server process only; metrics are not aggregated across hosts.',
  };
}
