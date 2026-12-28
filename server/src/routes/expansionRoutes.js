import { requireAuth, requireAdmin } from '../auth.js';
import {
  getOnboardingState,
  saveOnboardingProgress,
  generateOnboardingRecommendations,
  completeOnboarding,
  restartOnboarding,
} from '../onboarding.js';
import {
  getSocialSettings,
  updateSocialSettings,
  searchUsersByUsername,
  listSocialOverview,
  sendFriendRequest,
  respondFriendRequest,
  removeFriend,
  blockUser,
  unblockUser,
  reportUser,
  getPublicProfile,
  listAccessibleSharedLists,
  inviteListMember,
  respondListInvite,
  updateListMemberRole,
  removeListMember,
  getSharedListDetail,
  addAnimeToSharedList,
  removeAnimeFromSharedList,
  addSharedListComment,
} from '../social.js';
import {
  MOONLIT_PLUGIN_API_VERSION,
  PLUGIN_PERMISSIONS,
  EXTENSION_POINTS,
  discoverLocalPlugins,
  listInstalledPlugins,
  installLocalPlugin,
  enablePlugin,
  disablePlugin,
  configurePlugin,
  uninstallPlugin,
  getPluginLogs,
  runPluginWidget,
} from '../plugins/manager.js';
import {
  AUTOMATION_TRIGGERS,
  AUTOMATION_CONDITIONS,
  AUTOMATION_ACTIONS,
  STARTER_TEMPLATES,
  listWorkflows,
  createWorkflow,
  updateWorkflow,
  deleteWorkflow,
  listExecutions,
  testWorkflowDryRun,
} from '../automations/engine.js';

function sendErr(res, err, fallbackStatus = 400) {
  const status = Number(err?.statusCode || err?.status) || fallbackStatus;
  return res.status(status).json({ error: err?.message || 'Request failed.' });
}

