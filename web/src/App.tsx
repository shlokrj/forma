import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  ApiError,
  fetchInfo,
  fetchScan,
  rescan,
  type ReadingStatus,
  type ScanEvent,
  type ScanPayload,
} from "./api";
import { Presence } from "./components/Presence";
import { clearDocCache, DocPanel } from "./components/DocPanel";
import { ArchitectureView } from "./components/ArchitectureView";
import { AskView } from "./components/AskView";
import { Amro } from "./components/Amro";
import { amroFor, forgetAmro } from "./amro";
import { ChecksView } from "./components/ChecksView";
import { CodePanel } from "./components/CodePanel";
import { cx, DocMapView } from "./components/DocMapView";
import { FeaturesView } from "./components/FeaturesView";
import { HomePage } from "./components/HomePage";
import { IdeaPage } from "./components/IdeaPage";
import { OpenShared } from "./components/OpenShared";
import { NoDocs } from "./components/NoDocs";
import { OverviewView } from "./components/OverviewView";
import { BackTo } from "./components/SiteBar";
import { type Door, StartDialog } from "./components/StartDialog";
import { draftName, lastIdea, rememberProjectVisit } from "./ideaDraft";
import { withTransition } from "./transition";
import { TimelineView } from "./components/TimelineView";
import { isTyping } from "./components/Shortcuts";
import { sourceName, tabViews, TopBar } from "./components/TopBar";
import { HistoryContext, useHistoryOf } from "./people";
import { markPrivate, projectKey } from "./components/OpenProject";
import { codeModel } from "./codeModel";
import { isAlert } from "./checks";
import { docRoute, indexModel } from "./model";
import { placeIn } from "./place";
import type { MatchState, SearchStep } from "./search";
import {
  formatHash,
  HOME_HASH,
  ideaHash,
  parseHash,
  placeOf,
  VIEW_LABELS,
  type Route,
  type View,
} from "./route";
import { reduceMotion } from "./look";

