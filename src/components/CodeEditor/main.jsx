import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import buildJs, { getJsRenderer, setJsRenderer } from '../../lib/JSCodeBuilder';
import useUnsavedWarning from "../../lib/useUnsavedWarning";
import {
  bundleProjectFiles,
  getStarterContent,
  isHtmlFile,
  normalizeFileName,
  parseHtmlProjectFiles,
  sortFilesForTabs,
} from '../../lib/projectFiles';
import {
  getShaderPassStarter,
  getShaderProjectFiles,
  getShaderRuntimeUrl,
  DEFAULT_SHADER_BUFFER_OPTIONS,
  SHADER_ASSETS,
} from '../../lib/shaderProject';

import { useAuth } from '../../lib/AuthContext';
import { supabase } from '../../lib/supabase';
import { uploadDataUrl } from '../../lib/storage';
import { getCanvasDimension } from '../../lib/canvasDimensions';

// Components
import Heading from './Heading';
import ActionBar from './ActionBar';
import Workspace from './Workspace';

// Save
import saveProgram from './save-program';

function toSingleHtml(code) {
  if (code?.format === 'single') return code?.source;
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <style>
      ${code?.css ?? ""}
    </style>
  </head>
  <body>
    ${code?.html ?? ""}
    <script>
    ${code?.js ?? ""}
    </script>
  </body>
</html>`;
}

function getJsSource(code) {
  if (typeof code === "string") return code;
  if (code?.format === "pjs" && typeof code.source === "string") return code.source;
  if (code?.format === "single" && typeof code.source === "string") {
    const scriptMatch = [...code.source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].at(-1);
    if (!scriptMatch) return code.source;

    const wrappedCode = scriptMatch[1].trim();
    const pjsMatch = wrappedCode.match(/^const\s+Program\s*=\s*\(\)\s*=>\s*\{([\s\S]*)\};\s*try\s*\{\s*runPJS\(Program\);/);
    if (pjsMatch) return pjsMatch[1].trim();
    return wrappedCode;
  }
  return sampleP5;
}

function isPjsCode(code) {
  if (code?.format === 'multifile') return false;
  return code?.format === 'pjs'
    || (code?.format === 'single' && typeof code.source === 'string'
      && (/processing\.js/.test(code.source) || /runPJS\(Program\)/.test(code.source)));
}

const sampleP5 = `// you can load fonts using "///font:font name" (case sensitive).
// ANY font from Google Fonts is supported.
///font:Jura

// setup runs once on program start
function setup() {
  createCanvas(400, 400);
  textAlign(LEFT, TOP);
  textFont("Jura", 20)
}

// draw runs once per frame
function draw() {
  background(0, 0, 0);
  fill(255, 0, 0);
  ellipse(200, 200, 100, 100);
  fill(255);
  text("Never dig straight down.\\n    -- Sun Tzu, probably", 10, 10);
}`;

export default function CodeEditor({ project, setProject, currentUserId, openHelpRequests, openSettings, openCollab }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const isShaderMode = project?.type === 'shader' || project?.code?.kind === 'shader';
  const projectType = isShaderMode ? 'shader' : project?.type ?? (isPjsCode(project?.code) ? 'js' : 'html');
  const editorReady = Boolean(project);
  const canvasWidth = getCanvasDimension(project?.canvas_width ?? project?.code?.canvasWidth);
  const canvasHeight = getCanvasDimension(project?.canvas_height ?? project?.code?.canvasHeight);

  const initialHtmlState = useMemo(() => parseHtmlProjectFiles(project?.code), [project?.code]);
  const [files, setFiles] = useState(initialHtmlState.files);
  const [entryFile, setEntryFile] = useState(initialHtmlState.entry);
  const [activeFileName, setActiveFileName] = useState(() => (
    isShaderMode && initialHtmlState.files.some(file => file.name === 'image.glsl')
      ? 'image.glsl'
      : initialHtmlState.entry
  ));
  const [previewEntry, setPreviewEntry] = useState(initialHtmlState.entry);

  const [editedSource, setEditedSource] = useState(() =>
    projectType === 'js' ? getJsSource(project?.code) : ''
  );

  const [savingProject, setSavingProject] = useState(false);
  const [editorTitle, setEditorTitle] = useState(project?.title ?? 'New Project');
  const previewRef = useRef(null);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [saveProjectError, setSaveProjectError] = useState('');
  const [saveProjectStatus, setSaveProjectStatus] = useState('');
  const [shaderBufferOptions, setShaderBufferOptions] = useState(
    () => project?.code?.shaderBufferOptions ?? {},
  );

  const jsRenderer = projectType === 'js' ? getJsRenderer(editedSource) : 'p5';
  const shaderFiles = useMemo(
    () => isShaderMode
      ? files.filter(file => file.name.toLowerCase().endsWith('.glsl')).map(file => file.name)
      : [],
    [files, isShaderMode],
  );
  const hiddenFileNames = isShaderMode
    ? files.filter(file => !file.name.toLowerCase().endsWith('.glsl')).map(file => file.name)
    : [];
  const shaderRuntimeUrl = useMemo(
    () => getShaderRuntimeUrl(window.location.origin, import.meta.env.BASE_URL),
    [],
  );
  const liveShaderProjectFiles = useMemo(
    () => isShaderMode ? getShaderProjectFiles(files, shaderFiles, shaderRuntimeUrl) : files,
    [files, isShaderMode, shaderFiles, shaderRuntimeUrl],
  );
  const savedShaderProjectFiles = useMemo(
    () => isShaderMode
      ? getShaderProjectFiles(files, shaderFiles, shaderRuntimeUrl, shaderBufferOptions)
      : files,
    [files, isShaderMode, shaderBufferOptions, shaderFiles, shaderRuntimeUrl],
  );

  const safePreviewEntry = useMemo(() => {
    if (projectType !== 'html') return entryFile;
    if (files.some(file => file.name.toLowerCase() === previewEntry.toLowerCase() && isHtmlFile(file.name))) {
      return files.find(file => file.name.toLowerCase() === previewEntry.toLowerCase()).name;
    }
    return entryFile;
  }, [entryFile, files, previewEntry, projectType]);

  const liveCode = useMemo(() => ({
    format: 'single',
    source: projectType === 'js'
      ? buildJs(canvasWidth, canvasHeight, editorTitle, editedSource)
      : bundleProjectFiles(
        isShaderMode ? liveShaderProjectFiles : files,
        safePreviewEntry,
      ),
  }), [canvasHeight, canvasWidth, editedSource, editorTitle, files, isShaderMode, liveShaderProjectFiles, projectType, safePreviewEntry]);

  // null means "take a fresh snapshot of the saved code on the next render"
  const snapshot = JSON.stringify([editedSource, files, shaderBufferOptions]);
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  if (savedSnapshot === null) setSavedSnapshot(snapshot);
  useUnsavedWarning(savedSnapshot !== null && snapshot !== savedSnapshot);

  // Keep local editor state in step with the `project` prop. This runs during render
  // (React's "adjusting state when a prop changes" pattern) instead of in an effect, so
  // the editor never paints one frame of stale files.
  const projectKey = project?.id ?? (project?.newly_made ? '__new__' : '');
  const [syncedTitle, setSyncedTitle] = useState(project?.title);
  if (syncedTitle !== project?.title) {
    setSyncedTitle(project?.title);
    setEditorTitle(project?.title || 'New Project');
  }

  const [syncedProject, setSyncedProject] = useState({
    key: projectKey,
    code: project?.code,
    type: projectType,
  });
  if (
    syncedProject.key !== projectKey
    || syncedProject.code !== project?.code
    || syncedProject.type !== projectType
  ) {
    const switchedProject = syncedProject.key !== projectKey;
    setSyncedProject({ key: projectKey, code: project?.code, type: projectType });
    setShaderBufferOptions(project?.code?.shaderBufferOptions ?? {});
    setSavedSnapshot(null);

    if (projectType === 'js') {
      setEditedSource(getJsSource(project?.code));
    } else {
      const parsed = parseHtmlProjectFiles(project?.code);
      const defaultActiveFile = isShaderMode
        ? parsed.files.find(file => file.name === 'image.glsl')?.name ?? parsed.entry
        : parsed.entry;
      const keepName = (current, predicate = () => true, fallback = defaultActiveFile) => {
        const match = parsed.files.find(file =>
          file.name.toLowerCase() === current.toLowerCase() && predicate(file));
        return !switchedProject && match ? match.name : fallback;
      };
      setFiles(parsed.files);
      setEntryFile(parsed.entry);
      setActiveFileName(current => keepName(current));
      setPreviewEntry(current => keepName(current, file => isHtmlFile(file.name), parsed.entry));
    }
  }

  // Allow clicking local <a href="about.html"> links inside the HTML preview iframe
  useEffect(() => {
    if (projectType !== 'html') return undefined;

    function handlePreviewMessage(event) {
      if (!previewRef.current?.isMessageFromPreview(event.source)) return;
      if (!event.data || event.data.type !== 'kacl:navigate-file') return;
      const targetName = event.data.file;
      if (typeof targetName !== 'string') return;
      const match = files.find(file => file.name.toLowerCase() === targetName.toLowerCase() && isHtmlFile(file.name));
      if (match) {
        setPreviewEntry(match.name);
        setPreviewVersion(version => version + 1);
      }
    }

    window.addEventListener('message', handlePreviewMessage);
    return () => window.removeEventListener('message', handlePreviewMessage);
  }, [files, projectType]);

  function clearSaveNotices() {
    setSaveProjectError('');
    setSaveProjectStatus('');
  }

  function updateFileContent(fileName, content) {
    setFiles(current => current.map(file => (file.name === fileName ? { ...file, content } : file)));
    clearSaveNotices();
  }

  function addFile(rawName) {
    if (isShaderMode && !/\.glsl$/i.test(rawName.trim())) {
      return { ok: false, error: 'Shader passes must use the .glsl file extension.' };
    }

    const normalized = normalizeFileName(rawName);
    if (!normalized.ok) return normalized;

    const exists = files.some(file => file.name.toLowerCase() === normalized.name.toLowerCase());
    if (exists) {
      return { ok: false, error: `A file named "${normalized.name}" already exists.` };
    }

    const newFile = {
      name: normalized.name,
      content: isShaderMode
        ? getShaderPassStarter(normalized.name)
        : getStarterContent(normalized.name),
    };
    setFiles(current => sortFilesForTabs([...current, newFile], entryFile));
    setActiveFileName(newFile.name);
    clearSaveNotices();
    return { ok: true, name: newFile.name };
  }

  function renameFile(oldName, rawNewName) {

    //Check this before any possible ok returns.  Note to Bearkirb: If statement forest could be trimmed later.
    if (isShaderMode && !/\.glsl$/i.test(rawNewName.trim())) {
      return { ok: false, error: 'Shader passes must use the .glsl file extension.' };
    }

    if (oldName.toLowerCase() === entryFile.toLowerCase()) {
      return { ok: false, error: `The entry file "${entryFile}" cannot be renamed.` };
    }

    const normalized = normalizeFileName(rawNewName);
    if (!normalized.ok) return normalized;

    if (normalized.name.toLowerCase() === oldName.toLowerCase() && normalized.name === oldName) {
      return { ok: true, name: oldName };
    }

    const conflict = files.some(
      file => file.name !== oldName && file.name.toLowerCase() === normalized.name.toLowerCase(),
    );
    if (conflict) {
      return { ok: false, error: `A file named "${normalized.name}" already exists.` };
    }

    

    setFiles(current =>
      sortFilesForTabs(
        current.map(file => (file.name === oldName ? { ...file, name: normalized.name } : file)),
        entryFile,
      ),
    );
    if (activeFileName === oldName) setActiveFileName(normalized.name);
    if (previewEntry === oldName) {
      setPreviewEntry(isHtmlFile(normalized.name) ? normalized.name : entryFile);
    }
    clearSaveNotices();
    return { ok: true, name: normalized.name };
  }

  function deleteFile(fileName) {
    if (fileName.toLowerCase() === entryFile.toLowerCase()) {
      return { ok: false, error: `The entry file "${entryFile}" cannot be deleted.` };
    }

    const index = files.findIndex(file => file.name === fileName);
    if (index === -1) return { ok: true };
    const next = files.filter(file => file.name !== fileName);

    setFiles(next);
    if (activeFileName === fileName) {
      const fallback = next[Math.max(0, index - 1)] ?? next[0];
      setActiveFileName(fallback ? fallback.name : entryFile);
    }
    if (previewEntry === fileName) {
      setPreviewEntry(entryFile);
    }
    clearSaveNotices();
    return { ok: true };
  }

  function changeJsRenderer(nextRenderer) {
    if (projectType !== 'js') return;
    const normalized = nextRenderer === 'pjs' ? 'pjs' : 'p5';
    setEditedSource(current => setJsRenderer(current, normalized));
    setPreviewVersion(version => version + 1);
    clearSaveNotices();
  }

  function restartProgram() {
    setPreviewVersion(version => version + 1);
  }

  function save(spinoff = false) {
    return saveProgram({
      session, project, supabase,

      previewRef, editorTitle, liveCode, editedSource, shouldSaveAsSpinOff: spinoff,

      // Without these, saving an HTML project flattened every file into one bundled page.
      editedFiles: projectType !== 'js' ? (isShaderMode ? savedShaderProjectFiles : files) : undefined,
      shaderBufferOptions: isShaderMode ? shaderBufferOptions : undefined,
      entryFile,

      setSavingProject, setSaveProjectError, setSaveProjectStatus, setProject, editorReady, uploadThumbnail: uploadDataUrl, setEditorTitle,
      navigate: path => navigate(path, { state: { saved: true } }),
    });
  }

  return (
    <div>
      <Heading project={project} />
      <Workspace
        type={projectType}
        data={{
          editorTitle,
          setEditorTitle,
          editorReady,
          editedSource,
          setEditedSource,
          setSaveProjectError,
          setSaveProjectStatus,
          previewVersion,
          previewRef,
          projectId: project?.id,
          viewerId: currentUserId,
          liveCode,
          // HTML multi-file state
          files,
          entryFile,
          activeFileName,
          hiddenFileNames,
          lockedFileNames: isShaderMode ? ['image.glsl'] : [],
          allowFileAdd: true,
          fileAddTitle: isShaderMode ? 'Add a GLSL buffer pass' : undefined,
          fileNamePlaceholder: isShaderMode ? 'buffer-name.glsl' : undefined,
          editorLabel: isShaderMode ? 'GLSL ES 3' : undefined,
          shaderAssets: isShaderMode ? SHADER_ASSETS : [],
          shaderBufferOptions,
          setShaderBufferOptions,
          defaultShaderBufferOptions: DEFAULT_SHADER_BUFFER_OPTIONS,
          setActiveFileName,
          updateFileContent,
          addFile,
          renameFile,
          deleteFile,
          // JS renderer dropdown state
          jsRenderer,
          changeJsRenderer,
          canvasWidth,
          canvasHeight,
        }}
      />
      <ActionBar
        data={{
          currentUserId, project, openSettings, openHelpRequests, openCollab, savingProject, save, editorReady, restartProgram,
        }}
      />
      {saveProjectError && <p className="editor-save-error" role="alert">{saveProjectError}</p>}
      {saveProjectStatus && <p className="project-save-status" role="status">{saveProjectStatus}</p>}
    </div>
  );
}
