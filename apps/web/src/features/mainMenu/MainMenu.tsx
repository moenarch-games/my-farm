import { useEffect, useRef, useState, type ReactNode } from "react";
import { demoSaveWorks } from "../../api";
import { WikiPanel } from "../../components/WikiPanel";
import { homePageHref, wikiPageHref } from "../../scenarioRoutes";
import { updateFarmSettings, useFarmSettings } from "../../farmSettings";
import { type FarmView } from "@my-farm/contracts";
import { hudNoticeMessage } from "../hud/hudStatus";
import { Metric } from "../hud/TopBar";
import { DiagnosticsPanel } from "../diagnostics/DiagnosticsPanel";

type MainMenuPanel = "home" | "new_farm" | "settings" | "controls" | "wiki" | "account" | "diagnostics";

const sourceUrl = "https://github.com/moenarch-games/my-farm";

export function MainMenu({
  view,
  message,
  demoMode,
  scenario,
  opened,
  onContinue,
  onNewFarm,
  onOpenMarket,
}: {
  view: FarmView;
  message: string;
  demoMode: boolean;
  /** A Scenario page is a practice Farm that is never saved. */
  scenario: boolean;
  /** The player opened the menu during play, so Escape goes back to the Farm. */
  opened: boolean;
  onContinue: () => void;
  onNewFarm: () => void;
  onOpenMarket: () => void;
}) {
  const [panel, setPanel] = useState<MainMenuPanel>("home");
  const settings = useFarmSettings();
  const sectionRef = useRef<HTMLElement | null>(null);
  const focusedPanel = useRef<MainMenuPanel | null>(opened ? null : "home");
  const farmStarted = view.xp > 0 || view.level > 1;
  // Messages from play stay in the top bar; the start menu shows loading notices, such as a replaced save.
  const notice = opened ? null : hudNoticeMessage(message);
  const openHome = () => setPanel("home");

  // The pressed button disappears with its panel, so move focus into the next one.
  useEffect(() => {
    if (focusedPanel.current !== panel) {
      focusedPanel.current = panel;
      sectionRef.current?.querySelector<HTMLElement>("[data-menu-focus]")?.focus();
    }
  }, [panel]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (panel !== "home") {
        setPanel("home");
      } else if (opened) {
        onContinue();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onContinue, opened, panel]);

  return (
    <section ref={sectionRef} className="main-menu" aria-label="Main menu">
      <div className="main-menu__panel">
        {panel === "home" ? (
          <>
            <div className="main-menu__title">
              <span>{demoMode ? "Browser Demo" : "Local Farm"}</span>
              <h1>My Farm</h1>
            </div>
            {!farmStarted && !scenario ? (
              <p className="main-menu__intro">
                Send your two Farm Residents to harvest, plant and store crops, then bake bread in the Farmhouse.
              </p>
            ) : null}
            <div className="main-menu__stats" aria-label="Farm status">
              <Metric type="level" label={`Level ${view.level}`} />
              <Metric type="coins" label={`${view.coins} coins`} />
              <Metric type="silo" label={`Silo ${view.silo_used}/${view.silo_capacity}`} />
              <Metric type="barn" label={`Barn ${view.barn_used}/${view.barn_capacity}`} />
            </div>
            <div className="main-menu__actions">
              <button className="main-menu__primary" type="button" data-menu-focus onClick={onContinue}>
                {scenario ? "Continue Scenario" : "Start Farm"}
              </button>
              {scenario ? (
                <button type="button" onClick={() => window.location.assign(homePageHref())}>
                  Leave Scenario
                </button>
              ) : (
                <button type="button" onClick={farmStarted ? () => setPanel("new_farm") : onNewFarm}>
                  New Farm
                </button>
              )}
            </div>
            <nav className="main-menu__options" aria-label="Main menu options">
              <button type="button" onClick={() => setPanel("settings")}>
                Settings
              </button>
              <button type="button" onClick={() => setPanel("controls")}>
                Controls
              </button>
              <button type="button" onClick={() => window.location.assign(wikiPageHref())}>
                Wiki
              </button>
              {!demoMode ? (
                <button type="button" onClick={onOpenMarket}>
                  Farmers Market
                </button>
              ) : null}
              <button type="button" onClick={() => setPanel("account")}>
                Account
              </button>
              <button type="button" onClick={() => setPanel("diagnostics")}>
                Diagnostics
              </button>
            </nav>
            <div className="main-menu__footer">
              {notice ? <small role="status">{notice}</small> : null}
              {demoMode ? <small>{saveSummary(scenario)}</small> : null}
              <a href={sourceUrl} target="_blank" rel="noreferrer">
                Source code on GitHub
              </a>
            </div>
          </>
        ) : null}
        {panel === "new_farm" ? (
          <>
            <div className="main-menu__title">
              <span>My Farm</span>
              <h1>Start over?</h1>
            </div>
            <p className="main-menu__intro">
              A New Farm replaces your saved Farm at level {view.level} with {view.coins} coins. You cannot undo this.
            </p>
            <div className="main-menu__actions">
              <button className="main-menu__primary" type="button" data-menu-focus onClick={openHome}>
                Keep my Farm
              </button>
              <button type="button" onClick={onNewFarm}>
                Replace my Farm
              </button>
            </div>
          </>
        ) : null}
        {panel === "controls" ? (
          <MainMenuSubpanel title="Controls" onBack={openHome}>
            <ControlsList />
          </MainMenuSubpanel>
        ) : null}
        {panel === "settings" ? (
          <MainMenuSubpanel title="Settings" onBack={openHome}>
            <div className="main-menu__settings">
              <label>
                <span>Sound</span>
                <input
                  type="checkbox"
                  checked={settings.sound}
                  onChange={(event) => updateFarmSettings({ sound: event.target.checked })}
                />
              </label>
              <label>
                <span>Reduced Motion</span>
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(event) => updateFarmSettings({ reducedMotion: event.target.checked })}
                />
              </label>
            </div>
          </MainMenuSubpanel>
        ) : null}
        {panel === "diagnostics" ? (
          <MainMenuSubpanel title="Diagnostics" onBack={openHome}>
            <DiagnosticsPanel runtime={demoMode ? "wasm_demo" : "http"} />
          </MainMenuSubpanel>
        ) : null}
        {panel === "wiki" ? (
          <MainMenuSubpanel title="Wiki" onBack={openHome}>
            <WikiPanel demoMode={demoMode} />
          </MainMenuSubpanel>
        ) : null}
        {panel === "account" ? (
          <MainMenuSubpanel title="Account" onBack={openHome}>
            <div className="main-menu__account">
              <strong>Local Player</strong>
              <span>Farm level {view.level}</span>
              <span>{view.xp} XP earned</span>
              <span>{demoMode ? "Browser-local save" : `${view.delivery_orders.length} delivery orders`}</span>
              <button className="main-menu__primary" type="button" onClick={onContinue}>
                Continue
              </button>
            </div>
          </MainMenuSubpanel>
        ) : null}
      </div>
    </section>
  );
}

