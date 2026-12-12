import { insertAlert, logSystemEvent } from '../db.ts';
import type { AlertLevel } from '../../shared/types.ts';

const recentDispatches = new Map<string, number>();
const DUPLICATE_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes

export function isTelegramConfigured(): boolean {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  return Boolean(token && chatId);
}

export async function dispatchTelegramAdvisory(params: {
  districtId: string;
  districtName: string;
  severity: AlertLevel;
  title: string;
  message: string;
  forceTest?: boolean;
}): Promise<{
  sent: boolean;
  status: 'SENT' | 'DISABLED_NOT_CONFIGURED' | 'SUPPRESSED_DUPLICATE' | 'FAILED';
  detail: string;
}> {
  const dedupKey = `${params.districtId}:${params.severity}`;
  const lastSent = recentDispatches.get(dedupKey);
  if (!params.forceTest && lastSent && Date.now() - lastSent < DUPLICATE_COOLDOWN_MS) {
    return {
      sent: false,
      status: 'SUPPRESSED_DUPLICATE',
      detail: 'Duplicate alert suppressed within 15-minute cooldown window.',
    };
  }

  // Always record advisory in local SQLite alert history
  insertAlert(
    params.districtId,
    params.districtName,
    params.severity,
    params.title,
    params.message,
    params.forceTest ? 'GeoGuardian Advisory Test' : 'GeoGuardian Advisory Engine',
  );

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();

  if (!token || !chatId) {
    return {
      sent: false,
      status: 'DISABLED_NOT_CONFIGURED',
      detail: 'Server-side TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not configured. Recorded in local alert feed only.',
    };
  }

  const text =
    `[GEOGUARDIAN NEXUS X — ADVISORY ONLY]\n` +
    `District: ${params.districtName}\n` +
    `Severity: ${params.severity}\n` +
    `${params.title}\n\n${params.message}\n\n` +
    `Note: Decision-support advisory. Verify with official ASDMA (1070) / IMD bulletins.`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Telegram HTTP ${res.status}`);
    }

    recentDispatches.set(dedupKey, Date.now());
    return {
      sent: true,
      status: 'SENT',
      detail: 'Advisory dispatched via server-side Telegram Bot.',
    };
  } catch (err) {
    logSystemEvent('ERROR', 'telegramService', `Telegram dispatch failed: ${(err as Error).message}`);
    return {
      sent: false,
      status: 'FAILED',
      detail: 'Telegram gateway request failed; advisory saved in local alert history.',
    };
  } finally {
    clearTimeout(timer);
  }
}
