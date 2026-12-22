import { useMemo, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import SandboxPreview from "../components/SandboxPreview";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/AuthContext";
import useEditorTheme from "../lib/useEditorTheme";
import Nav from '../components/Nav'

const samplePJS = `background(0, 0, 0);

fill(255, 0, 0);
ellipse(200, 200, 100, 100);
`;

/*
    Wrap PJS code in HTML and return the 

    @returns {string}
*/
const wrapPJS = (width, height, title, pjs) => {
    const baseURL =
        `${window.location.origin}${import.meta.env.BASE_URL}`.replace(
            /\/$/,
            "",
        );
    console.log(baseURL);
    return `
<!DOCTYPE html>
<html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${title}</title>

        <style>
            body {
                margin: 0;
                padding: 0;
                overflow: hidden;
            }

            .sketch {
                display: block;
                transform-origin: top left;
            }
        </style>
    </head>
    <body>
        <canvas class="sketch" width="${width}" height="${height}"></canvas>
        
        <!-- Load PJS -->
        <script type="text/javascript" src="${baseURL}/processing.js"></script>
        <script type="text/javascript" src="${baseURL}/exporter.js"></script>
        
        <script>
            const Program = () => {
                ${pjs}
            };
            try {
                runPJS(Program);
            } catch (err) {
                console.error(err);
            }
        </script>
    </body>
</html>
    `;
};
export const EditorPJS = () => {
    const { session, loading: authLoading } = useAuth();
    const editorTheme = useEditorTheme();

    const [title, setTitle] = useState("Untitled");
    const [saving, setSaving] = useState(false);

    const [PJSCode, setPJSCode] = useState(samplePJS);
    // Derived, so editing the title re-wraps the preview too (it used to keep a stale title).
    const wrappedPJS = useMemo(
        () => wrapPJS(320, 320, title, PJSCode),
        [title, PJSCode],
    );

    const [saveError, setSaveError] = useState("");

    const editorReady = !authLoading;

    const previewCode = { format: "single", source: wrappedPJS };
    const previewRef = useRef(null);

    const nav = useNavigate();

    async function saveProject() {
        if (!session) {
            setSaveError("Sign in before saving a project.");
            return;
        }

        setSaving(true);
        setSaveError("");
        try {
            const thumbnail = await previewRef.current?.captureThumbnail();
            if (!thumbnail)
                throw new Error("Could not capture the project preview.");
            const { data, error } = await supabase
                .from("projects")
                .insert({
                    author_id: session.user.id,
                    title,
                    code: { ...previewCode, thumbnail },
                    is_published: true,
                })
                .select()
                .single();
            if (error) {
                setSaveError(`Couldn’t save project: ${error.message}`);
                return;
            }
            nav(`/project/${data.id}`);
        } catch (error) {
            setSaveError(
                error instanceof Error ? error.message : String(error),
            );
        } finally {
            setSaving(false);
        }
    }

    // console.log(wrapPJS(title, samplePJS));
    return (
        <>
            <Nav />
            <main className="editor-page">
                <div className="editor-workspace">
                    <section className="editor-code-panel">
                        <div className="editor-toolbar">
                            <input
                                className="editor-title-input"
                                aria-label="Project title"
                                disabled={!editorReady}
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                            />
                            <div className="editor-actions">
                                <button className="button-primary" disabled={saving || !editorReady} onClick={saveProject}>
                                {saving ? 'Saving…' : 'Save'}
                            </button>
                            </div>
                        </div>
                        {saveError && <p className="editor-save-error" role="alert">{saveError}</p>}
                        <section
                            className="editor-language-panel editor-single-panel"
                            aria-label="Single HTML editor"
                        >
                            <h2 className="editor-language-label">PJS</h2>
                            <CodeMirror
                                value={PJSCode}
                                height="55vh"
                                extensions={[javascript()]}
                                theme={editorTheme}
                                //   editable={editorReady}
                                onChange={setPJSCode}
                            />
                        </section>
                    </section>
                    <section className="editor-preview-panel" aria-label="Preview">
                        <h2>Preview</h2>
                        <SandboxPreview
                            ref={previewRef}
                            {...previewCode}
                            captureEnabled
                        />
                    </section>
                </div>
            </main>
        </>
    );
};

export default EditorPJS;
