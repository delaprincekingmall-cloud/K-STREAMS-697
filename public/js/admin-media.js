/**
 * Live image preview for poster / backdrop / screenshot URL fields in admin.
 * Paste or type an image URL → the actual image appears in K STREAMS.
 */
(function () {
  function bindPreview(input, frame) {
    if (!input || !frame) return;
    const img = frame.querySelector('img');
    const placeholder = frame.querySelector('.ks-media-placeholder');
    const status = frame.querySelector('.ks-media-status');

    const update = () => {
      const url = (input.value || '').trim();
      if (!url) {
        if (img) {
          img.removeAttribute('src');
          img.hidden = true;
        }
        if (placeholder) placeholder.hidden = false;
        if (status) status.textContent = 'Paste an image link to preview';
        frame.classList.remove('has-image', 'has-error');
        return;
      }
      if (img) {
        img.hidden = false;
        img.onload = () => {
          frame.classList.add('has-image');
          frame.classList.remove('has-error');
          if (placeholder) placeholder.hidden = true;
          if (status) status.textContent = 'Image loaded — will show on the site';
        };
        img.onerror = () => {
          frame.classList.remove('has-image');
          frame.classList.add('has-error');
          if (placeholder) placeholder.hidden = false;
          if (status) status.textContent = 'Could not load image from this URL';
        };
        img.src = url;
      }
    };

    input.addEventListener('input', update);
    input.addEventListener('change', update);
    input.addEventListener('paste', () => setTimeout(update, 50));
    update();
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-media-preview]').forEach((frame) => {
      const id = frame.getAttribute('data-media-preview');
      const input = document.getElementById(id) || document.querySelector(`[name="${id}"]`);
      bindPreview(input, frame);
    });
  });
})();
