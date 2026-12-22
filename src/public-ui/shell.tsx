import {
  Fragment,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";
import { previewDisputeId } from "./preview";
import {
  disputeLink,
  publicSections,
  type PublicContext,
  type PublicSection,
} from "./catalog-contract";
import { DisputeLinks, publicDisputes, usePublicCatalog } from "./catalog";
import { safePublicReturn, publicReturnLabel } from "./navigation";
import { PublicSearchForm } from "./search-form";
import { useSearchInBar } from "./use-compact-layout";

import "../ui-system/theme.css";
import "./navigation.css";
import "./legend.css";
import { siteDisputeId, siteHome, siteTitle } from "./site";

export function PublicHeader({
  disputeId,
  section,
  context,
  detail,
}: {
  disputeId?: string | null;
  section?: PublicSection;
  context?: PublicContext | null;
  detail?: string;
} = {}) {
  const source = new URLSearchParams(window.location.search).get("returnTo");
  const listState = new URLSearchParams(
    window.location.hash.split("?")[1] ?? "",
  ).get("listState");
  const returnHref =
    safePublicReturn(source, disputeId ?? null) ??
    (disputeId && section
      ? section === "equipes" && listState
        ? (safePublicReturn(
            `/equipes.html#${disputeId}?${listState}`,
            disputeId,
          ) ?? disputeLink(disputeId, section))
        : disputeLink(disputeId, section)
      : siteHome);
  const returnLabel = publicReturnLabel(returnHref);
  const redundantReturn = [
    "← Voltar às equipes",
    "← Voltar aos jogadores",
  ].includes(returnLabel);
  const searchInBar = useSearchInBar();
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const root = document.documentElement;
    // Presa, a barra não pode tomar a leitura: em tela baixa (celular deitado) ou
    // com texto muito ampliado, ela rola junto com a página.
    const measure = () => {
      // O teclado do celular pode encolher a tela enquanto se digita na busca.
      if (element.contains(document.activeElement)) return;
      const height = element.offsetHeight;
      const pinned = height <= innerHeight * 0.22;
      element.toggleAttribute("data-pinned", pinned);
      root.style.setProperty(
        "--public-bar-height",
        pinned ? `${height}px` : "0px",
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    addEventListener("resize", measure);
    element.addEventListener("focusout", measureAfterFocus);
    let frame = 0;
    function measureAfterFocus() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    measure();
    return () => {
      observer.disconnect();
      removeEventListener("resize", measure);
      element.removeEventListener("focusout", measureAfterFocus);
      cancelAnimationFrame(frame);
      root.style.removeProperty("--public-bar-height");
    };
  }, []);
  const search = !siteDisputeId && <PublicSearchRow />;
  const contextualReturn = detail && !redundantReturn && (
    <nav className="public-return wrap" aria-label="Retorno contextual">
      <a href={returnHref}>{returnLabel}</a>
    </nav>
  );
  const identity =
    disputeId && section ? (
      <DisputeIdentity
        key={disputeId}
        disputeId={disputeId}
        section={section}
        context={context}
      />
    ) : null;
  const sections =
    disputeId && section ? (
      <DisputeSections
        disputeId={disputeId}
        section={section}
        returnHref={detail && redundantReturn ? returnHref : undefined}
      />
    ) : null;
  // Só a barra de navegação fica presa ao topo; o restante rola com a página.
  // No celular e no tablet a busca faz parte da barra e a disputa vem logo abaixo dela.
  const below = searchInBar
    ? [
        identity && (
          <section className="public-context wrap" aria-label="Disputa">
            {identity}
          </section>
        ),
        contextualReturn,
      ]
    : [contextualReturn, search];
  return (
    <>
      {previewDisputeId() && (
        <div className="public-header public-preview-notice">
          <div className="wrap" role="status">
            Prévia de disputa de teste ·{" "}
            <a href="/publico.html?sairPrevia=1">Sair da prévia</a>
          </div>
        </div>
      )}
      <header ref={header} className="site-header public-header public-bar">
        <div className="wrap header-inner">
          <a href={siteHome} className="brand">
            <span className="brand-mark" aria-hidden="true">
              b.
            </span>
            <span className="brand-name">{siteTitle}</span>
          </a>
        </div>
        {searchInBar && search}
        {sections && (
          <div className="public-context wrap">
            {!searchInBar && identity}
            {sections}
          </div>
        )}
      </header>
      {below.some(Boolean) && (
        <div className="site-header public-header public-subheader">
          {below.map((item, index) => (
            <Fragment key={index}>{item}</Fragment>
          ))}
        </div>
      )}
    </>
  );
}

function PublicSearchRow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current,
      root = row?.closest("#root");
    if (!row || !root) return;
    let frame = 0;
    const resize = new ResizeObserver(schedule);
    function measure() {
      if (!row || !root) return;
      const target = root.querySelector<HTMLElement>(
        ".public-main[data-standings] .standings-explorer",
      );
      if (target && target.getClientRects().length) {
        resize.observe(target);
        row.style.setProperty(
          "--public-search-width",
          `${target.getBoundingClientRect().width}px`,
        );
      } else row.style.removeProperty("--public-search-width");
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    const mutations = new MutationObserver(schedule);
    mutations.observe(root, { childList: true, subtree: true });
    resize.observe(root);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className="public-search-row">
      <PublicSearchForm />
    </div>
  );
}
function DisputeIdentity({
  disputeId,
  section,
  context,
}: {
  disputeId: string;
  section: PublicSection;
  context?: PublicContext | null;
}) {
  const catalog = usePublicCatalog(disputeId);
  const [selecting, setSelecting] = useState<
    "championship" | "edition" | "gender" | null
  >(null);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    const anchor = trigger.current;
    if (!selecting || !element || !anchor) return;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      element.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - element.offsetWidth - 8))}px`;
      const top = Math.max(
        8,
        Math.min(rect.bottom + 4, window.innerHeight - 96),
      );
      element.style.top = `${top}px`;
      element.style.maxHeight = `${Math.max(80, window.innerHeight - top - 8)}px`;
    };
    element.showPopover();
    place();
    element
      .querySelector<HTMLElement>('a[aria-current="true"], a, button')
      ?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (
        !(event.target instanceof Node) ||
        element.contains(event.target) ||
        (event.target instanceof Element &&
          event.target.closest(".public-competition-trigger"))
      )
        return;
      setSelecting(null);
      requestAnimationFrame(() => anchor.focus({ preventScroll: true }));
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [selecting]);
  const c =
    context ?? catalog.disputes[0]?.context ?? catalog.games[0]?.context;
  return (
    <div
      className="public-context-line"
      data-choosing-dispute={selecting || undefined}
      onKeyDown={(e) => {
        if (selecting && e.key === "Escape") {
          e.preventDefault();
          setSelecting(null);
          trigger.current?.focus();
        }
      }}
    >
      {c ? (
        <div className="public-dispute-identity">
          <nav
            aria-label="Contexto da disputa"
            className="public-dispute-breadcrumb"
          >
            <ol>
              {(
                [
                  ["edition", String(c.year)],
                  ["championship", c.name],
                  [
                    "gender",
                    c.gender === "masculino" ? "Masculino" : "Feminino",
                  ],
                ] as const
              ).map(([level, label]) => (
                <li key={level}>
                  {!siteDisputeId ? (
                    <button
                      type="button"
                      className="public-competition-trigger"
                      aria-expanded={selecting === level}
                      aria-controls={selecting === level ? panelId : undefined}
                      onClick={(event) => {
                        trigger.current = event.currentTarget;
                        setSelecting(selecting === level ? null : level);
                      }}
                    >
                      {label}
                    </button>
                  ) : (
                    <span>{label}</span>
                  )}
                </li>
              ))}
              {c.category && (
                <li aria-current={c.division ? undefined : "page"}>
                  <span>{c.category}</span>
                </li>
              )}
              {c.division && (
                <li aria-current="page">
                  <span>{c.division}</span>
                </li>
              )}
            </ol>
          </nav>
        </div>
      ) : (
        <p>
          {catalog.loading
            ? "Carregando disputa…"
            : "Disputa sem contexto público disponível"}
        </p>
      )}
      {selecting && c && (
        <EditionDisputes
          panelRef={panel}
          id={panelId}
          context={c}
          section={section}
          currentId={disputeId}
          level={selecting}
          onClose={() => {
            setSelecting(null);
            trigger.current?.focus();
          }}
        />
      )}
    </div>
  );
}
function DisputeSections({
  disputeId,
  section,
  returnHref,
}: {
  disputeId: string;
  section: PublicSection;
  returnHref?: string;
}) {
  return (
    <nav className="dispute-navigation" aria-label="Seções da disputa">
      {publicSections.map((s) => (
        <a
          key={s.id}
          href={
            returnHref &&
            ((s.id === "equipes" && returnHref.startsWith("/equipes.html")) ||
              (s.id === "jogadores" &&
                returnHref.startsWith("/estatisticas.html")))
              ? returnHref
              : disputeLink(disputeId, s.id)
          }
          aria-current={s.id === section ? "page" : undefined}
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
function EditionDisputes({
  id,
  context,
  section,
  currentId,
  onClose,
  level,
  panelRef,
}: {
  panelRef: RefObject<HTMLElement | null>;
  level: "championship" | "edition" | "gender";
  id: string;
  context: PublicContext;
  section: PublicSection;
  currentId: string;
  onClose: () => void;
}) {
  const catalog = usePublicCatalog();
  const disputes = publicDisputes(catalog.games, catalog.disputes).filter(
    (d) =>
      level === "championship" ||
      (d.context.championshipId === context.championshipId &&
        (level === "edition" || d.context.year === context.year)),
  );
  return (
    <nav
      ref={panelRef}
      popover="manual"
      id={id}
      className="public-selector-panel"
      aria-label="Disputas da edição"
    >
      {catalog.loading && <p role="status">Carregando disputas…</p>}
      {catalog.error && (
        <p role="alert">
          {catalog.error}{" "}
          <button type="button" onClick={catalog.retry}>
            Tentar novamente
          </button>
        </p>
      )}
      {!catalog.loading && !catalog.error && (
        <>
          {[
            ...new Map(
              (disputes.length
                ? disputes
                : [{ disputeId: currentId, context }]
              ).map((d) => [
                `${d.context.championshipId}/${d.context.year}`,
                d.context,
              ]),
            ).entries(),
          ].map(([key, group]) => (
            <section key={key}>
              <h3>
                {group.name} · {group.year}
              </h3>
              <DisputeLinks
                disputes={(disputes.length
                  ? disputes
                  : [{ disputeId: currentId, context }]
                ).filter(
                  (d) =>
                    d.context.championshipId === group.championshipId &&
                    d.context.year === group.year,
                )}
                headingLevel="h4"
                section={section}
                currentId={currentId}
                onSelect={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey)
                    onClose();
                }}
              />
            </section>
          ))}
        </>
      )}
      <a href="/publico.html">Ver todos os campeonatos</a>
    </nav>
  );
}

export function PublicFooter() {
  return (
    <footer className="wrap footer public-footer">
      <a href={siteHome} className="brand public-footer-brand">
        <span className="brand-mark" aria-hidden="true">
          b.
        </span>
        <span>Base do Basquete</span>
      </a>
      <span>Dados a partir de 2026</span>
    </footer>
  );
}
