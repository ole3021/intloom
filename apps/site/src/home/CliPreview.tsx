import {
  IconCheck,
  IconFileText,
  IconListDetails,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
  IconTerminal2,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { cliExample, type HomeCopy } from "../../content/home.ts";
import { useMotionControl } from "../motion/motion-provider.tsx";
import styles from "./cli-preview.module.css";

type PreviewCopy = HomeCopy["cliPreview"];
export const cliModes = ["interactive", "command"] as const;
export type CliMode = (typeof cliModes)[number];
const modeIcons = { interactive: IconListDetails, command: IconTerminal2 };

const steps = ["prepare", "analyze", "draft", "review", "save"] as const;
const completed = steps.length + 2;
const shellCompleted = 3;

function StatusMark({ done = false }: { done?: boolean }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      {done ? "▰" : "▱"}
    </span>
  );
}

function Receipt({ ready, file }: { ready: boolean; file: string }) {
  return (
    <div className={styles.receipt} data-done={ready}>
      <IconFileText size={17} aria-hidden="true" />
      <span>{file}</span>
      <IconCheck size={18} aria-hidden="true" />
    </div>
  );
}

function Workspace({ copy, frame }: { copy: PreviewCopy; frame: number }) {
  return (
    <div className={styles.workspace}>
      <div className={styles.prompt}>
        <code>
          <em>$</em> intloom
        </code>
        <span>
          <kbd>n</kbd> {copy.explore}
        </span>
      </div>
      <div className={styles.selection}>
        <strong>› {cliExample.name}</strong>
        <span>↑↓ {copy.select}</span>
      </div>
      <div className={styles.input} data-current={frame === 1}>
        <span>files</span>
        <span>{cliExample.input}</span>
        <span>
          <kbd>Tab</kbd> → <kbd>Enter</kbd> {copy.start}
        </span>
      </div>
      <div className={styles.detail}>
        <span>{copy.detail}</span>
        <span>
          {frame === completed
            ? copy.completed
            : frame >= 2
              ? copy.running
              : ""}
        </span>
      </div>
      <div className={styles.timeline}>
        {steps.map((step, i) => {
          const active = frame === i + 2;
          const done = frame > i + 2;
          return (
            <div key={step} data-current={active} data-done={done}>
              <StatusMark done={done} />
              <span>{step}</span>
              <span>{copy.tasks[i]}</span>
            </div>
          );
        })}
      </div>
      <Receipt ready={frame === completed} file={copy.output} />
    </div>
  );
}

function Shell({ copy, frame }: { copy: PreviewCopy; frame: number }) {
  const [run, target, file] = cliExample.run;
  return (
    <div className={styles.shell}>
      <div className={styles.prompt}>
        <strong>{cliExample.name}</strong>
        <span>{cliExample.input}</span>
      </div>
      <div className={styles.launch}>
        <code>
          <em>$</em> {run} <span>{target}</span> <span>{file}</span>
        </code>
        <div className={styles.status} data-future={frame < 1}>
          <StatusMark />
          <strong>{copy.accepted}</strong>
          <span className={styles.runId}>{cliExample.runId}</span>
        </div>
      </div>
      <div className={styles.query} data-future={frame < 2}>
        <code>
          <em>$</em> {cliExample.result}{" "}
          <span className={styles.runId}>{cliExample.runId}</span>
        </code>
        <div data-future={frame < shellCompleted}>
          <div className={styles.status}>
            <StatusMark done />
            <strong>{copy.completed}</strong>
          </div>
          {copy.highlights.map((line) => (
            <div className={styles.highlight} key={line}>
              <span aria-hidden="true">│</span>
              <span>- {line}</span>
            </div>
          ))}
        </div>
      </div>
      <Receipt
        ready={frame === shellCompleted}
        file={`${copy.created}  …/${copy.output}`}
      />
    </div>
  );
}

export function CliPreview({
  copy,
  mode,
  onModeChange,
}: {
  copy: PreviewCopy;
  mode: CliMode;
  onModeChange: (mode: CliMode) => void;
}) {
  const [playback, setPlayback] = useState({ mode, frame: 0, playing: true });
  const { frame, playing } = playback;
  const [visible, setVisible] = useState(false);
  const { paused } = useMotionControl();
  const terminal = useRef<HTMLElement>(null);
  const last = mode === "interactive" ? completed : shellCompleted;
  const current = paused ? last : frame;
  const PlayIcon = playing ? IconPlayerPause : IconPlayerPlay;
  const playLabel = playing ? copy.pause : copy.play;

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setVisible((entry?.intersectionRatio ?? 0) >= 0.35),
      { threshold: 0.35 },
    );
    if (terminal.current) observer.observe(terminal.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || paused || !playing || frame >= last) return;
    const timer = window.setTimeout(
      () => setPlayback({ mode, frame: frame + 1, playing }),
      mode === "interactive" ? 900 : 1200,
    );
    return () => window.clearTimeout(timer);
  }, [visible, paused, playing, frame, last, mode]);

  function replay() {
    setPlayback({ mode, frame: 0, playing: true });
  }

  if (mode !== playback.mode) replay();

  return (
    <figure className={styles.preview} ref={terminal} aria-label={copy.label}>
      <div className={styles.window}>
        <div className={styles.toolbar}>
          <fieldset className={styles.modes} aria-label={copy.label}>
            {cliModes.map((id) => {
              const Icon = modeIcons[id];
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={mode === id}
                  aria-controls="cli-demo"
                  onClick={() => onModeChange(id)}
                >
                  <Icon size={17} aria-hidden="true" />
                  {copy[id]}
                </button>
              );
            })}
          </fieldset>
          {!paused && (
            <>
              <button
                type="button"
                aria-label={playLabel}
                title={playLabel}
                disabled={frame === last}
                onClick={() => setPlayback({ ...playback, playing: !playing })}
              >
                <PlayIcon size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={copy.replay}
                title={copy.replay}
                onClick={replay}
              >
                <IconRefresh size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        <div className={styles.screen} id="cli-demo" data-playing={playing}>
          <div inert={mode !== "interactive"}>
            <Workspace
              copy={copy}
              frame={mode === "interactive" ? current : completed}
            />
          </div>
          <div inert={mode !== "command"}>
            <Shell
              copy={copy}
              frame={mode === "command" ? current : shellCompleted}
            />
          </div>
        </div>
      </div>
      <figcaption>
        <span inert={mode !== "interactive"}>{copy.workspaceHint}</span>
        <span inert={mode !== "command"}>{copy.shellHint}</span>
        <small inert={mode !== "interactive"}>{copy.note}</small>
        <small inert={mode !== "command"}>{copy.shellNote}</small>
      </figcaption>
    </figure>
  );
}
