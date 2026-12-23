// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
// The module registers a window listener at import time, so the DOM env
// (set by the pragma above) must exist before this import runs.
import {
  MAX_ATTACHMENT_BYTES,
  validateAttachment,
  uploadAttachment,
  renderQuestionAttachment,
} from './attachments.js';

const BACKEND_ORIGIN = new URL(import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000').origin;

function img() {
  return document.getElementById('question-image');
}

beforeEach(() => {
  document.body.innerHTML = '<img id="question-image" class="hidden">';
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('validateAttachment', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])('accepts %s', (type) => {
    expect(() => validateAttachment({ type, size: 1024 })).not.toThrow();
  });

  it('rejects image/svg+xml', () => {
    expect(() => validateAttachment({ type: 'image/svg+xml', size: 1024 })).toThrow(
      /unsupported image type image\/svg\+xml/,
    );
  });

  it('rejects an empty type', () => {
    expect(() => validateAttachment({ type: '', size: 1024 })).toThrow(/unsupported image type unknown/);
  });

  it('accepts a file of exactly MAX_ATTACHMENT_BYTES (2 MiB)', () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(2 * 1024 * 1024);
    expect(() => validateAttachment({ type: 'image/png', size: MAX_ATTACHMENT_BYTES })).not.toThrow();
  });

  it('rejects a file one byte over the limit', () => {
    expect(() => validateAttachment({ type: 'image/png', size: MAX_ATTACHMENT_BYTES + 1 })).toThrow(
      /image too large/,
    );
  });
});

describe('uploadAttachment', () => {
  it('throws "upload failed: 413" on a non-OK response', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: false, status: 413, json: async () => ({}) });

    await expect(
      uploadAttachment({ type: 'image/png', size: 1024, name: 'a.png' }),
    ).rejects.toThrow('upload failed: 413');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid files before calling fetch', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    await expect(uploadAttachment({ type: 'image/svg+xml', size: 1 })).rejects.toThrow(/unsupported/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('renderQuestionAttachment', () => {
  it('sets src for a backend-relative URL', () => {
    renderQuestionAttachment({ attachmentUrl: '/attachments/abc.png' });

    expect(img().getAttribute('src')).toBe(`${BACKEND_ORIGIN}/attachments/abc.png`);
    expect(img().classList.contains('hidden')).toBe(false);
    expect(img().alt).toBe('Image attached to this question');
  });

  it('sets src for a same-origin absolute URL', () => {
    renderQuestionAttachment({ attachmentUrl: `${BACKEND_ORIGIN}/attachments/abc.png` });

    expect(img().getAttribute('src')).toBe(`${BACKEND_ORIGIN}/attachments/abc.png`);
    expect(img().classList.contains('hidden')).toBe(false);
  });

  it('hides the image and removes src for a foreign origin', () => {
    img().setAttribute('src', `${BACKEND_ORIGIN}/attachments/prev.png`);
    img().classList.remove('hidden');

    renderQuestionAttachment({ attachmentUrl: 'https://evil.example/x.png' });

    expect(img().hasAttribute('src')).toBe(false);
    expect(img().classList.contains('hidden')).toBe(true);
  });

  it('hides the image and removes src for a javascript: URL', () => {
    img().setAttribute('src', `${BACKEND_ORIGIN}/attachments/prev.png`);

    renderQuestionAttachment({ attachmentUrl: 'javascript:alert(1)' });

    expect(img().hasAttribute('src')).toBe(false);
    expect(img().classList.contains('hidden')).toBe(true);
  });

  it('hides the image and removes src for a data: URL', () => {
    img().setAttribute('src', `${BACKEND_ORIGIN}/attachments/prev.png`);

    renderQuestionAttachment({ attachmentUrl: 'data:image/png;base64,iVBORw0KGgo=' });

    expect(img().hasAttribute('src')).toBe(false);
    expect(img().classList.contains('hidden')).toBe(true);
  });

  it('hides the image when attachmentUrl is missing', () => {
    img().setAttribute('src', `${BACKEND_ORIGIN}/attachments/prev.png`);
    img().classList.remove('hidden');

    renderQuestionAttachment({ question: 'no attachment here' });

    expect(img().hasAttribute('src')).toBe(false);
    expect(img().classList.contains('hidden')).toBe(true);
  });

  it('renders on the arbiter:question event', () => {
    window.dispatchEvent(
      new CustomEvent('arbiter:question', { detail: { attachmentUrl: '/attachments/evt.png' } }),
    );

    expect(img().getAttribute('src')).toBe(`${BACKEND_ORIGIN}/attachments/evt.png`);
  });

  it('is a no-op when the image element is absent', () => {
    document.body.innerHTML = '';

    expect(() => renderQuestionAttachment({ attachmentUrl: '/attachments/abc.png' })).not.toThrow();
  });
});
