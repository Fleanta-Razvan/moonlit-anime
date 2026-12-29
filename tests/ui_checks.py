"""
Browser regression checks.  Needs: pip install playwright && playwright install chromium
Start the built app on an EMPTY data directory (registration open), then:
    BASE_URL=http://127.0.0.1:3111 python tests/ui_checks.py
"""
import os, sys, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE_URL', 'http://127.0.0.1:3111')
H = {'Origin': BASE}
PW = 'ui-check-password-1!'
results = []

def check(name, ok, info=''):
    results.append(ok)
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

def session(browser, user, titles=()):
    ctx = browser.new_context(viewport={'width': 1366, 'height': 768}, service_workers='block')
    r = ctx.request.post(BASE + '/api/auth/register', data={'username': user, 'password': PW}, headers=H)
    assert r.ok, r.text()
    uid = ctx.request.get(BASE + '/api/auth/status').json()['user']['id']
    ctx.request.post(BASE + '/api/onboarding/complete', data={}, headers=H)
    for t in titles:
        assert ctx.request.post(BASE + '/api/anime', data={'title': t, 'episodes_total': 12}, headers=H).ok
    page = ctx.new_page()
    page.add_init_script(f"localStorage.setItem('moonlit:tutorial_done:u{uid}','1')")
    return ctx, page

with sync_playwright() as p:
    b = p.chromium.launch()
    stamp = str(int(time.time()))[-6:]
    ctx, pg = session(b, 'ui' + stamp, ['Alpha Fixture', 'Beta Fixture', 'Gamma Fixture'])

    calls = []
    pg.on('request', lambda r: calls.append(r.url) if '/api/calendar' in r.url else None)
    pg.goto(BASE); pg.wait_for_timeout(2500)
    check('calendar is requested once on first load', len(calls) == 1, len(calls))

    def open_detail():
        pg.goto(BASE + '/#watchlist'); pg.wait_for_timeout(1200)
        pg.get_by_text('Beta Fixture').first.click(); pg.wait_for_timeout(900)

    dialogs = lambda: pg.locator('[aria-modal="true"]').count()
    open_detail()
    escaped = 0
    for _ in range(50):
        pg.keyboard.press('Tab')
        escaped += pg.evaluate("!document.activeElement?.closest('[aria-modal=true]')")
    check('Tab stays inside the dialog', escaped == 0, escaped)

    pg.keyboard.press('Control+k'); pg.wait_for_timeout(900)
    stacked = dialogs()
    pg.keyboard.press('Escape'); pg.wait_for_timeout(900)
    check('Escape closes only the top dialog', stacked == 2 and dialogs() == 1, f'{stacked}->{dialogs()}')

    pg.locator('[aria-modal="true"]').focus()
    pg.keyboard.press('1'); pg.wait_for_timeout(500)
    check('shortcuts do not act behind a dialog', pg.evaluate('location.hash') == '#watchlist', pg.evaluate('location.hash'))

    pg.keyboard.press('Escape'); pg.wait_for_timeout(900)
    check('page scroll is unlocked after dialogs close', pg.evaluate('document.body.style.overflow') != 'hidden')

    open_detail()
    remove = pg.get_by_role('button', name='Remove from Library')
    remove.scroll_into_view_if_needed(); remove.click(); pg.wait_for_timeout(600)
    pg.wait_for_timeout(1000)
    titles = lambda: [a['title'] for a in ctx.request.get(BASE + '/api/watchlist?filter=library').json()['items']]
    check('delete removes the title', 'Beta Fixture' not in titles(), titles())
    pg.get_by_role('button', name='Undo').click(); pg.wait_for_timeout(1500)
    check('Undo toast restores the title', 'Beta Fixture' in titles(), titles())

    for label, pattern, route in [
        ('recommendations', '**/api/discover**', 'discover'),
        ('your tier list', '**/api/tiers', 'tiers'),
        ('your analytics', '**/api/analytics**', 'insights'),
        ('friends and lists', '**/api/social/overview', 'social'),
    ]:
        c2 = b.new_context(viewport={'width': 1366, 'height': 768}, service_workers='block', storage_state={'cookies': ctx.cookies(), 'origins': []})
        q = c2.new_page(); errors = []
        q.on('pageerror', lambda e: errors.append(str(e)))
        fail = lambda r: r.fulfill(status=500, content_type='application/json', body='{"error":"Simulated outage"}')
        q.route(pattern, fail)
        q.goto(f'{BASE}/#{route}'); q.wait_for_timeout(2500)
        alert = q.get_by_role('alert').filter(has_text=label)
        shown = alert.count() == 1 and not errors
        check(f'{route}: failed load shows an error', shown, errors or 'no alert')
        if shown:
            q.unroute(pattern); alert.get_by_role('button', name='Retry').click(); q.wait_for_timeout(2500)
            check(f'{route}: Retry recovers', alert.count() == 0)
        c2.close()

    # Sign out, then sign in as someone else in the same tab: nothing of the first account may show
    other = b.new_context(service_workers='block')
    assert other.request.post(BASE + '/api/auth/register', data={'username': 'uj' + stamp, 'password': PW}, headers=H).ok
    other.request.post(BASE + '/api/onboarding/complete', data={}, headers=H); other.close()
    pg.goto(BASE + '/#account'); pg.wait_for_timeout(1500)
    pg.get_by_role('button', name='Account Security').click(); pg.wait_for_timeout(600)
    pg.get_by_role('button', name='Sign Out of').click()
    pg.wait_for_timeout(1500)
    pg.route('**/api/discover**', lambda r: (time.sleep(4), r.continue_()))
    pg.locator('input[autocomplete="username"]').fill('uj' + stamp)
    pg.locator('input[type="password"]').first.fill(PW)
    pg.locator('input[type="password"]').first.press('Enter')
    pg.wait_for_timeout(1500)
    pg.evaluate("location.hash='discover'"); pg.wait_for_timeout(500)
    check("next account never sees the previous account's feed", pg.get_by_text('Fixture').count() == 0)
    b.close()

print(f'{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
