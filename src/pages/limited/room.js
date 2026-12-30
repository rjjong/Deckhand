// Scope dismissal to this seat and start time, so a reschedule offers a new entry.
function limitedCalendarPrompt(e) {
  if (
    e.status !== 'in' ||
    !e.me ||
    !e.startAt ||
    !e.calendarEnd ||
    localStorage.getItem('le-calendar:' + e.me) === String(e.startAt)
  )
    return '';
  return `<section class="le-box le-stack"><h2>Add this event to your calendar?</h2>
    <p>${leDate(e.startAt)}</p>
    <div class="le-buttons">${leButton('calendar', 'Add to calendar', 'primary')}${leButton('skip-calendar', 'Not now')}</div></section>`;
}

function limitedCalendarFile(e) {
  const date = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const text = (value) => value.replace(/[,;\\]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
  // iCalendar content lines wrap after 75 UTF-8 bytes, including continuation spaces.
  const encoder = new TextEncoder();
  function fold(line) {
    let output = '',
      length = 0;
    for (const char of line) {
      const bytes = encoder.encode(char).length;
      if (length + bytes > 75) {
        output += '\r\n ';
        length = 1;
      }
      output += char;
      length += bytes;
    }
    return output;
  }
  const url = 'https://mtgdeckhand.com/g/draft-' + e.id;
  const content = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Deckhand//Events//EN',
    'BEGIN:VEVENT',
    'UID:limited-' + e.id + '@mtgdeckhand.com',
    'DTSTAMP:' + date(Date.now()),
    'DTSTART:' + date(e.startAt),
    ...(e.mode === 'casual' ? [] : ['DTEND:' + date(e.calendarEnd)]),
    'SUMMARY:' + text(e.name),
    'LOCATION:' + text(e.location || ''),
    'DESCRIPTION:' +
      text(
        leKind(e) +
          (e.setName ? ' · ' + e.setName : e.bracket ? ' · Bracket ' + e.bracket : '') +
          '\n' +
          url,
      ),
    'URL:' + url,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
  link.download = 'Deckhand-' + e.id + '.ics';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

function limitedRoom(e) {
  const host = leHost(e),
    draft = e.kind === 'draft';
  const constructed = e.kind === 'constructed',
    casual = e.mode === 'casual';
  const steps = constructed
    ? ['Lobby', 'Rounds', 'Results']
    : ['Lobby', ...(draft ? ['Draft'] : []), 'Build', 'Rounds', 'Results'];
  const index =
    e.phase === 'lobby'
      ? 0
      : e.phase === 'round'
        ? steps.length - 2
        : leDone(e)
          ? steps.length - 1
          : e.phase === 'build'
            ? steps.length - 3
            : 1;
  const banner = `<header class="le-banner">
    ${leArtwork(e)}
    <div><h1>${constructed ? fmtLabelOf(e.format) + (e.bracket ? ' · Bracket ' + e.bracket : '') : leText(e.setName || 'Mixed sets')}</h1>
      <p>${leDate(e.startAt)}${e.location ? ' · ' + leText(e.location) : ''}</p>
      <small>Hosted by ${leText(e.organizer)}${constructed ? ' · ' + e.capacity + ' players' : ''}</small></div>
    </header>`;
  if (!host && e.status !== 'in') return banner + leInvitation(e);
  const roster = leRoster(e);
  const pending = roster.filter((p) => e.bracket && p.bracket !== e.bracket);
  const registered = roster.filter((p) => !p.guest);
  const seat = e.seats.indexOf(e.me);
  const organizer = host && !leDone(e);
  const heading = `<div class="le-stages">${steps.map((s, i) => `<span class="${i <= index ? 'past' : ''}" ${i === index ? 'aria-current="step"' : ''}>${s}</span>`).join('')}</div>`;
  const members = e.players
    .map((p) => {
      const lead = p.id === e.host;
      const label = [
        lead ? 'Organizer' : '',
        p.guest ? 'Guest' : '',
        p.accountless ? 'Guest seat' : '',
        p.ghost ? 'Ghost' : '',
        { declined: 'Declined', invited: 'Invited', requested: 'Requested', observer: 'Observing' }[
          p.status
        ],
        p.dropped ? 'Dropped' : '',
        pending.includes(p) ? 'Confirm bracket' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const controls = [];
      if (organizer && p.id !== e.me) {
        if (e.phase === 'lobby') {
          if (p.status === 'requested')
            controls.push(leButton('approve:' + p.id, 'Approve', '', roster.length >= e.capacity));
          if (p.guest && e.ghosting)
            controls.push(leButton('ghost:' + p.id, p.ghost ? 'Stop ghosting' : 'Ghost'));
          controls.push(leButton('remove:' + p.id, 'Remove', 'danger'));
        }
        if (p.status === 'in' && !p.dropped) {
          if (!p.guest && !p.accountless)
            controls.push(leButton('transfer:' + p.id, 'Make organizer'));
          if (e.phase === 'round' && e.matches.at(-1)?.some((t) => t.result && leAtTable(t, p.id)))
            controls.push(leButton('drop:' + p.id, 'Drop'));
        }
      }
      return leRow(
        leName(e, p.id) + (p.id === e.me ? ' <em>· You</em>' : ''),
        label,
        controls.length ? `<div class="le-buttons">${controls.join('')}</div>` : '',
      );
    })
    .join('');
  const participants = leSection(
    `Participants · ${roster.length} / ${e.capacity}`,
    members,
    e.phase === 'lobby' || casual,
    'players',
  );
  const controls =
    host && (e.ends || e.remaining)
      ? `<div class="le-buttons split">
    ${leButton(e.remaining ? 'resume' : 'pause', e.remaining ? 'Resume' : 'Pause', '', !e.remaining && !limitedLeft(e))}
    ${leButton('extend', '+1 min')}</div>`
      : '';
  const main = [],
    side = [];
  const clock = (title) =>
    `<div class="le-box le-focus"><h2>${title}</h2>${e.ends || e.remaining ? leClock(e) : ''}${controls}</div>`;
  const ghostPacks = leGhostPacks(e);
  const seatList = () =>
    leSection(
      'Seat order',
      e.seats
        .map((id, i) => leRow(i + 1 + ' · ' + leName(e, id), id === e.me ? 'Your seat' : ''))
        .join(''),
      e.phase === 'seating',
    );
  if (e.phase === 'lobby') {
    const mine = leMe(e);
    main.push(limitedCalendarPrompt(e));
    main.push(`<section class="le-box le-stack"><h2>${lePhase(e)}</h2>
      ${constructed ? '' : `<p>${e.packs} ${e.packs === 1 ? 'booster' : 'boosters'} · ${e.size} cards each · ${e.buildMinutes} min to build</p>`}
      ${
        casual
          ? '<p>Bring your deck and choose who to play when you arrive.</p>'
          : `<p>${e.rounds || 'Automatic'} ${e.rounds === 1 ? 'round' : 'rounds'} · ${e.roundMinutes} min · ${lePods(e.format) ? 'Multiplayer pods' : 'Best of ' + e.bestOf}</p>`
      }
      ${pending.includes(mine) ? leButton('bracket', 'Confirm my bracket ' + e.bracket + ' deck', 'primary') : ''}
      ${draft ? `<p>Pick timer ${e.pickTimer ? 'on' : 'off'}</p>` : ''}
      ${e.ghosting && mine?.status === 'in' ? leToggle('ghost', 'Play as ghost', mine.ghost) + `<small>${leGhostRules}</small>` : ''}
      ${
        host
          ? `<div class="le-buttons split">${leButton('invite', 'Invite players')}${leButton('edit', 'Settings')}</div>
        ${pending.length ? '<small>Waiting for players to confirm their deck bracket.</small>' : ''}
        ${leButton('start', 'Start event', 'primary wide', !casual && (roster.length < 2 || pending.length > 0))}`
          : leButton('decline', 'Leave event')
      }</section>`);
    side.push(participants);
  } else if (casual) {
    main.push(`<section class="le-box le-stack"><h2>${lePhase(e)}</h2>
      ${
        e.phase === 'casual'
          ? `<p>Choose your matchups at the table and play at your own pace.</p>
      ${host ? leButton('finish', 'Finish event', 'primary wide') : ''}`
          : ''
      }</section>`);
  } else if (e.phase === 'seating') {
    main.push(`<div class="le-box le-focus"><h2>${seat >= 0 ? 'Your seat · ' + (seat + 1) : 'Seating'}</h2>
      <div class="le-table"><span>Table</span>${e.seats
        .map((id, i) => {
          const angle = (i * 2 * Math.PI) / e.seats.length;
          return `<b class="${id === e.me ? 'mine' : ''}" style="top:${50 - 50 * Math.cos(angle)}%;left:${50 + 50 * Math.sin(angle)}%">${i + 1}</b>`;
        })
        .join('')}</div></div>`);
    if (host) main.push(leButton('next', 'Open first booster', 'primary wide'));
    side.push(seatList());
  } else if (e.phase === 'opening') {
    main.push(`<section class="le-box le-stack"><h2>${lePhase(e)}</h2>
      ${draft ? '<p>Keep this booster at your seat until the first pick.</p>' : ''}${ghostPacks}
      ${e.openingReady ? '' : '<p>Waiting for ghost players to record all cards.</p>'}
      ${host ? leButton('next', draft ? 'Start drafting' : 'Start deck construction', 'primary wide', !e.openingReady) : ''}</section>`);
    if (draft) side.push(seatList());
  } else if (['pick', 'review', 'build'].includes(e.phase)) {
    main.push(clock(lePhase(e)));
    if (e.phase === 'pick') {
      const step = e.pack % 2 ? 1 : -1;
      const neighbor = (direction) =>
        leName(e, e.seats[(seat + step * direction + e.seats.length) % e.seats.length]);
      const ready = e.ready.includes(e.me);
      main.push(`<section class="le-box le-focus"><h2>${step === 1 ? '← Pass left' : 'Pass right →'}</h2>
        ${seat < 0 ? '' : `<p>Receive from ${neighbor(-1)}</p><p>Pass to ${neighbor(1)}</p>`}
        ${
          e.pickTimer
            ? `<p>${e.ready.length} / ${registered.length} ready</p>
          ${host && roster.length > registered.length ? '<small>Check with guests before passing.</small>' : ''}
          ${seat < 0 ? '' : leButton('ready', ready ? 'Ready ✓ · Undo' : 'Ready', 'primary wide', !e.ends)}`
            : ''
        }</section>`);
    }
    if (e.phase === 'build') main.push('<p>40 cards minimum · Start with 17 lands</p>');
    if (host)
      main.push(
        e.phase === 'build'
          ? leButton('round', 'Start round 1', 'primary wide')
          : leButton(
              'next',
              e.phase === 'pick' && e.pickTimer
                ? 'Next pick'
                : e.pack < e.packs
                  ? 'Open next booster'
                  : 'Start deck construction',
              'wide',
            ),
      );
    if (draft) side.push(seatList());
  } else if (e.phase === 'round' || leDone(e)) {
    if (e.phase === 'cancelled') main.push('<h2>Event cancelled</h2>');
    leRounds(e, main, side, controls);
  }
  if (ghostPacks && e.phase !== 'opening')
    side.push(leSection('Opened boosters', ghostPacks, leDone(e)));
  if (e.phase !== 'lobby' && (organizer || !side.length)) side.push(participants);
  if (organizer)
    side.push(leSection('Organizer', leButton('cancel', 'Cancel event', 'danger'), false));
  return (
    banner +
    `<div class="le-wrap le-stack">${casual || e.phase === 'cancelled' ? '' : heading}
    <div class="le-columns"><div class="le-stack">${main.join('')}</div><div class="le-stack">${side.join('')}</div></div></div>`
  );
}
function leInvitation(e) {
  let body;
  if (e.phase !== 'lobby') body = 'This event is closed.';
  else if (e.status === 'requested')
    body =
      '<p>Waiting for the organizer to approve your seat.</p>' +
      leButton('decline', 'Withdraw request');
  else if (e.status === 'declined') body = 'You declined this invitation.';
  else if (e.status === 'invited')
    body =
      (e.ghosting
        ? leToggle('acceptGhost', 'Play as ghost', false) + `<small>${leGhostRules}</small>`
        : '') +
      leButton('accept', 'Accept invitation', 'primary') +
      leButton('decline', 'Decline');
  else if (!groupAccount() && !e.guests)
    body =
      '<p>The organizer requires an account for this event.</p>' +
      leButton('signin', 'Sign in', 'primary');
  else
    body = `<form class="le-stack">${groupAccount() ? '' : '<label>Your name<input name="username" autocomplete="nickname" maxlength="32" required></label>'}
    <button class="le-btn primary" ${groupAccount() ? '' : 'disabled'}>Request a seat</button></form>`;
  const rule =
    e.bracket && ['visitor', 'invited'].includes(e.status)
      ? `<p>By joining, you confirm you’ll bring a bracket ${e.bracket} deck.</p>`
      : '';
  return `<div class="le-wrap le-stack"><section class="le-box le-stack"><h2>${lePhase(e)}</h2>${rule}${body}</section></div>`;
}
function limitedRoomAction(e, op, id, pack) {
  const p = e.players.find((p) => p.id === id);
  const t = e.matches.flat().find((t) => t.id === id);
  const ask = (title, msg, ok, fields = {}) =>
    openInAppConfirm(
      msg,
      (yes) => {
        if (yes && limited.code === e.id) limitedAction(op, { rev: e.rev, ...fields });
      },
      { title, ok, icon: 'draft', danger: ['remove', 'drop', 'cancel'].includes(op) },
    );
  switch (op) {
    case 'calendar':
    case 'skip-calendar':
      if (op === 'calendar') limitedCalendarFile(e);
      localStorage.setItem('le-calendar:' + e.me, String(e.startAt));
      return limitedPaint();
    case 'edit':
      return limitedSetup(e.kind, e);
    case 'invite':
      return limitedInvites(e);
    case 'accept':
      return limitedAction(op, {
        bracket: e.bracket,
        ghost: !!document.querySelector('[name=acceptGhost]')?.checked,
      });
    case 'bracket':
      return limitedAction(op, { bracket: e.bracket });
    case 'approve':
      return limitedAction(op, { seat: id });
    case 'ready':
      return limitedAction(op, { pack: e.pack, pick: e.pick, ready: !e.ready.includes(e.me) });
    case 'ghost':
      return limitedAction(op, { seat: id, ghost: !p.ghost });
    case 'remove':
      return ask('Remove player?', p.name + ' will lose their seat.', 'Remove', { seat: id });
    case 'drop':
      return ask('Drop player?', p.name + ' will sit out the remaining rounds.', 'Drop', {
        seat: id,
      });
    case 'transfer':
      return ask('Change organizer?', p.name + ' will take over this event.', 'Transfer', {
        seat: id,
      });
    case 'returned':
      return ask(
        'Cards returned?',
        'Confirm that ' + p.name + ' returned every opened card.',
        'Confirm',
        { seat: id },
      );
    case 'cancel':
      return ask(
        'Cancel event?',
        'The event will end for all participants.' +
          (e.ghosting ? ' Ghost players still need to return their cards.' : ''),
        'Cancel event',
      );
    case 'finish':
      return ask(
        'Finish event?',
        e.mode === 'casual'
          ? 'Move this meetup to event history.'
          : 'Lock the results and publish final standings.' +
              (e.ghosting ? ' Collect all cards from ghost players.' : ''),
        'Finish',
      );
    case 'extend':
      return limitedAction(op, id ? { match: id, minutes: 5 } : { minutes: 1 });
    case 'pack':
      return limitedBooster(e, p, +pack);
    case 'life':
      return limitedLife(e, t);
    case 'score':
      return limitedScore(e, t);
    case 'confirm':
      return limitedAction(op, { match: id, token: t.proposed.token });
    case 'swap':
      return limitedSwap(e);
    case 'start':
    case 'pause':
    case 'resume':
    case 'round':
    case 'next':
    case 'decline':
      return limitedAction(op);
  }
}