function saveSummary(scenario: boolean) {
  if (scenario) {
    return "This is a practice Farm. It is not saved, and your own Farm does not change.";
  }
  return demoSaveWorks()
    ? "Your Farm is saved in this browser after each action. Crops keep growing while the game is closed."
    : "This browser blocks or has filled its site storage, so your Farm is not saved.";
}

function ControlsList() {
  return (
    <dl className="main-menu__wiki">
      <div>
        <dt>Give work</dt>
        <dd>
          Choose a Farm Resident, choose a tool, then click or tap a Field Plot. With a mouse, hold and drag to cover
          several Field Plots.
        </dd>
      </div>
      <div>
        <dt>Look closer</dt>
        <dd>With Select, click or tap the Farmhouse, a Structure or a Resident to see what it can do.</dd>
      </div>
      <div>
        <dt>Move the view</dt>
        <dd>With Select, drag the ground. Scroll or pinch to zoom.</dd>
      </div>
      <div>
        <dt>Put a tool down</dt>
        <dd>Press Escape, or choose Select.</dd>
      </div>
      <div>
        <dt>Time</dt>
        <dd>Crops and Resident Tasks run in real time, also while this menu is open.</dd>
      </div>
    </dl>
  );
}

export function MainMenuSubpanel({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <div className="main-menu__subheader">
        <div className="main-menu__title">
          <span>My Farm</span>
          <h1>{title}</h1>
        </div>
        <button type="button" data-menu-focus onClick={onBack}>
          Back
        </button>
      </div>
      {children}
    </>
  );
}
