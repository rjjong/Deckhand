function collectionSettingsFieldsHtml() {
  return `<div id="collectionSettingsBody" class="scanner-settings">
      <label class="scanner-setting-toggle" for="hideCollectionFolderPrices">
        <span><strong>Hide binder and folder prices</strong><small>Show card counts without total values on collection tiles.</small></span>
        <input type="checkbox" id="hideCollectionFolderPrices" ${state.hideCollectionFolderPrices ? 'checked' : ''}>
      </label>
      ${
        foilTilt
          ? `<label class="scanner-setting-toggle" for="foilTilt">
        <span><strong>Tilt foil cards</strong><small>Move your phone to shift the foil glare. Uses motion sensors on this device only. Paused when Reduce Motion is on.</small></span>
        <input type="checkbox" id="foilTilt" aria-describedby="foilTiltStatus" ${foilTilt.enabled ? 'checked' : ''}>
      </label><small id="foilTiltStatus" role="status"></small>`
          : ''
      }
  </div>`;
}

function wireCollectionSettings(dialog) {
  const toggle = dialog.querySelector('#foilTilt');
  if (toggle) {
    const status = dialog.querySelector('#foilTiltStatus');
    const help = /Android/.test(navigator.userAgent)
      ? 'In Brave, check Settings → Site settings → Motion sensors. Allow access for mtgdeckhand.com, then reload and try again.'
      : 'Check motion access in your browser’s site settings, then reload and try again.';
    let stopCheck;
    function checkReadings() {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        status.textContent = 'Tilt is paused while Reduce Motion is on.';
        return;
      }
      status.textContent = 'Tilt your phone to check sensor access…';
      const finish = (message) => {
        stopCheck();
        status.textContent = message;
      };
      const sample = ({ beta, gamma }) => {
        if (Number.isFinite(beta) && Number.isFinite(gamma)) finish('Motion readings received.');
      };
      const timer = setTimeout(() => finish('No motion readings received. ' + help), 3000);
      stopCheck = () => {
        clearTimeout(timer);
        window.removeEventListener('deviceorientation', sample);
      };
      window.addEventListener('deviceorientation', sample);
    }
    toggle.addEventListener('change', async () => {
      stopCheck?.();
      status.textContent = '';
      const result = foilTilt.set(toggle.checked);
      toggle.disabled = true;
      const problem = await result;
      toggle.checked = foilTilt.enabled;
      toggle.disabled = false;
      if (!dialog.isConnected) return;
      if (problem) {
        const messages = {
          denied: 'The browser denied motion access.',
          blocked: 'The browser blocked the permission request.',
          unavailable: 'The browser could not request motion access.',
        };
        status.textContent = messages[problem] + ' ' + help;
      } else if (toggle.checked) checkReadings();
    });
  }
  dialog.querySelector('#hideCollectionFolderPrices').addEventListener('change', (event) => {
    state.hideCollectionFolderPrices = event.target.checked;
    persistSettings();
  });
}

function wantsNoticeFieldsHtml() {
  const settings = wantsNoticeSettings();
  return `<div class="scanner-settings" id="wantsNotifications">
    <label class="scanner-setting-toggle">
      <span><strong>Remind me about Wants</strong>
      <small>Tap a bell in Wants to watch a card. Get reminders at the chosen local time or when you next open Deckhand.</small></span>
      <input type="checkbox" id="wantsNotifyEnabled" ${settings.enabled ? 'checked' : ''}>
    </label>
    <div id="wantsSchedule" ${settings.enabled ? '' : 'hidden'}>
      <label class="scanner-setting-field"><span>Local time</span>
        <span class="scanner-setting-number"><input type="time" required id="wantsNotifyTime" value="${settings.time}"></span>
      </label>
      <label class="scanner-setting-field"><span>Repeat every (days)</span>
        <span class="scanner-setting-number"><input type="number" inputmode="numeric" id="wantsNotifyDays" required min="1" max="365" value="${settings.days}"></span>
      </label>
      ${'Notification' in window && 'serviceWorker' in navigator ? `
        <label class="scanner-setting-toggle">
          <span><strong>Use device notifications</strong><small>Requires permission and Deckhand running in the browser. Otherwise reminders appear in the app.</small></span>
          <input type="checkbox" id="wantsNotifySystem" ${settings.system && Notification.permission === 'granted' ? 'checked' : ''}>
        </label>
        <small id="wantsNotifyStatus" role="status"></small>` : ''}
    </div>
    ${menuCardHtml('clearWantsAlerts', ICONS.bell, 'Clear all Wants alerts', '')}
  </div>`;
}

function wireWantsNoticeSettings(dialog) {
  const enabled = dialog.querySelector('#wantsNotifyEnabled');
  const time = dialog.querySelector('#wantsNotifyTime');
  const days = dialog.querySelector('#wantsNotifyDays');
  const system = dialog.querySelector('#wantsNotifySystem');
  const clear = dialog.querySelector('#clearWantsAlerts');
  const paint = () => {
    const count = Object.keys(pwAll()).length;
    clear.disabled = !count;
    clear.querySelector('.l2').textContent = count
      ? `${count} watched ${count === 1 ? 'card' : 'cards'}`
      : 'No watched cards';
  };
  paint();
  clear.onclick = () => confirmSettingsClear(
    dialog, clear, 'Clear all Wants alerts?',
    'Remove all price targets from the notification list? Your Wants, decks and collection will stay unchanged.',
    () => {
      state._pw = {};
      pwSave();
      localStorage.setItem(WANTS_NOTICE_KEY, JSON.stringify({ ...wantsNoticeSettings(), last: null }));
      refreshWantsBells();
      paint();
      toast('Wants alerts cleared.');
    },
    'Clear alerts',
  );
  const save = () => {
    const current = wantsNoticeSettings();
    if (!time.checkValidity()) time.value = current.time;
    if (!days.checkValidity()) days.value = current.days;
    const updated = {
      ...current, enabled: enabled.checked, time: time.value,
      days: days.valueAsNumber, system: !!system?.checked,
    };
    localStorage.setItem(WANTS_NOTICE_KEY, JSON.stringify(updated));
    dialog.querySelector('#wantsSchedule').hidden = !enabled.checked;
    if (current.enabled !== updated.enabled) {
      refreshWantsBells();
      pwTellNative();
    }
  };
  for (const input of [enabled, time, days]) input.addEventListener('change', save);
  system?.addEventListener('change', async () => {
    const status = dialog.querySelector('#wantsNotifyStatus');
    status.textContent = '';
    if (system.checked) {
      system.checked = await requestDeviceNotificationPermission();
      if (!system.checked) status.textContent = 'Notifications are blocked. Reminders will appear in Deckhand.';
    }
    save();
  });
}
