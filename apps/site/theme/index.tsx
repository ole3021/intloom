import { useLocation, usePage } from "@rspress/core/runtime";
import { Layout as BaseLayout } from "@rspress/core/theme-original";
import { SiteLink } from "../src/components/site-link.tsx";
import { TerminalLink } from "../src/components/terminal-link.tsx";
import {
  MotionProvider,
  useMotionControl,
} from "../src/motion/motion-provider.tsx";
import { useSiteLanguage } from "../src/site.ts";
import "../src/styles/tokens.css";
import "../src/styles/base.css";
import "../src/styles/site.css";
import "../src/styles/links.css";
import "../src/styles/search.css";
import "../src/styles/header.css";
import "../src/styles/docs.css";
export { SiteHeader as Nav } from "../src/components/site-header.tsx";
export * from "@rspress/core/theme-original";
// Rspress consumes these theme slots in its search, navigation and code controls.
export {
  IconAlertTriangle as IconDeprecated,
  IconFlask as IconExperimental,
  IconExternalLink,
  IconMessageCircle as IconOpenInChat,
  IconChevronDown as IconArrowDown,
  IconChevronRight as IconArrowRight,
  IconX as IconClose,
  IconCopy,
  IconChevronDown as IconDown,
  IconPencil as IconEdit,
  IconInboxOff as IconEmpty,
  IconFile,
  IconBrandGithub as IconGithub,
  IconBrandGitlab as IconGitlab,
  IconHash as IconHeader,
  IconCornerDownLeft as IconJump,
  IconLoader2 as IconLoading,
  IconMenu2 as IconMenu,
  IconMoon,
  IconBrandOpenai as IconOpenAI,
  IconArrowUp as IconScrollToTop,
  IconSearch,
  IconList as IconSmallMenu,
  IconCheck as IconSuccess,
  IconSun,
  IconFileText as IconTitle,
  IconTextWrapDisabled as IconWrap,
  IconTextWrap as IconWrapped,
  IconLink,
} from "@tabler/icons-react";

function SiteLayout() {
  const { paused, toggle } = useMotionControl();
  const zh = useSiteLanguage() === "zh";
  const home = /^\/(zh\/?)?$/.test(
    useLocation().pathname.replace(/\.html$/, ""),
  );
  return (
    <div
      id="top"
      className={home ? "site home-frame" : "site"}
      data-site-frame=""
      data-paused={paused}
    >
      <a className="skip" href="#main">
        {zh ? "跳至正文" : "Skip to content"}
      </a>
      <BaseLayout
        bottom={
          <footer className="site-footer">
            <span>Intloom / 0.6.0</span>
            {home ? (
              <TerminalLink href="#top">{zh ? "返回顶部" : "top"}</TerminalLink>
            ) : (
              <SiteLink href="#top">{zh ? "返回顶部" : "Back to top"}</SiteLink>
            )}
            <button type="button" aria-pressed={paused} onClick={toggle}>
              {zh ? "暂停动效" : "Pause motion"}
            </button>
          </footer>
        }
      />
    </div>
  );
}
export function Layout() {
  const custom = usePage().page.pageType === "custom";
  return (
    <MotionProvider>{custom ? <SiteLayout /> : <BaseLayout />}</MotionProvider>
  );
}
