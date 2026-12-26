import { getIntegrationSettings } from '../db.js';

/**
 * HTTP headers in Node/Undici must be ByteStrings (char codes <= 255).
 * Replace common typographic punctuation (e.g. em-dash) and strip >255 chars.
 */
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
 * Dispatches push notifications to configured ntfy and/or Discord webhook channels.
 * Never throws; returns per-channel delivery results.
 */
export async function sendNotification({ title, body, url = '', imageUrl = '', eventType = 'general' }) {
  const settings = getIntegrationSettings();
  const results = { ntfy: null, discord: null };

  // Respect per-event toggles when not a manual test
  if (eventType !== 'test') {
    const toggleKey = `notify_on_${eventType}`;
    if (settings[toggleKey] === 'false') {
      return { skipped: true, reason: `toggle ${toggleKey} disabled` };
    }
  }

  // 1. ntfy
  if (settings.ntfy_url && settings.ntfy_url.trim()) {
    try {
      const headers = {
        Title: sanitizeHttpHeaderValue(title, 120) || 'Moonlit Anime',
        Tags: 'crescent_moon,tv',
      };
      if (url) headers.Click = sanitizeHttpHeaderValue(url, 500);
      if (settings.ntfy_token) headers.Authorization = `Bearer ${settings.ntfy_token.trim()}`;
      const res = await fetch(settings.ntfy_url.trim(), {
        method: 'POST',
        headers,
        body: String(body || '').slice(0, 1000),
        signal: AbortSignal.timeout(8000),
      });
      results.ntfy = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.ntfy = `error:${err.message}`;
    }
  }

  // 2. Discord Webhook
  if (settings.discord_webhook_url && settings.discord_webhook_url.trim()) {
    try {
      const embed = {
        title: String(title || '').slice(0, 250),
        description: String(body || '').slice(0, 2000),
        color: 0x7c3aed, // Moonlit purple
        timestamp: new Date().toISOString(),
        footer: { text: 'Moonlit Anime' },
      };
      if (url) embed.url = url;
      if (imageUrl) embed.thumbnail = { url: imageUrl };

      const res = await fetch(settings.discord_webhook_url.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
        signal: AbortSignal.timeout(8000),
      });
      results.discord = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.discord = `error:${err.message}`;
    }
  }

  return results;
}
