import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';

const MAX_THUMBNAIL_LENGTH = 300_000;
const MAX_PROGRAM_STORAGE_LENGTH = 32_000;
const MAX_PROGRAM_STORAGE_ENTRIES = 64;
// Time to let the program run (draw loops, timers, images) before we snapshot it
const CAPTURE_SETTLE_MS = 1200;

function addToHead(source, content) {
  const headMatch = /<head\b[^>]*>/i.exec(source);
  if (headMatch) {
    const insertAt = headMatch.index + headMatch[0].length;
    return `${source.slice(0, insertAt)}${content}${source.slice(insertAt)}`;
  }

  const htmlMatch = /<html\b[^>]*>/i.exec(source);
  if (htmlMatch) {
    const insertAt = htmlMatch.index + htmlMatch[0].length;
    return `${source.slice(0, insertAt)}<head>${content}</head>${source.slice(insertAt)}`;
  }

  return `<!doctype html><html><head>${content}</head><body>${source}</body></html>`;
}

const SandboxPreview = forwardRef(function SandboxPreview(
  {
    html,
    css,
    js,
    format,
    source,
    captureEnabled = false,
    scaleCanvasToFit = false,
    viewportWidth = 480,
    viewportHeight = 480,
    projectId,
    viewerId,
    shaderBufferOptions,
  },
  ref,
) {
  const previewFrameRef = useRef(null);
  const storageKey = projectId ? `clovercode:program-storage:${viewerId || 'guest'}:${projectId}` : null;
  const storageChannel = useMemo(() => `${storageKey}:${Date.now()}-${Math.random()}`, [storageKey]);
  const initialStorage = useMemo(() => {
    if (!storageKey) return [];
    try {
      const entries = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
      return Array.isArray(entries) && entries.length <= MAX_PROGRAM_STORAGE_ENTRIES &&
        JSON.stringify(entries).length <= MAX_PROGRAM_STORAGE_LENGTH
        ? entries.filter(entry => Array.isArray(entry) && entry.length === 2 &&
          typeof entry[0] === 'string' && entry[0].length <= 256 &&
          typeof entry[1] === 'string' && entry[1].length <= 16_000)
        : [];
    } catch {
      return [];
    }
  }, [storageKey]);
  const storageScript = `<script>
(() => {
  const initial = ${JSON.stringify(initialStorage).replace(/</g, '\\u003c')};
  const persist = ${Boolean(storageKey)};
  const channel = ${JSON.stringify(storageChannel)};
  function makeStorage(seed, save) {
    const values = new Map(seed);
    const notify = () => { if (save) parent.postMessage({ type: 'kacl:program-storage', channel, entries: Array.from(values) }, '*'); };
    return {
      get length() { return values.size; },
      key(index) { return Array.from(values.keys())[index] ?? null; },
      getItem(key) { key = String(key); return values.has(key) ? values.get(key) : null; },
      setItem(key, value) {
        key = String(key); value = String(value);
        if (key.length > 256 || value.length > 16000) throw new DOMException('Program storage is full.', 'QuotaExceededError');
        const old = values.get(key);
        values.set(key, value);
        if (values.size > ${MAX_PROGRAM_STORAGE_ENTRIES} || JSON.stringify(Array.from(values)).length > ${MAX_PROGRAM_STORAGE_LENGTH}) {
          if (old === undefined) values.delete(key); else values.set(key, old);
          throw new DOMException('Program storage is full.', 'QuotaExceededError');
        }
        notify();
      },
      removeItem(key) { values.delete(String(key)); notify(); },
      clear() { values.clear(); notify(); },
    };
  }
  Object.defineProperty(window, 'localStorage', { configurable: true, value: makeStorage(initial, persist) });
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: makeStorage([], false) });
})();
</script>`;

  useEffect(() => {
    if (!storageKey) return undefined;
    const onStorageMessage = event => {
      if (event.source !== previewFrameRef.current?.contentWindow) return;
      if (event.data?.type !== 'kacl:program-storage' || event.data.channel !== storageChannel) return;
      const entries = event.data.entries;
      if (!Array.isArray(entries) || entries.length > MAX_PROGRAM_STORAGE_ENTRIES ||
          entries.some(entry => !Array.isArray(entry) || entry.length !== 2 ||
            typeof entry[0] !== 'string' || entry[0].length > 256 ||
            typeof entry[1] !== 'string' || entry[1].length > 16_000)) return;
      const serialized = JSON.stringify(entries);
      if (serialized.length > MAX_PROGRAM_STORAGE_LENGTH) return;
      try { window.localStorage.setItem(storageKey, serialized); } catch { /* Storage may be full or disabled. */ }
    };
    window.addEventListener('message', onStorageMessage);
    return () => window.removeEventListener('message', onStorageMessage);
  }, [storageChannel, storageKey]);

  const captureScript = `<script>
window.addEventListener('message', async event => {
  if (event.source !== window.parent) return;
  if (event.data?.type !== 'kacl:capture-thumbnail') return;
  const requestId = event.data.requestId;
  if (typeof requestId !== 'string') return;
  try {
    const width = window.innerWidth || 800;
    const height = window.innerHeight || 450;
    const thumbnail = document.createElement('canvas');
    thumbnail.width = 480;
    thumbnail.height = 480;
    const context = thumbnail.getContext('2d');
    if (!context) throw new Error('Could not create a thumbnail image.');

    const drawContained = source => {
      const scale = Math.min(thumbnail.width / source.width, thumbnail.height / source.height);
      const drawWidth = source.width * scale;
      const drawHeight = source.height * scale;
      context.drawImage(
        source,
        0, 0, source.width, source.height,
        (thumbnail.width - drawWidth) / 2, (thumbnail.height - drawHeight) / 2,
        drawWidth, drawHeight
      );
    };

    // Canvas programs (Processing.js style): if one canvas fills most of the
    // page, copy it directly. html2canvas only sees a canvas at one instant
    // and often mis-sizes pages whose body is empty or absolutely positioned.
    let drewCanvas = false;
    const bigCanvas = Array.from(document.querySelectorAll('canvas'))
      .map(canvas => ({ canvas, rect: canvas.getBoundingClientRect() }))
      .filter(item => item.canvas.width > 0 && item.canvas.height > 0 &&
        item.rect.width * item.rect.height >= width * height * 0.4)
      .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height)[0];
    if (bigCanvas) {
      try {
        drawContained(bigCanvas.canvas);
        drewCanvas = true;
      } catch (canvasError) {
        drewCanvas = false;
      }
    }

    if (!drewCanvas) {
      if (typeof window.html2canvas !== 'function') throw new Error('Thumbnail capture is unavailable.');
      const rootBackground = getComputedStyle(document.documentElement).backgroundColor;
      const bodyBackground = getComputedStyle(document.body).backgroundColor;
      const isTransparent = color => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
      if (isTransparent(rootBackground) && isTransparent(bodyBackground)) {
        document.documentElement.style.setProperty('background-color', 'transparent', 'important');
        document.body.style.setProperty('background-color', 'transparent', 'important');
      }
      // Capture exactly the viewport (not document.body, which can be 0px tall)
      const source = await window.html2canvas(document.documentElement, {
        backgroundColor: null,
        imageTimeout: 5000,
        logging: false,
        useCORS: true,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        width,
        height,
        windowWidth: width,
        windowHeight: height
      });
      if (!source.width || !source.height) throw new Error('The program has nothing to capture.');
      drawContained(source);
    }
    const webp = thumbnail.toDataURL('image/webp', 0.72);
    const data = webp.startsWith('data:image/webp;')
      ? webp
      : thumbnail.toDataURL('image/png');
    parent.postMessage({ type: 'kacl:thumbnail', requestId, data }, '*');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    parent.postMessage({ type: 'kacl:thumbnail-error', requestId, message: message.slice(0, 200) }, '*');
  }
});
</script>`;

  const isSingleFile = format === 'single';
  const doc = isSingleFile ? addToHead(source, storageScript) : `<!doctype html><html><head>${storageScript}<style>${css}</style></head>
<body>${html}<script>${js}</script></body></html>`;
  const [previewDoc, setPreviewDoc] = useState(doc);

  useLayoutEffect(() => {
    setPreviewDoc(doc);
  }, [doc]);

  useEffect(() => {
    const frame = previewFrameRef.current;
    if (!frame) return undefined;
    const syncShaderState = () => {
      const target = frame.contentWindow;
      if (!target) return;
      target.postMessage({ type: 'kacl:shader-buffer-options', options: shaderBufferOptions }, '*');
    };
    frame.addEventListener('load', syncShaderState);
    syncShaderState();
    return () => frame.removeEventListener('load', syncShaderState);
  }, [doc, shaderBufferOptions]);

  useImperativeHandle(ref, () => ({
    openInNewPage() {
      const base = `${window.location.origin}${import.meta.env.BASE_URL}`;
      const documentWithBase = addToHead(previewDoc, `<base href="${base}">`);
      let previewUrl;

      if (typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(new Blob([documentWithBase], { type: 'text/html' }));
      } else {
        previewUrl = `data:text/html;charset=utf-8,${encodeURIComponent(documentWithBase)}`;
      }

      const opened = window.open(previewUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        throw new Error('The browser blocked the preview page. Allow pop-ups and try again.');
      }

      if (previewUrl.startsWith('blob:')) {
        window.setTimeout(() => URL.revokeObjectURL(previewUrl), 60_000);
      }
    },
    isMessageFromPreview(source) {
      return source === previewFrameRef.current?.contentWindow;
    },
    captureShaderPreview(options) {
      const target = previewFrameRef.current?.contentWindow;
      if (!target) throw new Error('Shader preview is unavailable.');

      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      return new Promise((resolve, reject) => {
        const finish = (error, data) => {
          window.clearTimeout(timeout);
          window.removeEventListener('message', onMessage);
          if (error) reject(error);
          else resolve(data);
        };
        const onMessage = event => {
          if (event.source !== target || !event.data || event.data.requestId !== requestId) return;
          if (event.data.type === 'kacl:shader-capture-error') {
            finish(new Error(typeof event.data.message === 'string'
              ? event.data.message
              : 'Shader screenshot failed.'));
          } else if (event.data.type === 'kacl:shader-capture-result') {
            if (typeof event.data.data !== 'string'
              || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(event.data.data)) {
              finish(new Error('The shader screenshot data is invalid.'));
            } else {
              finish(undefined, event.data.data);
            }
          }
        };
        const timeout = window.setTimeout(
          () => finish(new Error('Shader screenshot timed out.')),
          120000,
        );

        window.addEventListener('message', onMessage);
        target.postMessage({ type: 'kacl:capture-shader', requestId, ...options }, '*');
      });
    },
    resetShader() {
      const target = previewFrameRef.current?.contentWindow;
      if (!target) throw new Error('Shader preview is unavailable.');
      target.postMessage({ type: 'kacl:shader-reset' }, '*');
    },
    async captureThumbnail() {
      if (!captureEnabled) throw new Error('Thumbnail capture is unavailable.');
      const { default: html2canvasSource } = await import('html2canvas/dist/html2canvas.min.js?raw');
      const safeHtml2canvasSource = html2canvasSource.replace(/<\/script/gi, '<\\/script');
      const base = `${window.location.origin}${import.meta.env.BASE_URL}`;
      const captureDocument = isSingleFile
        ? addToHead(source, `<base href="${base}">${storageScript}<script>${safeHtml2canvasSource}</script>${captureScript}`)
        : `<!doctype html><html><head><base href="${base}">${storageScript}<style>${css}</style>
<script>${safeHtml2canvasSource}</script></head><body>${html}<script>${js}</script>${captureScript}</body></html>`;
      const captureUrl = `data:text/html;charset=utf-8,${encodeURIComponent(captureDocument)}`;
      if (captureUrl.length > 2_000_000) {
        throw new Error('This project is too large to capture a thumbnail in the browser.');
      }

      const captureFrame = document.createElement('iframe');
      // A data: document has its own opaque origin. html2canvas needs this flag
      // to clone ordinary DOM content for thumbnails.
      captureFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      captureFrame.setAttribute('aria-hidden', 'true');
      captureFrame.tabIndex = -1;
      captureFrame.style.cssText = `position:fixed;left:0;top:0;z-index:-1;width:${viewportWidth}px;height:${viewportHeight}px;border:0;opacity:0;pointer-events:none`;
      captureFrame.src = captureUrl;
      document.body.appendChild(captureFrame);

      try {
        await new Promise((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            captureFrame.removeEventListener('load', onLoad);
            reject(new Error('Project preview is still loading. Please try saving again.'));
          }, 15000);
          const onLoad = () => {
            window.clearTimeout(timeout);
            resolve();
          };
          captureFrame.addEventListener('load', onLoad, { once: true });
        });

        const target = captureFrame.contentWindow;
        if (!target) throw new Error('Project preview is unavailable.');

        // Let draw loops, timers and images run before taking the snapshot
        await new Promise(resolve => window.setTimeout(resolve, CAPTURE_SETTLE_MS));

        return await new Promise((resolve, reject) => {
          let settled = false;
          const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const finish = (error, data) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            window.removeEventListener('message', onMessage);
            if (error) reject(error);
            else resolve(data);
          };
          const onMessage = event => {
            if (event.source !== target) return;
            if (!event.data || typeof event.data !== 'object') return;
            const message = event.data;
            if (message.requestId !== requestId) return;
            if (message.type === 'kacl:thumbnail-error') {
              finish(new Error(typeof message.message === 'string' ? message.message : 'Thumbnail capture failed.'));
            } else if (message.type === 'kacl:thumbnail') {
              if (typeof message.data !== 'string' ||
                message.data.length > MAX_THUMBNAIL_LENGTH ||
                !/^data:image\/(?:webp|png);base64,[A-Za-z0-9+/]+=*$/.test(message.data)) {
                finish(new Error('The captured thumbnail is invalid or too large.'));
              } else {
                finish(undefined, message.data);
              }
            }
          };
          const timeout = window.setTimeout(() => {
            finish(new Error('Thumbnail capture timed out. Please try saving again.'));
          }, 15000);

          window.addEventListener('message', onMessage);
          target.postMessage({ type: 'kacl:capture-thumbnail', requestId }, '*');
        });
      } finally {
        captureFrame.remove();
      }
    },
  }), [captureEnabled, captureScript, css, html, isSingleFile, js, previewDoc, source, storageScript, viewportHeight, viewportWidth]);

  return (
    <iframe
      ref={previewFrameRef}
      title="Project preview"
      sandbox="allow-scripts"
      srcDoc={previewDoc}
      style={{
        width: scaleCanvasToFit ? '100%' : viewportWidth,
        height: scaleCanvasToFit ? '100%' : viewportHeight,
        border: 0,
        background: '#fff',
      }}
    />
  );
});

export default SandboxPreview;
