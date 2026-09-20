import { EventEmitter } from "node:events";

/**
 * In-process pub/sub used to push new transfers/notifications to SSE clients.
 * Stored on globalThis so it survives Next.js dev-mode module reloads.
 * (Single-instance only — swap for Redis pub/sub if the app is scaled out.)
 */

export interface TransferEvent {
  type: "transfer";
  businessId: string;
  transferId: string;
  /** userId → notificationId, so each SSE client can learn its own notification id */
  notifications: Record<string, string>;
  title: string;
  body: string;
  createdAt: string;
}

export interface CaptureEvent {
  type: "capture";
  businessId: string;
  /** Public event shape (see lib/capture/events.ts) */
  event: {
    id: string;
    packageName: string;
    appName: string;
    title: string | null;
    text: string;
    postedAt: string;
    capturedAt: string;
    receivedAt: string;
    isTest: boolean;
    amount: number | null;
    currency: string | null;
    reference: string | null;
    senderName: string | null;
    walletCode: string | null;
    color: string | null;
  };
  /** userId → notificationId for the in-app bell */
  notifications: Record<string, string>;
  createdAt: string;
}

export type WaselEvent = TransferEvent | CaptureEvent;

const g = globalThis as unknown as { __waselBus?: EventEmitter };
const bus = g.__waselBus ?? (g.__waselBus = new EventEmitter());
bus.setMaxListeners(0);

export function publish(event: WaselEvent): void {
  bus.emit(`business:${event.businessId}`, event);
}

export function subscribe(businessId: string, handler: (event: WaselEvent) => void): () => void {
  const channel = `business:${businessId}`;
  bus.on(channel, handler);
  return () => bus.off(channel, handler);
}
