import type { ProfileBannerStyle, PublicProfileResponse } from '../types';

export interface ProfileExportOptions {
  layout: 'wide' | 'story';
  showStats: boolean;
  showShowcase: boolean;
  showQuote: boolean;
}

const BANNER_COLORS: Record<ProfileBannerStyle, [string, string, string]> = {
  nebula: ['#1B1347', '#0F173A', '#0A0D1C'],
  sunset: ['#4C1633', '#3D1A2B', '#0B0D1C'],
  cyber: ['#0A2C4A', '#1B1A4B', '#070B16'],
  sakura: ['#45183C', '#2E1844', '#0B0D1C'],
  emerald: ['#0B3B34', '#0D2A38', '#070C14'],
  anime: ['#1E1644', '#0E142D', '#0A0D1C'],
};

const ACCENT_HEX: Record<string, string> = {
  violet: '#8B5CF6',
  sky: '#38BDF8',
  emerald: '#10B981',
  rose: '#F43F5E',
  amber: '#F59E0B',
  crimson: '#EF4444',
  indigo: '#6366F1',
};

function loadSafeImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'use-credentials';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) {
      img.src = url;
    } else {
      img.src = `/api/image-proxy?url=${encodeURIComponent(url)}`;
    }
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
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.width / Math.max(1, img.height);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 3) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines;
}

