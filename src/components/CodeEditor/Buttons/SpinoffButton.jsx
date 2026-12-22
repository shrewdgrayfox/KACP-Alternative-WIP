
// Display the spinoff button, with conditions
export default function SpinoffButton({ project, editorReady, saveProgram }) {

  if (!project) return null;
  if (!project.is_published) return null;

  return (
    <button
      className="project-reload-action project-spinoff-action"
      type="button"
      disabled={!editorReady}
      onClick={() => saveProgram(true)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="5" cy="3" r="1.7" />
        <circle cx="5" cy="13" r="1.7" />
        <circle cx="11" cy="6" r="1.7" />
        <path d="M5 4.7v6.6M11 7.7a4 4 0 0 1-4 4H6.7" />
      </svg>
      Spin-off
    </button>
  );
}