import { getIntegrationSettings } from '../db.js';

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
        Title: title.slice(0, 120),
        Tags: 'crescent_moon,tv',
      };
      if (url) headers.Click = url;
      if (settings.ntfy_token) headers.Authorization = `Bearer ${settings.ntfy_token.trim()}`;
      const res = await fetch(settings.ntfy_url.trim(), {
        method: 'POST',
        headers,
        body: body.slice(0, 1000),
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
        title: title.slice(0, 250),
        description: body.slice(0, 2000),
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
      });
      results.discord = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.discord = `error:${err.message}`;
    }
  }

  return results;
}
