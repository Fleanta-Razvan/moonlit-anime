/**
 * Studio Spotlight — Official Example Moonlit Anime Plugin
 * Demonstrates the least-privilege scoped Plugin API (read:library + read:ratings).
 */

export async function onEnable(api) {
  const cfg = api.getConfig();
  await api.log('info', 'Studio Spotlight activated.', {
    milestoneThreshold: cfg.milestoneThreshold ?? 3,
  });
}

export async function onEvent(event, api) {
  if (!event?.userId) return null;
  const cfg = api.getConfig();
  const threshold = Math.max(1, Number(cfg.milestoneThreshold ?? 3));

  const library = await api.library.getSummary(event.userId);
  const completedByStudio = new Map();
  for (const item of library) {
    if (item.watch_status === 'completed' && item.studio) {
      completedByStudio.set(item.studio, (completedByStudio.get(item.studio) || 0) + 1);
    }
  }

  const reached = [...completedByStudio.entries()]
    .filter(([, count]) => count >= threshold)
    .sort((a, b) => b[1] - a[1]);

  if (reached.length > 0) {
    const [topStudio, count] = reached[0];
    await api.log('info', `Studio milestone active for user #${event.userId}: ${topStudio} (${count} completed)`, {
      eventType: event.type,
      topStudio,
      completedCount: count,
    });
    return { topStudio, completedCount: count };
  }
  return { topStudio: null, completedCount: 0 };
}

export async function getWidgetData(userId, api) {
  const cfg = api.getConfig();
  const maxStudios = Math.min(12, Math.max(1, Number(cfg.topStudiosCount ?? 5)));
  const [library, ratings] = await Promise.all([
    api.library.getSummary(userId),
    api.ratings.getSummary(userId),
  ]);
  const ratingById = new Map(ratings.map((r) => [r.id, r.rating]));
  const map = new Map();
  for (const a of library) {
    if (!a.studio) continue;
    const rec = map.get(a.studio) || { studio: a.studio, total: 0, completed: 0, ratingSum: 0, rated: 0 };
    rec.total += 1;
    if (a.watch_status === 'completed') rec.completed += 1;
    const score = ratingById.get(a.id);
    if (score !== null && score !== undefined) {
      rec.ratingSum += Number(score);
      rec.rated += 1;
    }
    map.set(a.studio, rec);
  }
  const studios = [...map.values()]
    .map((s) => ({
      studio: s.studio,
      total: s.total,
      completed: s.completed,
      avgRating: s.rated > 0 ? Number((s.ratingSum / s.rated).toFixed(2)) : null,
    }))
    .sort((a, b) => b.completed - a.completed || b.total - a.total)
    .slice(0, maxStudios);
  return { title: 'Studio Spotlight', studios };
}
