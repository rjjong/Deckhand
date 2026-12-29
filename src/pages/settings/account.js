// Optional account and cloud-sync screens.

const MIN_ACCOUNT_PASSWORD_LENGTH = 10;

function accountErrorMessage(error) {
  return (
    {
      google_invalid: 'Google sign-in expired or could not be verified. Please try again.',
      google_email: 'Choose the Google account with the same email as your Deckhand account.',
      google_linked: 'This Google or Deckhand account is already linked.',
      google_existing:
        'Sign in with your Deckhand password first, then choose Link Google account in Account & Sync.',
      google_verify:
        'Create a Deckhand account by email and verify it first, then link Google in Account & Sync.',
      credentials: 'The email or password is incorrect.',
      email: 'Enter a valid email address.',
      password: `Use a password with ${MIN_ACCOUNT_PASSWORD_LENGTH}–128 characters.`,
      username: 'To create an account, choose Sign up and enter a username of up to 40 characters without @.',
      email_unverified:
        'Verify your email before signing in. You can request another verification email below.',
      email_not_configured:
        'Account email is not configured on this server yet. You can keep using Deckhand locally and make backups.',
      rate_limited: 'Too many attempts. Please wait before trying again.',
      busy: 'The server is busy. Please try again shortly.',
      invalid_link: 'This link has expired or was already used. Request a new email.',
      signin_required: 'Sign in again to continue.',
      csrf: 'Your session changed. Close this panel and sign in again.',
      storage: 'Could not prepare local storage. Your existing data is still kept.',
      change:
        'The server could not accept part of your saved data. Your local changes are kept. Update Deckhand to retry.',
      size: 'This account has reached the cloud storage limit. Your local data is still kept.',
      revision: 'The cloud save changed unexpectedly. Your local changes are kept for retry.',
    }[error.message] || 'Could not connect. Your local data is still kept; please try again.'
  );
}

