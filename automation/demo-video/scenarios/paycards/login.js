'use strict';
/**
 * B10-61985 — dashboard login / logout, main flows with narration:
 * redirect when logged out (#7) · no sign-up / forgot password (#6) · required fields (#5) · wrong password & unknown user (#4)
 * · masked password + eye (#3) · login with Enter (#1, #2) · signed-in user opening /login (#8) · user menu + logout (#9)
 * · Back after logout (#10).
 */
const k = require('./_common');

module.exports = {
  meta: {
    order: 1, title: k.TITLE, footer: k.FOOTER,
    scenario: 'Login & logout',
    stories: ['B10-61985 Dashboard login'],
    summary: 'A new dashboard for creating and managing Pay notification cards. Staff accounts come from the backend and sign in with username and password.',
    intro: 'This demo covers the login story of the new Pay notification cards dashboard. Staff accounts are created by the backend, and people sign in with a username and a password.',
    endTitle: 'Login & logout',
    endSummary: 'Only backend-created accounts get in. Logging out ends the session: Back and deep links lead to the login page.',
    outro: 'That is login and logout. Only accounts created by the backend can get in, and logging out really ends the session.',
  },

  narration: {
    redirect: 'This is the new dashboard for Pay notification cards. I open the cards page directly while logged out, and the dashboard sends me to the login page instead.',
    nosignup: 'There is no sign up link and no forgot password link. Accounts only come from the backend.',
    empty: 'If I press Login with both fields empty, nothing is submitted. Both fields are marked as required.',
    wrong: 'Now a real username with a wrong password. The dashboard refuses it with a general message, and I stay on the login page.',
    unknown: 'An unknown username gets exactly the same message, so the page never reveals which part was wrong.',
    mask: 'The password is hidden while I type. The eye icon shows it, and tapping it again hides it.',
    enter: 'With the right password I press Enter instead of clicking the button. That works too, and I land on the cards list.',
    menu: 'The signed in user\'s name sits in the menu at the top right.',
    keep: 'If I open the login address again while I\'m signed in, the dashboard keeps my session and takes me back to the cards list.',
    logout: 'To leave, I open the menu at the top right and choose Logout. I\'m back on the login page.',
    back: 'Pressing the browser\'s Back button doesn\'t bring the dashboard back. The session is over, so I stay on the login page.',
  },

  async prepare(c) {
    await c.pc.gotoLogin(c.page); // the take opens on the dashboard, not a blank tab
  },

  async run(c) {
    const { page: p, b, pc } = c;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 1800, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const loginBtn = () => p.getByRole('button', { name: /^\s*Login\s*$/ });
    const pwd = () => p.locator('input[type=password], input#password').first();

    // 1 · access control
    await c.beat('redirect', 'Opening a dashboard page while logged out goes to Login', `${pc.URL.replace('https://', '')}/cards → /login`);
    await p.goto(pc.URL + '/cards');
    await p.locator('#username').waitFor({ timeout: 30000 });
    await b.ensureDemo(p); await sleep(600);
    await hl(p.locator('form'), 'Redirected to Login', 2600);
    await c.beat('nosignup', 'No sign-up and no forgot-password link', 'Accounts are created from the backend');
    await hl(p.locator('form'), 'Username + password only', 3000);
    await b.unhighlight(p);

    // 2 · refused logins
    await c.beat('empty', 'Empty fields are not submitted', 'Both fields are required');
    await b.click(p, loginBtn(), { after: 900 });
    await hl(p.locator('form .fields'), 'Required', 2200);
    await c.beat('wrong', 'A wrong password is refused', `${pc.ACCOUNTS.a.user} · wrong password`);
    await b.type(p, p.locator('#username'), pc.ACCOUNTS.a.user, { delay: 45 });
    await b.type(p, pwd(), 'Wrong-pass-123', { delay: 45 });
    await b.click(p, loginBtn(), { after: 1200 });
    const err = p.getByText('Invalid username or password.');
    await err.waitFor({ timeout: 10000 });
    await hl(err, 'Invalid username or password.', 2400);
    await c.beat('unknown', 'An unknown username gets the same message');
    await b.type(p, p.locator('#username'), 'unknown.user', { delay: 45 });
    await b.type(p, pwd(), 'AnyPassword1', { delay: 45 });
    await b.click(p, loginBtn(), { after: 1200 });
    await hl(err, 'Same message', 2200);
    await b.unhighlight(p);

    // 3 · masked password, Enter to submit
    await c.beat('mask', 'The password is masked; the eye icon shows and hides it');
    await b.type(p, p.locator('#username'), pc.ACCOUNTS.a.user, { delay: 35 });
    await b.type(p, pwd(), pc.ACCOUNTS.a.pass, { delay: 40 });
    const eye = p.locator('form mat-form-field').nth(1).locator('button, [role=button], mat-icon, app-icon').last();
    await hl(p.locator('form mat-form-field').nth(1), 'Masked', 1500);
    await b.click(p, eye, { after: 1300 });
    await hl(p.locator('form mat-form-field').nth(1), 'Shown', 1500);
    await b.click(p, eye, { after: 900 });
    await b.unhighlight(p);
    await c.beat('enter', 'Enter submits the form, like the Login button', 'The cards list opens');
    await p.locator('input[type=password], input#password').first().focus().catch(() => {});
    await p.keyboard.press('Enter');
    await p.waitForURL(/\/cards/, { timeout: 30000 });
    await p.waitForLoadState('networkidle').catch(() => {});
    await sleep(1200); await b.ensureDemo(p);
    await hl(p.getByRole('heading', { name: /Pay notification cards/ }).first(), 'Cards list', 2200);
    await c.beat('menu', 'The signed-in user is shown at the top right');
    await hl(p.locator('app-user-menu button.profile'), 'QA Automation A', 2400, { below: true });
    await b.unhighlight(p);

    // 4 · already signed in
    await c.beat('keep', 'Opening the login page while signed in keeps the session', '/login → back to the cards list');
    await p.goto(pc.URL + '/login');
    await p.waitForURL(/\/cards/, { timeout: 15000 }).catch(() => {});
    await p.waitForLoadState('networkidle').catch(() => {});
    await sleep(1200); await b.ensureDemo(p);
    await hl(p.getByRole('heading', { name: /Pay notification cards/ }).first(), 'Still signed in', 2200);
    await b.unhighlight(p);

    // 5 · logout
    await c.beat('logout', 'Log out from the menu at the top right');
    await pc.logout(p);
    await hl(p.locator('form'), 'Login page', 2000);
    await c.beat('back', 'Browser Back after logout stays on Login', 'The session has ended');
    await p.goBack().catch(() => {});
    await p.waitForLoadState('networkidle').catch(() => {});
    await sleep(1500); await b.ensureDemo(p);
    await hl(p.locator('form'), 'Still on Login', 2600);
    await b.unhighlight(p);
    await c.voiceDone();
    c.rec.clear();
  },
};
