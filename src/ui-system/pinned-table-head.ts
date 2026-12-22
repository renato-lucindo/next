/**
 * Cabeçalho que acompanha a rolagem da página. A tabela rola por dentro só na
 * horizontal; como `position: sticky` não atravessa essa área de rolagem, uma
 * cópia visual do cabeçalho fica presa ao topo da tela enquanto a tabela passa.
 * A cópia só existe nesse momento e é ignorada por leitores de tela e teclado.
 */
export function pinTableHead(
  viewport: HTMLElement,
  host: HTMLElement,
): () => void {
  let box: HTMLElement | null = null;
  let dragging: "copy" | "table" = "table";
  let frame = 0;

  const source = () => viewport.querySelector("thead");
  const buttons = (root: ParentNode) => [
    ...root.querySelectorAll<HTMLButtonElement>("button"),
  ];

  const remove = () => {
    box?.remove();
    box = null;
    dragging = "table";
  };

  const build = () => {
    const head = source();
    const table = head?.closest("table");
    if (!head || !table) return remove();
    const copy = table.cloneNode(false) as HTMLTableElement;
    const copyHead = head.cloneNode(true) as HTMLElement;
    copy.append(copyHead);
    for (const el of [copy, ...copy.querySelectorAll("*")])
      for (const name of ["id", "aria-label", "aria-describedby"])
        el.removeAttribute(name);
    // Com zoom por CSS, as medidas na tela vêm ampliadas e o estilo amplia de novo.
    const area = viewport.getBoundingClientRect();
    const scale = area.width / viewport.offsetWidth || 1;
    const fix = (el: HTMLElement, measured: number) => {
      const width = measured / scale;
      el.style.setProperty("box-sizing", "border-box", "important");
      for (const name of ["width", "min-width", "max-width"])
        el.style.setProperty(name, `${width}px`, "important");
    };
    fix(copy, table.getBoundingClientRect().width);
    copy.style.setProperty("table-layout", "fixed", "important");
    const cells = [...head.querySelectorAll<HTMLElement>("th")];
    copyHead.querySelectorAll<HTMLElement>("th").forEach((cell, index) => {
      fix(cell, cells[index]!.getBoundingClientRect().width);
      cell.title = cells[index]!.getAttribute("aria-label") ?? "";
    });
    for (const button of buttons(copy)) button.tabIndex = -1;
    if (!box) {
      const created = document.createElement("div");
      created.className = "pinned-table-head-box";
      created.addEventListener("pointerdown", () => (dragging = "copy"));
      created.addEventListener("wheel", () => (dragging = "copy"), {
        passive: true,
      });
      created.addEventListener(
        "scroll",
        () => {
          if (dragging === "copy") viewport.scrollLeft = created.scrollLeft;
        },
        { passive: true },
      );
      created.addEventListener("click", (event) => {
        const button = (event.target as Element).closest("button");
        const real = source();
        if (!button || !real) return;
        buttons(real)[buttons(created).indexOf(button)]?.click();
      });
      box = created;
    }
    box.style.left = `${(area.left - host.getBoundingClientRect().left) / scale + viewport.clientLeft}px`;
    box.style.width = `${viewport.clientWidth}px`;
    // Só entra na página já com a largura certa: mais larga que a tela, mesmo por
    // um instante, ela faz o navegador do celular mudar a rolagem.
    box.replaceChildren(copy);
    if (!box.isConnected) host.append(box);
    box.scrollLeft = viewport.scrollLeft;
  };

  const update = () => {
    const head = source();
    const height = head?.getBoundingClientRect().height ?? 0;
    const area = viewport.getBoundingClientRect();
    // A barra de navegação presa ocupa o topo; o CSS informa a altura dela.
    const scale = area.width / viewport.offsetWidth || 1;
    const top = (parseFloat(getComputedStyle(host).top) || 0) * scale;
    const pinned =
      height > 0 && area.top < top && area.bottom > top + 2 * height;
    if (!pinned) remove();
    else if (!box) build();
  };
  const refresh = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (box) build();
      update();
    });
  };
  const syncTable = () => {
    if (box && dragging === "table") box.scrollLeft = viewport.scrollLeft;
  };
  const takeTable = () => (dragging = "table");

  const resize = new ResizeObserver(refresh);
  resize.observe(viewport);
  if (viewport.firstElementChild) resize.observe(viewport.firstElementChild);
  const mutation = new MutationObserver(refresh);
  mutation.observe(viewport, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ["aria-sort", "class", "style"],
  });
  addEventListener("scroll", update, { passive: true });
  viewport.addEventListener("scroll", syncTable, { passive: true });
  viewport.addEventListener("pointerdown", takeTable);
  viewport.addEventListener("wheel", takeTable, { passive: true });
  update();

  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    mutation.disconnect();
    removeEventListener("scroll", update);
    viewport.removeEventListener("scroll", syncTable);
    viewport.removeEventListener("pointerdown", takeTable);
    viewport.removeEventListener("wheel", takeTable);
    remove();
  };
}
