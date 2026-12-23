import { validateAttachment, uploadAttachment } from './attachments.js';

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const status = document.getElementById('status');

function setStatus(message, kind) {
  status.textContent = message;
  status.className = kind || '';
}

function clearState() {
  dropZone.classList.remove('dragover', 'valid', 'invalid');
}

async function handleFile(file) {
  if (!file) return;
  clearState();
  try {
    // Reuse the shared validation so the demo matches real upload rules.
    validateAttachment(file);
    dropZone.classList.add('valid');
    setStatus(`Uploading ${file.name}\u2026`, '');
    const result = await uploadAttachment(file);
    setStatus(`Uploaded ${file.name} \u2192 ${result.url}`, 'ok');
  } catch (err) {
    dropZone.classList.add('invalid');
    setStatus(err.message, 'error');
  }
}

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => {
  handleFile(fileInput.files[0]);
  fileInput.value = '';
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});
dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('dragover');
});
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  handleFile(e.dataTransfer.files[0]);
});
