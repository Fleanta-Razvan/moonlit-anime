import db, { getIntegrationSettings } from '../db.js';
import { validateOutboundUrl } from '../security.js';
import { safeFetch } from '../safeRequest.js';

export function sanitizeHttpHeaderValue(value, maxLen = 120) {
  return String(value || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Sends multi-channel notifications (ntfy, Discord, Telegram, Email Webhook)
 * with DB-backed duplicate notification prevention when `dedupeKey` is supplied.
 */
export async function sendNotification({
  title,
  body,
  url = '',
  imageUrl = '',
  eventType = 'general',
  dedupeKey = null,
}) {
  const settings = await getIntegrationSettings();
  const results = { ntfy: null, discord: null, telegram: null, email: null };

  if (eventType !== 'test') {
    const toggleKey = `notify_on_${eventType}`;
    if (settings[toggleKey] === 'false') {
      return { skipped: true, reason: `toggle ${toggleKey} disabled` };
    }

    // Duplicate notification prevention
    if (dedupeKey) {
      const existing = await db
        .get('SELECT id FROM notification_log WHERE dedupe_key = ? LIMIT 1', String(dedupeKey))
        .catch(() => null);
      if (existing) {
        return { skipped: true, duplicate: true, dedupeKey };
      }
    }
  }

  // 1. ntfy
  if (settings.ntfy_url && settings.ntfy_url.trim()) {
    try {
      const cleanUrl = validateOutboundUrl(settings.ntfy_url, 'ntfy_url');
      const headers = {
        Title: sanitizeHttpHeaderValue(title, 120) || 'Moonlit Anime',
        Tags: 'crescent_moon,tv',
      };
      if (url) headers.Click = sanitizeHttpHeaderValue(url, 500);
      if (settings.ntfy_token) headers.Authorization = `Bearer ${settings.ntfy_token.trim()}`;
      const res = await safeFetch(cleanUrl, {
        fieldName: 'ntfy_url',
        method: 'POST',
        headers,
        body: String(body || '').slice(0, 1000),
        timeoutMs: 8000,
      });
      results.ntfy = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.ntfy = `error:${err.message}`;
    }
  }

  // 2. Discord Webhook
  if (settings.discord_webhook_url && settings.discord_webhook_url.trim()) {
    try {
      const cleanUrl = validateOutboundUrl(settings.discord_webhook_url, 'discord_webhook_url');
      const embed = {
        title: String(title || '').slice(0, 250),
        description: String(body || '').slice(0, 2000),
        color: 0x7c3aed,
        timestamp: new Date().toISOString(),
        footer: { text: 'Moonlit Anime' },
      };
      if (url) embed.url = url;
      if (imageUrl) embed.thumbnail = { url: imageUrl };

      const res = await safeFetch(cleanUrl, {
        fieldName: 'discord_webhook_url',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
        timeoutMs: 8000,
      });
      results.discord = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.discord = `error:${err.message}`;
    }
  }

  // 3. Telegram Bot API
  if (settings.telegram_bot_token && settings.telegram_chat_id) {
    try {
      const botToken = String(settings.telegram_bot_token).trim();
      const chatId = String(settings.telegram_chat_id).trim();
      const text = `*${String(title || 'Moonlit Anime').replace(/[*_`[\]]/g, '')}*\n${String(body || '').slice(0, 1800)}${url ? `\n${url}` : ''}`;
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'Markdown',
          disable_web_page_preview: false,
        }),
        signal: AbortSignal.timeout(8000),
      });
      results.telegram = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.telegram = `error:${err.message}`;
    }
  }

  // 4. Email / SMTP-Relay Webhook (Resend, Mailgun, Postmark, Apprise, or self-hosted relay)
  if (settings.email_webhook_url && settings.email_webhook_url.trim()) {
    try {
      const cleanUrl = validateOutboundUrl(settings.email_webhook_url, 'email_webhook_url');
      const headers = { 'Content-Type': 'application/json' };
      if (settings.email_webhook_token) {
        headers.Authorization = `Bearer ${settings.email_webhook_token.trim()}`;
      }
      const res = await safeFetch(cleanUrl, {
        fieldName: 'email_webhook_url',
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: settings.email_to || '',
          subject: String(title || 'Moonlit Anime Notification').slice(0, 200),
          text: String(body || '').slice(0, 2000),
          url,
          eventType,
        }),
        timeoutMs: 8000,
      });
      results.email = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.email = `error:${err.message}`;
    }
  }

  // Record sent dedupe key so duplicate notifications are prevented
  const anySucceeded = Object.values(results).some((v) => v === 'ok');
  if (dedupeKey && eventType !== 'test' && anySucceeded) {
    await db
      .run(
        `INSERT INTO notification_log (dedupe_key, channel, event_type, title, status, created_at)
         VALUES (?, ?, ?, ?, 'sent', ?)
         ON CONFLICT(dedupe_key) DO NOTHING`,
        String(dedupeKey),
        Object.entries(results)
          .filter(([, v]) => v === 'ok')
          .map(([k]) => k)
          .join(','),
        eventType,
        String(title || '').slice(0, 200),
        new Date().toISOString()
      )
      .catch(() => {});
  }

  return results;
}
