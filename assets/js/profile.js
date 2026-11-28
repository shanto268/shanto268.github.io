(() => {
  const fig = document.querySelector(".profile figure");
  if (!fig) return;
  const to = fig.closest(".profile").dataset.contact;
  const face = document.createElement("span");
  face.className = "profile-face";
  face.setAttribute("aria-hidden", "true");
  fig.appendChild(face);

  let n = 0;
  let idle;
  const reset = () => {
    n = 0;
    face.textContent = "";
    fig.classList.remove("is-face");
  };

  fig.addEventListener("click", () => {
    n += 1;
    clearTimeout(idle);
    idle = setTimeout(reset, 4000);
    if (n >= 3) {
      face.textContent = n >= 5 ? "\u{1F621}" : "\u{1F620}";
      fig.classList.add("is-face");
    }
    if (n === 7 && to) {
      const subject = encodeURIComponent("Why did you poke me 7 times?");
      const body = encodeURIComponent("Hi Shanto,\n\nI clicked your face seven times on your website. Sorry.\n\n");
      window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
      reset();
    }
  });
})();
