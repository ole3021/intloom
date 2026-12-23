import { useLocation, usePage } from "@rspress/core/runtime";
import {
  Layout as BaseLayout,
  Link,
  useActiveAnchor as useThemeAnchor,
} from "@rspress/core/theme-original";
import type { ComponentProps } from "react";
import { useHomeLanguageScroll } from "../src/components/language-switch.tsx";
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
export { CodeButtonGroup } from "../src/components/code-button-group.tsx";
export { Sidebar } from "../src/components/docs-sidebar.tsx";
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

// The mobile menu normally names the last heading above the viewport.
// On an anchor jump, show the heading at the reading edge, as the outline does.
export function useActiveAnchor(headers: Parameters<typeof useThemeAnchor>[0]) {
  const anchor = useThemeAnchor(headers);
  const { hash } = useLocation();
  if (hash && hash === `#${anchor.activeAnchorId}`) {
    return {
      ...anchor,
      scrolledHeader: headers.find(({ id }) => id === anchor.activeAnchorId),
    };
  }
  return anchor;
}

function SiteLayout() {
  const { paused } = useMotionControl();
  const lang = useSiteLanguage();
  const zh = lang === "zh";
  useHomeLanguageScroll(lang);
  const home = /^\/(zh\/?)?$/.test(
    useLocation().pathname.replace(/\.html$/, ""),
  );
  return (
    <div
      id="top"
      lang={lang}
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
            <span>Intloom</span>
            <TerminalLink href="#top">
              {zh ? "返回顶部" : "Back to top"}
            </TerminalLink>
          </footer>
        }
      />
    </div>
  );
}
// Rspress intercepts internal links, including anchors with a download filename.
function DocLink(props: ComponentProps<typeof Link>) {
  return props.download !== undefined ? <a {...props} /> : <Link {...props} />;
}

export function Layout() {
  const custom = usePage().page.pageType === "custom";
  return (
    <MotionProvider>
      {custom ? <SiteLayout /> : <BaseLayout components={{ a: DocLink }} />}
    </MotionProvider>
  );
}
