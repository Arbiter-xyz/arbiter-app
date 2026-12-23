// DOM wiring for the local earnings-history form. Storage, validation, totals
// and CSV live in earningsLedger.js.
import { addRecord, loadRecords, recordsToCsv, totalUsdc } from './earningsLedger.js';

const form = document.getElementById('earnings-history-form');
const exportButton = document.getElementById('btn-export-earnings');
const total = document.getElementById('earnings-history-total');

function renderTotal() {
  const records = loadRecords(localStorage);
  const value = totalUsdc(records);
  total.textContent = `${records.length} local record${records.length === 1 ? '' : 's'} · ${value.toFixed(2)} USDC`;
}

form?.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const added = addRecord(localStorage, {
    date: data.get('date'), type: data.get('type'), amount: data.get('amount'),
    question: data.get('question'), transaction: data.get('transaction'),
  });
  if (!added) return;
  form.reset(); renderTotal();
});

exportButton?.addEventListener('click', () => {
  // UTF-8 BOM so Excel reads non-ASCII references correctly, as csv.js does.
  const blob = new Blob(['﻿', recordsToCsv(loadRecords(localStorage))], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `arbiter-earnings-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
});

renderTotal();