export async function renderProfileCardToCanvas(
  data: PublicProfileResponse,
  opts: ProfileExportOptions
): Promise<HTMLCanvasElement> {
  const scale = 2;
  const isStory = opts.layout === 'story';
  const width = isStory ? 1080 : 1280;
  const height = isStory ? 1520 : 760;

  const { profile, sections } = data;
  const accent = ACCENT_HEX[profile.accent_color || 'violet'] || '#8B5CF6';
  const bannerCols = BANNER_COLORS[profile.banner_style || 'nebula'] || BANNER_COLORS.nebula;

  const showcaseItems = (
    sections.pinned_showcase && sections.pinned_showcase.length > 0
      ? sections.pinned_showcase
      : sections.favorites || []
  ).slice(0, isStory ? 6 : 6);

  // Preload images in parallel
  const [avatarImg, bannerImg, ...posterImgs] = await Promise.all([
    profile.avatar_url ? loadSafeImage(profile.avatar_url) : Promise.resolve(null),
    profile.banner_style === 'anime' && profile.banner_url
      ? loadSafeImage(profile.banner_url)
      : Promise.resolve(null),
    ...showcaseItems.map((it) => (it.poster_url ? loadSafeImage(it.poster_url) : Promise.resolve(null))),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Canvas Base
  ctx.fillStyle = '#070812';
  ctx.fillRect(0, 0, width, height);

  // Ambient Radial Glow
  const glow = ctx.createRadialGradient(width * 0.25, 110, 40, width * 0.25, 110, width * 0.75);
  glow.addColorStop(0, `${accent}36`);
  glow.addColorStop(1, 'rgba(7,8,18,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer Card Container
  const pad = isStory ? 44 : 36;
  const cardX = pad;
  const cardY = pad;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 34);
  ctx.fillStyle = '#0C0F20';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.stroke();
  ctx.clip();

  // Banner Header
  const bannerH = isStory ? 260 : 196;
  const bannerGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + bannerH);
  bannerGrad.addColorStop(0, bannerCols[0]);
  bannerGrad.addColorStop(0.6, bannerCols[1]);
  bannerGrad.addColorStop(1, bannerCols[2]);
  ctx.fillStyle = bannerGrad;
  ctx.fillRect(cardX, cardY, cardW, bannerH);

  if (bannerImg) {
    ctx.save();
    ctx.globalAlpha = 0.65;
    drawCoverImage(ctx, bannerImg, cardX, cardY, cardW, bannerH);
    ctx.restore();
  }

  const bannerFade = ctx.createLinearGradient(0, cardY, 0, cardY + bannerH);
  bannerFade.addColorStop(0, 'rgba(12,15,32,0.15)');
  bannerFade.addColorStop(0.65, 'rgba(12,15,32,0.45)');
  bannerFade.addColorStop(1, '#0C0F20');
  ctx.fillStyle = bannerFade;
  ctx.fillRect(cardX, cardY, cardW, bannerH);

  // Moonlit Watermark Top-Right inside Banner
  ctx.font = '700 15px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.textAlign = 'right';
  ctx.fillText('MOONLIT ANIME', cardX + cardW - 34, cardY + 38);
  ctx.textAlign = 'left';

  // Avatar (drawn AFTER banner so it ALWAYS layers cleanly on top!)
  const avatarR = isStory ? 66 : 58;
  const avatarCx = cardX + 42 + avatarR;
  const avatarCy = cardY + bannerH - 12;

  // Frame Halo
  if (profile.avatar_frame === 'glow') {
    const halo = ctx.createRadialGradient(avatarCx, avatarCy, avatarR, avatarCx, avatarCy, avatarR + 22);
    halo.addColorStop(0, `${accent}AA`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(avatarCx, avatarCy, avatarR + 22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR + 6, 0, Math.PI * 2);
  ctx.fillStyle = '#0C0F20';
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (avatarImg) {
    drawCoverImage(ctx, avatarImg, avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
  } else {
    const avGrad = ctx.createLinearGradient(
      avatarCx - avatarR,
      avatarCy - avatarR,
      avatarCx + avatarR,
      avatarCy + avatarR
    );
    avGrad.addColorStop(0, accent);
    avGrad.addColorStop(1, '#312E81');
    ctx.fillStyle = avGrad;
    ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 38px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initials = (profile.display_name || profile.username || 'M').slice(0, 2).toUpperCase();
    ctx.fillText(initials, avatarCx, avatarCy + 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  // Avatar Ring Stroke
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR + 3, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  if (profile.avatar_frame === 'gold') {
    const goldG = ctx.createLinearGradient(avatarCx - avatarR, avatarCy - avatarR, avatarCx + avatarR, avatarCy + avatarR);
    goldG.addColorStop(0, '#FDE68A');
    goldG.addColorStop(0.5, '#F59E0B');
    goldG.addColorStop(1, '#FEF08A');
    ctx.strokeStyle = goldG;
  } else if (profile.avatar_frame === 'prism') {
    const prismG = ctx.createLinearGradient(avatarCx - avatarR, avatarCy - avatarR, avatarCx + avatarR, avatarCy + avatarR);
    prismG.addColorStop(0, '#38BDF8');
    prismG.addColorStop(0.5, '#A855F7');
    prismG.addColorStop(1, '#F43F5E');
    ctx.strokeStyle = prismG;
  } else {
    ctx.strokeStyle = profile.avatar_frame === 'minimal' ? 'rgba(255,255,255,0.28)' : accent;
  }
  ctx.stroke();

  // Identity Text (positioned strictly BELOW banner bottom!)
  const nameX = avatarCx + avatarR + 24;
  const nameY = cardY + bannerH + 34;

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${isStory ? 36 : 34}px "Plus Jakarta Sans", Inter, sans-serif`;
  ctx.fillText(profile.display_name, nameX, nameY);

  // Status Badge / Watching Mood pill beside or under name
  let pillX = nameX + ctx.measureText(profile.display_name).width + 14;
  const badgeLabels = [profile.status_badge, profile.watching_mood].filter(Boolean) as string[];
  ctx.font = '700 14px Inter, system-ui, sans-serif';
  for (const label of badgeLabels) {
    const tw = ctx.measureText(label).width;
    const pw = tw + 24;
    if (pillX + pw < cardX + cardW - 34) {
      drawRoundedRect(ctx, pillX, nameY - 24, pw, 28, 14);
      ctx.fillStyle = `${accent}33`;
      ctx.fill();
      ctx.strokeStyle = `${accent}80`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#EDE9FE';
      ctx.fillText(label, pillX + 12, nameY - 5);
      pillX += pw + 10;
    }
  }

  ctx.font = '500 16px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#94A3B8';
  const metaLine = [`@${profile.username}`, profile.location || null].filter(Boolean).join('  ·  ');
  ctx.fillText(metaLine, nameX, nameY + 26);

  let cursorY = Math.max(avatarCy + avatarR + 24, nameY + 54);
  const innerX = cardX + 42;
  const innerW = cardW - 84;

  // Tagline & Bio
  if (profile.tagline) {
    ctx.font = '700 18px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillStyle = '#DDD6FE';
    ctx.fillText(profile.tagline, innerX, cursorY);
    cursorY += 28;
  }

  if (profile.bio) {
    ctx.font = '400 15px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#CBD5E1';
    const bioLines = wrapText(ctx, profile.bio, innerW, isStory ? 3 : 2);
    for (const line of bioLines) {
      ctx.fillText(line, innerX, cursorY);
      cursorY += 22;
    }
    cursorY += 6;
  }

  // Favorite Character / Studio / Quote chips
  const spotlightChips = [
    profile.favorite_character ? `Fav Character: ${profile.favorite_character}` : null,
    profile.favorite_studio ? `Fav Studio: ${profile.favorite_studio}` : null,
  ].filter(Boolean) as string[];

  if (spotlightChips.length > 0) {
    let cx = innerX;
    ctx.font = '600 13px Inter, system-ui, sans-serif';
    for (const ch of spotlightChips) {
      const cw = ctx.measureText(ch).width + 26;
      if (cx + cw > innerX + innerW) break;
      drawRoundedRect(ctx, cx, cursorY - 16, cw, 28, 14);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(ch, cx + 13, cursorY + 3);
      cx += cw + 10;
    }
    cursorY += 28;
  }

  if (opts.showQuote && profile.favorite_quote) {
    drawRoundedRect(ctx, innerX, cursorY - 8, innerW, 44, 16);
    ctx.fillStyle = `${accent}16`;
    ctx.fill();
    ctx.strokeStyle = `${accent}40`;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = 'italic 500 14px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#E2E8F0';
    const qLine = wrapText(ctx, `“${profile.favorite_quote}”`, innerW - 32, 1)[0] || '';
    ctx.fillText(qLine, innerX + 16, cursorY + 19);
    cursorY += 54;
  }

  // Favorite Genres pills
  if (profile.favorite_genres && profile.favorite_genres.length > 0) {
    let gx = innerX;
    ctx.font = '600 13px Inter, system-ui, sans-serif';
    for (const g of profile.favorite_genres.slice(0, 6)) {
      const gw = ctx.measureText(g).width + 24;
      if (gx + gw > innerX + innerW) break;
      drawRoundedRect(ctx, gx, cursorY - 14, gw, 28, 14);
      ctx.fillStyle = `${accent}29`;
      ctx.fill();
      ctx.fillStyle = '#EDE9FE';
      ctx.fillText(g, gx + 12, cursorY + 4);
      gx += gw + 8;
    }
    cursorY += 32;
  }

  // Stats Row
  if (opts.showStats && sections.stats) {
    const statItems = [
      { label: 'COMPLETED', val: String(sections.stats.overview.completedCount ?? 0), col: '#FFFFFF' },
      { label: 'EPISODES', val: Number(sections.stats.overview.episodesWatched ?? 0).toLocaleString(), col: '#FFFFFF' },
      { label: 'WATCH TIME', val: `${sections.stats.overview.estimatedHours ?? 0}h`, col: '#7DD3FC' },
      {
        label: 'MEAN SCORE',
        val:
          sections.stats.overview.averageRating !== null && sections.stats.overview.averageRating !== undefined
            ? `★ ${Number(sections.stats.overview.averageRating).toFixed(1)}`
            : '—',
        col: '#FCD34D',
      },
    ];
    const gap = 14;
    const boxW = (innerW - gap * 3) / 4;
    const boxH = 74;
    statItems.forEach((st, i) => {
      const bx = innerX + i * (boxW + gap);
      drawRoundedRect(ctx, bx, cursorY, boxW, boxH, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(st.label, bx + 18, cursorY + 26);
      ctx.font = '800 24px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = st.col;
      ctx.fillText(st.val, bx + 18, cursorY + 56);
    });
    cursorY += boxH + 26;
  }

  // Pinned Showcase / Favorites Posters
  if (opts.showShowcase && showcaseItems.length > 0) {
    ctx.font = '700 12px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(
      sections.pinned_showcase?.length ? 'PINNED SHOWCASE' : 'TOP FAVORITES',
      innerX,
      cursorY
    );
    cursorY += 16;

    const cols = isStory ? 3 : 6;
    const gap = 14;
    const pW = Math.floor((innerW - gap * (cols - 1)) / cols);
    const pH = Math.min(isStory ? 280 : 210, Math.floor(pW * 1.45));

    showcaseItems.slice(0, 6).forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const px = innerX + col * (pW + gap);
      const py = cursorY + row * (pH + gap);
      if (py + pH > cardY + cardH - 42) return;

      ctx.save();
      drawRoundedRect(ctx, px, py, pW, pH, 16);
      ctx.fillStyle = '#14182D';
      ctx.fill();
      ctx.clip();

      const pImg = posterImgs[idx];
      if (pImg) {
        drawCoverImage(ctx, pImg, px, py, pW, pH);
      }

      // Bottom title scrim
      const scrim = ctx.createLinearGradient(0, py + pH * 0.45, 0, py + pH);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(1, 'rgba(0,0,0,0.92)');
      ctx.fillStyle = scrim;
      ctx.fillRect(px, py + pH * 0.45, pW, pH * 0.55);

      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      const titleLines = wrapText(ctx, item.title, pW - 16, 2);
      titleLines.forEach((ln, li) => {
        ctx.fillText(ln, px + 8, py + pH - 10 - (titleLines.length - 1 - li) * 15);
      });

      if (item.tier) {
        drawRoundedRect(ctx, px + 8, py + 8, 30, 20, 10);
        ctx.fillStyle = item.tier === 'S' ? '#FBBF24' : '#34D399';
        ctx.fill();
        ctx.font = '800 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#07090D';
        ctx.textAlign = 'center';
        ctx.fillText(item.tier, px + 23, py + 22);
        ctx.textAlign = 'left';
      }
      ctx.restore();

      drawRoundedRect(ctx, px, py, pW, pH, 16);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // Footer
  ctx.font = '500 12px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText(`moonlit-anime  ·  @${profile.username}`, innerX, cardY + cardH - 18);
  ctx.textAlign = 'right';
  ctx.fillText(new Date().toLocaleDateString(), cardX + cardW - 42, cardY + cardH - 18);
  ctx.textAlign = 'left';

  ctx.restore();
  return canvas;
}