export function App() {
  const [scan, setScan] = useState<ScanPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noProject, setNoProject] = useState(false);
  // Where the address says we are. `visit` counts arrivals, so "New idea" from an idea is a new
  // page and not the same one again.
  const [{ place, visit }, setPlace] = useState(() => ({
    place: placeOf(location.hash),
    visit: 0,
  }));

  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await fetchScan();
      setScan(next);
      setNoProject(false);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === "no-project") {
        // Nothing open any more (closed when its GitHub sign-in went, say): nothing to go back to.
        setScan(null);
        setNoProject(true);
      } else setError((err as Error).message);
      return false;
    }
  }, []);

  const go = useCallback((hash: string, change?: () => void, kind?: string) => {
    if (location.hash !== hash) history.pushState(null, "", hash);
    withTransition(() => {
      change?.();
      setPlace((p) => ({ place: placeOf(hash), visit: p.visit + 1 }));
    }, kind);
  }, []);

  // A first visit names no place: straight to the project Forma was started with, else home.
  useEffect(() => {
    void Promise.all([load(), fetchInfo()]).then(([open, info]) => {
      if (placeOf(location.hash)) return;
      const hash = open && info.given ? "#/overview" : HOME_HASH;
      history.replaceState(null, "", hash);
      setPlace({ place: placeOf(hash), visit: 0 });
    });
  }, [load]);

  const at = useRef(place?.at);
  at.current = place?.at;
  useEffect(() => {
    const sync = () => {
      const next = placeOf(location.hash) ?? { at: "home" as const };
      // Moving between a project's views is the project's own business.
      if (next.at === "project" && at.current === "project") return;
      at.current = next.at;
      // The project may have changed, or been read by a model, while its page was away.
      if (next.at !== "idea" && next.at !== "shared") {
        clearDocCache();
        void load();
      }
      withTransition(() => setPlace((p) => ({ place: next, visit: p.visit + 1 })));
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [load]);

  const onOpened = (next: ScanPayload) => {
    clearDocCache();
    go(
      "#/overview",
      () => {
        setScan(next);
        setNoProject(false);
        setError(null);
      },
      "arrive",
    );
  };

  if (place?.at === "shared") return <OpenShared key={place.code} code={place.code} />;
  if (place?.at === "idea") {
    return (
      <IdeaPage
        key={visit}
        id={place.id}
        show={place.tab}
        project={scan ? sourceName(scan).name : null}
        onOpened={onOpened}
      />
    );
  }
  if (place?.at === "home" || (place && noProject && !scan)) {
    return <HomePage scan={scan} onOpened={onOpened} />;
  }

  if (error) {
    return (
      <main className="state">
        <h1>Couldn't load the project</h1>
        <p>{error}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      </main>
    );
  }
  if (!scan || !place) {
    return (
      <main className="state">
        <p className="muted state-slow">Reading docs…</p>
      </main>
    );
  }
  // A project with no docs is read from its code; one with neither has nothing to show.
  if (scan.docs.length === 0 && scan.codeMap.files === 0)
    return <NoDocs scan={scan} onOpened={onOpened} />;
  return <Shell scan={scan} onScan={setScan} />;
}

function Shell({ scan, onScan }: { scan: ScanPayload; onScan: (s: ScanPayload) => void }) {
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  const routeRef = useRef(route);
  routeRef.current = route;
  const [query, setQuery] = useState("");
  const [step, setStep] = useState<SearchStep>({ n: 0, dir: 1 });
  const [matchState, setMatchState] = useState<MatchState | null>(null);
  const [rescanning, setRescanning] = useState(false);
  const [rescanError, setRescanError] = useState<string | null>(null);
  const [starting, setStarting] = useState<Door | null>(null);
  // The idea this tab was on before the project, for the bar's way back (read once per visit).
  const [cameFrom] = useState(lastIdea);
  useEffect(rememberProjectVisit, []);
  const projectName = sourceName(scan).name;
  useEffect(() => amroFor(projectName), [projectName]);
  const ix = useMemo(() => indexModel(scan.model), [scan]);
  const codeIx = useMemo(() => indexModel(codeModel(scan.codeMap)), [scan]);
  // A private repo is remembered as one, so the lists can say it needs a sign-in after signing out.
  useEffect(() => {
    const s = scan.source;
    if (s.type === "github" && s.private) markPrivate(`${s.owner}/${s.repo}`);
  }, [scan.source]);
  const past = useHistoryOf(scan);
  const people = useMemo(() => ({ history: past, scan }), [past, scan]);
  const tabs = tabViews(scan);

  useEffect(() => {
    const sync = () => {
      // Another page takes over; this one stays as it is until it has.
      if (placeOf(location.hash)?.at === "project") setRoute(parseHash(location.hash));
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  const navigate = useCallback((next: Partial<Route>, opts: { replace?: boolean } = {}) => {
    const current = routeRef.current;
    const switching = next.view !== undefined && next.view !== current.view;
    const r: Route = {
      ...current,
      // A new view starts without the previous view's selection.
      ...(switching ? { entity: null, q: null, from: null } : {}),
      ...next,
    };
    const hash = formatHash(r);
    if (hash === formatHash(current)) return;
    if (opts.replace) history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
    routeRef.current = r;
    // Moving to another view crossfades, so the page doesn't jump from one to the next.
    if (switching && document.startViewTransition && !reduceMotion())
      document.startViewTransition(() => flushSync(() => setRoute(r)));
    else setRoute(r);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.target instanceof HTMLInputElement) return;
      if (document.querySelector("dialog[open]")) return;
      if (routeRef.current.doc) navigate({ doc: null, line: null }, { replace: true });
      // With no doc open, it closes the details beside the page; a tour ends itself.
      else if (
        document.querySelector(".inspector, .tl-details") &&
        !document.querySelector(".tour")
      )
        navigate({ entity: null }, { replace: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  // The server scans again when files change and says so; reload when it does.
  const [liveNote, setLiveNote] = useState<string | null>(null);
  // A model reading the docs (decision 019): its progress comes as events, the new map as a scan.
  const [reading, setReading] = useState<ReadingStatus | null>(scan.reading ?? null);
  const manual = useRef(false);
  useEffect(() => {
    // Listened to even when files aren't watched: a model may still be reading the docs.
    if (typeof EventSource === "undefined") return;
    const events = new EventSource("/api/events");
    let clearNote: ReturnType<typeof setTimeout> | undefined;
    const note = (text: string) => {
      setLiveNote(text);
      clearTimeout(clearNote);
      clearNote = setTimeout(() => setLiveNote(null), 6000);
    };
    events.addEventListener("reading", (e) => {
      const status = JSON.parse((e as MessageEvent<string>).data) as ReadingStatus;
      setReading(status);
      if (status.state === "failed" && status.error) note("No model could read the docs");
    });
    events.addEventListener("scan", (e) => {
      const { reason } = JSON.parse((e as MessageEvent<string>).data) as ScanEvent;
      // This tab asked for it and gets the new scan from that request.
      if (reason === "manual" && manual.current) return;
      fetchScan().then(
        (next) => {
          clearDocCache();
          onScan(next);
          setRescanError(null);
          setReading(next.reading ?? null);
          note(
            reason === "manual"
              ? "Updated"
              : reason === "opened"
                ? "Opened another project"
                : reason === "read"
                  ? "Read by Amro"
                  : reason === "described"
                    ? "Code described by Amro"
                    : `Updated: ${reason}`,
          );
        },
        (err: Error) => setRescanError(err.message),
      );
    });
    // The project was closed, as when the GitHub sign-in it was read with ended: back home.
    events.addEventListener("closed", () => {
      location.hash = HOME_HASH;
    });
    events.addEventListener("scan-error", (e) => {
      const { message } = JSON.parse((e as MessageEvent<string>).data) as { message: string };
      setRescanError(message);
    });
    return () => {
      clearTimeout(clearNote);
      events.close();
    };
  }, [onScan]);

  const doRescan = async () => {
    setRescanning(true);
    setRescanError(null);
    manual.current = true;
    try {
      const next = await rescan();
      clearDocCache();
      onScan(next);
    } catch (err) {
      setRescanError((err as Error).message);
    } finally {
      manual.current = false;
      setRescanning(false);
    }
  };

  /** "Show in Timeline" and the like, for docs that feed a model view. */
  const modelViewFor = (path: string) => {
    const kind = scan.docs.find((d) => d.path === path)?.classification.kind;
    const dest = kind ? docRoute(ix, path, kind) : null;
    if (!dest || (dest.view === route.view && dest.entity === route.entity)) return null;
    return {
      label: `Show in ${VIEW_LABELS[dest.view]}`,
      onOpen: () => navigate({ ...dest, line: null }),
    };
  };

  const viewProps = { scan, route, navigate, query, step, onMatchCount: setMatchState };
  const goToView = useCallback(
    (view: View) => {
      setQuery("");
      // Keep your place: what you had open, or the nearest thing the new view shows.
      navigate({ view, entity: placeIn(ix, routeRef.current.entity, view) });
    },
    [ix, navigate],
  );

  // 1 to 7 switch views, in the order of the tabs; ? lists every key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      const view = tabs[Number(e.key) - 1];
      if (/^[1-9]$/.test(e.key) && view) {
        e.preventDefault();
        goToView(view);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToView, tabs]);

  // A view this project has no tab for, as in an old link, opens its overview instead.
  useEffect(() => {
    if (!tabs.includes(route.view)) navigate({ view: "overview" }, { replace: true });
  }, [tabs, route.view, navigate]);

  // Evidence can point at source files; those open in the code panel.
  const isDoc = (path: string) => scan.docs.some((d) => d.path === path);

  return (
    <HistoryContext.Provider value={people}>
      <div className={cx("app", route.doc && "has-panel")}>
        <TopBar
          scan={scan}
          back={
            cameFrom && (
              <BackTo
                label={draftName(cameFrom)}
                href={ideaHash(cameFrom.id)}
                title={`Back to ${draftName(cameFrom)}`}
              />
            )
          }
          view={route.view}
          onView={goToView}
          featureCount={scan.model.entities.filter((e) => e.type === "feature").length}
          alertCount={scan.verification.findings.filter(isAlert).length}
          query={query}
          onQuery={setQuery}
          onStep={(dir) => setStep((s) => ({ n: s.n + 1, dir }))}
          onRescan={() => void doRescan()}
          onSwitch={() => setStarting("project")}
          rescanning={rescanning}
          matches={matchState}
          liveNote={
            liveNote ??
            (reading?.state === "reading" && reading.read + reading.failed < reading.total
              ? `Reading docs, ${reading.read} of ${reading.total}`
              : // It stopped early: what is on the map is only part of the docs, so that stays said.
                reading && reading.state !== "reading" && reading.error && reading.failed > 0
                ? `Only ${reading.read} of ${reading.total} docs read`
                : null)
          }
          liveWorking={!liveNote && reading?.state === "reading"}
          progress={
            reading?.state === "reading" && reading.total > 0
              ? Math.min(1, (reading.read + reading.failed) / reading.total)
              : null
          }
          liveWarn={!liveNote && reading?.state !== "reading"}
          liveTitle={
            reading
              ? reading.state === "failed"
                ? `No model could read the docs. ${reading.error ?? "None answered."} Forma’s rules read them instead.`
                : reading.state === "done" && reading.error && reading.failed > 0
                  ? `${reading.error} Forma’s rules read the other ${reading.failed} docs. Scan again later to read the rest.`
                  : `Amro (${reading.model}) reads the docs to find features, components and milestones in any format.`
              : undefined
          }
        />
        <StartDialog
          open={starting !== null}
          door={starting ?? "project"}
          project={projectKey(scan.source)}
          onClose={() => setStarting(null)}
          onOpened={(next) => {
            setStarting(null);
            clearDocCache();
            forgetAmro();
            setQuery("");
            onScan(next);
            navigate(
              { view: "overview", entity: null, doc: null, line: null, q: null, tour: false },
              { replace: true },
            );
          }}
        />
        <Presence>
          {rescanError && (
            <p className="banner" role="alert">
              Rescan failed. {rescanError}
            </p>
          )}
        </Presence>
        <div className="workspace">
          {route.view === "overview" ? (
            <OverviewView
              scan={scan}
              ix={ix}
              codeIx={codeIx}
              navigate={navigate}
              onOpened={(next) => {
                clearDocCache();
                forgetAmro();
                setQuery("");
                onScan(next);
              }}
            />
          ) : route.view === "features" ? (
            <FeaturesView {...viewProps} ix={ix} codeIx={codeIx} />
          ) : route.view === "architecture" ? (
            <ArchitectureView {...viewProps} ix={ix} codeIx={codeIx} />
          ) : route.view === "timeline" ? (
            <TimelineView {...viewProps} ix={ix} />
          ) : route.view === "checks" ? (
            <ChecksView {...viewProps} ix={ix} />
          ) : route.view === "ask" ? (
            <AskView scan={scan} ix={ix} route={route} navigate={navigate} />
          ) : (
            <DocMapView {...viewProps} />
          )}
          <Presence>
            {route.doc &&
              (isDoc(route.doc) ? (
                <DocPanel
                  modelView={modelViewFor(route.doc)}
                  scan={scan}
                  docId={route.doc}
                  line={route.line}
                  query={query}
                  onNavigate={(id) =>
                    navigate({ doc: id, line: null }, { replace: route.view === "docs" })
                  }
                  onClose={() => navigate({ doc: null, line: null }, { replace: true })}
                />
              ) : (
                <CodePanel
                  scan={scan}
                  path={route.doc}
                  line={route.line}
                  onOpenDoc={(doc, line) => navigate({ doc, line })}
                  onClose={() => navigate({ doc: null, line: null }, { replace: true })}
                />
              ))}
          </Presence>
        </div>
        <Amro route={route} ix={ix} codeIx={codeIx} navigate={navigate} />
      </div>
    </HistoryContext.Provider>
  );
}
