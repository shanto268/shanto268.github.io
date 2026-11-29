(() => {
  const card = document.querySelector(".profile-flip");
  if (!card) return;
  const badge = card.querySelector(".flip-badge");
  const front = card.querySelector(".flip-front");
  const back = card.querySelector(".flip-back");

  const set = (flipped) => {
    card.dataset.flipped = String(flipped);
    badge.setAttribute("aria-pressed", String(flipped));
    badge.setAttribute("aria-label", flipped ? "Flip back to the photo" : "Flip to the shared qubit");
    front.inert = flipped;
    back.inert = !flipped;
    front.setAttribute("aria-hidden", String(flipped));
    back.setAttribute("aria-hidden", String(!flipped));
  };

  badge.addEventListener("click", () => {
    const flipped = card.dataset.flipped !== "true";
    set(flipped);
    if (flipped) window.dispatchEvent(new Event("resize"));
  });
})();