function openAccountSheet(mode, token, startup = false) {
  const showBackups = mode === 'backups';
  const signed = accountSession?.user?.id === ACCOUNT_OWNER;
  if (!mode || showBackups || (mode === 'profile' && !signed)) mode = signed ? 'profile' : 'login';
  const existing = reusableDialog('accountSheet');
  if (existing && !startup) {
    if (showBackups) existing.querySelector('#bkSave')?.focus();
    return;
  }
  if (existing) {
    const active = state.overlayStack.at(-1);
    if (active?.id === 'accountSheet') active.closeFn();
    existing.remove();
  }
  const trigger = document.activeElement;
  const root = document.createElement('div');
  root.id = 'accountSheet';
  root.className = 'deckpick-scrim';
  root.innerHTML = /* HTML */ `<section
    class="deckpick transfer-dialog account-dialog"
    role="dialog"
    aria-modal="true"
    aria-label="Account & Sync"
  >
    ${transferHeaderHtml('Account & Sync', '', 'accountClose', '', 'Close account')}
    <div class="transfer-body" id="accountBody"></div>
    <footer class="account-sync-status" role="status" hidden></footer>
  </section>`;
  let pendingGoogle;
  let originalUsername;
  let usernameDraft = '';
  const rememberUsername = () => {
    const input = root.querySelector('#accountProfile #accountUsername');
    if (input) usernameDraft = input.value;
  };
  const saveUsername = () => {
    rememberUsername();
    const username = usernameDraft.normalize('NFC').trim();
    if (!username || originalUsername === undefined || originalUsername === username)
      return accountUsernameWrite?.task;
    originalUsername = username;
    return saveAccountUsername(username);
  };
  brSheetOpen(
    root,
    'accountSheet',
    () => {
      pendingGoogle?.();
      saveUsername();
      if (trigger?.isConnected && !trigger.closest('[inert]'))
        trigger.focus({ preventScroll: true });
    },
    startup,
  );
  const close = () => brSheetClose('accountSheet');
  root.querySelector('#accountClose').onclick = close;
  root.onclick = (event) => {
    if (event.target === root) close();
  };
  wireAppDialogKeys(root, close);
  const draw = (next) => {
    rememberUsername();
    pendingGoogle?.();
    mode = next;
    root.dataset.accountView = mode;
    const profile = mode === 'profile',
      password = ['login', 'register', 'reset'].includes(mode);
    const email = ['login', 'register', 'forgot', 'resend'].includes(mode);
    if (profile && originalUsername === undefined) {
      originalUsername = accountUsernameWrite?.username ?? accountSession.user.username ?? '';
      usernameDraft = originalUsername;
    }
    const title = {
      register: 'Create your account',
      forgot: 'Reset your password',
      resend: 'Verify your email',
      verify: 'Verify your email',
      reset: 'Choose a new password',
    }[mode];
    const action = {
      login: 'Sign in',
      register: 'Create account',
      forgot: 'Send reset email',
      resend: 'Send verification email',
      verify: 'Verify email',
      reset: 'Save new password',
    }[mode];
    root.querySelector('#accountBody').innerHTML =
      /* HTML */ `${profile || mode === 'login' ? '' : `<h3>${title}</h3>`}
        ${
          profile
            ? `<div id="accountProfile" class="account-form">
          <div class="account-email-row"><label for="accountEmail">Email</label>
          ${accountSession.user.googleLinked ? '<small>Google linked</small>' : '<button type="button" class="account-google" id="accountGoogle" hidden><img src="./assets/images/google-g.svg" width="16" height="16" alt="" />Link Google account</button>'}</div>
          <input id="accountEmail" type="email" value="${escapeHtml(accountSession.user.email).replaceAll('"', '&quot;')}" readonly />
          ${accountUsernameHtml(usernameDraft, false)}
          <label for="pgHandle">User id</label>
          <input readonly id="pgHandle" value="${groupStatus?.me?.handle || ''}" />
        </div>`
            : `${['login', 'register'].includes(mode) ? '' : `<p>${mode === 'verify' ? 'Confirm your email address to enable cloud saving.' : mode === 'reset' ? 'This changes your password and signs out your other sessions.' : 'Your decks and collection stay available on this device while you are offline.'}</p>`}
      <form id="accountForm" class="account-form">
        ${mode === 'login' && !inviteShown ? peerShareLink(groupInvite) : ''}
        ${
          ['login', 'register'].includes(mode)
            ? `<button type="button" class="account-google" id="accountGoogle" hidden><img src="./assets/images/google-g.svg" width="20" height="20" alt="" />${mode === 'register' ? 'Sign up with Google' : 'Sign in with Google'}</button>
        `
            : ''
        }
        ${['login', 'register'].includes(mode) && !ACCOUNT_OWNER ? `<label class="account-include"><input type="checkbox" id="accountInclude" checked /><span>Include local decks and collection on first sign-in.</span></label>` : ''}
        ${['login', 'register'].includes(mode) ? '<div class="account-google-divider">or use email</div>' : ''}
        ${email ? `<label for="accountEmail">Email</label><input id="accountEmail" name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required value="${escapeHtml(syncState()?.email || '')}" />` : ''}
        ${mode === 'register' ? accountUsernameHtml() : ''}
        ${password ? `<label for="accountPassword">${mode === 'login' ? 'Password' : 'New password'}</label><input id="accountPassword" name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" ${mode !== 'login' ? `minlength="${MIN_ACCOUNT_PASSWORD_LENGTH}"` : ''} maxlength="128" required />` : ''}
        ${['register', 'reset'].includes(mode) ? `<label for="accountConfirm">Confirm password</label><input id="accountConfirm" name="confirm" type="password" autocomplete="new-password" minlength="${MIN_ACCOUNT_PASSWORD_LENGTH}" maxlength="128" required /><small>Use ${MIN_ACCOUNT_PASSWORD_LENGTH}–128 characters. Spaces and password managers are welcome.</small>` : ''}
        <button type="submit" class="primary-btn" id="accountSubmit">${action}</button>
      </form>`
        }
        <p class="account-status" id="accountStatus" role="status" aria-live="polite"></p>
        <div class="account-links${profile ? ' account-profile-actions' : ''}">
          ${profile ? '<button type="button" class="ghost-btn" data-account-mode="forgot">Reset password</button><button type="button" class="ghost-btn" id="accountLogout">Sign out</button>' : `<button type="button" class="ghost-btn" data-account-mode="${mode === 'login' ? 'register' : 'login'}">${mode === 'login' ? 'Create an account' : 'Back to sign in'}</button>${mode === 'login' ? '<button type="button" class="ghost-btn" data-account-mode="forgot">Forgot password?</button><button type="button" class="ghost-btn" data-account-mode="resend">Resend verification email</button>' : ''}`}
        </div>
        ${profile || mode === 'login' ? accountBackupHtml() : ''}
        ${profile ? '<small class="sync-disclosure">Deckhand automatically reports sync errors and stack traces to the developer. Reports exclude your card data.</small>' : ''}`;
    const footer = root.querySelector('.account-sync-status');
    footer.hidden = !profile;
    footer.innerHTML = profile
      ? `<p id="accountSyncIssue">${escapeHtml(syncIssueLabel())}</p>
        <p id="syncLastLine">${escapeHtml(syncLastLabel())}</p>`
      : '';
    wireAccountBackup(root, saveUsername);
    root.querySelectorAll('#accountPassword, #accountConfirm').forEach(input => {
      const row = document.createElement('div');
      row.className = 'password-row';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', input.id);
      function reveal(visible) {
        input.type = visible ? 'text' : 'password';
        toggle.textContent = visible ? 'Hide' : 'Show';
        toggle.setAttribute('aria-label', toggle.textContent +
          (input.id === 'accountConfirm' ? ' password confirmation' : ' password'));
      }
      reveal(false);
      toggle.onclick = () => reveal(input.type === 'password');
      input.replaceWith(row);
      row.append(input, toggle);
    });
    root.querySelectorAll('[data-account-mode]').forEach((button) => {
      button.onclick = () => draw(button.dataset.accountMode);
    });
    if(profile) void refreshPlaygroup();
    const googleButton = root.querySelector('#accountGoogle');
    if (googleButton)
      accountRefresh().then(() => {
        if (accountGoogleReady) googleButton.hidden = false;
      });
    const status = root.querySelector('#accountStatus');
    const run = async (task) => {
      if (accountChanging) return;
      accountChanging = true;
      root.setAttribute('aria-busy', 'true');
      root.querySelectorAll('button:not(#accountClose)').forEach((button) => {
        button.disabled = true;
      });
      status.textContent = 'Please wait…';
      try {
        await task(status);
      } catch (error) {
        status.textContent = accountErrorMessage(error);
      } finally {
        accountChanging = false;
        root.removeAttribute('aria-busy');
        root.querySelectorAll('button').forEach((button) => {
          button.disabled = false;
        });
      }
    };
    const finishLogin = async (result, includeLocal) => {
      accountSessionGeneration++;
      accountSession = result;
      if (await accountPrepareWorkspace(result.user, includeLocal)) return;
      if (groupInvite && !inviteShown) {
        closeOverlayThen(() => refreshPlaygroup());
      } else draw('profile');
    };
    googleButton?.addEventListener('click', () => {
      pendingGoogle?.();
      const id = crypto.randomUUID();
      const channel = new BroadcastChannel(id);
      const timeout = setTimeout(() => {
        pendingGoogle?.();
        status.textContent = accountErrorMessage(new Error('google_invalid'));
      }, 300000);
      pendingGoogle = () => {
        clearTimeout(timeout);
        channel.close();
        pendingGoogle = null;
      };
      channel.onmessage = ({ data }) => {
        pendingGoogle();
        if (!googleButton.isConnected) return;
        const includeLocal = !!root.querySelector('#accountInclude')?.checked;
        run(async () => {
          if (data.error) throw new Error(data.error);
          if (profile) await saveUsername();
          const result = await accountCall({
            op: profile ? 'google-link' : 'google-login',
            credential: data.credential,
            username:
              mode === 'register' ? root.querySelector('#accountUsername')?.value : undefined,
          });
          if (profile) {
            accountSessionGeneration++;
            accountSession = { ...accountSession, user: result.user };
            draw('profile');
          } else await finishLogin(result, includeLocal);
        });
      };
      status.textContent =
        'Continue in the Google sign-in window. Allow pop-ups if it did not open.';
      window.open('/api/google-login#' + id, '_blank', 'noopener,popup,width=480,height=560');
    });
    root.querySelector('#accountForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const emailValue = root.querySelector('#accountEmail')?.value.trim();
      const passwordValue = root.querySelector('#accountPassword')?.value;
      const username = root.querySelector('#accountUsername')?.value;
      const confirm = root.querySelector('#accountConfirm');
      if (confirm && [...passwordValue].length < MIN_ACCOUNT_PASSWORD_LENGTH) {
        status.textContent = accountErrorMessage(new Error('password'));
        return;
      }
      if (confirm && confirm.value !== passwordValue) {
        status.textContent = 'The passwords do not match.';
        return;
      }
      const includeLocal = root.querySelector('#accountInclude')?.checked || false;
      run(async () => {
        const result = await accountCall({
          op: mode,
          email: emailValue,
          password: passwordValue,
          username,
          token,
        });
        root.querySelectorAll('#accountPassword, #accountConfirm').forEach((input) => {
          input.value = '';
        });
        if (mode === 'login') {
          await finishLogin(result, includeLocal);
        } else if (mode === 'verify' || mode === 'reset') {
          const completed = mode;
          if (completed === 'reset') {
            accountSessionGeneration++;
            accountSession = null;
            if (syncState()?.accountId) {
              syncState().err = 'signin_required';
              syncSaveState();
            }
          }
          token = null;
          draw('login');
          root.querySelector('#accountStatus').textContent =
            completed === 'verify'
              ? 'Email verified. You can sign in now.'
              : 'Password saved. Sign in with your new password.';
        } else status.textContent = result.message;
      });
    });
    root.querySelector('#accountLogout')?.addEventListener('click', () =>
      run(async () => {
        await saveUsername();
        await syncRun('logout');
        try {
          await accountCall({ op: 'logout' });
        } catch (error) {
          if (error.message !== 'signin_required') throw error;
        }
        clearTimeout(_syncTimer);
        _syncController?.abort();
        await detachDailyPush();
        _lsDelRaw.call(localStorage, ACCOUNT_OWNER_KEY);
        location.reload();
      }),
    );
  };
  draw(mode);
  root
    .querySelector(showBackups ? '#bkSave' : '#accountClose')
    .focus({ preventScroll: !showBackups });
  if (!['verify', 'reset'].includes(mode)) accountRefresh();
}

function accountUsernameHtml(username = '', showHint = true) {
  return `<label for="accountUsername">Username</label>
    <input id="accountUsername" name="username" type="text" autocomplete="nickname"
      maxlength="40"${showHint ? ' required' : ''}${showHint ? ' aria-describedby="accountUsernameHint"' : ''}
      value="${escapeHtml(username).replace(/"/g, '&quot;')}" />
    ${showHint ? '<small id="accountUsernameHint">Shown on decks you share.</small>' : ''}`;
}
