import { renderAnswerFeedback } from '../answerFeedback.js';

// Issue #656: render the real renderAnswerFeedback() export so its unrated,
// pressed, submitting and endpoint-missing states can be reviewed in isolation.
export default { title: 'Shared/AnswerFeedback' };

const realFetch = window.fetch.bind(window);

// Route only feedback POSTs to `handler`; everything else keeps the real fetch.
function stubFeedbackFetch(handler) {
  window.fetch = (url, init) =>
    String(url).includes('/feedback') ? handler(url, init) : realFetch(url, init);
}

function mount(q, { ensureSession = async () => 'story-token' } = {}) {
  const container = document.createElement('div');
  container.append(
    renderAnswerFeedback(q, {
      backendUrl: 'http://storybook.invalid',
      address: '0xstory',
      ensureSession,
      log: () => {},
    }),
  );
  return container;
}

export const Unrated = {
  render: () => mount({ questionId: 'q-unrated', feedback: null }),
};

export const RatedUp = {
  render: () => mount({ questionId: 'q-up', feedback: 'up' }),
};

export const Submitting = {
  render: () => {
    // Never resolves, so the component stays in its "Sending…" state with buttons disabled.
    const container = mount(
      { questionId: 'q-submitting', feedback: null },
      { ensureSession: () => new Promise(() => {}) },
    );
    container.querySelector('button').click();
    return container;
  },
};

export const EndpointMissing = {
  render: () => {
    stubFeedbackFetch(async () => new Response(null, { status: 501 }));
    const container = mount({ questionId: 'q-missing', feedback: null });
    container.querySelector('button').click();
    return container;
  },
};
