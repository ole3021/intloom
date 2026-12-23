import {
  IconCopy,
  IconCopyCheck,
  IconMessages,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import claude from "../../assets/coding-agents/claude-code.svg";
import codex from "../../assets/coding-agents/codex.svg";
import cursor from "../../assets/coding-agents/cursor.svg";
import copilot from "../../assets/coding-agents/github-copilot.svg";
import gemini from "../../assets/coding-agents/googlegemini.svg";
import opencode from "../../assets/coding-agents/opencode.svg";
import { type HomeCopy, skillCommand } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useMotionControl } from "../motion/motion-provider.tsx";
import { Command } from "./Command.tsx";
import { useCopy } from "./use-copy.ts";
import styles from "./develop.module.css";

type DevelopProps = { copy: HomeCopy["develop"] };

const tools = [
  ["Claude Code", claude],
  ["Codex", codex],
  ["Cursor", cursor],
  ["GitHub Copilot", copilot],
  ["Gemini CLI", gemini],
  ["OpenCode", opencode],
] as const;

function ChatWelcome({ copy }: DevelopProps) {
  const { paused } = useMotionControl();
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(false);
  const [current, setCurrent] = useState(0);
  const rotating = visible && playing && !paused;
  const logos = useRef<HTMLUListElement>(null);
  const PlayIcon = playing ? IconPlayerPause : IconPlayerPlay;
  const action = playing ? copy.pause : copy.play;

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(!!entry?.isIntersecting);
    });
    if (logos.current) observer.observe(logos.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setCurrent((index) => (index + 1) % tools.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [rotating]);

  return (
    <>
      <div className={styles.toolbar}>
        <IconMessages size={18} aria-hidden="true" />
        {copy.chat}
        {!paused && (
          <button
            type="button"
            aria-label={action}
            title={action}
            onClick={() => setPlaying(!playing)}
          >
            <PlayIcon size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={styles.welcome}>
        <ul ref={logos} className={styles.logos} data-rotating={rotating}>
          {tools.map(([name, src], index) => (
            <li key={name} hidden={index !== current}>
              <img src={src} width={80} height={56} alt="" loading="lazy" />
              {name}
            </li>
          ))}
        </ul>
        <h3>{copy.hint}</h3>
      </div>
    </>
  );
}

function Prompt({ copy }: DevelopProps) {
  const field = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  const { state, label, copy: copyPrompt, reset } = useCopy(field, copy.copy);
  const CopyIcon = state === "copied" ? IconCopyCheck : IconCopy;

  return (
    <div className={styles.composer}>
      {/* biome-ignore lint/a11y/useSemanticElements: A textarea cannot highlight the skill invocation inside the editable prompt. */}
      <div
        ref={field}
        className={styles.prompt}
        tabIndex={0}
        role="textbox"
        aria-label={copy.promptLabel}
        aria-multiline="true"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        spellCheck={false}
        data-empty={empty || undefined}
        onInput={(event) => {
          setEmpty(!event.currentTarget.innerText.trim());
          reset();
        }}
      >
        {copy.prompt[0]} <em>{copy.prompt[1]}</em> {copy.prompt[2]}
      </div>
      <div className={styles.actions}>
        <span>
          <IconPencil size={15} aria-hidden="true" />
          {copy.editable}
        </span>
        <button
          type="button"
          disabled={empty}
          data-copied={state === "copied" || undefined}
          onClick={copyPrompt}
        >
          <CopyIcon size={17} aria-hidden="true" />
          {label}
        </button>
        <span role="status" className="sr-only">
          {state === "idle" ? "" : label}
        </span>
      </div>
    </div>
  );
}

export function DevelopLoom({ copy }: DevelopProps) {
  return (
    <section
      id="loom-develop"
      className="chapter"
      aria-labelledby="develop-title"
    >
      <SectionLabel number="05" meta="AGENT SKILL">
        {copy.label}
      </SectionLabel>
      <div className={`section-body ${styles.layout}`}>
        <div className={styles.intro}>
          <h2 id="develop-title">
            {copy.title[0]}
            <em>{copy.title[1]}</em>
            {copy.title[2]}
          </h2>
          <p>{copy.intro}</p>
          <Command value={skillCommand} />
          <TerminalLink href="/docs/develop/with-ai">{copy.guide}</TerminalLink>
        </div>
        <div className={styles.chat}>
          <ChatWelcome copy={copy} />
          <Prompt copy={copy} />
        </div>
      </div>
    </section>
  );
}