export function registerExpansionRoutes(app) {
  // =========================================================================
  // 1. ADAPTIVE ONBOARDING
  // =========================================================================

  app.get('/api/onboarding/state', requireAuth, async (req, res) => {
    try {
      res.json(await getOnboardingState(req.user.id));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/onboarding/progress', requireAuth, async (req, res) => {
    try {
      res.json(await saveOnboardingProgress(req.user.id, req.body || {}));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/onboarding/recommendations', requireAuth, async (req, res) => {
    try {
      const limit = Math.min(12, Math.max(3, Number(req.body?.limit || 6)));
      res.json(await generateOnboardingRecommendations(req.user.id, { limit }));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/onboarding/complete', requireAuth, async (req, res) => {
    try {
      res.json(await completeOnboarding(req.user.id, req.body || {}));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/onboarding/restart', requireAuth, async (req, res) => {
    try {
      res.json(await restartOnboarding(req.user.id));
    } catch (err) {
      sendErr(res, err);
    }
  });

  // =========================================================================
  // 2. OPT-IN SOCIAL PROFILES & FRIENDS
  // =========================================================================

  app.get('/api/social/overview', requireAuth, async (req, res) => {
    try {
      res.json(await listSocialOverview(req.user.id));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/social/settings', requireAuth, async (req, res) => {
    try {
      res.json(await getSocialSettings(req.user.id));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/social/settings', requireAuth, async (req, res) => {
    try {
      res.json(await updateSocialSettings(req.user.id, req.body || {}));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/social/search', requireAuth, async (req, res) => {
    try {
      const users = await searchUsersByUsername(req.user.id, req.query.q || '');
      res.json({ users });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/social/profile/:username', requireAuth, async (req, res) => {
    try {
      const data = await getPublicProfile(req.user.id, req.params.username);
      res.json(data);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/social/friends/request', requireAuth, async (req, res) => {
    try {
      res.status(201).json(await sendFriendRequest(req.user.id, req.body?.username));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/social/friends/:friendshipId/respond', requireAuth, async (req, res) => {
    try {
      res.json(await respondFriendRequest(req.user.id, Number(req.params.friendshipId), req.body?.action));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/social/friends/:userId', requireAuth, async (req, res) => {
    try {
      res.json(await removeFriend(req.user.id, Number(req.params.userId)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/social/block', requireAuth, async (req, res) => {
    try {
      res.json(await blockUser(req.user.id, Number(req.body?.userId)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/social/block/:userId', requireAuth, async (req, res) => {
    try {
      res.json(await unblockUser(req.user.id, Number(req.params.userId)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/social/report', requireAuth, async (req, res) => {
    try {
      res.status(201).json(
        await reportUser(req.user.id, Number(req.body?.userId), {
          reason: req.body?.reason,
          detail: req.body?.detail,
        })
      );
    } catch (err) {
      sendErr(res, err);
    }
  });

  // =========================================================================
  // 3. COLLABORATIVE SHARED LISTS
  // =========================================================================

  app.get('/api/shared-lists', requireAuth, async (req, res) => {
    try {
      res.json(await listAccessibleSharedLists(req.user.id));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/shared-lists/:id', requireAuth, async (req, res) => {
    try {
      res.json(await getSharedListDetail(req.user.id, Number(req.params.id)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/shared-lists/:id/invite', requireAuth, async (req, res) => {
    try {
      res.status(201).json(
        await inviteListMember(req.user.id, Number(req.params.id), {
          username: req.body?.username,
          role: req.body?.role || 'viewer',
        })
      );
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/shared-lists/:id/respond', requireAuth, async (req, res) => {
    try {
      res.json(await respondListInvite(req.user.id, Number(req.params.id), Boolean(req.body?.accept)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.patch('/api/shared-lists/:id/members/:userId', requireAuth, async (req, res) => {
    try {
      res.json(
        await updateListMemberRole(req.user.id, Number(req.params.id), Number(req.params.userId), req.body?.role)
      );
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/shared-lists/:id/members/:userId', requireAuth, async (req, res) => {
    try {
      res.json(await removeListMember(req.user.id, Number(req.params.id), Number(req.params.userId)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/shared-lists/:id/items', requireAuth, async (req, res) => {
    try {
      res.status(201).json(
        await addAnimeToSharedList(req.user.id, Number(req.params.id), {
          animeId: req.body?.animeId,
          note: req.body?.note || '',
        })
      );
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/shared-lists/:id/items/:animeId', requireAuth, async (req, res) => {
    try {
      res.json(await removeAnimeFromSharedList(req.user.id, Number(req.params.id), Number(req.params.animeId)));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/shared-lists/:id/comments', requireAuth, async (req, res) => {
    try {
      res.status(201).json(
        await addSharedListComment(req.user.id, Number(req.params.id), {
          animeId: req.body?.animeId || null,
          body: req.body?.body || '',
        })
      );
    } catch (err) {
      sendErr(res, err);
    }
  });

  // =========================================================================
  // 4. CONTROLLED PLUGIN ARCHITECTURE (Admin-Controlled Lifecycle)
  // =========================================================================

  app.get('/api/plugins', requireAuth, async (req, res) => {
    try {
      const isAdmin = req.user.role === 'admin';
      const [installed, available] = await Promise.all([
        listInstalledPlugins(),
        isAdmin ? discoverLocalPlugins() : Promise.resolve([]),
      ]);
      res.json({
        apiVersion: MOONLIT_PLUGIN_API_VERSION,
        isAdmin,
        permissions: PLUGIN_PERMISSIONS,
        extensionPoints: EXTENSION_POINTS,
        installed: installed.map((p) => (isAdmin ? p : { ...p, source_path: undefined })),
        available: available.map((a) => ({ ...a, source_path: undefined })),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/plugins/install', requireAdmin, async (req, res) => {
    try {
      const plugin = await installLocalPlugin(req.user.id, String(req.body?.pluginId || ''), {
        grantedPermissions: req.body?.grantedPermissions,
        config: req.body?.config || {},
      });
      res.status(201).json({ ok: true, plugin });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/plugins/:pluginId/enable', requireAdmin, async (req, res) => {
    try {
      const plugin = await enablePlugin(req.params.pluginId);
      res.json({ ok: true, plugin });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/plugins/:pluginId/disable', requireAdmin, async (req, res) => {
    try {
      const plugin = await disablePlugin(req.params.pluginId);
      res.json({ ok: true, plugin });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.patch('/api/plugins/:pluginId/config', requireAdmin, async (req, res) => {
    try {
      const plugin = await configurePlugin(req.params.pluginId, {
        config: req.body?.config,
        grantedPermissions: req.body?.grantedPermissions,
      });
      res.json({ ok: true, plugin });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/plugins/:pluginId', requireAdmin, async (req, res) => {
    try {
      res.json(await uninstallPlugin(req.params.pluginId));
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/plugins/:pluginId/logs', requireAdmin, async (req, res) => {
    try {
      const logs = await getPluginLogs(req.params.pluginId, Number(req.query.limit || 60));
      res.json({ logs });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/plugins/:pluginId/widget', requireAuth, async (req, res) => {
    try {
      res.json(await runPluginWidget(req.params.pluginId, req.user.id));
    } catch (err) {
      sendErr(res, err);
    }
  });

  // =========================================================================
  // 5. VISUAL AUTOMATION BUILDER
  // =========================================================================

  app.get('/api/automations/meta', requireAuth, (_req, res) => {
    res.json({
      triggers: AUTOMATION_TRIGGERS,
      conditions: AUTOMATION_CONDITIONS,
      actions: AUTOMATION_ACTIONS,
      templates: STARTER_TEMPLATES,
    });
  });

  app.get('/api/automations', requireAuth, async (req, res) => {
    try {
      const [workflows, executions] = await Promise.all([
        listWorkflows(req.user.id),
        listExecutions(req.user.id, { limit: 40 }),
      ]);
      res.json({ workflows, executions });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/automations', requireAuth, async (req, res) => {
    try {
      const workflow = await createWorkflow(req.user.id, req.body || {});
      res.status(201).json({ ok: true, workflow });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.patch('/api/automations/:id', requireAuth, async (req, res) => {
    try {
      const workflow = await updateWorkflow(req.user.id, Number(req.params.id), req.body || {});
      if (!workflow) return res.status(404).json({ error: 'Automation workflow not found.' });
      res.json({ ok: true, workflow });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/automations/:id', requireAuth, async (req, res) => {
    try {
      const ok = await deleteWorkflow(req.user.id, Number(req.params.id));
      res.json({ ok });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/automations/:id/test', requireAuth, async (req, res) => {
    try {
      const result = await testWorkflowDryRun(req.user.id, Number(req.params.id), req.body?.samplePayload || {});
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.get('/api/automations/executions', requireAuth, async (req, res) => {
    try {
      const executions = await listExecutions(req.user.id, {
        workflowId: req.query.workflowId ? Number(req.query.workflowId) : null,
        limit: Number(req.query.limit || 50),
      });
      res.json({ executions });
    } catch (err) {
      sendErr(res, err);
    }
  });
}
