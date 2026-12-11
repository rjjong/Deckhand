function tradeHistorySettingsHtml() {
  return menuCardHtml('clearTradeHistoryRow', ICONS.history, 'Clear trade history', '');
}

function wireTradeHistorySettings(dialog) {
  const row = dialog.querySelector('#clearTradeHistoryRow');
  const paint = () => {
    const count = tradeHistoryRecords().length;
    row.disabled = !count;
    row.querySelector('.l2').textContent = count
      ? `${count} completed trade${count === 1 ? '' : 's'} saved`
      : 'No completed trades saved';
  };
  paint();
  row.addEventListener('click', () => {
    confirmSettingsHistoryClear(
      dialog,
      row,
      'Clear trade history',
      'Remove all saved completed trades? Your current trade and collection will be kept. This change is included in account sync.',
      () => {
        if (clearTradeHistory()) {
          paint();
          toast('Trade history cleared.');
        }
      },
    );
  });
}
