import type { ScoredAnime, TierKey } from '../types';

export interface TierExportOptions {
  title: string;
  username: string;
  theme: 'classic' | 'oled';
  showTitles: boolean;
  showFooter: boolean;
  includeEmptyTiers: boolean;
}

const TIER_COLORS: Record<TierKey, { bg: string; text: string; label: string }> = {
  S: { bg: '#FBBF24', text: '#090B10', label: 'S' },
  'A+': { bg: '#34D399', text: '#090B10', label: 'A+' },
  A: { bg: '#38BDF8', text: '#090B10', label: 'A' },
  B: { bg: '#FB923C', text: '#090B10', label: 'B' },
  C: { bg: '#94A3B8', text: '#090B10', label: 'C' },
  DROPPED: { bg: '#F43F5E', text: '#FFFFFF', label: 'DROP' },
};

function loadProxiedImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'use-credentials';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/api/image-proxy?url=${encodeURIComponent(url)}`;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderTierListToCanvas(
  tiers: TierKey[],
  board: Record<TierKey, ScoredAnime[]>,
  opts: TierExportOptions
): Promise<HTMLCanvasElement> {
  const scale = 2; // Crisp Retina 2x PNG
  const width = 1280;
  const padX = 40;
  const padTop = 44;
  const headerH = 68;
  const footerH = opts.showFooter ? 48 : 24;

  const labelW = 112;
  const posterW = 94;
  const posterH = 134;
  const gap = 10;
  const rowPad = 14;
  const rowGap = 12;

  const contentW = width - padX * 2 - labelW - rowPad * 2;
  const colsPerRow = Math.max(1, Math.floor((contentW + gap) / (posterW + gap)));

  const visibleTiers = tiers.filter((t) => opts.includeEmptyTiers || (board[t]?.length || 0) > 0);

  // Pre-compute row heights
  const rowLayouts = visibleTiers.map((tier) => {
    const items = board[tier] || [];
    const lines = Math.max(1, Math.ceil(items.length / colsPerRow));
    const h = rowPad * 2 + lines * posterH + (lines - 1) * gap;
    return { tier, items, lines, h };
  });

  const rowsTotalH =
    rowLayouts.reduce((s, r) => s + r.h, 0) + Math.max(0, rowLayouts.length - 1) * rowGap;
  const height = padTop + headerH + rowsTotalH + footerH + 20;

  // Preload all posters in parallel through our CORS-safe proxy
  const uniqueUrls = new Set<string>();
  for (const r of rowLayouts) {
    for (const a of r.items) {
      if (a.poster_url) uniqueUrls.add(a.poster_url);
    }
  }
  const loadedEntries = await Promise.all(
    Array.from(uniqueUrls).map(async (u) => [u, await loadProxiedImage(u)] as const)
  );
  const imgMap = new Map(loadedEntries);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const isOled = opts.theme === 'oled';
  const bgMain = isOled ? '#000000' : '#090C12';
  const bgRow = isOled ? '#0B0D13' : '#121722';
  const borderCol = isOled ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.10)';

  // Background
  ctx.fillStyle = bgMain;
  ctx.fillRect(0, 0, width, height);

  // Subtle top glow for Classic Dark
  if (!isOled) {
    const grad = ctx.createRadialGradient(width / 2, -60, 40, width / 2, -60, 620);
    grad.addColorStop(0, 'rgba(139, 92, 246, 0.16)');
    grad.addColorStop(1, 'rgba(9, 12, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, 360);
  }

  // Header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 28px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(opts.title || 'My Anime Tier List', padX, padTop + 18);

  const totalCount = rowLayouts.reduce((s, r) => s + r.items.length, 0);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 13px Inter, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${totalCount} ranked anime`, width - padX, padTop + 18);
  ctx.textAlign = 'left';

  // Rows
  let curY = padTop + headerH;
  for (const row of rowLayouts) {
    const meta = TIER_COLORS[row.tier];
    const rowX = padX;
    const rowW = width - padX * 2;

    // Row container
    drawRoundedRect(ctx, rowX, curY, rowW, row.h, 16);
    ctx.fillStyle = bgRow;
    ctx.fill();
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Left colored tier label block (clipped to left corners)
    ctx.save();
    drawRoundedRect(ctx, rowX, curY, rowW, row.h, 16);
    ctx.clip();
    ctx.fillStyle = meta.bg;
    ctx.fillRect(rowX, curY, labelW, row.h);
    ctx.restore();

    ctx.fillStyle = meta.text;
    ctx.font = row.tier === 'DROPPED' ? '800 22px "Plus Jakarta Sans", Inter, sans-serif' : '800 32px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.label, rowX + labelW / 2, curY + row.h / 2);
    ctx.textAlign = 'left';

    // Posters inside row
    row.items.forEach((anime, idx) => {
      const col = idx % colsPerRow;
      const line = Math.floor(idx / colsPerRow);
      const px = rowX + labelW + rowPad + col * (posterW + gap);
      const py = curY + rowPad + line * (posterH + gap);

      ctx.save();
      drawRoundedRect(ctx, px, py, posterW, posterH, 10);
      ctx.clip();

      const img = anime.poster_url ? imgMap.get(anime.poster_url) : null;
      if (img) {
        // Object-fit: cover
        const imgAspect = img.naturalWidth / img.naturalHeight;
        const boxAspect = posterW / posterH;
        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
        if (imgAspect > boxAspect) {
          sw = img.naturalHeight * boxAspect;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / boxAspect;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, px, py, posterW, posterH);
      } else {
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(px, py, posterW, posterH);
      }

      if (opts.showTitles || !img) {
        const scrim = ctx.createLinearGradient(px, py + posterH - 48, px, py + posterH);
        scrim.addColorStop(0, 'rgba(0,0,0,0)');
        scrim.addColorStop(1, 'rgba(0,0,0,0.92)');
        ctx.fillStyle = scrim;
        ctx.fillRect(px, py + posterH - 48, posterW, 48);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.textBaseline = 'bottom';
        const shortTitle =
          anime.title.length > 22 ? `${anime.title.slice(0, 20).trim()}…` : anime.title;
        ctx.fillText(shortTitle, px + 6, py + posterH - 6, posterW - 12);
      }
      ctx.restore();

      // Subtle poster border
      drawRoundedRect(ctx, px, py, posterW, posterH, 10);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });

    curY += row.h + rowGap;
  }

  // Footer
  if (opts.showFooter) {
    const fy = height - 28;
    const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    ctx.fillStyle = '#64748B';
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(`@${opts.username} · ${today}`, padX, fy);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#A78BFA';
    ctx.font = '700 12px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillText('Moonlit Anime', width - padX, fy);
    ctx.textAlign = 'left';
  }

  return canvas;
}
