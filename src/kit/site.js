((document) => {
  const imageHref = /\.(jpe?g|png|gif|webp|avif)([?#]|$)/i;
  const figureImage = 'figure[data-block="image"] img';
  let dialog, view, caption, count, set, index, origin, touchX, touchY;

  const linkOf = (img) => img.closest("a[href]");

  const eligible = (img) => {
    if (img.closest('[data-lightbox="off"]')) return false;
    const link = linkOf(img);
    return link ? imageHref.test(link.getAttribute("href")) : img.matches(figureImage);
  };

  const setOf = (img) =>
    (img.matches(figureImage) && img.closest('[data-block="gallery"], [data-block="grid"], [data-block="band"]')) ||
    img.closest(".grid, .stack, .media") ||
    img.closest("section, article, main") ||
    document.body;

  const membersOf = (img) => {
    const container = setOf(img);
    return [...container.querySelectorAll("img")].filter((other) => eligible(other) && setOf(other) === container);
  };

  const sourceOf = (img) => (linkOf(img) ? linkOf(img).href : img.currentSrc || img.src);

  const captionOf = (img) => img.closest("figure")?.querySelector("figcaption")?.textContent.trim() || img.alt;

  const button = (part, label, symbol) =>
    `<button type="button" data-part="${part}" aria-label="${label}"${part === "close" ? " autofocus" : ""}>${symbol}</button>`;

  const build = () => {
    dialog = document.createElement("dialog");
    dialog.dataset.kit = "lightbox";
    dialog.setAttribute("aria-label", "Image viewer");
    dialog.innerHTML = `<img data-part="view" alt=""><p data-part="caption"></p><span data-part="count"></span>${button("prev", "Previous image", "&lsaquo;")}${button("next", "Next image", "&rsaquo;")}${button("close", "Close", "&times;")}`;
    const part = (name) => dialog.querySelector(`[data-part="${name}"]`);
    view = part("view");
    caption = part("caption");
    count = part("count");
    part("prev").addEventListener("click", () => step(-1));
    part("next").addEventListener("click", () => step(1));
    part("close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "ArrowRight") step(1);
    });
    dialog.addEventListener("touchstart", (event) => {
      touchX = event.touches[0].clientX;
      touchY = event.touches[0].clientY;
    });
    dialog.addEventListener("touchend", (event) => {
      const dx = event.changedTouches[0].clientX - touchX;
      const dy = event.changedTouches[0].clientY - touchY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    });
    dialog.addEventListener("close", () => (linkOf(origin) || origin).focus());
    document.body.append(dialog);
  };

  const show = (next) => {
    index = (next + set.length) % set.length;
    const img = set[index];
    view.src = sourceOf(img);
    view.alt = img.alt;
    caption.textContent = captionOf(img);
    count.textContent = `${index + 1} / ${set.length}`;
    dialog.toggleAttribute("data-single", set.length < 2);
    for (const offset of [-1, 1]) document.createElement("img").src = sourceOf(set[(index + offset + set.length) % set.length]);
  };

  const step = (offset) => show(index + offset);

  const open = (img) => {
    if (!dialog) build();
    origin = img;
    set = membersOf(img);
    show(set.indexOf(img));
    if (!dialog.open) dialog.showModal();
  };

  const target = (event) => {
    const hit = event.target.closest?.("a[href], img");
    const img = hit?.matches("img") ? hit : hit?.querySelector("img");
    return img && eligible(img) ? img : null;
  };

  if (document.documentElement.hasAttribute("data-pd-hash")) return;

  for (const img of document.querySelectorAll(figureImage)) if (eligible(img) && !linkOf(img)) img.tabIndex = 0;

  document.addEventListener("click", (event) => {
    const img = target(event);
    if (!img || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(img);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const img = event.target.matches?.("img") && target(event);
    if (!img) return;
    event.preventDefault();
    open(img);
  });
})(document);
