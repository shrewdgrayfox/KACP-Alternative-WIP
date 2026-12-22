import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import SandboxPreview from '../SandboxPreview';
import { css as cssLang } from '@codemirror/lang-css';
import { html as htmlLang } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import {glsl as glslLang} from 'codemirror-lang-glsl';
import FullscreenButton from './Buttons/FullscreenButton';
import { getFileExtension } from '../../lib/projectFiles';
import useEditorTheme from '../../lib/useEditorTheme';

// Picks the CodeMirror language support for a file. Unknown types (txt, md, csv, ...)
// fall back to plain text instead of being mis-highlighted.
function getExtensionsForFile(fileName, isJsMode) {
  if (isJsMode) return [javascript()];
  switch (getFileExtension(fileName)) {
    case 'html':
    case 'htm':
    case 'svg':
    case 'xml':
      return [htmlLang()];
    case 'css':
      return [cssLang()];
    case 'js':
    case 'mjs':
    case 'cjs':
    case 'json':
      return [javascript()];
    case 'glsl':
    case 'vglsl':
    case 'fglsl':
    case 'vert':
    case 'frag':
      return [glslLang()];
    default:
      return [];
  }
}

export default function Workspace({ type, data }) {
  const {
    editorTitle,
    setEditorTitle,
    editorReady,
    editedSource,
    setEditedSource,
    setSaveProjectError,
    setSaveProjectStatus,
    previewVersion,
    previewRef,
    projectId,
    viewerId,
    liveCode,
    files = [],
    entryFile = 'index.html',
    activeFileName = 'index.html',
    setActiveFileName,
    updateFileContent,
    addFile,
    renameFile,
    deleteFile,
    jsRenderer = 'p5',
    changeJsRenderer,
    shaderBufferOptions = {},
    setShaderBufferOptions,
    defaultShaderBufferOptions,
  } = data;

  const editorTheme = useEditorTheme();
  const isJsMode = type === 'js';
  const hiddenFileNames = new Set((data.hiddenFileNames ?? []).map(name => name.toLowerCase()));
  const lockedFileNames = new Set((data.lockedFileNames ?? []).map(name => name.toLowerCase()));
  const visibleFiles = files.filter(file => !hiddenFileNames.has(file.name.toLowerCase()));
  const canvasWidth = data.canvasWidth ?? 400;
  const canvasHeight = data.canvasHeight ?? 400;
  const wideCanvas = canvasWidth > 600;
  const [addingFile, setAddingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [renamingFile, setRenamingFile] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const [shaderBufferMenu, setShaderBufferMenu] = useState(null);
  const [shaderGuideOpen, setShaderGuideOpen] = useState(false);
  const [shaderPreviewOpen, setShaderPreviewOpen] = useState(false);
  const [shaderPreviewWidth, setShaderPreviewWidth] = useState(String(canvasWidth));
  const [shaderPreviewHeight, setShaderPreviewHeight] = useState(String(canvasHeight));
  const [shaderPreviewFrames, setShaderPreviewFrames] = useState('');
  const [shaderPreviewTime, setShaderPreviewTime] = useState('');
  const [shaderPreviewLoading, setShaderPreviewLoading] = useState(false);
  const [shaderPreviewError, setShaderPreviewError] = useState('');
  const [shaderScreenshot, setShaderScreenshot] = useState(null);
  const shaderGuideButtonRef = useRef(null);
  const shaderGuideCloseRef = useRef(null);
  const shaderPreviewButtonRef = useRef(null);
  const shaderPreviewCloseRef = useRef(null);
  const shaderBufferMenuRef = useRef(null);

  useEffect(() => {
    if (!shaderBufferMenu) return undefined;
    const closeMenu = event => {
      if (event.type === 'keydown' && event.key === 'Escape') {
        setShaderBufferMenu(null);
      } else if (event.type === 'pointerdown' && !shaderBufferMenuRef.current?.contains(event.target)) {
        setShaderBufferMenu(null);
      }
    };
    window.addEventListener('keydown', closeMenu);
    window.addEventListener('pointerdown', closeMenu);
    return () => {
      window.removeEventListener('keydown', closeMenu);
      window.removeEventListener('pointerdown', closeMenu);
    };
  }, [shaderBufferMenu]);

  function updateShaderBufferOption(fileName, key, value) {
    const defaults = defaultShaderBufferOptions ?? { filter: 'linear', mipmap: false, wrap: 'clamp' };
    setShaderBufferOptions(current => ({
      ...current,
      [fileName]: {
        ...defaults,
        ...current[fileName],
        [key]: value,
      },
    }));
    setSaveProjectError('');
    setSaveProjectStatus('');
  }

  useEffect(() => {
    if (type !== 'shader' || !shaderGuideOpen) return undefined;
    const guideButton = shaderGuideButtonRef.current;
    shaderGuideCloseRef.current?.focus();
    const closeOnEscape = event => {
      if (event.key === 'Escape') setShaderGuideOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      guideButton?.focus();
    };
  }, [shaderGuideOpen, type]);

  useEffect(() => {
    if (type !== 'shader' || !shaderPreviewOpen) return undefined;
    const previewButton = shaderPreviewButtonRef.current;
    shaderPreviewCloseRef.current?.focus();
    const closeOnEscape = event => {
      if (event.key === 'Escape' && !shaderPreviewLoading) setShaderPreviewOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      previewButton?.focus();
    };
  }, [shaderPreviewLoading, shaderPreviewOpen, type]);

  async function captureShaderScreenshot(event) {
    event.preventDefault();
    const width = Number(shaderPreviewWidth);
    const height = Number(shaderPreviewHeight);
    const frames = shaderPreviewFrames.trim() === '' ? null : Number(shaderPreviewFrames);
    const time = shaderPreviewTime.trim() === '' ? null : Number(shaderPreviewTime);

    //Fixed the pixel count on this side to match the 4K
    if (!Number.isInteger(width) || !Number.isInteger(height)
      || width < 1 || height < 1 || width * height > 8_294_400) {
      setShaderPreviewError('Enter a valid image size (1–8,294,400 total pixels).');
      return;
    }
    if (frames !== null && (!Number.isInteger(frames) || frames < 1 || frames > 600)) {
      setShaderPreviewError('Frame count must be between 1 and 600.');
      return;
    }
    if (time !== null && (!Number.isFinite(time) || time < 0 || time > 3600)) {
      setShaderPreviewError('Time must be between 0 and 3600 seconds.');
      return;
    }

    setShaderPreviewLoading(true);
    setShaderPreviewError('');
    setShaderScreenshot(null);
    try {
      if (typeof previewRef.current?.captureShaderPreview !== 'function') {
        throw new Error('Shader preview capture is unavailable.');
      }
      const dataUrl = await previewRef.current.captureShaderPreview({ width, height, frames, time });
      setShaderScreenshot({ dataUrl, width, height });
    } catch (error) {
      setShaderPreviewError(error instanceof Error ? error.message : String(error));
    } finally {
      setShaderPreviewLoading(false);
    }
  }

  const activeFile = !isJsMode
    ? files.find(file => file.name === activeFileName) ?? files[0] ?? { name: entryFile, content: '' }
    : null;

  const editorValue = isJsMode ? editedSource : (activeFile?.content ?? '');
  const editorKey = isJsMode ? 'js-editor' : `html-file:${activeFile?.name ?? entryFile}`;
  const workspaceClassName = [
    'project-workspace',
    'sized-canvas-workspace',
    wideCanvas ? 'wide-canvas-workspace' : '',
  ].filter(Boolean).join(' ');
  // Memoised so CodeMirror isn't reconfigured with a fresh array on every keystroke.
  const activeName = activeFile?.name;
  const editorExtensions = useMemo(
    () => getExtensionsForFile(activeName, isJsMode),
    [activeName, isJsMode],
  );

  function closeFileForms() {
    setAddingFile(false);
    setNewFileName('');
    setRenamingFile(null);
    setRenameDraft('');
    setPendingDelete(null);
    setFileError('');
  }

  function handleAddSubmit(event) {
    event.preventDefault();
    const result = addFile(newFileName);
    if (!result?.ok) {
      setFileError(result?.error || 'Could not create file.');
      return;
    }
    closeFileForms();
  }

  function startRename(fileName) {
    if (fileName.toLowerCase() === entryFile.toLowerCase()) return;
    setAddingFile(false);
    setPendingDelete(null);
    setFileError('');
    setRenamingFile(fileName);
    setRenameDraft(fileName);
  }

  function handleRenameSubmit(event) {
    event.preventDefault();
    if (!renamingFile) return;
    const result = renameFile(renamingFile, renameDraft);
    if (!result?.ok) {
      setFileError(result?.error || 'Could not rename file.');
      return;
    }
    closeFileForms();
  }

  function confirmDeleteFile() {
    if (!pendingDelete) return;
    const result = deleteFile(pendingDelete);
    if (!result?.ok) {
      setFileError(result?.error || 'Could not delete file.');
      return;
    }
    closeFileForms();
  }

  return (
    <section
      className={workspaceClassName}
      aria-label="Program"
      style={{
        '--preview-width': `calc(${canvasWidth}px + 2px)`,
        '--preview-height': `${canvasHeight}px`,
        '--preview-aspect-ratio': `${canvasWidth} / ${canvasHeight}`,
      }}
    >
      <section
        className="workspace-panel project-editor-panel"
        aria-label={isJsMode ? 'JavaScript editor' : type === 'shader' ? 'Shader editor' : 'HTML project editor'}
      >
        <div className="panel-heading">
          <div className="panel-heading-left">
            <label className="panel-title" htmlFor="project-editor-title">
              {data.editorLabel ?? (isJsMode ? 'JS' : type === 'shader' ? 'GLSL ES 3' : 'HTML')}
            </label>
            {isJsMode && (
              <select
                id="js-renderer-select"
                className="renderer-select"
                aria-label="JavaScript renderer"
                value={jsRenderer}
                disabled={!editorReady}
                onChange={event => changeJsRenderer(event.target.value)}
              >
                <option value="p5">p5.js</option>
                <option value="pjs">Processing.js</option>
              </select>
            )}
          </div>
          <input
            id="project-editor-title"
            className="project-editor-title"
            aria-label="Saved program title"
            value={editorTitle}
            disabled={!editorReady}
            onChange={event => setEditorTitle(event.target.value)}
          />
        </div>

        {!isJsMode && (
          <div className="file-tabs-wrapper">
            <div className="file-tabs-bar" role="tablist" aria-label={type === 'shader' ? 'Shader passes' : 'Project files'}>
              {visibleFiles.map((file, tabIndex) => {
                const isActive = file.name === activeFile?.name;
                const isEntry = file.name.toLowerCase() === entryFile.toLowerCase();
                const isLocked = lockedFileNames.has(file.name.toLowerCase());
                const isShaderBuffer = type === 'shader'
                  && file.name.toLowerCase().endsWith('.glsl')
                  && file.name.toLowerCase() !== 'image.glsl';

                if (renamingFile === file.name) {
                  return (
                    <form
                      key={file.name}
                      className="file-tab-rename-form"
                      onSubmit={handleRenameSubmit}
                    >
                      <input
                        type="text"
                        className="file-tab-rename-input"
                        aria-label={`Rename ${file.name}`}
                        value={renameDraft}
                        autoFocus
                        onChange={event => {
                          setRenameDraft(event.target.value);
                          setFileError('');
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Escape') {
                            setRenamingFile(null);
                            setRenameDraft('');
                            setFileError('');
                          }
                        }}
                      />
                      <button type="submit" className="file-tab-mini-btn" title="Save name">
                        Save
                      </button>
                      <button
                        type="button"
                        className="file-tab-mini-btn"
                        onClick={() => {
                          setRenamingFile(null);
                          setRenameDraft('');
                          setFileError('');
                        }}
                      >
                        Cancel
                      </button>
                    </form>
                  );
                }

                return (
                  <div
                    key={file.name}
                    className={`file-tab${isActive ? ' is-active' : ''}`}
                    role="presentation"
                  >
                    <button
                      type="button"
                      className="file-tab-select"
                      role="tab"
                      aria-selected={isActive}
                      title={isShaderBuffer
                        ? `${file.name} (right-click for buffer settings)`
                        : isEntry ? `${file.name} (entry file)` : `${file.name} (double-click to rename)`}
                      onClick={() => {
                        setShaderBufferMenu(null);
                        setActiveFileName(file.name);
                        setPendingDelete(null);
                        setFileError('');
                      }}
                      onContextMenu={event => {
                        if (!isShaderBuffer) return;
                        event.preventDefault();
                        setActiveFileName(file.name);
                        setShaderBufferMenu({
                          fileName: file.name,
                          x: Math.max(8, Math.min(event.clientX, window.innerWidth - 292)),
                          y: Math.max(8, Math.min(event.clientY, window.innerHeight - 242)),
                        });
                      }}
                      onDoubleClick={() => {
                        if (!isEntry && !isLocked && editorReady) startRename(file.name);
                      }}
                    >
                      <span className={`file-tab-dot file-tab-dot-color-${tabIndex % 8}`} aria-hidden="true" />
                      <span className="file-tab-name">{file.name}</span>
                    </button>
                    {!isEntry && !isLocked && editorReady && (
                      <span className="file-tab-actions">
                        {isActive && (
                          <button
                            type="button"
                            className="file-tab-icon-btn"
                            aria-label={`Rename ${file.name}`}
                            title="Rename file"
                            onClick={() => startRename(file.name)}
                          >
                            <svg aria-hidden="true" viewBox="0 0 16 16">
                              <path d="M11.8 2.2a1.4 1.4 0 0 1 2 2L5.5 12.5 2 13.5l1-3.5 8.8-7.8Z" />
                            </svg>
                          </button>
                        )}
                        <button
                          type="button"
                          className="file-tab-icon-btn file-tab-close"
                          aria-label={`Delete ${file.name}`}
                          title="Delete file"
                          onClick={() => {
                            setAddingFile(false);
                            setRenamingFile(null);
                            setFileError('');
                            setPendingDelete(file.name);
                          }}
                        >
                          <svg aria-hidden="true" viewBox="0 0 16 16">
                            <path d="M4 4l8 8M12 4l-8 8" />
                          </svg>
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}

              {data.allowFileAdd !== false && (
                <button
                  type="button"
                  className="file-tab-add"
                  aria-label="Add new file"
                  title={data.fileAddTitle ?? 'Add new file (.css, .js, .txt, .html, .json, etc.)'}
                  disabled={!editorReady}
                  onClick={() => {
                    setRenamingFile(null);
                    setPendingDelete(null);
                    setFileError('');
                    setAddingFile(open => !open);
                  }}
                >
                  +
                </button>
              )}
              {type === 'shader' && (
                <div className="file-tab shader-guide-tab">
                  <button
                    ref={shaderGuideButtonRef}
                    type="button"
                    className="file-tab-select"
                    aria-haspopup="dialog"
                    aria-expanded={shaderGuideOpen}
                    onClick={() => setShaderGuideOpen(true)}
                  >
                    Guide
                  </button>
                </div>
              )}
              {type === 'shader' && (
                <div className="file-tab shader-preview-tab">
                  <button
                    ref={shaderPreviewButtonRef}
                    type="button"
                    className="file-tab-select"
                    aria-haspopup="dialog"
                    aria-expanded={shaderPreviewOpen}
                    onClick={() => {
                      setShaderPreviewError('');
                      setShaderScreenshot(null);
                      setShaderPreviewOpen(true);
                    }}
                  >
                    Shader preview
                  </button>
                </div>
              )}
            </div>

            {shaderBufferMenu && (
              <section
                ref={shaderBufferMenuRef}
                className="shader-buffer-menu"
                role="dialog"
                aria-label={`${shaderBufferMenu.fileName} buffer settings`}
                style={{ left: shaderBufferMenu.x, top: shaderBufferMenu.y }}
              >
                <header>
                  <strong>{shaderBufferMenu.fileName}</strong>
                  <button
                    type="button"
                    aria-label="Close buffer settings"
                    onClick={() => setShaderBufferMenu(null)}
                  >
                    ×
                  </button>
                </header>
                <label>
                  Filter
                  <select
                    value={shaderBufferOptions[shaderBufferMenu.fileName]?.filter ?? 'linear'}
                    onChange={event => updateShaderBufferOption(shaderBufferMenu.fileName, 'filter', event.target.value)}
                  >
                    <option value="nearest">Nearest</option>
                    <option value="linear">Linear</option>
                  </select>
                </label>
                <label className="shader-buffer-mipmap">
                  <input
                    type="checkbox"
                    checked={shaderBufferOptions[shaderBufferMenu.fileName]?.mipmap ?? false}
                    onChange={event => updateShaderBufferOption(shaderBufferMenu.fileName, 'mipmap', event.target.checked)}
                  />
                  Generate mipmaps
                </label>
                <label>
                  Wrap
                  <select
                    value={shaderBufferOptions[shaderBufferMenu.fileName]?.wrap ?? 'clamp'}
                    onChange={event => updateShaderBufferOption(shaderBufferMenu.fileName, 'wrap', event.target.value)}
                  >
                    <option value="clamp">Clamp to edge</option>
                    <option value="repeat">Repeat</option>
                    <option value="mirror">Mirrored repeat</option>
                  </select>
                </label>
              </section>
            )}

            {shaderGuideOpen && (
              <div
                className="shader-guide-backdrop"
                role="presentation"
                onMouseDown={event => {
                  if (event.target === event.currentTarget) setShaderGuideOpen(false);
                }}
              >
                <section
                  className="shader-guide-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="shader-guide-title"
                >
                  <header className="shader-guide-heading">
                    <div>
                      <h2 id="shader-guide-title">Shader workspace guide</h2>
                      <p>GLSL ES 3.00 - multipass rendering - named texture channels</p>
                    </div>
                    <button
                      ref={shaderGuideCloseRef}
                      type="button"
                      className="shader-guide-close"
                      aria-label="Close shader guide"
                      onClick={() => setShaderGuideOpen(false)}
                    >
                      ×
                    </button>
                  </header>
                  <div className="shader-guide-content">
                    <h3>Shader passes</h3>
                    <p>
                      <code>image.glsl</code> draws the final picture. Add a <code>.glsl</code> tab to
                      create a buffer pass, which is a shader run before Image. (In the order that the tabs are arranged.) Each shader
                      writes its result to <code>fragColor</code>.
                    </p>
                    <p>
                      A pass named <code>blur.glsl</code> can be sampled from another pass with:
                    </p>
                    <pre><code>{'uniform sampler2D channel_blur;\nvec4 blurred = texture(channel_blur, uv);'}</code></pre>
                    <p>
                      Pass channel names use the filename without <code>.glsl</code>, lowercased,
                      with path separators and punctuation converted to underscores. Buffer passes read the previous
                      frame's buffers; Image reads the latest framebuffers because it is strictly run last.
                    </p>
                    <p>
                      Right click a buffer tab to change its filter, mipmap generation, and wrap mode.
                    </p>
                    <h3>Provided image textures</h3>
                    <p>Declare a texture uniform to use an image. Only referenced images are loaded.</p>
                    <pre><code>{'uniform sampler2D asset_blue_noise_rgba;\nvec4 noise = texture(asset_blue_noise_rgba, uv);'}</code></pre>
                    <ul className="shader-guide-assets">
                      {(data.shaderAssets ?? []).map(asset => (
                        <li key={asset.channel}>
                          <code>{asset.channel}</code>
                          <span>{asset.name} ({asset.filename})</span>
                        </li>
                      ))}
                    </ul>
                    <p>
                      These are ordinary 2D textures (including <code>cubemap.png</code>); sample
                      them with <code>sampler2D</code>.
                    </p>

                    <h3>Built-in values</h3>
                    <ul>
                      <li><code>uv</code>: normalized pixel coordinates from 0 to 1.</li>
                      <li><code>uResolution</code>: render size in pixels.</li>
                      <li><code>uTime</code>, <code>uDeltaTime</code>, <code>uFrame</code>: animation clock.</li>
                      <li><code>uMouse</code>: pointer position and last click position in pixels.</li>
                    </ul>
                    <p>Fix shader compile messages in the preview status area.</p>
                  </div>
                </section>
              </div>
            )}

            {shaderPreviewOpen && (
              <div
                className="shader-guide-backdrop"
                role="presentation"
                onMouseDown={event => {
                  if (event.target === event.currentTarget && !shaderPreviewLoading) {
                    setShaderPreviewOpen(false);
                  }
                }}
              >
                <section
                  className="shader-guide-dialog shader-preview-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="shader-preview-title"
                >
                  <header className="shader-guide-heading">
                    <div>
                      <h2 id="shader-preview-title">Shader preview</h2>
                      <p>Render a PNG at a chosen size and animation state.</p>
                    </div>
                    <button
                      ref={shaderPreviewCloseRef}
                      type="button"
                      className="shader-guide-close"
                      aria-label="Close shader preview"
                      disabled={shaderPreviewLoading}
                      onClick={() => setShaderPreviewOpen(false)}
                    >
                      ×
                    </button>
                  </header>
                  <form className="shader-preview-form" onSubmit={captureShaderScreenshot}>
                    <div className="shader-preview-fields">
                      <label>
                        Width
                        <input
                          type="number"
                          min="1"
                          max="4096"
                          step="1"
                          required
                          value={shaderPreviewWidth}
                          onChange={event => setShaderPreviewWidth(event.target.value)}
                        />
                      </label>
                      <label>
                        Height
                        <input
                          type="number"
                          min="1"
                          max="4096"
                          step="1"
                          required
                          value={shaderPreviewHeight}
                          onChange={event => setShaderPreviewHeight(event.target.value)}
                        />
                      </label>
                      <label>
                        Frames <span>(optional, 1–600)</span>
                        <input
                          type="number"
                          min="1"
                          max="600"
                          step="1"
                          value={shaderPreviewFrames}
                          onChange={event => setShaderPreviewFrames(event.target.value)}
                          placeholder="1"
                        />
                      </label>
                      <label>
                        Time in seconds <span>(optional)</span>
                        <input
                          type="number"
                          min="0"
                          max="3600"
                          step="any"
                          value={shaderPreviewTime}
                          onChange={event => setShaderPreviewTime(event.target.value)}
                          placeholder="0"
                        />
                      </label>
                    </div>
                    <p className="shader-preview-help">
                      Editing frames will step through actual shader loops, use this only for pingponged or iterative shaders. 
                      Time sets the uTime uniform; if both are set, frames advance evenly from 0 to that time.
                      Leaving both blank captures the initial frame.
                    </p>
                    {shaderPreviewError && (
                      <p className="file-tab-error" role="alert">{shaderPreviewError}</p>
                    )}
                    <div className="shader-preview-actions">
                      <button className="button-primary" type="submit" disabled={shaderPreviewLoading}>
                        {shaderPreviewLoading ? 'Rendering…' : 'Render screenshot'}
                      </button>
                    </div>
                    {shaderScreenshot && (
                      <div className="shader-preview-result">
                        <img
                          src={shaderScreenshot.dataUrl}
                          alt={`Shader screenshot at ${shaderScreenshot.width} by ${shaderScreenshot.height} pixels`}
                        />
                        <a
                          className="button-secondary"
                          href={shaderScreenshot.dataUrl}
                          download={`shader-preview-${shaderScreenshot.width}x${shaderScreenshot.height}.png`}
                        >
                          Download PNG ({shaderScreenshot.width} × {shaderScreenshot.height})
                        </a>
                      </div>
                    )}
                  </form>
                </section>
              </div>
            )}

            {addingFile && (
              <form className="file-tab-form" onSubmit={handleAddSubmit}>
                <input
                  type="text"
                  className="file-tab-input"
                  aria-label="New file name"
                  placeholder={data.fileNamePlaceholder ?? 'style.css, utils.js, notes.txt, css/theme.css'}
                  value={newFileName}
                  autoFocus
                  onChange={event => {
                    setNewFileName(event.target.value);
                    setFileError('');
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Escape') closeFileForms();
                  }}
                />
                <button type="submit" className="file-tab-submit">Add</button>
                <button type="button" className="file-tab-cancel" onClick={closeFileForms}>Cancel</button>
              </form>
            )}

            {pendingDelete && (
              <div className="file-tab-confirm" role="alert">
                <span>Remove <strong>{pendingDelete}</strong>?</span>
                <div className="file-tab-confirm-actions">
                  <button type="button" className="file-tab-delete-btn" onClick={confirmDeleteFile}>
                    Delete
                  </button>
                  <button
                    type="button"
                    className="file-tab-cancel"
                    onClick={() => {
                      setPendingDelete(null);
                      setFileError('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {fileError && (
              <p className="file-tab-error" role="alert">{fileError}</p>
            )}
          </div>
        )}

        <CodeMirror
          key={editorKey}
          value={editorValue}
          height={`${canvasHeight}px`}
          extensions={editorExtensions}
          theme={editorTheme}
          editable={editorReady}
          onChange={value => {
            if (isJsMode) {
              setEditedSource(value);
              setSaveProjectError('');
              setSaveProjectStatus('');
            } else if (activeFile) {
              updateFileContent(activeFile.name, value);
            }
          }}
        />
      </section>

      <section className="workspace-panel preview-panel" aria-label="Preview">
        <div className="panel-heading">
          <div className="panel-title">{type === 'shader' ? 'Shader preview' : 'Preview'}</div>
          {type === 'html' && (
            <FullscreenButton
              onClick={() => {
                try {
                  previewRef.current?.openInNewPage();
                } catch (error) {
                  setSaveProjectError(error instanceof Error ? error.message : 'Could not open the preview in a new page.');
                }
              }}
              disabled={!editorReady}
            />
          )}
        </div>
        <div className="preview-frame preview-frame-canvas">
          <SandboxPreview
            key={previewVersion}
            ref={previewRef}
            projectId={projectId}
            viewerId={viewerId}
            {...liveCode}
            captureEnabled
            viewportWidth={canvasWidth}
            viewportHeight={canvasHeight}
            shaderBufferOptions={type === 'shader' ? shaderBufferOptions : undefined}
          />
        </div>
      </section>
    </section>
  );
}
